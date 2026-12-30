package dev.volna.messenger

import android.content.Context
import coil.imageLoader
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.sync.withPermit
import java.io.File
import java.util.UUID
import java.security.MessageDigest

// Keep authorization boundaries even when the same file is forwarded into another chat.
private fun mediaOwner(token: String): String {
    val account = NativeCredentials.accountId(token)
    if (account > 0) return account.toString()
    val digest = MessageDigest.getInstance("SHA-256").digest(token.toByteArray())
    return "session-" + digest.joinToString("") { "%02x".format(it.toInt() and 255) }
}

private fun mediaRoot(context: Context, owner: String) = File(context.cacheDir, "attachments/media/$owner")
private fun previewPrefix(owner: String, chatId: Long? = null, messageId: Long? = null) =
    "history/$owner/" + (chatId?.let { "$it/" } ?: "") + (messageId?.let { "$it/" } ?: "")

internal fun nativeMediaPreviewKey(token: String, message: VolnaMessage) =
    previewPrefix(mediaOwner(token), message.chatId, message.id) + message.attachmentId

internal fun nativeMediaFile(context: Context, token: String, message: VolnaMessage): File {
    val id = requireNotNull(message.attachmentId)
    require(id.matches(Regex("[a-zA-Z0-9_-]{1,96}"))) { "Некорректное вложение" }
    val raw = message.attachmentName.orEmpty().replace(Regex("""[\\/\p{Cntrl}]"""), "_").trim().trim('.')
    val name = raw.takeIf { it.isNotBlank() && it.toByteArray().size <= 200 && !it.endsWith(".part") }
        ?: ("Медиа." + raw.substringAfterLast('.', "bin").filter(Char::isLetterOrDigit).take(10).ifBlank { "bin" })
    return File(mediaRoot(context, mediaOwner(token)), "${message.chatId}/${message.id}/$id/$name")
}

// Sharing a transfer is independent of which screen requested it first. Disposing a list
// cell must not cancel an open viewer; abandoning the last consumer cancels OkHttp.
internal class NativeMediaTransfers(private val maxBytes: Long = 100L * 1024 * 1024) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private class Transfer(val task: Deferred<File>, var readers: Int = 0)
    private val transfers = mutableMapOf<File, Transfer>()
    private val active = Semaphore(4)
    private val background = Semaphore(1)
    private val disk = Mutex()
    private val indexes = mutableMapOf<File, Index>()

    // Index once after process start. Cache hits don't walk the filesystem or sort files.
    private class Index(root: File) {
        private val sizes = LinkedHashMap<File, Long>()
        private var bytes = 0L
        init {
            root.walkTopDown().filter { it.isFile }.sortedBy { it.lastModified() }.forEach {
                if (it.name.endsWith(".part")) {
                    if (System.currentTimeMillis() - it.lastModified() > 3_600_000L) it.delete()
                } else touch(it)
            }
        }
        fun touch(file: File) {
            bytes -= sizes.remove(file) ?: 0L
            val length = file.length()
            if (length > 0) { sizes[file] = length; bytes += length }
        }
        fun forget(directory: File) {
            val cursor = sizes.iterator()
            while (cursor.hasNext()) {
                val (file, length) = cursor.next()
                if (file.toPath().startsWith(directory.toPath())) {
                    cursor.remove()
                    bytes -= length
                }
            }
        }
        fun trim(maxBytes: Long, keep: File) {
            val cursor = sizes.iterator()
            while ((bytes > maxBytes || sizes.size > 512) && cursor.hasNext()) {
                val (file, length) = cursor.next()
                if (file != keep && (!file.exists() || file.delete())) {
                    cursor.remove()
                    bytes -= length
                    file.parentFile?.delete()
                    file.parentFile?.parentFile?.delete()
                }
            }
        }
    }

    private fun valid(file: File, expected: Long): Boolean {
        val size = file.length()
        return size > 0 && (expected <= 0 || expected == size) && file.isFile
    }

    private fun remember(root: File, file: File) {
        val index = indexes.getOrPut(root) { Index(root) }
        file.setLastModified(System.currentTimeMillis())
        index.touch(file)
        index.trim(maxBytes, file)
    }

    private suspend fun retrieve(
        root: File, target: File, expected: Long, prefetch: Boolean, preview: File?, download: suspend (File) -> Boolean
    ): File {
        disk.withLock {
            currentCoroutineContext().ensureActive()
            if (valid(target, expected)) {
                remember(root, target)
                return target
            }
            if (preview != null && valid(preview, 0)) {
                remember(root, preview)
                return preview
            }
            // Scan before creating any temporary files, including those of concurrent jobs.
            indexes.getOrPut(root) { Index(root) }
        }
        suspend fun runTransfer() = active.withPermit {
            val temp = File((preview ?: target).parentFile, "${UUID.randomUUID()}.part")
            try {
                temp.parentFile?.mkdirs()
                val rendition = download(temp)
                disk.withLock {
                    currentCoroutineContext().ensureActive()
                    val destination = if (rendition) requireNotNull(preview) else target
                    check(valid(temp, if (rendition) 0L else expected)) { "Вложение загружено не полностью" }
                    destination.parentFile?.mkdirs()
                    check(temp.renameTo(destination)) { "Не удалось сохранить вложение" }
                    remember(root, destination)
                    destination
                }
            } finally { temp.delete() }
        }
        return if (prefetch) background.withPermit { runTransfer() } else runTransfer()
    }

    suspend fun load(root: File, target: File, expected: Long, prefetch: Boolean = false, download: suspend (File) -> Unit): File =
        loadVariant(root, target, expected, prefetch, null) { download(it); false }

    suspend fun loadPreview(root: File, target: File, expected: Long, prefetch: Boolean, download: suspend (File) -> Boolean): File {
        // The extra directory is a sibling of the attachment ID. A user-provided
        // filename cannot collide with it. Both variants share one eviction policy.
        val attachment = requireNotNull(target.parentFile)
        val preview = File(attachment.parentFile, ".preview-v1/${attachment.name}")
        return loadVariant(root, target, expected, prefetch, preview, download)
    }

    private suspend fun loadVariant(
        root: File, target: File, expected: Long, prefetch: Boolean, preview: File?, download: suspend (File) -> Boolean
    ): File {
        val key = preview ?: target
        val transfer = synchronized(transfers) {
            transfers.getOrPut(key) {
                Transfer(scope.async(start = CoroutineStart.LAZY) { retrieve(root, target, expected, prefetch, preview, download) })
            }.also { it.readers++ }
        }
        try { return transfer.task.await() }
        finally {
            synchronized(transfers) {
                if (--transfer.readers == 0) {
                    transfers.remove(key, transfer)
                    transfer.task.cancel()
                }
            }
        }
    }

    suspend fun evict(root: File, directory: File) = withContext(Dispatchers.IO) {
        disk.withLock {
            synchronized(transfers) {
                val matching = transfers.keys.filter { it.toPath().startsWith(directory.toPath()) }
                for (file in matching) transfers.remove(file)?.task?.cancel()
            }
            directory.deleteRecursively()
            if (directory == root) indexes.remove(root) else indexes[root]?.forget(directory)
        }
    }

    fun launchCleanup(clean: suspend () -> Unit) { scope.launch { clean() } }
}

