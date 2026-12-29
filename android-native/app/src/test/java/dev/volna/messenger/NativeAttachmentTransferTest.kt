package dev.volna.messenger

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.test.runTest
import okio.Buffer
import org.junit.Assert.*
import org.junit.Test
import java.io.EOFException
import java.io.File

class NativeAttachmentTransferTest {
    @Test fun twoWorkersRetainOrderAndSkipExistingReceipts() = runTest {
        val receipts = mutableMapOf(2 to "file-2")
        val chosen = (0..5).toList()
        val finished = mutableListOf<Int>()
        var active = 0
        var peak = 0
        nativeUploadQueue(chosen.filterNot { it in receipts }) { i ->
            peak = maxOf(peak, ++active)
            delay(if (i == 0) 100 else 10)
            active--
            receipts[i] = "file-$i"
            finished.add(i)
        }
        assertEquals(2, peak)
        assertFalse(2 in finished)
        assertEquals(1, finished.first())
        assertEquals(chosen.map { "file-$it" }, chosen.map { receipts.getValue(it) })
    }

    @Test fun failureStopsNewTransfersAndLetsTheOtherOneSaveItsReceipt() = runTest {
        val started = mutableListOf<Int>()
        val persisted = mutableListOf<Int>()
        val both = CompletableDeferred<Unit>()
        val result = runCatching {
            nativeUploadQueue(listOf(0, 1, 2)) { index ->
                started.add(index)
                if (index == 0) {
                    both.await()
                    error("offline")
                }
                both.complete(Unit)
                delay(10)
                persisted.add(index)
            }
        }
        assertEquals("offline", result.exceptionOrNull()?.message)
        assertEquals(listOf(0, 1), started)
        assertEquals(listOf(1), persisted)
    }

    @Test fun streamingBodyReopensOnRetryAndFailsIfTheFileShrinks() {
        val file = File.createTempFile("volna-upload-", ".bin")
        try {
            val input = ByteArray(170_123) { (it % 253).toByte() }
            file.writeBytes(input)
            val payload = NativeUploadPayload(file, "sample.bin", "application/octet-stream", file.length())
            val counts = mutableListOf<Long>()
            val body = NativeUploadBody(payload, null) { sent, _ -> counts.add(sent) }
            repeat(2) {
                val output = Buffer()
                body.writeTo(output)
                assertArrayEquals(input, output.readByteArray())
                assertEquals(payload.length, counts.last())
            }
            file.writeText("interrupted")
            assertTrue(runCatching { body.writeTo(Buffer()) }.exceptionOrNull() is EOFException)
            assertTrue(counts.last() < payload.length)
        } finally { file.delete() }
    }
}
