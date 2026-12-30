package dev.volna.messenger

import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import okhttp3.Request
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.util.concurrent.TimeUnit
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

private val zipFileId = Regex("[a-f0-9]{48}")
private val unsafeZipChars = Regex("""[\p{Cc}\p{Cf}<>:"/\\|?*]""")

internal fun nativeZipName(position: Int, raw: String?): String {
    val safe = unsafeZipChars.replace(raw.orEmpty(), "_").trim { it.isWhitespace() || it == '.' }
        .ifBlank { "Вложение" }
    val suffix = safe.substringAfterLast('.', "").takeIf { it.length in 1..10 && it.all(Char::isLetterOrDigit) }
    val basename = if (safe.length <= 78) safe else safe.take(65).trimEnd { it.isHighSurrogate() || it == '.' } +
        if (suffix == null) "" else ".$suffix"
    // A numeric prefix preserves order, disambiguates duplicates and prevents
    // reserved Windows names like CON from becoming extraction targets.
    return (position + 1).toString().padStart(2, '0') + " - " + basename
}

internal fun nativeZipRows(selected: List<VolnaMessage>) = nativeAlbumOrder(
    selected.filter { !it.deleted && it.id > 0 && it.chatId > 0 && it.expressionKind == null &&
        it.attachmentId?.matches(zipFileId) == true }.distinctBy { it.id }
)

// A reconnect may have missed a remote edit or deletion. The server must
// confirm each message is still accessible even if its file exists locally.
internal fun nativeZipAllowed(
    rows: List<VolnaMessage>, state: Map<Long, NativeMediaState>, revealed: Set<Long>
) = rows.isNotEmpty() && rows.all { row ->
    val media = state[row.id]
    media != null && (!media.hidden || row.id in revealed)
}

internal suspend fun nativeWriteZip(
    rows: List<VolnaMessage>, destination: OutputStream,
    progress: (Int, Long) -> Unit,
    read: suspend (VolnaMessage, suspend (InputStream) -> Unit) -> Unit
) {
    require(rows.size in 1..50 && rows.all { it.attachmentSize in 1L..nativeAttachmentLimit })
    val buffer = ByteArray(64 * 1024)
    var total = 0L
    ZipOutputStream(destination.buffered()).use { zip ->
        zip.setLevel(Deflater.BEST_SPEED)
        rows.forEachIndexed { index, row ->
            currentCoroutineContext().ensureActive()
            zip.putNextEntry(ZipEntry(nativeZipName(index, row.attachmentName)))
            var received = 0L
            read(row) { input ->
                while (true) {
                    currentCoroutineContext().ensureActive()
                    val count = input.read(buffer)
                    if (count < 0) break
                    received += count
                    check(received <= row.attachmentSize) { "Размер вложения изменился" }
                    zip.write(buffer, 0, count)
                    total += count
                    progress(index + 1, total)
                }
            }
            check(received == row.attachmentSize) { "Файл загружен не полностью" }
            zip.closeEntry()
        }
    }
}

private object ZipStaging {
    private var cleaned = false
    @Synchronized fun create(context: Context, bytes: Long): File {
        val dir = File(context.noBackupFilesDir, "zip-staging")
        if (!dir.isDirectory) check(dir.mkdirs()) { "Нет места для архива" }
        if (!cleaned) {
            dir.listFiles()?.forEach { it.delete() }
            cleaned = true
        }
        check(dir.usableSpace > bytes + 1024 * 1024) { "Недостаточно места для архива" }
        return File.createTempFile("export-", ".part", dir)
    }
}

private data class ZipProgress(val index: Int, val done: Long, val writing: Boolean = false)

