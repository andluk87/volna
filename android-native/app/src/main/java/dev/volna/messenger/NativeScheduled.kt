package dev.volna.messenger

import android.content.Context
import android.net.Uri
import java.io.File
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.UUID
import kotlinx.coroutines.*
import org.json.JSONArray
import org.json.JSONObject

internal val scheduleRepeats = linkedMapOf(
    "never" to "Не повторять", "daily" to "Каждый день",
    "weekly" to "Каждую неделю", "fortnightly" to "Каждые две недели",
    "monthly" to "Каждый месяц", "quarterly" to "Каждые три месяца",
    "semiannual" to "Каждые полгода", "yearly" to "Каждый год"
)

internal data class NativeSchedule(
    val due: Long,
    val online: Boolean = false,
    val repeat: String = "never",
    val zone: String = ZoneId.systemDefault().id,
    val silent: Boolean = false
) {
    fun dateTime() = Instant.ofEpochMilli(due).atZone(ZoneId.of(zone))

    fun label(): String = if (online) "Когда собеседник будет в сети" else buildString {
        append(dateTime().format(DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm", Locale("ru"))))
        if (zone != ZoneId.systemDefault().id) append(" · " + zone)
        if (repeat != "never") append(" · " + scheduleRepeats[repeat])
    }

    fun parameters(now: Long): JSONObject {
        require(repeat in scheduleRepeats) { "Неизвестный режим повторения" }
        require(online || due in (now + 1000)..(now + 366 * 86_400_000L)) {
            "Выберите время в течение ближайшего года"
        }
        return JSONObject().apply {
            put("silent", silent)
            put("when_online", online)
            put("repeat", if (online) "never" else repeat)
            if (!online) {
                put("schedule_at", due)
                if (repeat != "never") put("time_zone", zone)
            }
        }
    }
}

internal data class NativeScheduledItem(
    val id: Long, val key: String, val occurrence: Int,
    val text: String, val files: List<String>, val spoiler: Boolean, val effect: String,
    val reply: Long?, val plan: NativeSchedule, val failure: String?
)

internal fun nativeScheduledItems(rows: JSONArray, chat: Long): List<NativeScheduledItem> = buildList {
    for (i in 0 until rows.length()) {
        val row = rows.getJSONObject(i)
        if (row.optLong("chat_id") != chat || row.optString("status") !in setOf("pending", "failed")) continue
        val data = row.getJSONObject("payload")
        val media = row.optJSONArray("attachments") ?: JSONArray()
        val rule = row.optJSONObject("repeat_rule")
        val zone = rule?.optString("time_zone")?.let { runCatching { ZoneId.of(it).id }.getOrNull() }
        val failed = if (row.optString("status") == "failed")
            row.optString("error").takeUnless { row.isNull("error") || it.isBlank() } ?: "Не отправлено" else null
        add(NativeScheduledItem(
            row.getLong("id"), data.getString("client_id"), row.optInt("occurrence"), data.optString("text"),
            List(media.length()) { media.getJSONObject(it).optString("name", "Вложение") },
            data.optBoolean("media_spoiler"), data.optString("effect").takeUnless { data.isNull("effect") }.orEmpty(),
            data.optLong("reply_to").takeIf { it > 0 },
            NativeSchedule(row.getLong("due"), row.optInt("when_online") == 1 || row.optBoolean("when_online"),
                rule?.optString("kind") ?: "never", zone ?: ZoneId.systemDefault().id, data.optBoolean("silent")),
            failed
        ))
    }
}

internal fun nativeScheduleBody(
    plan: NativeSchedule, text: String, clientId: String?, replyId: Long?,
    entities: List<NativeEmojiEntity>, attachments: List<String>, spoiler: Boolean, effect: String,
    now: Long = System.currentTimeMillis()
): JSONObject = plan.parameters(now).apply {
    require(text.length <= 4000 && (text.isNotBlank() || attachments.isNotEmpty() || clientId == null)) {
        "Введите сообщение или выберите вложение"
    }
    put("text", text)
    // PATCH keeps existing attachments, reply, effect, spoiler and entities on the server.
    if (clientId != null) {
        require(attachments.size <= 10 && attachments.distinct().size == attachments.size)
        put("client_id", clientId)
        if (replyId != null) put("reply_to", replyId)
        if (entities.isNotEmpty()) put("emoji_entities", JSONArray(entities.map { it.json() }))
        if (effect.isNotBlank()) put("effect", effect)
        if (attachments.size == 1) put("attachment_id", attachments.single())
        if (attachments.size > 1) put("attachment_ids", JSONArray(attachments))
        if (spoiler && attachments.isNotEmpty()) put("media_spoiler", true)
    }
}

// Never place scheduled files in the direct-send outbox. A restart must not
// cause an attachment to be delivered earlier than requested.
internal class NativeScheduleUploads(val files: List<NativeSelectedAttachment>) {
    private val receipts = mutableListOf<String>()

    suspend fun upload(context: Context, api: NativeApi, token: String,
                       progress: (Int, Long, Long) -> Unit): List<String> {
        for (index in receipts.size until files.size) {
            val file = files[index]
            progress(index, 0, file.size)
            val directory = File(context.cacheDir, "schedule/" + UUID.randomUUID())
            try {
                val payload = withContext(Dispatchers.IO) {
                    check(directory.mkdirs()) { "Не удалось создать временную папку" }
                    val copy = File(directory, "input")
                    context.contentResolver.openInputStream(file.uri)?.use { source ->
                        copy.outputStream().use { output ->
                            val buffer = ByteArray(64 * 1024)
                            var bytes = 0L
                            while (true) {
                                ensureActive()
                                val count = source.read(buffer)
                                if (count < 0) break
                                bytes += count
                                checkNativeUploadSize(bytes)
                                output.write(buffer, 0, count)
                            }
                            checkNativeUploadSize(bytes)
                            require(file.size == 0L || bytes == file.size) { "Файл изменился. Выберите его заново" }
                        }
                    } ?: error("Не удалось открыть файл")
                    nativeUploadPayload(file.copy(uri = Uri.fromFile(copy), size = copy.length()))
                }
                receipts.add(api.uploadTracked(token, payload) { sent, total -> progress(index, sent, total) })
            } finally {
                withContext(NonCancellable + Dispatchers.IO) { directory.deleteRecursively() }
            }
        }
        return receipts.toList()
    }

    fun submitted() { receipts.clear() }

    suspend fun discard(api: NativeApi, token: String) {
        val ids = receipts.toList()
        receipts.clear()
        withContext(NonCancellable + Dispatchers.IO) {
            for (id in ids) runCatching { api.discardAttachment(token, id) }
        }
    }
}
