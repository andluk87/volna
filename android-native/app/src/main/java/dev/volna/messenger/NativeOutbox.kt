package dev.volna.messenger

import android.content.Context
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

/** An explicit retry reuses this exact payload and client ID, even after process death. */
internal data class NativePendingMessage(
    val account: Long,
    val chat: Long,
    val text: String,
    val reply: Long? = null,
    val entities: List<NativeEmojiEntity> = emptyList(),
    val expression: String? = null,
    val clientId: String = UUID.randomUUID().toString(),
    val created: Long = System.currentTimeMillis(),
    val source: Long? = null,
    val silent: Boolean = false, val effect: String? = null, val quote: NativeReplyQuote? = null
) {
    fun json(): JSONObject = JSONObject()
        .put("account", account).put("chat", chat).put("text", text).put("reply", reply)
        .put("entities", JSONArray(entities.map { it.json() })).put("expression", expression)
        .put("client", clientId).put("created", created).put("source", source)
        .put("silent", silent).put("effect", effect).put("quote", quote?.json())

    fun send(api: NativeApi, session: String): VolnaMessage {
        val result = if (source != null) api.forward(session, source, chat, clientId) else
            api.send(session, chat, text, reply, clientId = clientId, emojiEntities = entities, expressionId = expression,
                silent = silent, effect = effect, quote = quote)
        check(result.id > 0 && result.senderId == account && result.chatId == chat) { "Сервер не подтвердил отправку сообщения" }
        return result
    }

    fun confirmedBy(message: VolnaMessage) =
        message.senderId == account && message.chatId == chat && message.clientId == clientId && message.id > 0

    companion object {
        fun read(row: JSONObject): NativePendingMessage {
            val spans = row.getJSONArray("entities")
            return NativePendingMessage(
                row.getLong("account"), row.getLong("chat"), row.getString("text"),
                row.optLong("reply").takeIf { it > 0 },
                (0 until spans.length()).map { NativeEmojiEntity.parse(spans.getJSONObject(it)) },
                if (row.isNull("expression")) null else row.getString("expression"),
                row.getString("client"), row.getLong("created"), row.optLong("source").takeIf { it > 0 },
                row.optBoolean("silent"), row.optString("effect").takeIf { it in nativeSendEffects },
                NativeReplyQuote.parse(row.optJSONObject("quote"))
            )
        }
    }
}

internal class NativeOutbox(context: Context, private val account: Long) {
    private val prefs = context.getSharedPreferences("volna-drafts-$account", Context.MODE_PRIVATE)

    /** Commit before the HTTP request so the server can never receive an untracked message. */
    fun enqueue(item: NativePendingMessage, fromComposer: Boolean) {
        require(account > 0 && item.account == account && item.chat > 0)
        val key = "pending:${item.clientId}"
        val value = item.json().toString()
        val previous = prefs.getString(key, null)
        if (previous != null) {
            val stored = NativePendingMessage.read(JSONObject(previous))
            require(stored == item.copy(created = stored.created))
            return
        }
        val edit = prefs.edit().putString(key, value)
        if (fromComposer && prefs.getString(item.chat.toString(), null) == item.text) {
            edit.remove(item.chat.toString()).remove("entities:${item.chat}")
                .remove("selection-start:${item.chat}").remove("selection-end:${item.chat}")
        }
        check(edit.commit()) { "Не удалось сохранить сообщение. Проверьте свободное место." }
    }

    fun observe(onChange: () -> Unit): () -> Unit {
        val listener = android.content.SharedPreferences.OnSharedPreferenceChangeListener { _, key ->
            if (key == null || key.startsWith("pending:")) onChange()
        }
        prefs.registerOnSharedPreferenceChangeListener(listener)
        return { prefs.unregisterOnSharedPreferenceChangeListener(listener) }
    }

    fun list(): List<NativePendingMessage> = prefs.all.mapNotNull { (key, value) ->
        if (!key.startsWith("pending:") || value !is String) null
        else runCatching { NativePendingMessage.read(JSONObject(value)) }.getOrNull()?.takeIf {
            it.account == account && it.chat > 0 && key == "pending:${it.clientId}"
        }
    }.sortedBy { it.created }

    fun remove(item: NativePendingMessage) {
        require(item.account == account && account > 0)
        check(prefs.edit().remove("pending:${item.clientId}").commit()) { "Не удалось обновить очередь сообщений" }
    }
}

@Composable
internal fun NativePendingMessageBar(
    clientId: String, preview: String, index: Int, count: Int, busy: Boolean, onNext: () -> Unit,
    onRetry: () -> Unit, onRemove: () -> Unit
) {
    var confirm by remember(clientId) { mutableStateOf(false) }
    Surface(color = Panel) {
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
                NativeText(if (count == 1) "Не отправлено" else "Не отправлено · ${count}",
                    color = MaterialTheme.colorScheme.error, fontSize = 12.sp)
                NativeText(preview, color = TextMain, maxLines = 2,
                    fontSize = 13.sp, overflow = TextOverflow.Ellipsis)
            }
            if (count > 1) TextButton(onClick = onNext) { NativeText("Далее") }
            IconButton(enabled = !busy, onClick = { onRetry() }) {
                Icon(Icons.Outlined.Refresh, "Повторить отправку сообщения", tint = Accent)
            }
            IconButton(enabled = !busy, onClick = { confirm = true }) {
                Icon(Icons.Outlined.Close, "Удалить из очереди", tint = Muted)
            }
        }
    }
    if (confirm) AlertDialog(
        onDismissRequest = { confirm = false },
        title = { NativeText("Удалить неотправленное сообщение?") },
        text = { NativeText("Сообщение исчезнет из очереди на этом устройстве.") },
        confirmButton = { TextButton(onClick = { confirm = false; onRemove() }) { NativeText("Удалить") } },
        dismissButton = { TextButton(onClick = { confirm = false }) { NativeText("Отмена") } }
    )
}
