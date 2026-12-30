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
        val payload = nativeUploadPayload(batch.files.single())
        assertEquals(original, payload.file)
        assertEquals(original.name, payload.name)
        assertEquals("application/octet-stream", payload.mime)
        assertFalse(nativeCanSendAlbum(batch.files))
    }

    @Test fun photoFilesStaySeparateAndOriginalAcrossOutboxRestart() = runBlocking {
        val sources = listOf(image("Море.jpg", 220, 100), image("Frame.png", 36, 45, true))
        val media = sources.mapIndexed { index, source ->
            NativeSelectedAttachment(Uri.fromFile(source), source.name, if (index == 0) "image/jpeg" else "image/png", true)
        }
        assertTrue(nativeCanSendAlbum(media))
        val fromPicker = media.map { nativeChatSelection(it.copy(optimizePhoto = false), "file") }
        val batch = NativeAttachmentBatch(41, media, "", null, {}, account = 57)
        batch.sendOriginals()
        assertEquals(fromPicker, batch.files)
        assertFalse(nativeCanSendAlbum(fromPicker))
        assertFalse(nativeCanSendAlbum(listOf(media.first(), fromPicker.last())))
        batch.caption = "Оригиналы"
        try {
            NativeAttachmentOutbox.prepare(context, batch)
            val restored = NativeAttachmentOutbox.list(context, 57).single()
            assertFalse(nativeCanSendAlbum(restored.files))
            restored.files.forEachIndexed { index, file ->
                assertFalse(file.optimizePhoto)
                val payload = nativeUploadPayload(file)
                assertEquals("application/octet-stream", payload.mime)
                assertEquals(sources[index].name, payload.name)
                assertArrayEquals(sources[index].readBytes(), payload.file.readBytes())
                val row = VolnaMessage(42L, 1L, "Test", "", "", false, payload.name, "a".repeat(48), payload.mime,
                    attachmentSize = payload.length, chatId = 41L)
                assertFalse(isTimelineMedia(row))
            }
        } finally { NativeAttachmentOutbox.remove(context, batch) }
    }

    @Test fun fileChoiceDoesNotChangeNormalMediaOrStickerUploads() {
        val image = NativeSelectedAttachment(Uri.parse("content://fixture/photo"), "pic.jpg", "image/jpeg", true)
        assertEquals(image, nativeChatSelection(image, "camera"))
        assertEquals(image, nativeChatSelection(image, "gallery"))
        val sticker = nativeChatSelection(image.copy(name = "leaf.webp", mime = "image/webp", optimizePhoto = false), "sticker")
        assertEquals("image/webp", sticker.mime)
        assertEquals("Стикер-leaf.webp", sticker.name)
        val gif = image.copy(name = "loop.gif", mime = "image/gif", optimizePhoto = false)
        assertEquals(gif, nativeChatSelection(gif, "gif"))
        assertEquals("application/octet-stream", nativeChatSelection(gif, "file").mime)
        val pdf = image.copy(name = "notes.pdf", mime = "application/pdf", optimizePhoto = false)
        assertEquals(pdf, nativeChatSelection(pdf, "file"))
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
