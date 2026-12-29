package dev.volna.messenger

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.joinAll
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Assert.*
import org.junit.Test

class NativeVoiceTimelineTest {
    @Test fun projectsAtDisplayRateBetweenPlayerPollsAndStopsAtBoundaries() {
        val frames = (0L..150L step 16).map { nativeVoiceFrame(750, it, 1f, 10_000) }
        assertEquals(10, frames.distinct().size)
        assertTrue(frames.zipWithNext().all { (a,b) -> b - a == 16 })
        assertEquals(900, nativeVoiceFrame(750, 100, 1.5f, 10_000))
        assertEquals(950, nativeVoiceFrame(750, 100, 2f, 10_000))
        assertEquals(750, nativeVoiceFrame(750, -8, 2f, 10_000))
        assertEquals(10_000, nativeVoiceFrame(9_900, 120, 1f, 10_000))
        assertEquals(0, nativeVoiceFrame(0, 100, 1f, 0))
        assertEquals(400, nativeVoiceFrame(0, 5_000, 2f, 10_000))
        assertEquals(Int.MAX_VALUE, nativeVoiceFrame(Int.MAX_VALUE - 1, 200, 2f, Int.MAX_VALUE))
    }

    @Test fun horizontalScrubbingClampsAndTimestampsMatchThePreview() {
        assertEquals(.25f, nativeVoiceFraction(24f, 96), 0f)
        assertEquals(0f, nativeVoiceFraction(-65f, 96), 0f)
        assertEquals(1f, nativeVoiceFraction(120f, 96), 0f)
        assertEquals(0f, nativeVoiceFraction(25f, 0), 0f)
        assertEquals(0f, nativeVoiceFraction(Float.NaN, 160), 0f)
        assertEquals("00:00", nativeVoiceTime(-1))
        assertEquals("00:59", nativeVoiceTime(59_999))
        assertEquals("01:00", nativeVoiceTime(60_000))
        assertEquals("120:11", nativeVoiceTime(7_211_333))
    }

    @Test fun narrowWavePreservesShortPeaksAcrossAllBins() {
        val wave = listOf(.01f,.99f,.13f,.06f,.3f,.04f,.78f)
        assertArrayEquals(floatArrayOf(.99f,.13f,.78f), nativeVoicePeaks(wave, 3), 0f)
        assertArrayEquals(floatArrayOf(.99f), nativeVoicePeaks(wave, 0), 0f)
        assertArrayEquals(floatArrayOf(.07f, .07f, 1f), nativeVoicePeaks(listOf(0f, Float.NaN, 4f), 5), 0f)
        assertEquals(0, nativeVoicePeaks(emptyList(), 48).size)
    }

    @Test fun pressingPlayBypassesTheQueueOfVisibleVoicePreloads() = runTest {
        val pool = NativeVoiceTransfers()
        val loading = mutableListOf<Int>()
        val gate = CompletableDeferred<Unit>()
        val jobs = (1..3).map { id ->
            launch(start = CoroutineStart.UNDISPATCHED) {
                pool.access("voice-$id", background = true) { loading += id; gate.await() }
            }
        }
        try {
            assertEquals(listOf(1,2), loading)
            val player = launch(start = CoroutineStart.UNDISPATCHED) {
                pool.access("voice-3", background = false) { loading += 30 }
            }
            assertTrue(player.isCompleted)
            assertEquals(listOf(1,2,30), loading)
        } finally { gate.complete(Unit); jobs.joinAll() }
        assertEquals(listOf(1,2,30,3), loading)
    }

    @Test fun sameFileSerializesButCancellationDoesNotLeaveADeadLock() = runTest {
        val pool = NativeVoiceTransfers()
        val gate = CompletableDeferred<Unit>()
        val first = launch(start = CoroutineStart.UNDISPATCHED) {
            pool.access("session/id", background = true) { gate.await() }
        }
        val cancelled = launch(start = CoroutineStart.UNDISPATCHED) {
            pool.access("session/id", background = false) { fail("A cancelled waiter ran") }
        }
        cancelled.cancelAndJoin()
        var bytes = 0
        val player = launch(start = CoroutineStart.UNDISPATCHED) {
            pool.access("session/id", background = false) { bytes++ }
        }
        assertEquals(0, bytes)
        first.cancelAndJoin()
        player.join()
        assertEquals(1, bytes)
        pool.access("session/id", background = false) { bytes++ }
        assertEquals(2, bytes)
    }
}
