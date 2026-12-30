package dev.volna.messenger

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import org.json.JSONArray

internal data class NativeStory(
    val id: Long, val userId: Long, val name: String, val avatar: String?,
    val created: Long, val expires: Long, val text: String, val seen: Boolean,
    val fileId: String? = null, val mime: String = "", val size: Long = 0L
) {
    val video get() = mime.startsWith("video/")
    val duration get() = (text.length * 60L).coerceIn(7_000L, 60_000L)
}

private val storyMime = setOf("image/jpeg", "image/png", "image/webp", "video/mp4", "video/webm")
private val storyFileId = Regex("[a-f0-9]{48}")
private val storyAvatar = Regex("/api/files/[a-f0-9]{48}")

// Only accept the private /stories representation. Public profile posts
// have different visibility, expiration and storage rules.
internal fun parseNativeStories(input: JSONArray): List<NativeStory> = buildList<NativeStory> {
    for (i in 0 until input.length()) {
        val row = input.optJSONObject(i) ?: continue
        val id = row.optLong("id")
        val owner = row.optLong("user_id")
        val created = row.optLong("created")
        val expires = row.optLong("expires")
        if (id <= 0 || owner <= 0 || created <= 0 || expires <= created) continue
        val text = row.optString("text").takeUnless { row.isNull("text") }.orEmpty()
        val file = row.optJSONObject("attachment")
        val fileId = file?.optString("id")
        val mime = file?.optString("mime").orEmpty()
        val size = file?.optLong("size") ?: 0L
        if (file != null && (fileId == null || !storyFileId.matches(fileId) ||
                    mime !in storyMime || size !in 1L..(20L * 1024 * 1024))) continue
        if (file == null && text.isBlank()) continue
        add(NativeStory(id, owner, row.optString("name").ifBlank { "Пользователь" },
            row.optString("avatar_url").takeIf { storyAvatar.matches(it) }, created, expires, text,
            row.optBoolean("seen") || row.optInt("seen") == 1, fileId, mime, size))
    }
}.distinctBy { it.id }

// All mutations happen on the main thread. A token change disposes the
// entire instance. No story content or viewer position goes into savedState.
internal class NativeStoryFeed(val account: Long) {
    var rows by mutableStateOf(emptyList<NativeStory>())
        private set
    var current by mutableStateOf<Long?>(null)
        private set
    var revision by mutableStateOf(0L)
        private set
    private val seen = mutableSetOf<Long>()
    var pending by mutableStateOf<Map<Long, Long>>(emptyMap())
        private set
    var connections by mutableStateOf(0L)
        private set

    fun refresh() { revision++ }

    fun hide() {
        refresh()
        rows = emptyList()
        current = null
    }

    private fun setFeed(active: List<NativeStory>) {
        rows = active
        if (active.none { it.id == current }) current = null
    }

    fun replace(request: Long, fresh: List<NativeStory>, now: Long) {
        if (request != revision) return
        val valid = fresh.filter { it.expires > now }
        seen.retainAll(valid.mapTo(mutableSetOf()) { it.id })
        pending = pending.filterValues { it > now }
        // A receipt can race a GET that still says "unread".
        val ordered = valid.groupBy { it.userId }.values.flatMap { it.sortedBy(NativeStory::id) }
        setFeed(ordered.map { row ->
            if (row.seen) { seen.add(row.id); acknowledge(row.id) }
            if (row.id in seen || row.id in pending || row.userId == account) row.copy(seen = true) else row
        })
    }

    fun prune(now: Long) = setFeed(rows.filter { it.expires > now })

    fun remove(id: Long) {
        refresh()
        setFeed(rows.filterNot { it.id == id })
        seen.remove(id)
        acknowledge(id)
    }

    fun viewed(id: Long, now: Long) {
        val row = rows.firstOrNull { it.id == id } ?: return
        if (row.id != current || row.expires <= now || row.userId == account || row.seen) return
        pending = pending + (id to row.expires)
        markSeen(id)
    }

    fun acknowledge(id: Long) {
        if (id in pending) pending = pending - id
    }

    private fun markSeen(id: Long) {
        if (id <= 0) return
        seen.add(id)
        rows = rows.map { if (it.id == id) it.copy(seen = true) else it }
    }

    fun onSignal(event: NativeSessionSignal) {
        if (event.account != account) return
        when (event.type) {
            "story-seen" -> {
                acknowledge(event.seenStoryId)
                markSeen(event.seenStoryId)
            }
            "stories" -> if (event.deletedStoryId > 0) remove(event.deletedStoryId) else {
                // Publication, moderation or availability change. Don't keep
                // stale media visible while waiting for permission checks.
                refresh()
                setFeed(rows.filterNot { event.userId <= 0L || it.userId == event.userId })
            }
            "connected" -> { connections++; refresh() }
        }
    }

    fun open(author: Long) {
        val group = rows.filter { it.userId == author }
        current = (group.firstOrNull { !it.seen } ?: group.firstOrNull())?.id
    }

    fun close() { current = null }

    fun navigate(step: Int) {
        val i = rows.indexOfFirst { it.id == current }
        if (i < 0 || i + step < 0) return
        current = rows.getOrNull(i + step)?.id
    }
}
