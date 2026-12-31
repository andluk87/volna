package dev.volna.messenger

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material3.Icon
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect

@Composable
internal fun NativeStoryStrip(
    user: VolnaUser, chats: List<VolnaChat>, token: String, api: NativeApi,
    composer: Boolean, onComposer: (Boolean) -> Unit
) {
    val feed = remember(user.id, token) { NativeStoryFeed(user.id) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var foreground by remember(lifecycle) {
        mutableStateOf(lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED))
    }
    DisposableEffect(lifecycle, feed) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_PAUSE -> {
                    foreground = false
                    feed.hide()
                }
                Lifecycle.Event.ON_RESUME -> foreground = true
                else -> Unit
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(feed, foreground) {
        if (!foreground) return@LaunchedEffect
        launch { MessagingService.signals.collect { feed.onSignal(it) } }
        while (isActive) {
            delay(90_000)
            feed.refresh()
        }
    }

    LaunchedEffect(feed, foreground, feed.revision) {
        if (!foreground) return@LaunchedEffect
        val request = feed.revision
        val fresh = try {
            withContext(Dispatchers.IO) { api.stories(token) }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // Access may have changed since we last checked.
            emptyList()
        }
        feed.replace(request, fresh, System.currentTimeMillis())
    }

    // Deliver receipts independently of the current item. A reconnect
    // restarts the retry immediately, even during a long offline backoff.
    if (foreground) feed.pending.forEach { (id, deadline) ->
        key(id) {
            LaunchedEffect(feed, id, feed.connections) {
                var backoff = 2_000L
                while (isActive && id in feed.pending) {
                    val remaining = deadline - System.currentTimeMillis()
                    if (remaining <= 0) {
                        feed.acknowledge(id)
                        break
                    }
                    try {
                        withContext(Dispatchers.IO) { api.seeStory(token, id) }
                        feed.acknowledge(id)
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (problem: Exception) {
                        if (problem is NativeApiException && problem.status in setOf(403, 404, 410)) {
                            feed.remove(id)
                            break
                        }
                        delay(minOf(backoff, remaining))
                        backoff = minOf(backoff * 2, 60_000L)
                    }
                }
            }
        }
    }

    val expires = feed.rows.minOfOrNull { it.expires }
    LaunchedEffect(feed, expires) {
        if (expires == null) return@LaunchedEffect
        while (isActive) {
            val now = System.currentTimeMillis()
            if (now >= expires) {
                feed.prune(now)
                break
            }
            delay(minOf(expires - now, 60_000L))
        }
    }

    if (composer) {
        NativeStoryComposer(user, chats, token, api, { onComposer(false) }, feed::refresh)
    }

    if (foreground && feed.rows.isNotEmpty()) {
        StoryAuthors(user, token, feed.rows, feed::open) { onComposer(true) }
    }
    val index = feed.rows.indexOfFirst { it.id == feed.current }
    val active = feed.rows.getOrNull(index) ?: return
    if (!foreground || active.expires <= System.currentTimeMillis()) return
    val calls by NativeCalls.state.collectAsState()
    if (calls.call != null) {
        LaunchedEffect(feed, active.id) { feed.close() }
        return
    }
    key(active.id) {
        NativeStoryViewer(
            active, index, feed.rows.size, active.userId == user.id, token, api,
            onClose = feed::close, onNavigate = feed::navigate,
            onSeen = { feed.viewed(active.id, System.currentTimeMillis()) },
            onDelete = { feed.remove(active.id) }
        )
    }
}

@Composable
internal fun StoryAuthors(
    user: VolnaUser, token: String, rows: List<NativeStory>,
    onOpen: (Long) -> Unit, onAdd: () -> Unit
) {
    val groups = remember(rows) { rows.groupBy { it.userId } }
    val foreground = NativeBarContent
    val bar = NativeBarColor
    val seen = foreground.copy(alpha = .46f)
    val color = if (foreground == Color.White) Color(0xFF53B7F7) else Accent
    LazyRow(
        Modifier.fillMaxWidth().background(bar),
        contentPadding = PaddingValues(start = 4.dp, end = 4.dp, top = 2.dp, bottom = 9.dp)
    ) {
        if (groups[user.id] == null) item(key = "add") {
            Column(
                Modifier.width(78.dp).clip(RoundedCornerShape(14.dp)).clickable(onClick = onAdd),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Box(Modifier.size(62.dp), contentAlignment = Alignment.Center) {
                    Avatar(user.name, user.id, user.avatarUrl, token, size = 54.dp)
                    Icon(Icons.Outlined.Add, "Добавить историю", tint = Color.White,
                        modifier = Modifier.align(Alignment.BottomEnd).size(23.dp)
                            .background(bar, CircleShape).padding(2.dp)
                            .background(color, CircleShape).padding(1.dp))
                }
                NativeText("Моя история", Modifier.padding(top = 3.dp), fontSize = 11.sp, lineHeight = 14.sp,
                    color = foreground, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
        items(groups.values.toList(), key = { it.first().userId }) { group ->
            val author = group.first()
            val unread = group.count { !it.seen }
            val label = if (author.userId == user.id) "Моя история" else author.name
            Column(
                Modifier.width(78.dp).clip(RoundedCornerShape(14.dp))
                    .clickable { onOpen(author.userId) }
                    .semantics { contentDescription = "Истории, $label, новых $unread" },
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                Box(Modifier.size(62.dp).drawWithCache {
                    val stroke = Stroke(width = 2.2.dp.toPx(), cap = StrokeCap.Round)
                    val half = stroke.width / 2f
                    val area = Size(size.width - stroke.width, size.height - stroke.width)
                    val step = 360f / group.size
                    val gap = if (group.size == 1) 0f else minOf(8f, step / 3)
                    val active = Brush.linearGradient(listOf(Color(0xFF74ED9D), Color(0xFF44D4EC), color))
                    val read = Brush.linearGradient(listOf(seen, seen))
                    onDrawBehind {
                        group.forEachIndexed { index, story ->
                            drawArc(if (story.seen) read else active, -90f + index * step + gap / 2,
                                step - gap, false, Offset(half, half), area, style = stroke)
                        }
                    }
                }, contentAlignment = Alignment.Center) {
                    Avatar(author.name, author.userId, author.avatar, token, size = 54.dp)
                }
                NativeText(label, Modifier.padding(start = 3.dp, end = 3.dp, top = 3.dp),
                    fontSize = 11.sp, lineHeight = 14.sp, color = if (unread > 0) foreground else foreground.copy(alpha = .84f),
                    maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }
    }
}
