package dev.volna.messenger

import android.app.Application
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.net.Uri
import androidx.exifinterface.media.ExifInterface
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativePhotoUploadTest {
    private val context get() = RuntimeEnvironment.getApplication()
    private fun image(name: String, width: Int, height: Int, transparent: Boolean = false): File {
        val file = File(context.cacheDir, name)
        val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
        try {
            bitmap.eraseColor(if (transparent) Color.TRANSPARENT else Color.BLUE)
            bitmap.setPixel(0, 0, Color.RED)
            file.outputStream().use {
                check(bitmap.compress(if (transparent) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG, 98, it))
            }
        } finally { bitmap.recycle() }
        return file
    }

    @Test fun photoIsResizedAndRotatedAndTheConversionSurvivesRestart() = runBlocking {
        val original = image("wide.jpg", 3072, 1536)
        ExifInterface(original).apply {
            setAttribute(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_ROTATE_90.toString())
            saveAttributes()
        }
        val selection = NativeSelectedAttachment(Uri.fromFile(original), original.name, "image/jpeg", true)
        val batch = NativeAttachmentBatch(41, listOf(selection), "Море", null, {}, account = 3)
        val privateFile = NativeAttachmentOutbox.prepare(context, batch).single()
        val payload = nativeUploadPayload(privateFile)
        val info = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(payload.file.path, info)
        assertEquals("image/jpeg", payload.mime)
        assertTrue(info.outHeight in 1600..nativeChatPhotoEdge)
        assertEquals(info.outHeight, info.outWidth * 2)
        assertTrue(payload.file.setLastModified(10_000))
        assertTrue(original.delete())
        val restored = NativeAttachmentOutbox.list(context, 3).single()
        val retry = nativeUploadPayload(restored.files.single())
        assertEquals(payload, retry)
        assertEquals(10_000L, retry.file.lastModified())
        NativeAttachmentOutbox.remove(context, restored)
        assertFalse(payload.file.exists())
    }

    @Test fun transparentPngKeepsAlphaWhileFileModeKeepsAllOriginalBytes() = runBlocking {
        val original = image("overlay.png", 70, 40, transparent = true)
        val selection = NativeSelectedAttachment(Uri.fromFile(original), original.name, "image/png", true)
        val photo = nativeUploadPayload(selection)
        assertEquals("image/png", photo.mime)
        val decoded = requireNotNull(BitmapFactory.decodeFile(photo.file.path))
        try {
            assertEquals(Color.RED, decoded.getPixel(0, 0))
            assertEquals(0, Color.alpha(decoded.getPixel(10, 10)))
        } finally { decoded.recycle() }
        val batch = NativeAttachmentBatch(41, listOf(selection), "", null, {}, account = 3)
        batch.sendOriginals()
        assertEquals(original, nativeUploadPayload(batch.files.single()).file)
    }

    @Test fun animatedHeadersAreNotFlattened() = runBlocking {
        val headers = listOf(
            "image/gif" to "47494638396101000100000000",
            "image/png" to "89504e470d0a1a0a000000086163544c000000040000000000000000",
            "image/webp" to "524946461600000057454250565038580a00000002000000000000000000"
        )
        headers.forEachIndexed { index, (mime, hex) ->
            val file = File(context.cacheDir, "animated-$index")
            file.writeBytes(hex.chunked(2).map { it.toInt(16).toByte() }.toByteArray())
            assertEquals(mime, nativeAnimationMime(file))
            val selection = NativeSelectedAttachment(Uri.fromFile(file), file.name, mime, true)
            val payload = nativeUploadPayload(selection)
            assertEquals(file, payload.file)
            assertEquals(mime, payload.mime)
        }
    }
}
