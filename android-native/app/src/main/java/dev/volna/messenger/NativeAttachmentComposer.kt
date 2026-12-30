package dev.volna.messenger

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.PlayCircleOutline
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import java.util.UUID

internal data class NativeSelectedAttachment(val uri: Uri, val name: String, val mime: String, val optimizePhoto: Boolean = false, val size: Long = 0) {
    // The MIME type is also the display mode stored by the server and in the
    // outbox. Only an explicit file choice should suppress inline images.
    fun imageAsFile(): NativeSelectedAttachment =
        if (mime.startsWith("image/", ignoreCase = true)) copy(mime = "application/octet-stream", optimizePhoto = false)
        else this
}

internal fun nativeChatSelection(file: NativeSelectedAttachment, kind: String): NativeSelectedAttachment = when (kind) {
    "file" -> file.imageAsFile()
    "sticker" -> file.copy(name = "Стикер-${file.name}", mime = "image/webp", optimizePhoto = false)
    else -> file
}

internal fun nativeCanSendAlbum(files: List<NativeSelectedAttachment>): Boolean =
    files.size in 2..10 && files.all { it.mime.startsWith("image/") || it.mime.startsWith("video/") }

internal fun nativeCanSpoil(files: List<NativeSelectedAttachment>): Boolean =
    files.size in 1..10 && files.all {
        (it.mime.startsWith("image/") || it.mime.startsWith("video/")) &&
            !(it.mime == "image/webp" && it.name.startsWith("Стикер-"))
    }

internal class NativeAttachmentBatch(val chatId: Long, files: List<NativeSelectedAttachment>, val initialCaption: String, val replyId: Long?, val onSent: () -> Unit,
    val clientId: String = UUID.randomUUID().toString().replace("-", ""), val voiceFile: java.io.File? = null, val account: Long = 0, val ownedDirectory: java.io.File? = null) {
    var files = files
        private set
    var silent: Boolean = false
    var quote: NativeReplyQuote? = null

    // Resolve picker indices before assigning upload IDs. Once pending, both
    // order and contents must stay identical across retries and restarts.
    fun select(indices: List<Int>) {
        check(caption == null && uploads.isEmpty() && voiceFile == null)
        require(indices.size in 1..10 && indices.distinct().size == indices.size && indices.all { it in files.indices })
        files = indices.map(files::get)
    }
    var mediaSpoiler: Boolean = false
        set(value) {
            require(!value || nativeCanSpoil(files))
            field = value
        }
    fun sendOriginals() {
        if (caption != null || uploads.isNotEmpty()) return
        mediaSpoiler = false
        files = files.map { it.imageAsFile() }
    }
    val uploads = mutableMapOf<Int, String>()
    var caption: String? = null
}

private val supportedPhotoTypes = setOf("image/jpeg", "image/jpg", "image/png", "image/webp", "image/heic", "image/heif", "image/avif", "image/apng")

internal fun selectedAttachments(resolver: ContentResolver, uris: List<Uri>, photos: Boolean = false): List<NativeSelectedAttachment> {
    val selected = uris.distinct()
    require(selected.size in 1..10) { "Выберите не больше 10 вложений" }
    return selected.map { uri ->
        var name = "Вложение"
        val mime = resolver.getType(uri) ?: "application/octet-stream"
        val optimize = photos && mime in supportedPhotoTypes
        val limit = if (optimize) nativePhotoInputLimit else nativeAttachmentLimit
        var byteSize = 0L
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (column >= 0) name = cursor.getString(column).orEmpty().ifBlank { "Вложение" }
                val size = cursor.getColumnIndex(OpenableColumns.SIZE)
                if(size >= 0 && !cursor.isNull(size))byteSize=cursor.getLong(size).coerceAtLeast(0)
                require(byteSize <= limit) { "$name: максимальный размер — ${limit / (1024 * 1024)} МБ" }
            }
        }
        NativeSelectedAttachment(uri, name, mime, optimize, byteSize)
    }
}

