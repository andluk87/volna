package dev.volna.messenger

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.IntSize
import kotlin.math.abs
import kotlin.math.roundToInt

internal fun nativePanLimit(viewWidth: Float, viewHeight: Float, ratio: Float, zoom: Float): Offset {
    if (viewWidth <= 0f || viewHeight <= 0f || ratio <= 0f || !ratio.isFinite() || zoom <= 1f) return Offset.Zero
    val width = minOf(viewWidth, viewHeight * ratio)
    val height = width / ratio
    return Offset(maxOf(0f, (width * zoom - viewWidth) / 2), maxOf(0f, (height * zoom - viewHeight) / 2))
}

internal data class NativePhotoTransform(val zoom: Float = 1f, val pan: Offset = Offset.Zero) {
    fun bound(view: IntSize, aspect: Float): NativePhotoTransform {
        val limit = nativePanLimit(view.width.toFloat(), view.height.toFloat(), aspect, zoom)
        if (limit == Offset.Zero) return copy(pan = Offset.Zero)
        return copy(pan = Offset(pan.x.coerceIn(-limit.x, limit.x), pan.y.coerceIn(-limit.y, limit.y)))
    }

    /** Focus is the previous centroid, relative to the centre of the fitted image. */
    fun move(view: IntSize, aspect: Float, focus: Offset, scale: Float, motion: Offset): NativePhotoTransform {
        val next = (zoom * scale).coerceIn(1f, 4f)
        if (next == 1f) return NativePhotoTransform()
        val anchored = focus + (pan - focus) * (next / zoom) + motion
        return NativePhotoTransform(next, anchored).bound(view, aspect)
    }
}

// Keep the initial decode close to the display size. A larger decode is only
// requested after zooming, never on every pinch or for an off-screen neighbour.
internal fun nativeViewerDecodeSize(view: IntSize, detail: Boolean, lowMemory: Boolean): IntSize {
    val edge = maxOf(view.width, view.height).coerceAtLeast(1)
    val maxEdge = when {
        lowMemory -> 1600
        detail -> 2560
        else -> 1920
    }
    if (detail) {
        // A wide landscape image in a portrait viewport needs the full horizontal
        // budget during zoom. FIT preserves aspect ratio inside this square.
        val target = minOf((edge * 2.5f).roundToInt(), maxEdge)
        return IntSize(target, target)
    }
    val scale = minOf(1f, maxEdge.toFloat() / edge)
    return IntSize((view.width * scale).roundToInt().coerceAtLeast(1), (view.height * scale).roundToInt().coerceAtLeast(1))
}

internal fun nativePhotoSwipe(delta: Offset, width: Int, slop: Float, elapsedMs: Long): Int {
    if (width <= 0 || abs(delta.x) <= abs(delta.y) * 1.2f) return 0
    val flick = elapsedMs in 1..220 && abs(delta.x) >= maxOf(slop * 3, width * .09f)
    if (!flick && abs(delta.x) < width * .22f) return 0
    return if (delta.x < 0f) 1 else -1
}

internal fun nativeViewerNeighbors(items: List<VolnaMessage>, index: Int): List<VolnaMessage> {
    if (index !in items.indices) return emptyList()
    return listOfNotNull(items.getOrNull(index + 1), items.getOrNull(index - 1)).filter {
        !it.deleted && !it.mediaSpoiler && it.attachmentId != null && it.attachmentMime?.startsWith("image/") == true &&
            it.attachmentSize in 1L..(5L * 1024 * 1024)
    }
}
