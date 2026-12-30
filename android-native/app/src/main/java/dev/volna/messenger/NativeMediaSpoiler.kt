package dev.volna.messenger

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.background
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PointMode
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.flow.collect
import kotlin.random.Random

// Revealing a tile is local to this visit. Never write it into a message, cache or receipt.
internal class NativeSpoilers {
    private data class Item(val chat: Long, val id: Long, val attachment: String?)
    private fun item(m: VolnaMessage) = Item(m.chatId, m.id, m.attachmentId)
    private val revealed = mutableStateMapOf<Item, Boolean>()
    // Independent gallery/profile pages can be older than a message-update event.
    private val live = mutableStateMapOf<Item, Boolean>()

    fun hidden(m: VolnaMessage): Boolean {
        if (!isTimelineMedia(m)) return false
        val key = item(m)
        return (live[key] ?: m.mediaSpoiler) && revealed[key] != true
    }

    fun wasRevealed(m: VolnaMessage) = revealed[item(m)] == true

    fun reveal(m: VolnaMessage) {
        if (hidden(m)) revealed[item(m)] = true
    }

    fun update(m: VolnaMessage) {
        if (m.deleted) {
            revealed.keys.removeAll { it.id == m.id && it.chat == m.chatId }
            live.keys.removeAll { it.id == m.id && it.chat == m.chatId }
        } else if (isTimelineMedia(m)) {
            val key = item(m)
            live[key] = m.mediaSpoiler
            if (!m.mediaSpoiler) revealed.remove(key)
        }
    }

    fun reset() {
        live.clear()
        revealed.clear()
    }
}

private val LocalMediaSpoilers = staticCompositionLocalOf<NativeSpoilers?> { null }

@Composable
internal fun NativeSpoilerScope(token: String, chatId: Long?, content: @Composable () -> Unit) {
    val spoilers = remember(token, chatId) { NativeSpoilers() }
    if (token.isNotBlank()) {
        val account = remember(token) { NativeCredentials.accountId(token) }
        LaunchedEffect(spoilers) {
            MessagingService.events.collect { event ->
                if (event.account == account && event.type == "message-update" &&
                    (chatId == null || event.message.chatId == chatId)) spoilers.update(event.message)
            }
        }
        LaunchedEffect(spoilers) {
            MessagingService.signals.collect { event ->
                if (event.account == account && (event.type == "connected" ||
                    event.chatId == chatId && event.type in listOf("removed", "history-cleared"))) spoilers.reset()
            }
        }
    }
    CompositionLocalProvider(LocalMediaSpoilers provides spoilers, content = content)
}

@Composable
internal fun rememberNativeSpoilers(token: String): NativeSpoilers =
    LocalMediaSpoilers.current ?: remember(token) { NativeSpoilers() }

// An opaque surface, not a filter over the thumbnail. No decoder or media request runs below it.
@Composable
internal fun NativeSpoilerCover(message: VolnaMessage, modifier: Modifier = Modifier) {
    BoxWithConstraints(
        modifier.fillMaxSize()
            .semantics { contentDescription = "Показать скрытое вложение" }
            .drawWithCache {
                val gradient = Brush.linearGradient(listOf(Color(0xFF3F5569), Color(0xFF766998), Color(0xFF416B7B)))
                val random = Random(message.id)
                val spacing = 5.dp.toPx()
                val count = (size.width * size.height / (spacing * spacing)).toInt().coerceIn(0, 2800)
                val points = List(count) { Offset(random.nextFloat() * size.width, random.nextFloat() * size.height) }
                val stroke = 1.35.dp.toPx()
                onDrawBehind {
                    drawRect(gradient)
                    drawPoints(points, PointMode.Points, Color.White.copy(alpha = .37f), strokeWidth = stroke, cap = StrokeCap.Round)
                }
            },
        contentAlignment = Alignment.Center
    ) {
        val wide = maxWidth >= 132.dp
        Row(Modifier.testTag("media-spoiler-${message.id}").background(Color.Black.copy(alpha = .48f), CircleShape)
            .padding(horizontal = if (wide) 12.dp else 8.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Icon(Icons.Outlined.VisibilityOff, null, Modifier.size(19.dp), tint = Color.White)
            if (wide) Text("Спойлер", Modifier.padding(start = 6.dp), color = Color.White, fontSize = 14.sp, maxLines = 1)
        }
    }
}