@Composable
internal fun NativeAttachmentComposer(batch: NativeAttachmentBatch, busy: Boolean, status: String, error: String, onDismiss: () -> Unit, onSend: (String) -> Unit) {
    var caption by rememberSaveable(batch.clientId) { mutableStateOf(batch.caption ?: batch.initialCaption) }
    var asFile by rememberSaveable(batch.clientId) { mutableStateOf(false) }
    var hide by rememberSaveable(batch.clientId) { mutableStateOf(batch.mediaSpoiler) }
    var silent by rememberSaveable(batch.clientId) { mutableStateOf(batch.silent) }
    var order by rememberSaveable(batch.clientId) { mutableStateOf(batch.files.indices.toList().toIntArray()) }
    val editable = !busy && batch.caption == null && batch.voiceFile == null && batch.uploads.isEmpty()
    val previews = if (batch.caption == null) order.map(batch.files::get) else batch.files
    val canChoose = batch.caption == null && previews.any { it.optimizePhoto }
    val originals = canChoose && asFile
    val canSpoil = !originals && nativeCanSpoil(previews)
    val covered = canSpoil && hide
    AlertDialog(onDismissRequest = { if (!busy) onDismiss() }, title = { NativeText(if (batch.voiceFile != null) "Голосовое не отправлено" else if (previews.size == 1) "Отправить вложение" else "Отправить ${previews.size} вложений") }, text = {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            if (batch.voiceFile != null) NativeText("Запись сохранена на устройстве. Повторите отправку, когда появится сеть.", color = Muted, fontSize = 13.sp)
            NativeAlbumGrid(
                names = previews.map { it.name },
                enabled = editable,
                onMove = { from, to -> order = nativeMoveAlbumItem(order.toList(), from, to).toIntArray() },
                onRemove = { at -> order = order.filterIndexed { index, _ -> index != at }.toIntArray() }
            ) { index ->
                val file = previews[index]
                when {
                    covered -> Icon(Icons.Outlined.VisibilityOff, "Медиа под спойлером", tint = Accent)
                    file.mime.startsWith("image/") && !originals ->
                        AsyncImage(file.uri, "Предпросмотр фото", contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
                    file.mime.startsWith("video/") -> Icon(Icons.Outlined.PlayCircleOutline, file.name, tint = Accent)
                    else -> Column(Modifier.padding(6.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(Icons.Outlined.Description, null, tint = Accent)
                        NativeText(file.name, color = TextMain, fontSize = 11.sp, maxLines = 2,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                    }
                }
            }
            if (canChoose) {
                Row(Modifier.fillMaxWidth().toggleable(value = asFile, enabled = !busy, onValueChange = { asFile = it })
                    .padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(asFile, onCheckedChange = null, enabled = !busy)
                    NativeText("Отправить фото файлом без сжатия", Modifier.padding(start = 8.dp), color = TextMain, fontSize = 14.sp)
                }
            }
            if (canSpoil) {
                Row(Modifier.fillMaxWidth().toggleable(value = hide, enabled = editable, onValueChange = { hide = it })
                    .padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(hide, onCheckedChange = null, enabled = editable)
                    NativeText("Скрыть под спойлером", Modifier.padding(start = 8.dp), color = TextMain, fontSize = 14.sp)
                }
                if (hide) NativeText("В старых версиях приложения медиа может быть видно сразу.", color = Muted, fontSize = 12.sp)
            }
            if (batch.voiceFile == null) {
                Row(Modifier.fillMaxWidth().toggleable(value = silent, enabled = editable, onValueChange = { silent = it })
                    .padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(silent, onCheckedChange = null, enabled = editable)
                    NativeText("Отправить без звука", Modifier.padding(start = 8.dp), color = TextMain, fontSize = 14.sp)
                }
            }
            if (batch.voiceFile == null) NativeText("До $nativeAttachmentLimitMiB МБ на файл", color = Muted, fontSize = 12.sp)
            if (batch.voiceFile == null) NativeOutlinedTextField(caption, { caption = it.take(4000) }, label = { NativeText("Подпись (необязательно)") }, maxLines = 4,
                enabled = !busy && batch.caption == null, modifier = Modifier.fillMaxWidth().padding(top = 12.dp))
            if (busy) NativeText(status.ifBlank { "Отправляем…" }, color = Muted, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
            if (error.isNotBlank()) NativeText(error, color = MaterialTheme.colorScheme.error, fontSize = 12.sp, modifier = Modifier.padding(top = 8.dp))
        }
    }, confirmButton = { TextButton(enabled = !busy, onClick = { 
        if (editable) {
            batch.select(order.toList())
            order = IntArray(batch.files.size) { it }
            if (originals) batch.sendOriginals()
            batch.mediaSpoiler = covered
            batch.silent = silent
        }
        onSend(caption.trim())
     }) { if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else NativeText(if (error.isBlank()) "Отправить" else "Повторить") } },
        dismissButton = { TextButton(onClick = onDismiss, enabled = !busy) { NativeText("Отмена") } })
}

internal fun nativeMessageGroups(messages: List<VolnaMessage>): List<List<VolnaMessage>> {
    val groups = mutableListOf<MutableList<VolnaMessage>>()
    messages.forEach { message ->
        val previous = groups.lastOrNull()?.lastOrNull()
        if (!message.deleted && message.albumId != null && previous != null && previous.albumId == message.albumId && !previous.deleted && previous.senderId == message.senderId) groups.last().add(message)
        else groups.add(mutableListOf(message))
    }
    return groups
}
