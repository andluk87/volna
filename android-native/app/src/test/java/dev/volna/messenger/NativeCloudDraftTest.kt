package dev.volna.messenger

import android.app.Application
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeCloudDraftTest {
    private val empty = NativeDraftValue("")
    private val first = NativeDraftValue("Черновик")
    private val second = NativeDraftValue("Исправленный текст")
    private val other = NativeDraftValue("Написано на ПК")
    private val missing = NativeDraftSnapshot(0, empty)
    private fun start(local: NativeDraftValue = empty) = NativeDraftSync(local, null, null)

    @Test fun firstImportIsNotAnEditAndSseEchoCannotCauseRepeatedPosts() {
        val sync = start()
        val pc = NativeDraftSnapshot(7, other)
        assertEquals(other, sync.receive(pc))
        sync.observe(other)
        assertNull(sync.receive(pc))
        assertFalse(sync.dirty)
        assertFalse(sync.canWrite)
        assertEquals(empty, sync.receive(NativeDraftSnapshot(8, empty)))
        assertNull(sync.receive(pc))
        assertEquals(empty, sync.local)
        assertFalse(sync.dirty)
    }

    @Test fun oldLocalDraftStaysPrivateUntilActuallyChanged() {
        val sync = start(first)
        assertNull(sync.receive(missing))
        assertNull(sync.receive(missing))
        assertEquals(first, sync.local)
        assertNull(sync.conflict)
        assertFalse(sync.canWrite)
        sync.observe(second)
        assertTrue(sync.canWrite)
        assertEquals(missing.mark, sync.mark)
        sync.confirmed(NativeDraftSnapshot(1, second))
        assertFalse(sync.canWrite)
    }

    @Test fun restoredAndReplyDraftsNeedExplicitConfirmationEvenOnClear() {
        val saved = NativeDraftSnapshot(2, first)
        val local = NativeDraftSync(first, saved.mark, null)
        val deleted = NativeDraftSnapshot(3, empty)
        assertNull(local.receive(deleted))
        assertEquals(first, local.local)
        assertEquals(deleted, local.conflict)
        assertEquals(empty, local.take(deleted))
        assertNull(local.conflict)
        assertFalse(local.canWrite)
        val replying = start()
        assertNull(replying.receive(saved, protect = true))
        assertEquals(saved, replying.conflict)
        assertEquals(empty, replying.local)
        assertEquals(first, replying.take(saved))
    }

    @Test fun lateGetAndVersionConflictCannotReplaceOngoingTyping() {
        val sync = start()
        sync.observe(first)
        val pc = NativeDraftSnapshot(1, other)
        assertNull(sync.receive(pc))
        assertFalse(sync.canWrite)
        assertEquals(first, sync.local)
        sync.keep(pc)
        assertTrue(sync.canWrite)
        assertEquals(pc.mark, sync.mark)
        val newer = NativeDraftSnapshot(2, empty)
        assertNull(sync.receive(newer))
        assertEquals(newer, sync.conflict)
        assertFalse(sync.canWrite)
        assertNull(sync.take(pc))
        sync.keep(pc)
        assertEquals(first, sync.local)
        assertEquals(newer, sync.conflict)
        assertEquals(empty, sync.take(newer))
        assertFalse(sync.canWrite)
    }

    @Test fun typingOrSendingDuringAnOutstandingPostQueuesTheNextRevision() {
        val sync = start()
        sync.receive(missing)
        sync.observe(first)
        assertTrue(sync.canWrite)
        sync.observe(second)
        val ack = NativeDraftSnapshot(1, first)
        sync.confirmed(ack)
        assertEquals(second, sync.local)
        assertTrue(sync.canWrite)
        assertNull(sync.receive(ack))
        assertTrue(sync.canWrite)
        sync.observe(empty)
        sync.confirmed(NativeDraftSnapshot(2, second))
        assertEquals(empty, sync.local)
        assertTrue(sync.canWrite)
        sync.confirmed(NativeDraftSnapshot(3, empty))
        assertFalse(sync.canWrite)
        assertNull(sync.conflict)
    }

    @Test fun sendingBeforeFirstSaveCompletesDoesNotResurrectTheSentDraft() {
        val sync = start()
        sync.receive(missing)
        sync.observe(first)
        sync.posting()
        sync.observe(empty)
        assertTrue(sync.dirty)
        val posted = NativeDraftSnapshot(1, first)
        sync.confirmed(posted)
        assertTrue(sync.canWrite)
        assertEquals(empty, sync.local)
        val reopened = NativeDraftSync(empty, missing.mark, empty.digest)
        assertNull(reopened.receive(posted))
        assertEquals(posted, reopened.conflict)
        assertEquals(empty, reopened.local)
    }

    @Test fun leavingChatFlushesOnlyChangesWithConfirmedVersionAndNoInflightWrite() {
        val local = start()
        local.observe(first)
        assertNull(local.onLeave())
        local.receive(missing)
        assertEquals(missing.version to first, local.onLeave())
        local.posting()
        local.observe(second)
        assertNull(local.onLeave())
        local.confirmed(NativeDraftSnapshot(3, first))
        assertEquals(3L to second, local.onLeave())
        local.receive(NativeDraftSnapshot(4, empty))
        assertNull(local.onLeave())
    }

    @Test fun pendingFingerprintResumesOnlyTheRightChatAccountAndText() {
        val context = RuntimeEnvironment.getApplication()
        val owner = NativeDraftStore(context, 991, 17)
        val editing = owner.restore(empty)
        editing.receive(missing)
        editing.observe(second)
        owner.save(editing)
        val reopened = owner.restore(second)
        assertTrue(reopened.dirty)
        assertFalse(reopened.canWrite)
        reopened.receive(missing)
        assertTrue(reopened.canWrite)
        assertFalse(owner.restore(first).dirty)
        assertFalse(NativeDraftStore(context, 991, 18).restore(second).dirty)
        assertFalse(NativeDraftStore(context, 992, 17).restore(second).dirty)
        reopened.confirmed(NativeDraftSnapshot(1, second))
        owner.save(reopened)
        assertFalse(owner.restore(second).dirty)
        NativeDrafts(context, 991).clear()
        assertNull(owner.restore(second).mark)
    }

    @Test fun hydratedEmojiAreRetainedButFileMetadataDoesNotCountAsTyping() {
        val emoji = NativeEmojiEntity("sun", 2, 1)
        val local = NativeDraftValue("🕗☀", listOf(emoji))
        val row = JSONObject().put("version", 5).put("text", local.text)
            .put("emoji_entities", JSONArray().put(emoji.copy(attachmentId = "image", mime = "image/png").json()))
        val pc = nativeDraftSnapshot(row)
        assertEquals("image", pc.value.entities.single().attachmentId)
        assertEquals(local.digest, pc.value.digest)
        assertNotEquals(local.digest, NativeDraftValue(local.text).digest)
        val sync = start(local)
        assertNull(sync.receive(pc))
        assertFalse(sync.canWrite)
        assertNull(sync.conflict)
        row.getJSONArray("emoji_entities").getJSONObject(0).put("start", 7)
        assertTrue(runCatching { nativeDraftSnapshot(row) }.isFailure)
    }
}
