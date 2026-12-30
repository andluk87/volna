package dev.volna.messenger

import androidx.compose.runtime.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

internal data class NativeMediaPage(val items: List<VolnaMessage>, val before: String?, val after: String?, val hasBefore: Boolean, val hasAfter: Boolean)
internal fun isTimelineMedia(m: VolnaMessage) = !m.deleted && m.expressionKind == null && (m.attachmentMime?.startsWith("image/") == true || m.attachmentMime?.startsWith("video/") == true)
// Keep chronological slots and server cursors intact, even when a page splits an album.
// A comparator that compares albumOrder inside one album but id otherwise is not transitive.
internal fun nativeAlbumOrder(messages: List<VolnaMessage>): List<VolnaMessage> {
    if (messages.size < 2 || messages.none { it.albumId != null && it.albumOrder != null }) return messages
    val slots = mutableMapOf<Pair<Long, String>, MutableList<Int>>()
    messages.forEachIndexed { index, row ->
        row.albumId?.let { slots.getOrPut(row.chatId to it) { mutableListOf() }.add(index) }
    }
    val ordered = messages.toMutableList()
    for (indices in slots.values) {
        if (indices.size < 2 || indices.any { messages[it].albumOrder == null }) continue
        val rows = indices.map { messages[it] }.sortedBy { it.albumOrder }
        indices.forEachIndexed { i, index -> ordered[index] = rows[i] }
    }
    return ordered
}

internal class NativeMediaWindow(initial: VolnaMessage, seed: List<VolnaMessage>, private val token: String, private val api: NativeApi, private val scopeAlbum: Boolean = false, private val fetchPage: (suspend (String,String?) -> NativeMediaPage)? = null) {
    var items by mutableStateOf(nativeAlbumOrder((listOf(initial) + seed).filter { it.chatId == initial.chatId && (!scopeAlbum || initial.albumId == null || it.albumId == initial.albumId) && isTimelineMedia(it) }.distinctBy { it.id }.sortedBy { it.id })); private set
    var selected by mutableStateOf(initial.id)
    var before by mutableStateOf<String?>(null); private set
    var after by mutableStateOf<String?>(null); private set
    var hasBefore by mutableStateOf(false); private set
    var hasAfter by mutableStateOf(false); private set
    var ready by mutableStateOf(false); private set
    var denied by mutableStateOf(false); private set
    var error by mutableStateOf(""); private set
    var loading by mutableStateOf(false); private set
    private val pending = mutableSetOf<String>()
    private val removed = mutableSetOf<Long>()
    private val pendingUpdates = mutableMapOf<Long, VolnaMessage>()
    private val chat = initial.chatId
    private val anchor = initial.id
    private val album = initial.albumId.takeIf { scopeAlbum }
    val index get() = items.indexOfFirst { it.id == selected }
    val current get() = items.firstOrNull { it.id == selected }
    val complete get() = ready && !hasBefore && !hasAfter
    suspend fun load(direction: String = "around") {
        if (denied || direction in pending || direction == "before" && !hasBefore || direction == "after" && !hasAfter) return
        pending.add(direction); loading = true
        try {
            val cursor=if(direction=="before")before else if(direction=="after")after else null
            val page = if(fetchPage!=null)fetchPage.invoke(direction,cursor) else withContext(Dispatchers.IO) { if (album != null) api.albumMedia(token, chat, album) else api.mediaPage(token, chat, if(direction=="around") selected else anchor, direction,cursor) }
            if (denied) return
            // A response started before an edit must not expose the old, unmasked item.
            val rows = page.items.filter { it.id !in removed }.map { pendingUpdates[it.id] ?: it }
            val merged = if (direction == "around") rows else items + rows
            items = nativeAlbumOrder(merged.distinctBy { it.id }.sortedBy { it.id })
            if (direction != "after") { before = page.before; hasBefore = page.hasBefore }
            if (direction != "before") { after = page.after; hasAfter = page.hasAfter }
            ready = true; error = ""
            if (items.none { it.id == selected }) selected = items.firstOrNull()?.id ?: 0
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
        catch (problem: Exception) { error = problem.message ?: "Не удалось загрузить медиа"; if (problem is NativeApiException && problem.status in listOf(401,403,404)) { deny() } }
        finally {
            pending.remove(direction)
            loading = pending.isNotEmpty()
            if (!loading) pendingUpdates.clear()
        }
    }
    fun update(m: VolnaMessage) {
        if (denied || m.chatId != chat || m.id in removed) return
        if (!isTimelineMedia(m)) { remove(m.id); return }
        if (album != null && m.albumId != album) return
        if (pending.isNotEmpty()) pendingUpdates[m.id] = m
        // Keep the loaded range contiguous; new messages outside it are fetched through the cursor.
        if (items.any { it.id == m.id } || !hasAfter) items = nativeAlbumOrder((items.filter { it.id != m.id } + m).sortedBy { it.id })
    }
    fun remove(id: Long) { val old = items.indexOfFirst { it.id == id }; removed.add(id); items = items.filter { it.id != id }; if (selected == id) selected = items.getOrNull(old.coerceAtMost(items.lastIndex))?.id ?: 0 }
    fun deny() { items = emptyList(); denied = true; error = "Медиа недоступно: доступ к истории изменился" }
}
internal fun nativeMediaDate(value: String): String = try { java.time.Instant.parse(value).atZone(java.time.ZoneId.systemDefault()).format(java.time.format.DateTimeFormatter.ofPattern("d MMM yyyy, HH:mm",java.util.Locale("ru"))) }catch(_:Exception){value}