private suspend fun exportZip(
    context: Context, api: NativeApi, token: String, uri: Uri, rows: List<VolnaMessage>,
    spoilers: NativeSpoilers, progress: MutableStateFlow<ZipProgress>
) = withContext(Dispatchers.IO) {
    val resolver = context.contentResolver
    val owner = context.packageManager.resolveContentProvider(uri.authority.orEmpty(), 0)
    check(uri.scheme == "content" && DocumentsContract.isDocumentUri(context, uri) && uri.authority != "${context.packageName}.fileprovider" &&
        owner?.packageName != context.packageName) { "Выберите папку для сохранения" }
    val total = rows.sumOf { it.attachmentSize }
    var finished = false
    var staging: File? = null
    suspend fun validate() {
        val state = rows.groupBy { it.chatId }.entries.flatMap { (chat, messages) ->
            api.mediaState(token, chat, messages.map { it.id }).toList()
        }.toMap()
        val allowed = withContext(Dispatchers.Main) {
            rows.none(spoilers::hidden) && nativeZipAllowed(rows, state, rows.filter(spoilers::wasRevealed).map { it.id }.toSet())
        }
        check(allowed) { "Вложение скрыто или недоступно. Проверьте выбранные сообщения." }
    }
    try {
        validate()
        val target = ZipStaging.create(context, total)
        staging = target
        val http = api.mediaHttp.newBuilder().readTimeout(90, TimeUnit.SECONDS).build()
        target.outputStream().use { output ->
            nativeWriteZip(rows, output, { index, bytes ->
                if (progress.value.index != index || bytes - progress.value.done >= 256 * 1024 || bytes == total)
                    progress.value = ZipProgress(index, bytes)
            }) { row, consume ->
                val request = Request.Builder()
                    .url(api.attachmentUrl(requireNotNull(row.attachmentId)) + "?message_id=${row.id}")
                    .header("Authorization", "Bearer $token").build()
                val call = http.newCall(request)
                coroutineScope {
                    // Interrupt an in-flight socket read on cancellation; only
                    // the owning coroutine ever touches the ZIP stream.
                    val watcher = launch(start = CoroutineStart.UNDISPATCHED) {
                        try { awaitCancellation() } finally { call.cancel() }
                    }
                    try {
                        call.execute().use { response ->
                            check(response.isSuccessful && response.header("X-Volna-Preview") != "1") {
                                "Не удалось получить оригинал вложения"
                            }
                            val body = response.body ?: error("Пустое вложение")
                            check(body.contentLength() < 0 || body.contentLength() == row.attachmentSize) {
                                "Размер файла изменился"
                            }
                            consume(body.byteStream())
                        }
                    } finally { watcher.cancel() }
                }
            }
        }
        validate()
        progress.value = ZipProgress(rows.size, 0, true)
        resolver.openOutputStream(uri, "wt")?.use { out ->
            target.inputStream().use { input ->
                var written = 0L
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    ensureActive()
                    val count = input.read(buffer)
                    if (count < 0) break
                    out.write(buffer, 0, count)
                    written += count
                    if (written - progress.value.done >= 256 * 1024) progress.value = ZipProgress(rows.size, written, true)
                }
            }
        } ?: error("Не удалось записать ZIP")
        ensureActive()
        finished = true
    } finally {
        staging?.delete()
        // ACTION_CREATE_DOCUMENT creates a fresh destination. Remove an empty
        // or partial export if the selected provider permits deletion.
        if (!finished) runCatching { DocumentsContract.deleteDocument(resolver, uri) }
    }
}

@Composable
internal fun rememberNativeZipExport(
    token: String, api: NativeApi, chatId: Long, selected: List<VolnaMessage>, onSaved: () -> Unit
): (() -> Unit)? = key(token, chatId) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val spoilers = rememberNativeSpoilers(token)
    val rows = nativeZipRows(selected)
    var pending by remember { mutableStateOf(emptyList<VolnaMessage>()) }
    var task by remember { mutableStateOf<Job?>(null) }
    var exporting by remember { mutableStateOf(emptyList<VolnaMessage>()) }
    val status = remember { MutableStateFlow(ZipProgress(0, 0)) }
    val save = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/zip")) { uri ->
        val files = pending
        pending = emptyList()
        if (uri != null && files.isNotEmpty() && task == null) {
            exporting = files
            status.value = ZipProgress(0, 0)
            task = scope.launch {
                try {
                    exportZip(context, api, token, uri, files, spoilers, status)
                    Toast.makeText(context, "ZIP сохранён", Toast.LENGTH_SHORT).show()
                    onSaved()
                } catch (cancelled: CancellationException) { throw cancelled }
                  catch (problem: Exception) {
                    ensureActive()
                    val reason = (problem as? IllegalStateException)?.message ?: "Не удалось сохранить ZIP. Проверьте сеть и свободное место."
                    Toast.makeText(context, reason, Toast.LENGTH_LONG).show()
                } finally { task = null; exporting = emptyList() }
            }
        }
    }
    if (task != null) {
        val state by status.collectAsState()
        val total = exporting.sumOf { it.attachmentSize }.coerceAtLeast(1)
        AlertDialog(
            onDismissRequest = {},
            title = { NativeText(if (state.writing) "Сохранение ZIP" else "Создание ZIP") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    LinearProgressIndicator(
                        progress = { (state.done.toFloat() / total).coerceIn(0f, 1f) },
                        modifier = Modifier.fillMaxWidth()
                    )
                    val label = when {
                        state.writing -> "Запись архива"
                        state.index < 1 -> "Проверка вложений"
                        else -> "Файл ${state.index} из ${exporting.size}"
                    }
                    NativeText(label + " · " + uploadBytesLabel(state.done), fontSize = 14.sp, color = Muted)
                }
            },
            confirmButton = { TextButton(onClick = { task?.cancel() }) { NativeText("Отмена") } }
        )
    }
    if (rows.isEmpty() || task != null || pending.isNotEmpty()) null else {
        val start: () -> Unit = {
            when {
                rows.any(spoilers::hidden) ->
                    Toast.makeText(context, "Сначала раскройте выбранные спойлеры в чате", Toast.LENGTH_LONG).show()
                rows.any { it.attachmentSize !in 1L..nativeAttachmentLimit } ->
                    Toast.makeText(context, "Проверьте размер выбранных вложений", Toast.LENGTH_LONG).show()
                else -> {
                    pending = rows
                    try { save.launch("Volna-${System.currentTimeMillis()}.zip") }
                    catch (_: Exception) {
                        pending = emptyList()
                        Toast.makeText(context, "Не удалось открыть выбор папки", Toast.LENGTH_LONG).show()
                    }
                }
            }
        }
        start
    }
}
