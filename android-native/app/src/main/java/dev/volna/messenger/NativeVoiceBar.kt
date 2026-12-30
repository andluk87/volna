package dev.volna.messenger

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.collect

internal fun nativeVoiceGain(value: Float) = if (value.isFinite()) value.coerceIn(0f, 1f) else 1f

internal fun nativeAdvanceVoice(
    playing: Boolean, autoplay: Boolean, visible: Boolean, activeChat: Long, chat: Long
) = playing && autoplay && visible && chat > 0 && activeChat == chat

internal data class NativeVoiceNeighbors(
    val previous: VolnaMessage? = null,
    val next: VolnaMessage? = null,
    val revoked: Boolean = false
)

// Only use messages already in this chat window. Never continue in an
// adjacent topic or through a stale file after a deletion.
internal fun nativeVoiceNeighbors(
    current: VolnaMessage, messages: List<VolnaMessage>
): NativeVoiceNeighbors {
    var previous: VolnaMessage? = null
    var next: VolnaMessage? = null
    var found = false
    for (row in messages) {
        if (row.chatId != current.chatId) continue
        val playable = !row.deleted && row.id > 0 && !row.attachmentId.isNullOrBlank() &&
            row.attachmentMime?.startsWith("audio/") == true && !nativeIsMusic(row)
        when {
            row.id == current.id -> {
                if (!playable || row.attachmentId != current.attachmentId)
                    return NativeVoiceNeighbors(revoked = true)
                found = true
            }
            !playable -> continue
            row.id < current.id && row.id > (previous?.id ?: 0L) -> previous = row
            row.id > current.id && row.id < (next?.id ?: Long.MAX_VALUE) -> next = row
        }
    }
    return if (found) NativeVoiceNeighbors(previous, next) else NativeVoiceNeighbors()
}

