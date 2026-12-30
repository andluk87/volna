package dev.volna.messenger

import org.junit.Assert.*
import org.junit.Test

class NativeVoiceQueueTest {
    private fun voice(id: Long, chat: Long = 21) = VolnaMessage(
        id, 11, "Автор", "", "2026-12-30T12:00:00Z", false,
        "Голосовое-$id.webm", "file-$id", "audio/webm", chatId = chat
    )

    @Test fun previousAndNextFollowChatOrderAcrossTextAndMusic() {
        val current = voice(20)
        val rows = listOf(
            voice(32), voice(18).copy(attachmentMime = null),
            voice(22).copy(attachmentName = "Музыка.mp3"),
            voice(19, 22), voice(21).copy(deleted = true),
            voice(9), voice(23).copy(attachmentId = null), current,
            voice(15), voice(24), voice(-1)
        )
        val result = nativeVoiceNeighbors(current, rows)
        assertEquals(voice(15), result.previous)
        assertEquals(voice(24), result.next)
        assertFalse(result.revoked)
        assertNull(nativeVoiceNeighbors(voice(9), rows).previous)
        assertNull(nativeVoiceNeighbors(voice(32), rows).next)
    }

    @Test fun noJumpAcrossMissingPagesAndNoPlaybackAfterRevocation() {
        val current = voice(12)
        assertEquals(NativeVoiceNeighbors(), nativeVoiceNeighbors(current, listOf(voice(13), voice(15))))
        for (replacement in listOf(current.copy(deleted = true), current.copy(attachmentId = "changed"),
            current.copy(attachmentMime = "image/png"))) {
            assertEquals(NativeVoiceNeighbors(revoked = true),
                nativeVoiceNeighbors(current, listOf(voice(11), replacement, voice(13))))
        }
    }

    @Test fun autoAdvanceRequiresTheActiveVisibleChatAndUninterruptedPlayback() {
        assertTrue(nativeAdvanceVoice(true, true, true, 21, 21))
        assertFalse(nativeAdvanceVoice(false, true, true, 21, 21))
        assertFalse(nativeAdvanceVoice(true, false, true, 21, 21))
        assertFalse(nativeAdvanceVoice(true, true, false, 21, 21))
        assertFalse(nativeAdvanceVoice(true, true, true, 21, 25))
        assertFalse(nativeAdvanceVoice(true, true, true, 0, 0))
    }

    @Test fun volumeCannotExceedPlayerRange() {
        assertEquals(0f, nativeVoiceGain(-.4f), 0f)
        assertEquals(1f, nativeVoiceGain(Float.NaN), 0f)
        assertEquals(1f, nativeVoiceGain(1.05f), 0f)
        assertEquals(.3f, nativeVoiceGain(.3f), 0f)
    }
}
