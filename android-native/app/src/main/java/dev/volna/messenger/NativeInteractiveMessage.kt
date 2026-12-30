package dev.volna.messenger

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.json.JSONObject
import kotlin.math.roundToInt

internal fun nativeVoteCount(count: Int): String {
    val word = when {
        count % 100 in 11..14 -> "голосов"
        count % 10 == 1 -> "голос"
        count % 10 in 2..4 -> "голоса"
        else -> "голосов"
    }
    return "$count $word"
}

@Composable
internal fun NativeInteractiveMessage(
    message: VolnaMessage, me: Long?, canReply: Boolean, selectionMode: Boolean,
    onSelectGroup: () -> Unit, onAction: (VolnaMessage, String, String) -> Unit,
    busy: Boolean = false
) {
    if (message.deleted) return
    val card = remember(message.interactiveJson, me) { nativeInteractiveCard(message.interactiveJson, me) }
    if (card == null) {
        NativeText(message.text.ifBlank { "Сообщение недоступно" }, color = TextMain)
        return
    }
    val enabled = !busy && (me ?: 0) > 0 && message.id > 0 && (card.poll || canReply)
    fun vote(index: Int?) {
        if (enabled && !selectionMode) onAction(message, "vote",
            JSONObject().put("option", index ?: JSONObject.NULL).toString())
    }
    Column(Modifier.widthIn(max = 350.dp).fillMaxWidth().padding(top = 5.dp)) {
        NativeText(card.title, color = TextMain, fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
        NativeText(if (card.poll) "Опрос · один ответ" else "Список задач",
            color = Muted, fontSize = 13.sp, modifier = Modifier.padding(vertical = 3.dp))
        for ((index, item) in card.entries.withIndex()) {
            val control = when {
                selectionMode -> Modifier.clickable(onClick = onSelectGroup)
                card.poll -> Modifier.selectable(item.done, enabled, Role.RadioButton) { vote(index) }
                else -> Modifier.toggleable(item.done, enabled, Role.Checkbox) { checked ->
                    if (enabled) onAction(message, "check", JSONObject().put("item", index).put("done", checked).toString())
                }
            }
            Row(
                Modifier.fillMaxWidth().heightIn(min = 45.dp).clip(RoundedCornerShape(8.dp))
                    .testTag("interactive-${message.id}-$index").then(control).padding(vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                if (card.poll) {
                    RadioButton(selected = item.done, onClick = null,
                        colors = RadioButtonDefaults.colors(selectedColor = Accent, unselectedColor = Muted))
                } else {
                    Checkbox(checked = item.done, onCheckedChange = null, enabled = canReply,
                        colors = CheckboxDefaults.colors(checkedColor = Accent, uncheckedColor = Muted,
                            checkmarkColor = AccentText))
                }
                Spacer(Modifier.width(10.dp))
                Column(Modifier.weight(1f)) {
                    Text(item.text, color = if (!card.poll && item.done) Muted else TextMain,
                        textDecoration = if (!card.poll && item.done) TextDecoration.LineThrough else null,
                        fontSize = 15.sp)
                    if (card.voted) {
                        val fraction = item.votes.toFloat() / card.total.coerceAtLeast(1)
                        Box(Modifier.padding(top = 4.dp).fillMaxWidth().height(4.dp)
                            .clip(CircleShape).background(Muted.copy(alpha = .15f))) {
                            Box(Modifier.fillMaxHeight().fillMaxWidth(fraction).clip(CircleShape)
                                .background(if (item.done) Accent else Muted))
                        }
                    }
                }
                if (card.voted) NativeText(
                    "${(100f * item.votes / card.total.coerceAtLeast(1)).roundToInt()}%",
                    modifier = Modifier.padding(start = 8.dp), color = TextMain, fontSize = 13.sp,
                    fontWeight = FontWeight.Medium
                )
            }
        }
        if (card.voted && !selectionMode) {
            TextButton(onClick = { vote(null) }, enabled = enabled,
                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 2.dp)) {
                NativeText("Отменить голос", color = Accent, fontSize = 14.sp)
            }
        }
        Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            val summary = if (card.poll) nativeVoteCount(card.total)
                else "Выполнено ${card.total} из ${card.entries.size}"
            NativeText(summary, Modifier.weight(1f), color = Muted, fontSize = 13.sp)
            if (busy) CircularProgressIndicator(Modifier.size(14.dp), strokeWidth = 2.dp, color = Accent)
        }
    }
}
