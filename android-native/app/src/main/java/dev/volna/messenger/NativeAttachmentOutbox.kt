package dev.volna.messenger

import android.content.Context
import android.net.Uri
import android.util.AtomicFile
import kotlinx.coroutines.ensureActive
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import kotlin.coroutines.coroutineContext

/** File picker grants and cache files may disappear between launches. Keep private copies until ACK. */
internal object NativeAttachmentOutbox {
    private fun root(context: Context, account: Long) = File(context.noBackupFilesDir, "outbox/$account")

    private fun directory(context: Context, batch: NativeAttachmentBatch): File {
        require(batch.account > 0 && batch.chatId > 0 && batch.clientId.matches(Regex("[a-zA-Z0-9-]{16,60}")))
        return File(root(context, batch.account), batch.clientId)
    }

    suspend fun prepare(context: Context, batch: NativeAttachmentBatch): List<NativeSelectedAttachment> {
        if (batch.voiceFile != null) {
            NativeVoiceOutbox.save(batch)
            return batch.files
        }
        require(batch.files.size in 1..10)
        val folder = directory(context, batch)
        if (!folder.isDirectory) check(folder.mkdirs()) { "Не удалось создать папку вложений" }
        val manifest = File(folder, "batch.json")
        if (manifest.isFile) return read(folder, batch.account).also {
            check(it.chatId == batch.chatId)
            batch.mediaSpoiler = it.mediaSpoiler
            batch.silent = it.silent
            batch.quote = it.quote
            batch.uploads.putAll(it.uploads)
        }.files
        try {
            val files = batch.files.mapIndexed { index, file ->
                val output = File(folder, index.toString())
                val limit = if (file.optimizePhoto) nativePhotoInputLimit else nativeAttachmentLimit
                context.contentResolver.openInputStream(file.uri)?.use { source ->
                    output.outputStream().use { dest ->
                        val buffer = ByteArray(64 * 1024)
                        var count = 0L
                        while (true) {
                            coroutineContext.ensureActive()
                            val n = source.read(buffer)
                            if (n < 0) break
                            count += n
                            require(count <= limit) { "Максимальный размер файла — ${limit / (1024 * 1024)} МБ" }
                            dest.write(buffer, 0, n)
                        }
                        require(count > 0) { "Файл пуст" }
                        dest.fd.sync()
                    }
                } ?: error("Не удалось прочитать вложение")
                file.copy(uri = Uri.fromFile(output), size = output.length())
            }
            save(context, batch)
            return files
        } catch (problem: Exception) {
            folder.deleteRecursively()
            throw problem
        }
    }

    fun save(context: Context, batch: NativeAttachmentBatch) {
        if (batch.voiceFile != null) return NativeVoiceOutbox.save(batch)
        val folder = directory(context, batch)
        val row = JSONObject().put("account", batch.account).put("chat", batch.chatId)
            .put("caption", batch.caption.orEmpty()).put("spoiler", batch.mediaSpoiler).put("silent", batch.silent).put("quote", batch.quote?.json()).put("reply", batch.replyId)
            .put("files", JSONArray(batch.files.mapIndexed { index, file ->
                JSONObject().put("name", file.name).put("mime", file.mime)
                    .put("optimize", file.optimizePhoto).put("upload", batch.uploads[index])
            }))
        val manifest = AtomicFile(File(folder, "batch.json"))
        val stream = manifest.startWrite()
        try {
            stream.write(row.toString().toByteArray())
            manifest.finishWrite(stream)
        } catch (problem: Exception) {
            manifest.failWrite(stream)
            throw problem
        }
    }

    private fun read(folder: File, account: Long): NativeAttachmentBatch {
        val row = JSONObject(String(AtomicFile(File(folder, "batch.json")).readFully(), Charsets.UTF_8))
        require(row.getLong("account") == account && row.getLong("chat") > 0)
        val rows = row.getJSONArray("files")
        require(rows.length() in 1..10)
        val files = (0 until rows.length()).map { index ->
            val file = File(folder, index.toString())
            require(file.isFile && file.length() > 0)
            val item = rows.getJSONObject(index)
            NativeSelectedAttachment(Uri.fromFile(file), item.getString("name"), item.getString("mime"),
                item.optBoolean("optimize"), file.length())
        }
        val caption = row.getString("caption")
        return NativeAttachmentBatch(row.getLong("chat"), files, caption, row.optLong("reply").takeIf { it > 0 },
            {}, clientId = folder.name, account = account).also { batch ->
            batch.caption = caption
            batch.mediaSpoiler = row.optBoolean("spoiler")
            batch.silent = row.optBoolean("silent")
            batch.quote = NativeReplyQuote.parse(row.optJSONObject("quote"))
            files.indices.forEach { index ->
                val file = rows.getJSONObject(index)
                if (!file.isNull("upload")) batch.uploads[index] = file.getString("upload")
            }
        }
    }

    fun list(context: Context, account: Long): List<NativeAttachmentBatch> {
        if (account <= 0) return emptyList()
        return root(context, account).listFiles().orEmpty().filter { it.isDirectory }
            .sortedBy { it.lastModified() }.mapNotNull { folder ->
                runCatching { read(folder, account) }.getOrNull()
            } + NativeVoiceOutbox.list(context, account)
    }

    fun remove(context: Context, batch: NativeAttachmentBatch) {
        if (batch.voiceFile != null) NativeVoiceOutbox.remove(batch)
        else directory(context, batch).deleteRecursively()
        batch.ownedDirectory?.deleteRecursively()
    }

    fun clear(context: Context, account: Long) {
        require(account > 0)
        root(context, account).deleteRecursively()
        NativeVoiceOutbox.clear(context, account)
    }
}

/** Only an explicit expiry permits replacing an upload ID. Lost replies must replay the original request. */
internal suspend fun <T> nativeRetryExpiredUpload(refresh: suspend () -> Unit, send: suspend () -> T): T {
    return try {
        send()
    } catch (problem: NativeApiException) {
        if (problem.errorCode != "UPLOAD_EXPIRED") throw problem
        refresh()
        send()
    }
}