@Composable
internal fun NativeVoiceBar(
    playback: NativeVoicePlayback, token: String, chat: Long?, messages: List<VolnaMessage>,
    onJump: (Long) -> Unit
) {
    val current = playback.currentMessage ?: return
    if (chat == null || chat != current.chatId || playback.isMusic) return
    val neighbors = remember(current, messages) { nativeVoiceNeighbors(current, messages) }
    SideEffect { playback.bindVoice(token, current, neighbors) }
    if (neighbors.revoked) return
    val account = remember(token) { NativeCredentials.accountId(token) }
    LaunchedEffect(playback, account, chat) {
        launch {
            MessagingService.events.collect { event ->
                val row = event.message
                if (event.account == account && row.chatId == chat && row.deleted &&
                    !playback.isMusic && playback.messageId == row.id) playback.stop()
            }
        }
        MessagingService.signals.collect { signal ->
            if (signal.account == account && signal.chatId == chat &&
                signal.type in setOf("removed", "history-cleared") &&
                !playback.isMusic && playback.currentMessage?.chatId == chat) playback.stop()
        }
    }
    var options by remember(current.id) { mutableStateOf(false) }
    val timestamp = remember(current.createdAt) {
        runCatching {
            Instant.parse(current.createdAt).atZone(ZoneId.systemDefault())
                .format(DateTimeFormatter.ofPattern("d MMM HH:mm", Locale("ru")))
        }.getOrDefault("")
    }
    Column(Modifier.fillMaxWidth().background(Panel)) {
        Row(Modifier.fillMaxWidth().height(46.dp).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = { playback.stepVoice(-1) }, enabled = neighbors.previous != null,
                modifier = Modifier.size(32.dp)) {
                Icon(Icons.Outlined.SkipPrevious, "Предыдущее голосовое",
                    tint = if (neighbors.previous == null) Muted.copy(alpha = .4f) else Accent, modifier = Modifier.size(20.dp))
            }
            IconButton(onClick = playback::toggleCurrent, modifier = Modifier.size(36.dp)) {
                if (playback.loading) CircularProgressIndicator(Modifier.size(18.dp).semantics {
                    contentDescription = "Отменить загрузку"
                }, strokeWidth = 2.dp)
                else Icon(if (playback.playing) Icons.Outlined.Pause else Icons.Outlined.PlayArrow,
                    if (playback.playing) "Приостановить голосовое" else "Продолжить воспроизведение", tint = Accent)
            }
            IconButton(onClick = { playback.stepVoice(1) }, enabled = neighbors.next != null,
                modifier = Modifier.size(32.dp)) {
                Icon(Icons.Outlined.SkipNext, "Следующее голосовое",
                    tint = if (neighbors.next == null) Muted.copy(alpha = .4f) else Accent, modifier = Modifier.size(20.dp))
            }
            Column(Modifier.weight(1f).clickable(onClickLabel = "Перейти к сообщению") { onJump(current.id) }
                .padding(horizontal = 4.dp)) {
                NativeText(current.senderName.ifBlank { "Голосовое сообщение" }, color = TextMain,
                    fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val elapsed by remember(current.id) { derivedStateOf { playback.positionMs / 1000 } }
                NativeText(nativeVoiceTime(elapsed * 1000) + if (timestamp.isNotEmpty()) " · " + timestamp else "",
                    color = Muted, fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Box(Modifier.size(38.dp).clickable(onClickLabel = "Скорость голосовых", onClick = playback::changeSpeed),
                contentAlignment = Alignment.Center) {
                NativeText(if (playback.speed == 1.5f) "1.5×" else playback.speed.toInt().toString() + "×",
                    color = AccentText, fontSize = 13.sp)
            }
            Box {
                IconButton(onClick = { options = true }, modifier = Modifier.size(32.dp)) {
                    Icon(if (playback.voiceVolume == 0f) Icons.Outlined.VolumeOff else Icons.Outlined.VolumeUp,
                        "Громкость голосовых", tint = Muted, modifier = Modifier.size(20.dp))
                }
                DropdownMenu(expanded = options, onDismissRequest = { options = false }) {
                    Column(Modifier.width(245.dp).padding(horizontal = 16.dp, vertical = 6.dp)) {
                        NativeText("Громкость голосовых", color = TextMain, fontSize = 14.sp)
                        Slider(value = playback.voiceVolume, onValueChange = playback::changeVoiceVolume,
                            modifier = Modifier.semantics { contentDescription = "Уровень громкости" })
                        Row(Modifier.fillMaxWidth().toggleable(value = playback.voiceAutoplay,
                            onValueChange = playback::changeVoiceAutoplay).padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            Checkbox(playback.voiceAutoplay, null)
                            NativeText("Следующее автоматически", Modifier.padding(start = 8.dp), fontSize = 14.sp)
                        }
                    }
                }
            }
            IconButton(onClick = { playback.stop() }, modifier = Modifier.size(32.dp)) {
                Icon(Icons.Outlined.Close, "Закрыть плеер", tint = Muted, modifier = Modifier.size(19.dp))
            }
        }
        key(current.id) { VoiceBarProgress(playback) }
    }
}

@Composable
private fun VoiceBarProgress(playback: NativeVoicePlayback) {
    val duration = playback.durationMs
    val preview = remember { mutableFloatStateOf(-1f) }
    val frame = remember { mutableIntStateOf(0) }
    val animate = playback.playing && LocalMotionEnabled.current && duration > 0
    LaunchedEffect(animate) {
        if (animate) while (isActive) withFrameNanos { frame.intValue = playback.displayedPosition() }
    }
    val fill = Accent
    val track = Muted.copy(alpha = .24f)
    Spacer(Modifier.fillMaxWidth().height(17.dp)
        .semantics {
            contentDescription = "Позиция в голосовом сообщении"
            progressBarRangeInfo = if (duration > 0) ProgressBarRangeInfo(
                (playback.positionMs.toFloat() / duration).coerceIn(0f, 1f), 0f..1f
            ) else ProgressBarRangeInfo.Indeterminate
            if (duration > 0) setProgress { value ->
                if (!value.isFinite()) false else { playback.seekCurrent(value); true }
            }
        }
        .pointerInput(duration) {
            if (duration > 0) detectTapGestures {
                playback.seekCurrent(nativeVoiceFraction(it.x, size.width))
            }
        }
        .pointerInput(duration) {
            if (duration > 0) try {
                detectHorizontalDragGestures(
                    onDragStart = { preview.floatValue = nativeVoiceFraction(it.x, size.width) },
                    onDragEnd = {
                        if (preview.floatValue >= 0f) playback.seekCurrent(preview.floatValue)
                        preview.floatValue = -1f
                    },
                    onDragCancel = { preview.floatValue = -1f }
                ) { change, _ ->
                    change.consume()
                    preview.floatValue = nativeVoiceFraction(change.position.x, size.width)
                }
            } finally { preview.floatValue = -1f }
        }
        .drawBehind {
            val position = if (animate) frame.intValue else playback.positionMs
            val fraction = if (preview.floatValue >= 0f) preview.floatValue else
                (position.toFloat() / duration.coerceAtLeast(1)).coerceIn(0f, 1f)
            val x = size.width * fraction
            val y = size.height / 2
            val width = 3.dp.toPx()
            drawLine(track, Offset(0f, y), Offset(size.width, y), width)
            if (x > 0) drawLine(fill, Offset(0f, y), Offset(x, y), width, StrokeCap.Round)
            if (duration > 0) drawCircle(fill, (if (preview.floatValue >= 0f) 6.dp else 4.dp).toPx(), Offset(x, y))
        })
}
