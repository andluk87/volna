package dev.volna.messenger

import kotlinx.coroutines.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.concurrent.atomic.AtomicInteger

class NativeMediaCacheTest {
    @get:Rule val folder = TemporaryFolder()
    private fun file(i: Int) = File(folder.root, "chat/$i/item/picture.png")

    @Test fun sharingContinuesAfterOneScreenClosesAndLastSubscriberCancels() = runBlocking {
        val transfers = NativeMediaTransfers()
        val fetches = AtomicInteger()
        val started = CompletableDeferred<Unit>()
        val resume = CompletableDeferred<Unit>()
        suspend fun request() = transfers.load(folder.root, file(1), 3) {
            fetches.incrementAndGet()
            started.complete(Unit)
            resume.await()
            it.writeText("one")
        }
        val thumbnail = async { request() }
        withTimeout(3_000) { started.await() }
        val viewer = async(start = CoroutineStart.UNDISPATCHED) { request() }
        thumbnail.cancelAndJoin()
        resume.complete(Unit)
        assertEquals("one", viewer.await().readText())
        assertEquals("one", request().readText())
        assertEquals(1, fetches.get())
        val running = CompletableDeferred<Unit>()
        val stopped = CompletableDeferred<Unit>()
        val abandoned = launch {
            transfers.load(folder.root, file(2), 3) {
                try { running.complete(Unit); awaitCancellation() }
                finally { stopped.complete(Unit) }
            }
        }
        withTimeout(3_000) { running.await() }
        abandoned.cancelAndJoin()
        withTimeout(3_000) { stopped.await() }
        assertFalse(file(2).exists())
    }

    @Test fun invalidatedDownloadCannotRecreateFileOrDeleteAnotherMessage() = runBlocking {
        val transfers = NativeMediaTransfers()
        val ready = CompletableDeferred<Unit>()
        val release = CompletableDeferred<Unit>()
        val done = CompletableDeferred<Unit>()
        val first = async {
            transfers.load(folder.root, file(1), 1) {
                it.writeText("a")
                ready.complete(Unit)
                withContext(NonCancellable) { release.await(); done.complete(Unit) }
            }
        }
        withTimeout(3_000) { ready.await() }
        transfers.load(folder.root, file(2), 1) { it.writeText("b") }
        transfers.evict(folder.root, File(folder.root, "chat/1"))
        release.complete(Unit)
        withTimeout(3_000) { done.await(); first.join() }
        assertTrue(first.isCancelled)
        assertFalse(file(1).exists())
        assertEquals("b", file(2).readText())
    }

    @Test fun boundedTransfersPreserveForegroundCapacity() = runBlocking {
        val transfers = NativeMediaTransfers()
        val release = CompletableDeferred<Unit>()
        val active = AtomicInteger()
        val peak = AtomicInteger()
        val reached = CompletableDeferred<Unit>()
        val workers = (1..15).map { i ->
            launch {
                transfers.load(folder.root, file(i), 1, prefetch = i <= 8) {
                    val count = active.incrementAndGet()
                    peak.updateAndGet { maxOf(it,count) }
                    if (count == 4) reached.complete(Unit)
                    release.await()
                    it.writeText("x")
                    active.decrementAndGet()
                }
            }
        }
        withTimeout(4_000) { reached.await() }
        release.complete(Unit)
        workers.joinAll()
        assertEquals(4, peak.get())
    }

    @Test fun budgetEvictsLeastRecentlyReadAndTruncatedWritesAreNeverPublished() = runBlocking {
        val transfers = NativeMediaTransfers(6)
        var calls = 0
        suspend fun load(i: Int) = transfers.load(folder.root, file(i), 3) { calls++; it.writeText("abc") }
        load(1); load(2); load(1); load(3)
        assertTrue(file(1).exists())
        assertFalse(file(2).exists())
        assertEquals(3, calls)
        file(1).writeText("a")
        assertEquals("abc", load(1).readText())
        assertEquals(4, calls)
        val short = runCatching { transfers.load(folder.root, file(4), 3) { it.writeText("x") } }
        assertTrue(short.isFailure)
        assertFalse(file(4).exists())
        assertFalse(folder.root.walk().any { it.name.endsWith(".part") })
    }

    @Test fun nearbyPrefetchSkipsVisibleItemsAndLimitsCountAndBytes() {
        val rows = (1..12).map { n ->
            NativeChatEvent(listOf(VolnaMessage(n.toLong(),1,"","","",false,"image","a".repeat(48),
                if (n == 4) "video/mp4" else "image/jpeg", attachmentSize = if (n == 9) 4_000_000L else 1_000_000L)))
        }
        assertEquals(listOf(3L, 10L), nativeUpcomingPhotos(rows, 4, 7).map { it.id })
        assertTrue(nativeUpcomingPhotos(rows, 0, rows.lastIndex).isEmpty())
        assertTrue(nativeUpcomingPhotos(emptyList(), 0, 0).isEmpty())
    }
}
