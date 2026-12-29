package dev.volna.messenger

/** Coalesce bursts per chat; a failed request stays pending, a late ACK cannot erase a newer ID. */
internal class NativeDeliveryQueue {
    private val pending = mutableMapOf<Long, Long>()
    @Synchronized fun received(chat: Long, message: Long) {
        if (chat > 0 && message > 0) pending[chat] = maxOf(pending[chat] ?: 0, message)
    }
    @Synchronized fun snapshot(): Map<Long, Long> = pending.toMap()
    @Synchronized fun acknowledged(chat: Long, message: Long) {
        if ((pending[chat] ?: Long.MAX_VALUE) <= message) pending.remove(chat)
    }
}

/** One reconnect scan per event stream. Interleave recovery with live receipts. */
internal class NativeDeliveryRecovery {
    private var version = -1
    private val pending = ArrayDeque<Long>()

    /** Returns true when more history can be fetched without waiting for a retry. */
    fun step(syncVersion: Int, unread: () -> List<Long>, recover: (Long) -> Unit): Boolean {
        if (version != syncVersion) {
            val chats = unread()
            pending.clear()
            pending.addAll(chats)
            version = syncVersion
        }
        val chat = pending.removeFirstOrNull() ?: return false
        try {
            recover(chat)
        } catch (problem: Exception) {
            if (problem !is NativeApiException || problem.status !in listOf(400, 403, 404)) {
                pending.addLast(chat)
                return false
            }
        }
        return pending.isNotEmpty()
    }
}

/** Retry a read receipt even if the user remains on the same visible message. */
internal suspend fun nativeSendReadReceipt(stillCurrent: () -> Boolean, send: suspend () -> Unit) {
    var backoff = 1_500L
    do {
        try {
            send()
            return
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (problem: NativeApiException) {
            if (problem.status < 500 && problem.status !in listOf(408, 429)) return
        } catch (_: java.io.IOException) {
            // The chat can remain visible offline, with no second scroll event.
        } catch (_: Exception) {
            return
        }
        kotlinx.coroutines.delay(backoff)
        backoff = minOf(backoff * 2, 30_000L)
    } while (stillCurrent())
}
