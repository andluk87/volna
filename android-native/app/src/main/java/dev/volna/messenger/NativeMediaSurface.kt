package dev.volna.messenger

import android.app.ActivityManager
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import coil.compose.AsyncImage
import coil.imageLoader
import coil.memory.MemoryCache
import coil.request.ImageRequest
import coil.size.Scale
import kotlinx.coroutines.*
import java.io.File
import kotlin.math.abs
import kotlin.math.roundToInt

@Composable
internal fun NativeMediaFrame(
    title: String, panels: Boolean, onDismiss: () -> Unit,
    backdrop: (@Composable BoxScope.() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)) {
        NativeDialogSystemBars(Color.Black)
        Surface(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing), color = Color.Black) {
            Box(Modifier.fillMaxSize()) {
                // In the photo viewer the image occupies the whole viewport while the controls
                // overlay it. Toggling them or paging through captions never changes the fit.
                backdrop?.invoke(this)
                Column(Modifier.fillMaxSize()) {
                    if (panels) Row(
                        Modifier.fillMaxWidth().height(52.dp).background(Color.Black.copy(alpha = .64f)),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        TextButton(onClick = onDismiss) { Text("Назад", color = Color.White) }
                        Text(title, color = Color.White, modifier = Modifier.weight(1f), maxLines = 1)
                    }
                    content()
                }
            }
        }
    }
}

@Composable
private fun NativePhotoPreview(token: String, message: VolnaMessage, modifier: Modifier) {
    val context = LocalContext.current
    val image = remember(token, message.id, message.attachmentId) {
        val key = MemoryCache.Key(nativeMediaPreviewKey(token, message))
        context.imageLoader.memoryCache?.get(key)?.bitmap?.asImageBitmap()
    }
    if (image != null) Image(image, null, modifier, contentScale = ContentScale.Fit)
}

@Composable
private fun NativeViewerImage(
    file: File, token: String, message: VolnaMessage, view: IntSize, enlarged: Boolean,
    onAspect: (Float) -> Unit, onError: (String) -> Unit, modifier: Modifier
) {
    if (view.width <= 0 || view.height <= 0) return
    val context = LocalContext.current
    val lowMemory = remember(context) { context.getSystemService(ActivityManager::class.java)?.isLowRamDevice == true }
    var detailed by remember(file) { mutableStateOf(false) }
    var lastKey by remember(file) { mutableStateOf<MemoryCache.Key?>(null) }
    LaunchedEffect(file, enlarged) {
        if (enlarged && !detailed) { delay(160); detailed = true }
    }
    val target = nativeViewerDecodeSize(view, detailed, lowMemory)
    val request = remember(context, file, token, target) {
        val preview = nativeMediaPreviewKey(token, message)
        ImageRequest.Builder(context).data(file)
            .memoryCacheKey("$preview/viewer/${file.name}/${target.width}x${target.height}")
            .size(target.width, target.height).scale(Scale.FIT)
            .placeholderMemoryCacheKey(lastKey ?: MemoryCache.Key(preview))
            .crossfade(115).build()
    }
    AsyncImage(
        model = request, contentDescription = null, contentScale = ContentScale.Fit, modifier = modifier,
        onSuccess = { state ->
            lastKey = state.result.memoryCacheKey
            val original = state.result.drawable
            if (original.intrinsicWidth > 0 && original.intrinsicHeight > 0) {
                onAspect(original.intrinsicWidth.toFloat() / original.intrinsicHeight)
            }
        },
        onError = { onError("Не удалось открыть фото. Повторите загрузку или сохраните файл.") }
    )
}

