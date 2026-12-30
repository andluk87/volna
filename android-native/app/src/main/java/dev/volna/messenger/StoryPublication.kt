package dev.volna.messenger

import android.net.Uri
import java.io.File
import java.io.InputStream
import java.util.UUID
import kotlin.coroutines.coroutineContext
import kotlinx.coroutines.ensureActive
import org.json.JSONArray
import org.json.JSONObject

internal const val storyUploadBytes = 20L * 1024 * 1024

internal fun storyRecipients(chats: List<VolnaChat>, account: Long) = chats.filter {
    it.kind == "direct" && it.parentId == 0L && !it.saved && !it.isBot && it.peerId > 0 && it.peerId != account
}.distinctBy { it.peerId }

internal fun storyPublicationBody(
    clientId: String,
    text: String,
    recipients: Set<Long>,
    fileId: String?
): JSONObject {
    val caption = text.trim()
    require(caption.length <= 1000 && (caption.isNotEmpty() || fileId != null)) { "Добавьте текст, фото или видео" }
    require(recipients.size in 1..100 && recipients.all { it > 0 }) { "Выберите от 1 до 100 собеседников" }
    return JSONObject().apply {
        put("client_id", clientId)
        put("text", caption)
        put("recipients", JSONArray(recipients.sorted()))
        if (fileId != null) put("attachment_id", fileId)
    }
}

/** Stories never enter the chat outbox. Only a selected, private local copy is
 * uploaded so a picker grant or a provider file cannot change during a retry. */
internal class StorySelection(val payload: NativeUploadPayload, private val directory: File) {
    var receipt: String? = null
    fun remove() { directory.deleteRecursively() }
}

internal suspend fun prepareStorySelection(
    cache: File, picked: NativeSelectedAttachment, open: () -> InputStream?
): StorySelection {
    val video = picked.mime == "video/mp4" || picked.mime == "video/webm"
    require(picked.optimizePhoto || video) { "Выберите обычное фото, MP4 или WebM" }
    val limit = if (video) storyUploadBytes else nativePhotoInputLimit
    val sizeError = if (video) "Видео для истории должно быть не больше 20 МБ" else "Исходное фото должно быть не больше 100 МБ"
    require(picked.size <= limit) { sizeError }
    val dir = File(cache, "story-selection/" + UUID.randomUUID())
    check(dir.mkdirs()) { "Не удалось создать временную папку" }
    try {
        val source = File(dir, when (picked.mime) {
            "video/mp4" -> "video.mp4"
            "video/webm" -> "video.webm"
            else -> "source"
        })
        open()?.use { input ->
            source.outputStream().use { output ->
                val buffer = ByteArray(64 * 1024)
                var total = 0L
                while (true) {
                    coroutineContext.ensureActive()
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    require(total <= limit) { sizeError }
                    output.write(buffer, 0, count)
                }
                require(total > 0L) { "Файл пуст" }
            }
        } ?: error("Не удалось открыть выбранный файл")
        if (video) {
            val header = ByteArray(12)
            source.inputStream().use { java.io.DataInputStream(it).readFully(header) }
            val valid = if (picked.mime == "video/mp4") {
                String(header, 4, 4, Charsets.US_ASCII) == "ftyp"
            } else {
                header.take(4).map { it.toInt() and 255 } == listOf(0x1a, 0x45, 0xdf, 0xa3)
            }
            require(valid) { "Проверьте формат видео. Поддерживаются MP4 и WebM" }
        } else {
            require(nativeAnimationMime(source) == null) { "Для истории выберите обычное фото или видео" }
        }
        val payload = nativeUploadPayload(picked.copy(uri = Uri.fromFile(source), name = "История", size = source.length()))
        require(payload.length in 1..storyUploadBytes) { "После обработки файл превышает 20 МБ" }
        val extension = when (payload.mime) {
            "image/jpeg" -> "jpg"
            "image/webp" -> "webp"
            "image/png" -> "png"
            "video/mp4" -> "mp4"
            "video/webm" -> "webm"
            else -> error("Этот формат не поддерживается")
        }
        if (payload.file != source) source.delete()
        return StorySelection(payload.copy(name = "История.$extension"), dir)
    } catch (problem: Throwable) {
        dir.deleteRecursively()
        throw problem
    }
}

/** A lost commit response must replay exactly the same ID and uploaded bytes. */
internal suspend fun publishNativeStory(
    media: StorySelection?,
    clientId: String,
    caption: String,
    recipients: Set<Long>,
    checkSession: () -> Unit,
    upload: suspend (NativeUploadPayload) -> String,
    commit: suspend (JSONObject) -> Long
): Long {
    coroutineContext.ensureActive()
    checkSession()
    if (media != null && media.receipt == null) {
        media.receipt = upload(media.payload).also {
            check(it.matches(Regex("[a-f0-9]{48}"))) { "Сервер не подтвердил загрузку вложения" }
        }
    }
    coroutineContext.ensureActive()
    checkSession()
    val result = commit(storyPublicationBody(clientId, caption, recipients, media?.receipt))
    check(result > 0) { "Сервер не подтвердил публикацию" }
    media?.receipt = null
    return result
}