private val nativeTransfers = NativeMediaTransfers()
private fun mediaRootOf(file: File) = requireNotNull(file.parentFile?.parentFile?.parentFile?.parentFile)

internal suspend fun cachedNativeMedia(context: Context, token: String, message: VolnaMessage, api: NativeApi, prefetch: Boolean = false): File =
    withContext(Dispatchers.IO) {
        check(!message.deleted && message.id > 0) { "Вложение недоступно" }
        val target = nativeMediaFile(context, token, message)
        nativeTransfers.load(mediaRootOf(target), target, message.attachmentSize, prefetch) { api.downloadMedia(token, message, it) }
    }

internal fun nativeHasPhotoPreview(message: VolnaMessage): Boolean =
    message.expressionKind == null && message.attachmentSize in (192L * 1024)..(32L * 1024 * 1024) &&
        when (message.attachmentMime) {
            "image/jpeg", "image/jpg", "image/png", "image/webp" -> true
            else -> false
        }

// This entry point is only for thumbnails. The viewer, save and share actions
// always use cachedNativeMedia and will never see preview bytes as the original.
internal suspend fun cachedNativePreview(context: Context, token: String, message: VolnaMessage, api: NativeApi, prefetch: Boolean = false): File {
    require(message.attachmentMime?.startsWith("image/") == true) { "Вложение не является фото" }
    if (!nativeHasPhotoPreview(message)) return cachedNativeMedia(context, token, message, api, prefetch)
    return withContext(Dispatchers.IO) {
        check(!message.deleted && message.id > 0) { "Вложение недоступно" }
        val original = nativeMediaFile(context, token, message)
        nativeTransfers.loadPreview(mediaRootOf(original), original, message.attachmentSize, prefetch) { temp ->
            api.downloadMedia(token, message, temp, preview = true)
        }
    }
}

// The server has acknowledged the attachment. Copy its bytes from the durable outbox before
// that entry is removed. A cache miss or low disk space must never turn success into a retry.
internal suspend fun seedNativeMedia(context: Context, token: String, message: VolnaMessage, source: File) {
    if (message.deleted || message.id <= 0 || message.attachmentMime?.startsWith("image/") != true) return
    try {
        withContext(Dispatchers.IO) {
            val target = nativeMediaFile(context, token, message)
            nativeTransfers.load(mediaRootOf(target), target, message.attachmentSize) { source.copyTo(it) }
        }
    } catch (e: CancellationException) { currentCoroutineContext().ensureActive() }
    catch (_: Exception) { /* Reload from the authorized message when needed. */ }
}

private suspend fun evictMediaOwner(context: Context, owner: String, chatId: Long?, messageId: Long?) {
    val root = mediaRoot(context, owner)
    val chat = chatId?.let { File(root, it.toString()) } ?: root
    nativeTransfers.evict(root, messageId?.let { File(chat, it.toString()) } ?: chat)
    val prefix = previewPrefix(owner, chatId, messageId)
    context.imageLoader.memoryCache?.let { cache ->
        cache.keys.filter { it.key.startsWith(prefix) }.forEach { cache.remove(it) }
    }
}

internal suspend fun evictNativeMedia(context: Context, token: String, chatId: Long, messageId: Long? = null) =
    evictMediaOwner(context, mediaOwner(token), chatId, messageId)

internal fun invalidateNativeMedia(context: Context, account: Long, chatId: Long? = null, messageId: Long? = null) {
    val app = context.applicationContext
    nativeTransfers.launchCleanup { evictMediaOwner(app, account.toString(), chatId, messageId) }
}
