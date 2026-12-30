package dev.volna.messenger

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject
import java.net.URLEncoder
import java.time.Instant

internal val nativeSendEffects = listOf("👍", "👎", "❤️", "🔥", "🎉", "💩", "🥰")

data class NativeReplyQuote(val text: String, val offset: Int) {
    fun json(): JSONObject = JSONObject().put("text", text).put("offset", offset)
    companion object {
        fun parse(row: JSONObject?): NativeReplyQuote? {
            if (row == null || row.isNull("text")) return null
            return NativeReplyQuote(row.optString("text"), row.optInt("offset", -1))
                .takeIf { it.offset >= 0 && it.text.isNotBlank() && it.text.length <= 1024 }
        }
    }
}

internal data class NativeSendMode(val silent: Boolean = false, val effect: String? = null, val quote: NativeReplyQuote? = null)

internal fun nativeReplySelection(source: String, from: Int, to: Int): NativeReplyQuote? {
    val left = minOf(from, to)
    val right = maxOf(from, to)
    if (left < 0 || right > source.length || right - left !in 1..1024) return null
    val edges = android.icu.text.BreakIterator.getCharacterInstance(java.util.Locale.ROOT)
    edges.setText(source)
    if (!edges.isBoundary(left) || !edges.isBoundary(right)) return null
    return source.substring(left, right).takeIf { it.isNotBlank() }?.let { NativeReplyQuote(it, left) }
}

internal fun nativeSearchParams(input: String, before: Long?, saved: Boolean): String {
    val query = input.trim()
    val prefix = if (saved) Regex("^тег:(\\S+)(?:\\s+|$)", RegexOption.IGNORE_CASE).find(query) else null
    val tag = prefix?.groupValues?.get(1)?.takeIf { text ->
        text.codePoints().anyMatch { cp -> android.icu.lang.UCharacter.hasBinaryProperty(cp, android.icu.lang.UProperty.EMOJI) &&
            (cp > 127 || text.contains('\u20e3')) }
    }
    fun encode(value: String) = URLEncoder.encode(value, "UTF-8")
    val term = if (tag != null && prefix != null) query.drop(prefix.value.length) else query
    return "q=" + encode(term) + (tag?.let { "&tag=" + encode(it) } ?: "") + (before?.let { "&before=$it" } ?: "")
}

@Composable
internal fun NativeSendOptions(onDismiss: () -> Unit, onSchedule: (String?) -> Unit, onSend: (NativeSendMode) -> Unit) {
    var effect by remember { mutableStateOf<String?>(null) }
    DropdownMenu(expanded = true, onDismissRequest = onDismiss, modifier = Modifier.widthIn(max = 304.dp)) {
        NativeText("Эффект сообщения", Modifier.padding(horizontal = 16.dp, vertical = 6.dp), color = Muted, fontSize = 13.sp)
        Row(Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 6.dp)) {
            nativeSendEffects.forEach { emoji ->
                Text(emoji, Modifier.clip(CircleShape)
                    .background(if (effect == emoji) Accent.copy(alpha = .24f) else androidx.compose.ui.graphics.Color.Transparent)
                    .clickable { effect = emoji.takeUnless { effect == emoji } }
                    .semantics { contentDescription = "Эффект $emoji" }
                    .padding(8.dp), fontSize = 20.sp)
            }
        }
        if (effect != null) DropdownMenuItem(text = { NativeText("Отправить с эффектом") },
            leadingIcon = { Icon(Icons.Outlined.Send, null) }, onClick = { onSend(NativeSendMode(effect = effect)) })
        DropdownMenuItem(text = { NativeText("Отправить без звука") },
            leadingIcon = { Icon(Icons.Outlined.NotificationsOff, null) }, onClick = { onSend(NativeSendMode(true, effect)) })
        DropdownMenuItem(text = { NativeText("Отправить позже") },
            leadingIcon = { Icon(Icons.Outlined.Schedule, null) }, onClick = { onSchedule(effect) })
    }
}

@Composable
internal fun NativeMessageEffect(message: VolnaMessage) {
    val effect = message.effect ?: return
    val motion = LocalMotionEnabled.current && !LocalNativeAppearance.current.powerSaving
    val size = remember(message.id) { Animatable(1f) }
    var replay by remember(message.id) { mutableIntStateOf(0) }
    LaunchedEffect(message.id, replay, motion) {
        val recent = runCatching { System.currentTimeMillis() - Instant.parse(message.createdAt).toEpochMilli() in 0L..15000L }.getOrDefault(false)
        if (motion && (recent || replay > 0)) {
            size.snapTo(.65f)
            size.animateTo(1.45f, tween(240))
            size.animateTo(1f, tween(280))
        } else size.snapTo(1f)
    }
    Text(effect, Modifier.clip(CircleShape).clickable(enabled = motion) { replay++ }
        .padding(6.dp).graphicsLayer { scaleX = size.value; scaleY = size.value }, fontSize = 21.sp)
}

@Composable
internal fun NativeQuoteDialog(source: VolnaMessage, onDismiss: () -> Unit, onQuote: (NativeReplyQuote) -> Unit) {
    var field by remember(source.id, source.text) { mutableStateOf(TextFieldValue(source.text)) }
    val part = remember(field) { nativeReplySelection(source.text, field.selection.start, field.selection.end) }
    AlertDialog(onDismissRequest = onDismiss, title = { NativeText("Цитировать фрагмент") },
        text = {
            Column {
                NativeText("Зажмите текст и выделите до 1024 символов.", color = Muted, fontSize = 14.sp)
                OutlinedTextField(field, { field = it.copy(text = source.text) }, readOnly = true,
                    modifier = Modifier.fillMaxWidth().padding(top = 12.dp), maxLines = 10)
                if (!field.selection.collapsed && part == null) NativeText("Проверьте длину и границы выделения", color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = { TextButton(enabled = part != null, onClick = { part?.let(onQuote) }) { NativeText("Цитировать") } },
        dismissButton = { TextButton(onClick = onDismiss) { NativeText("Отмена") } })
}
