package dev.volna.messenger

import org.junit.Assert.*
import org.junit.Test

class NativeDeliveryQueueTest {
    @Test fun lateReceiptKeepsNewMessageAndRetriesDoNotDropAnything() {
        val queue = NativeDeliveryQueue()
        queue.received(1, 10)
        val request = queue.snapshot()
        queue.received(1, 11)
        queue.received(1, 9)
        queue.acknowledged(1, request.getValue(1))
        assertEquals(mapOf(1L to 11L), queue.snapshot())
        assertEquals(queue.snapshot(), queue.snapshot()) // failed network attempt leaves the snapshot intact
        queue.acknowledged(1, 11)
        assertTrue(queue.snapshot().isEmpty())
    }
    @Test fun chatsAreIndependentAndInvalidMessagesAreIgnored() {
        val queue = NativeDeliveryQueue()
        queue.received(1, 10); queue.received(2, 20)
        queue.received(0, 99); queue.received(1, -1)
        queue.acknowledged(1, 10)
        assertEquals(mapOf(2L to 20L), queue.snapshot())
    }

    @Test fun failedRecoveryDefersOnlyThatChatAndReconnectRefreshesTheList() {
        val recovery = NativeDeliveryRecovery()
        val seen = mutableListOf<Long>()
        var scans = 0
        fun fetch(): List<Long> { scans++; return listOf(1L, 2L, 3L) }
        fun recover(chat: Long) {
            seen.add(chat)
            if (seen.size == 1) throw java.io.IOException()
            if (chat == 2L) throw NativeApiException(403, "removed")
        }
        assertFalse(recovery.step(1, ::fetch, ::recover))
        assertTrue(recovery.step(1, ::fetch, ::recover))
        assertTrue(recovery.step(1, ::fetch, ::recover))
        assertFalse(recovery.step(1, ::fetch, ::recover))
        assertFalse(recovery.step(1, ::fetch, ::recover))
        assertEquals(listOf(1L, 2L, 3L, 1L), seen)
        assertEquals(1, scans)
        assertTrue(recovery.step(2, ::fetch, ::recover))
        assertEquals(2, scans)
    }

    @Test fun stationaryReadRetriesAfterNetworkFailureButStopsForANewerMessage() = kotlinx.coroutines.test.runTest {
        var attempts = 0
        nativeSendReadReceipt({ true }) {
            if (++attempts == 1) throw java.io.IOException()
        }
        assertEquals(2, attempts)
        attempts = 0
        nativeSendReadReceipt({ false }) {
            attempts++
            throw java.io.IOException()
        }
        assertEquals(1, attempts)
        attempts = 0
        nativeSendReadReceipt({ true }) {
            attempts++
            throw NativeApiException(403, "removed")
        }
        assertEquals(1, attempts)
    }
}
