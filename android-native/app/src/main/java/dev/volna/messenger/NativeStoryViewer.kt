package dev.volna.messenger

import android.os.SystemClock
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter

@Composable
internal fun NativeStoryViewer(
    story: NativeStory, index: Int, total: Int, owner: Boolean, token: String,
    api: NativeApi, onClose: () -> Unit, onNavigate: (Int) -> Unit, onSeen: () -> Unit,
    onDelete: () -> Unit
) {
    var paused by remember { mutableStateOf(false) }
    var holding by remember { mutableStateOf(false) }
    var muted by remember { mutableStateOf(true) }
    var confirm by remember { mutableStateOf(false) }
    var deleting by remember { mutableStateOf(false) }
    var deleteError by remember { mutableStateOf(false) }
    var ready by remember { mutableStateOf(story.fileId == null) }
    var error by remember { mutableStateOf("") }
    var attempt by remember { mutableIntStateOf(0) }
    val scroll = rememberScrollState()
    val progress = remember { mutableFloatStateOf(0f) }
    val navigate by rememberUpdatedState(onNavigate)
    val scope = rememberCoroutineScope()
    val playing = ready && !paused && !holding && !confirm && !scroll.isScrollInProgress && error.isEmpty()

    LaunchedEffect(ready) {
        if (!ready) return@LaunchedEffect
        withFrameNanos { }
        if (story.expires > System.currentTimeMillis()) onSeen()
    }
    LaunchedEffect(playing) {
        if (!playing || story.video) return@LaunchedEffect
        val start = SystemClock.uptimeMillis() - (progress.floatValue * story.duration).toLong()
        while (isActive) {
            val elapsed = SystemClock.uptimeMillis() - start
            progress.floatValue = (elapsed.toFloat() / story.duration).coerceIn(0f, 1f)
            if (elapsed >= story.duration) {
                navigate(1)
                break
            }
            delay(32)
        }
    }

    NativeMediaFrame("", false, { if (!deleting) onClose() }) {
        Spacer(Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp)
            .height(3.dp).drawBehind {
                drawRect(Color.White.copy(alpha = .32f))
                drawRect(Color.White, size = Size(size.width * progress.floatValue, size.height))
            })
        Row(Modifier.fillMaxWidth().padding(start = 10.dp, end = 2.dp),
            verticalAlignment = Alignment.CenterVertically) {
            Avatar(story.name, story.userId, story.avatar, token, size = 36.dp)
            Column(Modifier.weight(1f).padding(start = 8.dp)) {
                Text(story.name, color = Color.White, fontWeight = FontWeight.SemiBold,
                    fontSize = 15.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                val time = remember(story.created) {
                    Instant.ofEpochMilli(story.created).atZone(ZoneId.systemDefault())
                        .format(DateTimeFormatter.ofPattern("HH:mm"))
                }
                Text("${index + 1} из $total · $time", color = Color.LightGray,
                    fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            if (story.video) IconButton(onClick = { muted = !muted }) {
                Icon(if (muted) Icons.Outlined.VolumeOff else Icons.Outlined.VolumeUp,
                    if (muted) "Включить звук" else "Выключить звук", tint = Color.White)
            }
            IconButton(onClick = { paused = !paused }) {
                Icon(if (paused) Icons.Outlined.PlayArrow else Icons.Outlined.Pause,
                    if (paused) "Продолжить" else "Пауза", tint = Color.White)
            }
            if (owner) IconButton(onClick = { confirm = true }) {
                Icon(Icons.Outlined.DeleteOutline, "Удалить историю", tint = Color.White)
            }
            IconButton(onClick = onClose) {
                Icon(Icons.Outlined.Close, "Закрыть истории", tint = Color.White)
            }
        }

        Box(
            Modifier.weight(1f).fillMaxWidth()
                .pointerInput(Unit) {
                    var dx = 0f
                    detectHorizontalDragGestures(
                        onDragStart = { dx = 0f },
                        onDragEnd = {
                            if (dx > 50.dp.toPx()) navigate(-1)
                            else if (dx < -50.dp.toPx()) navigate(1)
                        }
                    ) { _, delta -> dx += delta }
                }
                .pointerInput(Unit) {
                    detectTapGestures(
                        onPress = {
                            holding = true
                            try { tryAwaitRelease() } finally { holding = false }
                        },
                        onLongPress = {},
                        onTap = { navigate(if (it.x < size.width * .35f) -1 else 1) }
                    )
                },
            contentAlignment = Alignment.Center
        ) {
            if (story.fileId == null) {
                Box(Modifier.fillMaxSize().background(Brush.linearGradient(listOf(
                    Color(0xFF163766), Color(0xFF4A357E), Color(0xFF9B4980)
                ))), contentAlignment = Alignment.Center) {
                    Text(story.text, Modifier.fillMaxWidth().verticalScroll(scroll).padding(28.dp),
                        color = Color.White, fontSize = if (story.text.length > 200) 19.sp else 26.sp,
                        lineHeight = if (story.text.length > 200) 27.sp else 34.sp,
                        fontWeight = FontWeight.Medium, textAlign = TextAlign.Center)
                }
            } else if (error.isBlank()) {
                key(attempt) {
                    NativeStoryMedia(story, token, api, Modifier.fillMaxSize(), playing, muted,
                        progress, onReady = { ready = true }, onEnd = { navigate(1) },
                        onError = { ready = false; error = it }, onUnavailable = onDelete)
                }
                if (!ready) CircularProgressIndicator(color = Color.White)
            } else {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(error, color = Color.White)
                    TextButton(onClick = {
                        progress.floatValue = 0f
                        error = ""
                        attempt++
                    }) { Text("Повторить", color = Color.White) }
                }
            }
        }

        if (story.fileId != null && story.text.isNotBlank()) {
            Text(story.text, Modifier.fillMaxWidth().heightIn(max = 112.dp)
                .verticalScroll(scroll).padding(horizontal = 16.dp, vertical = 6.dp),
                color = Color.White, fontSize = 15.sp, lineHeight = 21.sp)
        }
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween) {
            IconButton(onClick = { navigate(-1) }, enabled = index > 0) {
                Icon(Icons.Outlined.ChevronLeft, "Предыдущая история",
                    tint = if (index > 0) Color.White else Color.DarkGray)
            }
            IconButton(onClick = { navigate(1) }) {
                Icon(Icons.Outlined.ChevronRight,
                    if (index == total - 1) "Завершить просмотр" else "Следующая история", tint = Color.White)
            }
        }
    }

    if (confirm && owner) {
        val dismiss = { if (!deleting) { confirm = false; deleteError = false } }
        AlertDialog(
            onDismissRequest = dismiss,
            title = { Text("Удалить историю?") },
            text = { Text(if (deleteError) "Не удалось удалить историю. Попробуйте ещё раз."
                else "История исчезнет у всех получателей.") },
            dismissButton = { TextButton(onClick = dismiss, enabled = !deleting) { Text("Отмена") } },
            confirmButton = {
                TextButton(enabled = !deleting, onClick = {
                    if (!deleting) {
                        deleting = true
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) { api.deleteStory(token, story.id) }
                                onDelete()
                            } catch (cancelled: CancellationException) {
                                throw cancelled
                            } catch (problem: Exception) {
                                if (problem is NativeApiException && problem.status == 404) onDelete()
                                else {
                                    deleting = false
                                    deleteError = true
                                }
                            }
                        }
                    }
                }) { Text(if (deleting) "Удаление…" else "Удалить") }
            }
        )
    }
}
