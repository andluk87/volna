package dev.volna.messenger

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit

// Local files do not need a binder round trip on every display frame. The
// next sample normally arrives after 160 ms. Freeze if the player stalls.
internal fun nativeVoiceFrame(anchorMs: Int, elapsedMs: Long, speed: Float, durationMs: Int): Int {
    val delta = (elapsedMs.coerceIn(0L, 200L) * speed).toLong()
    return (anchorMs.toLong() + delta).coerceIn(0L, durationMs.coerceAtLeast(0).toLong()).toInt()
}

internal fun nativeVoiceFraction(x: Float, width: Int): Float =
    if (width <= 0 || !x.isFinite()) 0f else (x / width).coerceIn(0f, 1f)

internal fun nativeVoiceTime(milliseconds: Int): String {
    val seconds = milliseconds.coerceAtLeast(0) / 1000
    return (seconds / 60).toString().padStart(2, '0') + ":" + (seconds % 60).toString().padStart(2, '0')
}

// A peak, rather than a single sample, keeps brief sounds visible on a
// narrow screen. Run only on waveform/layout changes, never per frame.
internal fun nativeVoicePeaks(wave: List<Float>, requested: Int): FloatArray {
    if (wave.isEmpty()) return floatArrayOf()
    val count = requested.coerceIn(1, wave.size)
    return FloatArray(count) { index ->
        var peak = .07f
        for (i in index * wave.size / count until (index + 1) * wave.size / count) {
            val value = wave[i]
            if (value.isFinite()) peak = maxOf(peak, value.coerceAtMost(1f))
        }
        peak
    }
}

/** Limit speculative downloads without queuing a tap behind unrelated messages. */
internal class NativeVoiceTransfers {
    private class Entry(val mutex: Mutex = Mutex(), var users: Int = 0)
    private val transfers = mutableMapOf<String, Entry>()
    private val preload = Semaphore(2)

    suspend fun <T> access(key: String, background: Boolean, block: suspend () -> T): T {
        // Obtain the preload permit before the file lock so a pending preload
        // does not prevent the user from starting that very same recording.
        if (background) return preload.withPermit { exclusive(key, block) }
        return exclusive(key, block)
    }

    private suspend fun <T> exclusive(key: String, block: suspend () -> T): T {
        val entry = synchronized(transfers) {
            transfers.getOrPut(key) { Entry() }.also { it.users++ }
        }
        try {
            return entry.mutex.withLock { block() }
        } finally {
            synchronized(transfers) {
                if (--entry.users == 0) transfers.remove(key)
            }
        }
    }
}
