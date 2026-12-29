package dev.volna.messenger

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.IntSize
import org.junit.Assert.*
import org.junit.Test

class NativePhotoMotionTest {
    private val view = IntSize(400, 800)

    @Test fun pinchKeepsTheSamePixelUnderTheFingersAndAddsCentroidMotion() {
        val focus = Offset(90f, -60f)
        val shift = Offset(12f, -8f)
        val initial = NativePhotoTransform()
        val magnified = initial.move(view, .5f, focus, 2f, shift)
        assertEquals(2f, magnified.zoom, .001f)
        assertEquals(focus + shift, magnified.pan + focus * magnified.zoom)
        val reset = magnified.move(view, .5f, focus + shift, .5f, Offset.Zero)
        assertEquals(initial, reset)
    }

    @Test fun widePhotosStayCenteredVerticallyAndResizeClampsThePan() {
        val photo = NativePhotoTransform().move(view, 2f, Offset(150f, 60f), 2f, Offset(-400f, 500f))
        assertEquals(-200f, photo.pan.x, .001f)
        assertEquals(0f, photo.pan.y, .001f)
        val resized = photo.bound(IntSize(160, 320), 2f)
        assertEquals(-80f, resized.pan.x, .001f)
        assertEquals(Offset.Zero, resized.bound(IntSize.Zero, 2f).pan)
    }

    @Test fun highDetailUsesTheLongEdgeWithoutUnlockingFullCameraResolution() {
        val screen = IntSize(1080, 2340)
        val base = nativeViewerDecodeSize(screen, detail = false, lowMemory = false)
        val detail = nativeViewerDecodeSize(screen, detail = true, lowMemory = false)
        val lowMemory = nativeViewerDecodeSize(screen, detail = true, lowMemory = true)
        assertEquals(1920, base.height)
        assertEquals(2560, detail.width)
        assertEquals(2560, detail.height)
        assertEquals(1600, lowMemory.width)
        assertEquals(IntSize(1, 1), nativeViewerDecodeSize(IntSize.Zero, false, false))
    }

    @Test fun shortFlicksCanPageButDiagonalAndVerticalSwipesDoNot() {
        assertEquals(1, nativePhotoSwipe(Offset(-52f, 1f), 400, 8f, 150))
        assertEquals(0, nativePhotoSwipe(Offset(-52f, 1f), 400, 8f, 350))
        assertEquals(-1, nativePhotoSwipe(Offset(123f, 4f), 400, 8f, 400))
        assertEquals(0, nativePhotoSwipe(Offset(160f, 160f), 400, 8f, 100))
        assertEquals(0, nativePhotoSwipe(Offset(22f, 240f), 400, 8f, 80))
    }

    @Test fun prefetchUsesOnlyTheTwoAdjacentSmallImages() {
        val rows = (1L..7L).map { id ->
            VolnaMessage(id, 1, "Автор", "", "", false, "photo.jpg", "file-$id", "image/jpeg", attachmentSize = 12L)
        }
        assertEquals(listOf(5L, 3L), nativeViewerNeighbors(rows, 3).map { it.id })
        assertEquals(listOf(2L), nativeViewerNeighbors(rows, 0).map { it.id })
        assertTrue(nativeViewerNeighbors(rows, -1).isEmpty())
        val filtered = rows.toMutableList()
        filtered[2] = rows[2].copy(attachmentMime = "video/mp4")
        filtered[4] = rows[4].copy(attachmentSize = 6L * 1024 * 1024)
        assertTrue(nativeViewerNeighbors(filtered, 3).isEmpty())
        filtered[2] = rows[2].copy(deleted = true)
        filtered[4] = rows[4].copy(attachmentSize = 0)
        assertTrue(nativeViewerNeighbors(filtered, 3).isEmpty())
    }
}
