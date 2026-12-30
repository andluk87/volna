package dev.volna.messenger

import android.app.Application
import android.net.Uri
import java.io.File
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeSpoilerSyncTest {
    private val api = NativeApi("http://127.0.0.1")
    private fun message() = api.parseMessage(JSONObject("""
        {"id":105,"chat_id":52,"sender_id":16,"media_spoiler":1,"album_order":0,
         "album_id":"test","attachment":{"id":"a","mime":"image/jpeg","name":"pic.jpg","size":3000}}
    """.trimIndent()))

    @Test fun incomingServerFlagsSurviveCacheAndLegacyRowsAreCovered() {
        val row = message()
        assertTrue(row.mediaSpoiler)
        assertEquals(0, row.albumOrder)
        val snapshot = NativeCodec.message(row)
        assertEquals(row, NativeCodec.message(snapshot))
        snapshot.remove("spoiler")
        snapshot.remove("order")
        assertTrue(NativeCodec.message(snapshot).mediaSpoiler)
        assertNull(NativeCodec.message(snapshot).albumOrder)
        assertFalse(NativeCodec.message(NativeCodec.message(row.copy(mediaSpoiler = false))).mediaSpoiler)
    }

    @Test fun reconnectCannotUndoNewerEventsOrDeletions() {
        val before = message()
        val requested = mapOf(before.id to before)
        val result = mapOf(before.id to NativeMediaState(false, 2))
        val current = nativeReconcileMedia(before, requested, result)
        assertFalse(current.mediaSpoiler)
        assertEquals(2, current.albumOrder)
        val newer = before.copy(albumOrder = 5)
        assertSame(newer, nativeReconcileMedia(newer, requested, result))
        val removed = before.copy(deleted = true)
        assertSame(removed, nativeReconcileMedia(removed, requested, result))
        val revoked = nativeReconcileMedia(current, mapOf(current.id to current), emptyMap())
        assertNull(revoked.attachmentId)
        assertTrue(revoked.mediaSpoiler)
    }

    @Test fun restartKeepsBatchSpoilerAndDoesNotConvertDocuments() = runBlocking {
        val context = RuntimeEnvironment.getApplication()
        val source = File(context.cacheDir, "photo.png").apply { writeText("original") }
        val photo = NativeSelectedAttachment(Uri.fromFile(source), "photo.png", "image/png", true)
        assertTrue(nativeCanSpoil(listOf(photo, photo.copy(mime = "video/mp4"))))
        assertFalse(nativeCanSpoil(listOf(photo, photo.imageAsFile())))
        val batch = NativeAttachmentBatch(24, listOf(photo), "Текст", null, {}, account = 10)
        batch.mediaSpoiler = true
        batch.caption = batch.initialCaption
        NativeAttachmentOutbox.prepare(context, batch)
        batch.uploads[0] = "uploaded"
        NativeAttachmentOutbox.save(context, batch)
        source.delete()
        val resumed = NativeAttachmentOutbox.list(context, 10).single()
        assertTrue(resumed.mediaSpoiler)
        assertEquals("uploaded", resumed.uploads[0])
        assertEquals(batch.clientId, resumed.clientId)
        assertEquals("Текст", resumed.caption)
        NativeAttachmentOutbox.remove(context, resumed)
        val asFile = NativeAttachmentBatch(24, listOf(photo), "", null, {}, account = 10)
        asFile.mediaSpoiler = true
        asFile.sendOriginals()
        assertFalse(asFile.mediaSpoiler)
        assertTrue(runCatching { asFile.mediaSpoiler = true }.isFailure)
    }
}
