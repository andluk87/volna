package dev.volna.messenger

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*

internal fun <T> nativeMoveAlbumItem(rows: List<T>, from: Int, to: Int): List<T> {
    if (from !in rows.indices || to !in rows.indices || from == to) return rows
    return rows.toMutableList().apply { add(to, removeAt(from)) }
}

internal fun nativeEditableAlbum(anchor: VolnaMessage, items: List<VolnaMessage>): Boolean =
    !anchor.albumId.isNullOrBlank() && items.size in 2..10 &&
        items.map { it.id }.distinct().size == items.size && items.any { it.id == anchor.id } &&
        items.all { it.id > 0 && it.senderId == anchor.senderId && it.chatId == anchor.chatId &&
            it.albumId == anchor.albumId && !it.attachmentId.isNullOrBlank() && isTimelineMedia(it) }

// Picker batches and sent albums share the same ordering controls. A target
// is only committed on release. Scrolling and cancelling do not move a tile.
@Composable
internal fun NativeAlbumGrid(
    names: List<String>, enabled: Boolean,
    onMove: (Int, Int) -> Unit, onRemove: ((Int) -> Unit)? = null,
    preview: @Composable (Int) -> Unit
) {
    if (names.isEmpty()) return
    val count = names.size
    val columns = minOf(3, count)
    val rows = (count + columns - 1) / columns
    var choice by remember { mutableIntStateOf(0) }
    val selected = choice.coerceIn(names.indices)
    var destination by remember(count, enabled) { mutableIntStateOf(-1) }
    val move by rememberUpdatedState(onMove)
    val drag = if (!enabled || count == 1) Modifier else Modifier.pointerInput(count) {
        fun index(point: Offset): Int {
            if (point.x < 0 || point.y < 0 || point.x >= size.width || point.y >= size.height) return -1
            val row = (point.y * rows / size.height).toInt()
            val column = (point.x * columns / size.width).toInt()
            return (row * columns + column).takeIf { it in 0 until count } ?: -1
        }
        var from = -1
        detectDragGesturesAfterLongPress(
            onDragStart = { point ->
                from = index(point)
                if (from >= 0) choice = from
            },
            onDragEnd = {
                if (from >= 0 && destination >= 0 && destination != from) {
                    move(from, destination)
                    choice = destination
                }
                destination = -1
                from = -1
            },
            onDragCancel = { destination = -1; from = -1 },
            onDrag = { change, _ ->
                if (from >= 0) {
                    change.consume()
                    destination = index(change.position)
                }
            }
        )
    }
    Column(if (count == 1) Modifier.width(92.dp) else Modifier.fillMaxWidth().then(drag)) {
        repeat(rows) { row ->
            Row(Modifier.fillMaxWidth()) {
                repeat(columns) { column ->
                    val index = row * columns + column
                    if (index >= count) Spacer(Modifier.weight(1f)) else {
                        val shape = RoundedCornerShape(11.dp)
                        val active = count > 1 && (if (destination >= 0) destination else selected) == index
                        Box(
                            Modifier.weight(1f).aspectRatio(1f).padding(2.dp)
                                .testTag("album-position-$index")
                                .clip(shape).background(Input)
                                .then(if (active) Modifier.border(3.dp, Accent, shape) else Modifier)
                                .semantics { contentDescription = "${index + 1} из $count, ${names[index]}" }
                                .clickable(enabled = enabled && count > 1) { choice = index },
                            contentAlignment = Alignment.Center
                        ) {
                            preview(index)
                            if (count > 1) {
                                Box(Modifier.align(Alignment.TopStart).padding(6.dp).size(22.dp)
                                    .background(if (active) Accent else Color.Black.copy(alpha = .62f), CircleShape),
                                    contentAlignment = Alignment.Center) {
                                    Text((index + 1).toString(), fontSize = 12.sp, color = Color.White)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (count <= 1) return
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        NativeText(names[selected], Modifier.weight(1f), color = TextMain, maxLines = 1,
            fontSize = 13.sp, overflow = TextOverflow.Ellipsis)
        IconButton(enabled = enabled && selected > 0, onClick = {
            onMove(selected, selected - 1)
            choice = selected - 1
        }) { Icon(Icons.Outlined.KeyboardArrowLeft, "Переместить раньше") }
        IconButton(enabled = enabled && selected < names.lastIndex, onClick = {
            onMove(selected, selected + 1)
            choice = selected + 1
        }) { Icon(Icons.Outlined.KeyboardArrowRight, "Переместить позже") }
        if (onRemove != null) IconButton(enabled = enabled, onClick = {
            onRemove(selected)
            choice = minOf(selected, count - 2)
        }) { Icon(Icons.Outlined.DeleteOutline, "Убрать из отправки", tint = MaterialTheme.colorScheme.error) }
    }
    NativeText("Удерживайте и перетаскивайте или используйте стрелки.", color = Muted, fontSize = 12.sp)
}

@Composable
internal fun NativeAlbumEditor(
    token: String, api: NativeApi, anchor: VolnaMessage,
    onSaved: (List<VolnaMessage>) -> Unit, onDismiss: () -> Unit
) {
    val album = anchor.albumId ?: return
    val scope = rememberCoroutineScope()
    var reload by remember { mutableIntStateOf(0) }
    var items by remember { mutableStateOf(emptyList<VolnaMessage>()) }
    var initial by remember { mutableStateOf(emptyList<Long>()) }
    var error by remember { mutableStateOf("") }
    var saving by remember { mutableStateOf(false) }
    val spoilers = rememberNativeSpoilers(token)
    val ids = items.map { it.id }

    // One history page can hold only part of the album.
    suspend fun fetch(): List<VolnaMessage> = withContext(Dispatchers.IO) {
        val fresh = api.albumMedia(token, anchor.chatId, album).items
        check(nativeEditableAlbum(anchor, fresh)) { "Альбом изменился или недоступен" }
        fresh
    }
    LaunchedEffect(token, anchor.id, reload) {
        error = ""
        items = emptyList()
        try {
            val fresh = fetch()
            initial = fresh.map { it.id }
            items = fresh
        } catch (cancelled: CancellationException) { throw cancelled }
          catch (problem: Exception) { error = problem.message ?: "Не удалось открыть альбом" }
    }
    fun save() {
        if (saving || ids == initial || items.isEmpty()) return
        saving = true
        error = ""
        scope.launch {
            try {
                // A Windows client may have saved another order in the meantime.
                // Treat a lost response followed by the same order as success.
                val fresh = fetch()
                val current = fresh.map { it.id }
                val result = when (current) {
                    ids -> fresh
                    initial -> withContext(Dispatchers.IO) { api.reorderAlbum(token, anchor.id, ids) }
                    else -> {
                        initial = current
                        items = fresh
                        onSaved(fresh)
                        error = "Альбом изменён на другом устройстве. Проверьте новый порядок."
                        return@launch
                    }
                }
                check(nativeEditableAlbum(anchor, result) && result.map { it.id } == ids) { "Не удалось подтвердить порядок" }
                onSaved(result)
                onDismiss()
            } catch (cancelled: CancellationException) { throw cancelled }
              catch (problem: Exception) { error = problem.message ?: "Не удалось сохранить порядок" }
            finally { saving = false }
        }
    }
    AlertDialog(
        onDismissRequest = { if (!saving) onDismiss() },
        title = { NativeText("Изменить порядок") },
        text = {
            Column(Modifier.fillMaxWidth().verticalScroll(rememberScrollState())) {
                if (items.isEmpty() && error.isBlank()) LinearProgressIndicator(Modifier.fillMaxWidth())
                NativeAlbumGrid(
                    names = items.map { it.attachmentName.orEmpty() },
                    enabled = !saving,
                    onMove = { from, to -> items = nativeMoveAlbumItem(items, from, to); error = "" }
                ) { index ->
                    val row = items[index]
                    when {
                        spoilers.hidden(row) -> Icon(Icons.Outlined.VisibilityOff, "Медиа под спойлером", tint = Accent)
                        row.attachmentMime?.startsWith("video/") == true ->
                            Icon(Icons.Outlined.PlayCircleOutline, "Видео", tint = Accent)
                        else -> NativeHistoryPhoto(row, token, true)
                    }
                }
                if (error.isNotBlank()) NativeText(error, Modifier.padding(top = 8.dp), color = MaterialTheme.colorScheme.error)
            }
        },
        confirmButton = {
            if (items.isEmpty() && error.isNotBlank()) {
                TextButton(onClick = { reload++ }) { NativeText("Повторить") }
            } else {
                TextButton(enabled = !saving && items.isNotEmpty() && ids != initial, onClick = ::save) {
                    if (saving) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                    else NativeText("Сохранить")
                }
            }
        },
        dismissButton = { TextButton(enabled = !saving, onClick = onDismiss) { NativeText("Отмена") } }
    )
}
