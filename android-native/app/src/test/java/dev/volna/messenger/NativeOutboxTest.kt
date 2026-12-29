package dev.volna.messenger

import android.app.Application
import android.net.Uri
import androidx.compose.ui.text.input.TextFieldValue
import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeOutboxTest {
    private val context get() = RuntimeEnvironment.getApplication()
    private val glyphs = listOf(NativeEmojiEntity("sun", 1, 1, "id"))
    private val first = NativePendingMessage(1, 27, "A☀", 4, glyphs, created = 10)

    // Robolectric gives each test its own filesDir. Refresh AndroidX's process-wide
    // FileProvider paths both before and after the voice attachment test.
    @org.junit.Before
    @org.junit.After
    fun resetProviderPaths() {
        val authority = "${context.packageName}.fileprovider"
        val provider = requireNotNull(context.packageManager.resolveContentProvider(authority, 0))
        androidx.core.content.FileProvider().attachInfo(context, provider)
    }

    @Test fun restoredRetryPreservesTheExactPayloadAndAcknowledgesOnlyMatchingMessages() {
        NativeDrafts(context, 1).setInput(27, TextFieldValue(first.text), glyphs)
        NativeOutbox(context, 1).enqueue(first, fromComposer = true)
        val restored = NativeOutbox(context, 1)
        assertEquals(first, restored.list().single())
        assertEquals("", NativeDrafts(context, 1).get(27))
        assertTrue(NativeDrafts(context, 1).entities(27).isEmpty())
        val confirmation = NativeApi("https://example.test").parseMessage(JSONObject()
            .put("id", 100).put("sender_id", 1).put("chat_id", 27).put("client_id", first.clientId))
        assertTrue(first.confirmedBy(confirmation))
        assertFalse(first.confirmedBy(confirmation.copy(chatId = 2)))
        assertFalse(first.confirmedBy(confirmation.copy(senderId = 2)))
        assertFalse(first.confirmedBy(confirmation.copy(clientId = "other")))
        restored.enqueue(restored.list().single(), fromComposer = false)
        assertEquals(listOf(first), NativeOutbox(context, 1).list())
        restored.remove(first)
        assertTrue(NativeOutbox(context, 1).list().isEmpty())
    }

    @Test fun independentIdenticalMessagesDifferentChatsAndAccountsKeepSeparateIdentities() {
        val other = NativePendingMessage(1, 27, first.text, 4, glyphs, created = 20)
        val sticker = NativePendingMessage(1, 29, "", expression = "sticker", created = 30)
        val account = NativeOutbox(context, 1)
        val secondAccount = NativeOutbox(context, 2)
        val privateItem = first.copy(account = 2)
        account.enqueue(first, false)
        account.enqueue(other, false)
        account.enqueue(sticker, false)
        secondAccount.enqueue(privateItem, false)
        assertEquals(listOf(first, other, sticker), account.list())
        assertEquals(listOf(privateItem), secondAccount.list())
        assertThrows(IllegalArgumentException::class.java) { account.enqueue(privateItem, false) }
        assertThrows(IllegalArgumentException::class.java) { account.remove(privateItem) }
        assertThrows(IllegalArgumentException::class.java) { account.enqueue(first.copy(text = "changed"), false) }
        NativeDrafts(context, 1).clear()
        assertTrue(account.list().isEmpty())
        assertEquals(listOf(privateItem), secondAccount.list())
    }

    @Test fun subsequentTypingIsNeverErasedByRecoveryOrRetry() {
        val draft = NativeDrafts(context, 1)
        draft.setInput(27, TextFieldValue("Следующее сообщение"), emptyList())
        val outbox = NativeOutbox(context, 1)
        outbox.enqueue(first, true)
        assertEquals("Следующее сообщение", draft.get(27))
        draft.setInput(27, TextFieldValue(first.text), glyphs)
        outbox.enqueue(first, false)
        outbox.remove(first)
        assertEquals(first.text, draft.get(27))
        assertEquals(glyphs, draft.entities(27))
    }

    @Test fun fileCopiesAndUploadIdsSurviveLostPickerAccessAndPartialUpload() = runBlocking {
        val source = File(context.cacheDir, "photo.png").apply { writeText("original") }
        val document = File(context.cacheDir, "note.txt").apply { writeText("second") }
        val batch = NativeAttachmentBatch(27, listOf(
            NativeSelectedAttachment(Uri.fromFile(source), "../photo.png", "image/png", true),
            NativeSelectedAttachment(Uri.fromFile(document), "note.txt", "text/plain")
        ), "Подпись", 9, {}, account = 1).apply { caption = initialCaption }
        val copies = NativeAttachmentOutbox.prepare(context, batch)
        batch.uploads[0] = "first-upload"
        NativeAttachmentOutbox.save(context, batch)
        source.delete()
        document.delete()
        assertTrue(NativeAttachmentOutbox.list(context, 2).isEmpty())
        NativeAttachmentOutbox.clear(context, 2)
        val restored = NativeAttachmentOutbox.list(context, 1).single()
        assertEquals(batch.clientId, restored.clientId)
        assertEquals(batch.replyId, restored.replyId)
        assertEquals(batch.caption, restored.caption)
        assertEquals(batch.uploads, restored.uploads)
        assertEquals(copies, restored.files)
        assertEquals("original", File(restored.files[0].uri.path!!).readText())
        assertEquals("second", File(restored.files[1].uri.path!!).readText())
        assertEquals(copies, NativeAttachmentOutbox.prepare(context, restored))
        NativeAttachmentOutbox.remove(context, restored)
        assertTrue(NativeAttachmentOutbox.list(context, 1).isEmpty())
        assertTrue(copies.none { File(it.uri.path!!).exists() })
    }

    @Test fun interruptedPreparationDoesNotLeaveABrokenBatch() = runBlocking {
        val source = File(context.cacheDir, "original.jpg").apply { writeText("original") }
        val missing = File(context.cacheDir, "missing.png")
        val batch = NativeAttachmentBatch(27, listOf(
            NativeSelectedAttachment(Uri.fromFile(source), "photo.jpg", "image/jpeg"),
            NativeSelectedAttachment(Uri.fromFile(missing), "missing.png", "image/png")
        ), "", null, {}, account = 1)
        assertTrue(runCatching { NativeAttachmentOutbox.prepare(context, batch) }.isFailure)
        assertTrue(NativeAttachmentOutbox.list(context, 1).isEmpty())
        assertTrue(source.isFile)
    }

    @Test fun multipleVoiceMessagesRestoreOnlyForTheirOwner() = runBlocking {
        val directory = File(context.filesDir, "voice-drafts").apply { mkdirs() }
        val recordings = (1..2).map { index ->
            val recording = File(directory, "$index.m4a").apply { writeText("audio $index") }
            NativeVoiceOutbox.batch(context, 1, 27, recording, 9) {}.also {
                it.uploads[0] = "voice-$index"
                NativeAttachmentOutbox.prepare(context, it)
            }
        }
        val restored = NativeAttachmentOutbox.list(context, 1)
        assertEquals(recordings.map { it.clientId }.toSet(), restored.map { it.clientId }.toSet())
        assertTrue(restored.all { it.chatId == 27L && it.replyId == 9L && it.uploads[0] != null })
        assertTrue(NativeAttachmentOutbox.list(context, 2).isEmpty())
        NativeAttachmentOutbox.clear(context, 2)
        assertEquals(2, NativeAttachmentOutbox.list(context, 1).size)
        NativeAttachmentOutbox.clear(context, 1)
        assertTrue(NativeAttachmentOutbox.list(context, 1).isEmpty())
    }

    @Test fun retryRefreshesOnlyExplicitlyExpiredUploadsAndNeverLoops() = runBlocking {
        var uploads = 0
        var attempts = 0
        val id = nativeRetryExpiredUpload(refresh = { uploads++ }) {
            if (++attempts == 1) throw NativeApiException(404, "expired", "UPLOAD_EXPIRED")
            "restored"
        }
        assertEquals("restored", id)
        assertEquals(1, uploads)
        assertEquals(2, attempts)
        for (code in listOf("UPLOAD_EXPIRED", "HISTORY_CLEARED", "")) {
            attempts = 0
            uploads = 0
            val result = runCatching {
                nativeRetryExpiredUpload<Unit>(refresh = { uploads++ }) {
                    attempts++
                    throw NativeApiException(400, "error", code)
                }
            }
            assertTrue(result.isFailure)
            assertEquals(if (code == "UPLOAD_EXPIRED") 2 else 1, attempts)
            assertEquals(if (code == "UPLOAD_EXPIRED") 1 else 0, uploads)
        }
    }

    @Test fun repeatedNotificationAndForwardRequestsReuseOriginalIdentity() {
        val outbox = NativeOutbox(context, 1)
        val forward = NativePendingMessage(1, 27, "Пересланное сообщение", source = 100)
        outbox.enqueue(forward, false)
        outbox.enqueue(forward.copy(created = forward.created + 1), false)
        assertEquals(listOf(forward), outbox.list())
    }
}
