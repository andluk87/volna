package dev.volna.messenger

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.util.zip.ZipInputStream
import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Test

class NativeZipExportTest {
    private val first = VolnaMessage(50, 1, "Автор", "", "", false, "пример.jpg", "a".repeat(48), "image/jpeg",
        attachmentSize = 4, albumId = "album", chatId = 24, albumOrder = 1)
    private val second = first.copy(id = 51, attachmentId = "b".repeat(48), albumOrder = 0)
    private val rows = listOf(first, second)

    @Test fun sanitizesProtectedWindowsPathsDuplicatesControlsAndBidi() {
        val unsafe = listOf("../x.png", "C:\\private\\file.exe", "/root", "photo\u202egpj.exe", "CON", "a\u0000b")
        for (raw in unsafe) {
            val name = nativeZipName(0, raw)
            assertTrue(name.startsWith("01 - "))
            assertFalse(name.any { it in "/\\:\u0000\u202e" })
            assertNotEquals(name, nativeZipName(1, raw))
        }
        val truncated = nativeZipName(3, "💡".repeat(75) + ".webm")
        assertTrue(truncated.endsWith(".webm"))
        assertTrue(truncated.toByteArray().size < 256)
    }

    @Test fun filtersDeletedOrBrokenRowsAndPreservesAlbumOrder() {
        val invalid = listOf(first.copy(id = 52, deleted = true), second.copy(id = 53, expressionKind = "sticker"),
            first.copy(id = 54, attachmentId = "../x"), first.copy(id = -1))
        assertEquals(listOf(second, first), nativeZipRows(rows + first + invalid))
    }

    @Test fun staleSelectionMayNotBypassAChangedSpoilerOrDeletion() {
        val states = mapOf(first.id to NativeMediaState(true, 1), second.id to NativeMediaState(false, 0))
        assertFalse(nativeZipAllowed(rows, states, emptySet()))
        assertFalse(nativeZipAllowed(rows, states, setOf(second.id)))
        assertTrue(nativeZipAllowed(rows, states, setOf(first.id)))
        assertFalse(nativeZipAllowed(rows, states - second.id, setOf(first.id, second.id)))
    }

    @Test fun streamsOriginalBytesInOrderAndReportsProgress() = runBlocking {
        val destination = ByteArrayOutputStream()
        val progress = mutableListOf<Pair<Int, Long>>()
        val original = mapOf(first.id to byteArrayOf(0, 0, 1, 2), second.id to byteArrayOf(-1, 4, 8, 2))
        nativeWriteZip(rows, destination, { index, bytes -> progress.add(index to bytes) }) { row, consume ->
            consume(original.getValue(row.id).inputStream())
        }
        assertEquals(listOf(1 to 4L, 2 to 8L), progress)
        ZipInputStream(ByteArrayInputStream(destination.toByteArray())).use { zip ->
            rows.forEachIndexed { index, row ->
                assertEquals(nativeZipName(index, row.attachmentName), zip.nextEntry.name)
                assertArrayEquals(original.getValue(row.id), zip.readBytes())
            }
            assertNull(zip.nextEntry)
        }
    }

    @Test fun rejectsShortOrOversizedResponsesAndHonorsCancellation() = runBlocking {
        for (size in listOf(0, 3, 5)) {
            val result = runCatching {
                nativeWriteZip(rows, ByteArrayOutputStream(), { _, _ -> }) { _, consume ->
                    consume(ByteArray(size).inputStream())
                }
            }
            assertTrue(result.isFailure)
        }
        var started = 0
        val task = launch {
            nativeWriteZip(rows, ByteArrayOutputStream(), { _, _ -> cancel() }) { _, consume ->
                started++
                consume(ByteArray(4).inputStream())
            }
        }
        task.join()
        assertTrue(task.isCancelled)
        assertEquals(1, started)
    }
}
