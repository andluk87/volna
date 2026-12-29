package dev.volna.messenger

import android.content.Context
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Stop scheduling on error but keep receipts from transfers already in flight. */
internal suspend fun nativeUploadQueue(indices: List<Int>, upload: suspend (Int) -> Unit): Unit = coroutineScope {
    val iterator = indices.iterator()
    val gate = Mutex()
    var failure: Exception? = null
    val workers = List(minOf(2, indices.size)) {
        async {
            while (true) {
                ensureActive()
                val next = gate.withLock {
                    if (failure != null || !iterator.hasNext()) null else iterator.next()
                } ?: break
                try { upload(next) }
                catch (cancelled: CancellationException) { throw cancelled }
                catch (problem: Exception) {
                    gate.withLock { if (failure == null) failure = problem }
                    break
                }
            }
        }
    }
    workers.awaitAll()
    failure?.let { throw it }
}

/** At most one decoded photo, two network transfers. Freeze each upload ID before sending messages. */
internal class NativeAttachmentTransfer(
    private val context: Context,
    private val batch: NativeAttachmentBatch,
    private val files: List<NativeSelectedAttachment>,
    private val session: String,
    private val api: NativeApi,
    private val report: (NativeUploadProgress) -> Unit
) {
    private val conversion = Mutex()
    private val receipt = Mutex()
    private val bodies = mutableMapOf<Int, NativeUploadPayload>()
    private val parts = batch.uploads.keys.associateWith { NativeUploadPart(done = true) }.toMutableMap()

    private fun update(index: Int, part: NativeUploadPart) {
        parts[index] = part
        report(NativeUploadProgress(index, part.sent, part.total, parts = parts.toMap()))
    }

    suspend fun upload(indices: List<Int>) = coroutineScope {
        nativeUploadQueue(indices) { i ->
            update(i, NativeUploadPart())
            val body = bodies[i] ?: conversion.withLock {
                withContext(Dispatchers.IO) { nativeUploadPayload(files[i], batch.voiceFile) }
            }.also { bodies[i] = it }
            update(i, NativeUploadPart(total = body.length))
            val id = api.uploadTracked(session, body) { sent, total ->
                // OkHttp invokes progress on its worker. Publish snapshots on the caller's Main scope.
                launch {
                    if (parts[i]?.done != true) update(i, NativeUploadPart(sent, total))
                }
            }
            receipt.withLock {
                batch.uploads[i] = id
                withContext(Dispatchers.IO) { NativeAttachmentOutbox.save(context, batch) }
            }
            update(i, NativeUploadPart(body.length, body.length, done = true))
        }
    }

    suspend fun seedPhotos(messages: List<VolnaMessage>) {
        for (message in messages) {
            if (message.deleted || message.senderId != batch.account || message.chatId != batch.chatId ||
                message.attachmentMime?.startsWith("image/") != true) continue
            val index = batch.uploads.entries.firstOrNull { it.value == message.attachmentId }?.key ?: continue
            val source = bodies[index]?.file ?: withContext(Dispatchers.IO) {
                val file = files[index]
                val original = java.io.File(requireNotNull(file.uri.path))
                if (file.optimizePhoto) existingNativePhoto(original) ?: original else original
            } ?: continue
            seedNativeMedia(context, session, message, source)
        }
    }
}