@Composable
internal fun NativeMediaSurface(
    message: VolnaMessage, file: File?, token: String, onStep: (Int) -> Unit, onDismiss: () -> Unit,
    onToggle: () -> Unit, onError: (String) -> Unit, modifier: Modifier = Modifier,
    previous: VolnaMessage? = null, next: VolnaMessage? = null, loading: Boolean = file == null
) {
    val context = LocalContext.current
    var transform by remember(message.id) { mutableStateOf(NativePhotoTransform()) }
    var drag by remember(message.id) { mutableStateOf(Offset.Zero) }
    var ratio by remember(message.id) { mutableFloatStateOf(1f) }
    var viewport by remember { mutableStateOf(IntSize.Zero) }
    var player by remember(message.id) { mutableStateOf<VideoView?>(null) }
    val video = message.attachmentMime?.startsWith("video/") == true
    val step by rememberUpdatedState(onStep)
    val close by rememberUpdatedState(onDismiss)
    val toggle by rememberUpdatedState(onToggle)
    val lifecycle = LocalLifecycleOwner.current
    DisposableEffect(message.id, file, lifecycle) {
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_PAUSE) player?.pause() }
        lifecycle.lifecycle.addObserver(observer)
        onDispose { lifecycle.lifecycle.removeObserver(observer); player?.stopPlayback() }
    }

    val gestures = Modifier.pointerInput(message.id, video) {
        if (video) {
            detectHorizontalDragGestures(
                onDragStart = { drag = Offset.Zero },
                onHorizontalDrag = { change, amount -> change.consume(); drag += Offset(amount, 0f) },
                onDragCancel = { drag = Offset.Zero },
                onDragEnd = { if (abs(drag.x) > size.width * .22f) step(if (drag.x < 0) 1 else -1); drag = Offset.Zero }
            )
            return@pointerInput
        }
        coroutineScope {
            var pendingTap: Job? = null
            var motion: Job? = null
            var lastTap = Offset.Zero
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                motion?.cancel()
                drag = Offset.Zero
                val start = down.position
                val slop = viewConfiguration.touchSlop
                val second = pendingTap?.isActive == true && (start - lastTap).getDistance() <= slop * 4
                pendingTap?.cancel()
                var moved = false
                var pinch = false
                var elapsed = 0L
                var delta = Offset.Zero
                val centre = Offset(size.width / 2f, size.height / 2f)
                do {
                    val event = awaitPointerEvent()
                    val pointer = event.changes.first()
                    elapsed = pointer.uptimeMillis - down.uptimeMillis
                    if (event.changes.count { it.pressed } >= 2) {
                        pinch = true
                        moved = true
                        val focus = event.calculateCentroid(useCurrent = false)
                        if (focus != Offset.Unspecified) {
                            transform = transform.move(size, ratio, focus - centre, event.calculateZoom(), event.calculatePan())
                        }
                        drag = Offset.Zero
                    } else if (!pinch) {
                        delta = pointer.position - start
                        if (delta.getDistance() > slop) moved = true
                        if (moved && transform.zoom > 1f) {
                            transform = transform.move(size, ratio, Offset.Zero, 1f, event.calculatePan())
                        } else if (moved) {
                            drag = if (abs(delta.x) > abs(delta.y)) Offset(delta.x, 0f) else Offset(0f, maxOf(0f, delta.y))
                        }
                    }
                    if (moved) event.changes.forEach { it.consume() }
                } while (event.changes.any { it.pressed })
                if (!moved && !pinch && elapsed <= viewConfiguration.longPressTimeoutMillis) {
                    if (second) {
                        val from = transform
                        val to = if (from.zoom > 1f) 1f else 2f
                        motion = launch {
                            animate(from.zoom, to, animationSpec = tween(175)) { value, _ ->
                                transform = from.move(size, ratio, start - centre, value / from.zoom, Offset.Zero)
                            }
                        }
                    } else {
                        lastTap = start
                        pendingTap = launch { delay(viewConfiguration.doubleTapTimeoutMillis); toggle() }
                    }
                } else if (!pinch && transform.zoom == 1f) {
                    val direction = nativePhotoSwipe(delta, size.width, slop, elapsed)
                    if (direction != 0) step(direction)
                    else if (delta.y > size.height * .15f && delta.y > abs(delta.x) * 1.2f) close()
                }
                if (drag != Offset.Zero) {
                    val from = drag
                    motion = launch {
                        animate(1f, 0f, animationSpec = tween(155)) { value, _ -> drag = from * value }
                    }
                }
            }
        }
    }
    Box(modifier.background(Color.Black).clipToBounds().onSizeChanged {
        viewport = it
        transform = transform.bound(it, ratio)
    }.semantics {
        contentDescription = message.attachmentName.orEmpty().ifBlank { if (video) "Видео" else "Фото" }
        if (!video) {
            stateDescription = "Масштаб ${(transform.zoom * 100).roundToInt()}%"
            onClick("Показать или скрыть управление") { toggle(); true }
            customActions = listOf(
                CustomAccessibilityAction("Увеличить") {
                    transform = transform.move(viewport, ratio, Offset.Zero, 1f + .5f / transform.zoom, Offset.Zero)
                    true
                },
                CustomAccessibilityAction("Сбросить масштаб") { transform = NativePhotoTransform(); true }
            )
        }
    }.then(gestures), contentAlignment = Alignment.Center) {
        val direction by remember(message.id) { derivedStateOf { if (drag.x < 0f) 1 else if (drag.x > 0f) -1 else 0 } }
        val adjacent = when (direction) { 1 -> next; -1 -> previous; else -> null }
        if (adjacent?.attachmentMime?.startsWith("image/") == true) {
            NativePhotoPreview(token, adjacent, Modifier.fillMaxSize().graphicsLayer {
                translationX = drag.x + direction * (size.width + 10.dp.toPx())
            })
        }
        val layer = Modifier.fillMaxSize().graphicsLayer {
            scaleX = transform.zoom
            scaleY = transform.zoom
            translationX = transform.pan.x + drag.x
            translationY = transform.pan.y + drag.y
        }
        if (video && file != null) key(message.id, file) {
            AndroidView(factory = { host -> VideoView(host).apply {
                player = this
                setAudioFocusRequest(android.media.AudioManager.AUDIOFOCUS_NONE)
                setMediaController(MediaController(host))
                setVideoURI(FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file))
                setOnPreparedListener { p -> if (NativeCalls.state.value.call != null) p.setVolume(0f, 0f) }
                setOnErrorListener { _, _, _ -> onError("Формат видео не поддерживается. Сохраните файл для открытия в другом приложении."); true }
            } }, modifier = layer)
        } else if (!video) {
            val enlarged by remember(message.id) { derivedStateOf { transform.zoom > 1.15f } }
            if (file != null) NativeViewerImage(file, token, message, viewport, enlarged, {
                ratio = it
                transform = transform.bound(viewport, it)
            }, onError, layer)
            else NativePhotoPreview(token, message, layer)
        }
        // Avoid flashing a spinner during a disk cache hit.
        if (loading) {
            var showProgress by remember(message.id) { mutableStateOf(false) }
            LaunchedEffect(message.id) { delay(140); showProgress = true }
            if (showProgress) CircularProgressIndicator(Modifier.size(28.dp))
        }
    }
}
