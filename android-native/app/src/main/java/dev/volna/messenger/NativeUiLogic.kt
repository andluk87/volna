package dev.volna.messenger

import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

internal fun nativeChatFilter(chat: VolnaChat, filter: String): Boolean = when (filter) {
    "archived" -> chat.archived
    "unread" -> !chat.archived && (chat.unread > 0 || chat.manualUnread)
    "direct" -> !chat.archived && chat.kind in listOf("direct", "saved")
    "group", "channel" -> !chat.archived && chat.kind == filter
    else -> !chat.archived
}

internal fun nativeSameAuthor(previous: VolnaMessage?, current: VolnaMessage): Boolean {
    if (previous == null || previous.deleted || current.deleted || previous.senderId != current.senderId) return false
    return runCatching { val gap = Instant.parse(current.createdAt).epochSecond - Instant.parse(previous.createdAt).epochSecond; gap in 0..300 }.getOrDefault(false)
}
internal fun nativeClock(value: String): String = runCatching { DateTimeFormatter.ofPattern("HH:mm", Locale("ru")).withZone(ZoneId.systemDefault()).format(Instant.parse(value)) }.getOrDefault("")
internal fun nativeDay(value: String): String = runCatching { DateTimeFormatter.ofPattern("d MMMM", Locale("ru")).withZone(ZoneId.systemDefault()).format(Instant.parse(value)) }.getOrDefault("")
internal fun nativeShouldFollow(lastVisible: Int, previousCount: Int, sender: Long, me: Long?): Boolean = sender == me || lastVisible >= previousCount - 2

/** Gesture thresholds are expressed in dp; tap recording remains supported. */
internal class NativeVoiceGesture {
    var cancelled = false; private set
    var locked = false; private set
    fun move(x: Float, y: Float) {
        if (locked || cancelled) return
        if (x <= -80f) cancelled = true else if (y <= -72f) locked = true
    }
    fun release(heldMs: Long): String = when { cancelled -> "cancel"; locked || heldMs < 250 -> "lock"; else -> "send" }
}

/** A poll may finish after a live event, an edit, clearing history or loading an older page. */
internal fun nativeMergeHistory(
    requested: List<VolnaMessage>,
    current: List<VolnaMessage>,
    fresh: List<VolnaMessage>
): List<VolnaMessage>? {
    if (requested != current) return null
    if (fresh.size < 50) return fresh
    val overlap = current.indexOfFirst { it.id == fresh.first().id }
    return if (overlap < 1) fresh else (current.take(overlap) + fresh).takeLast(1000)
}

internal data class NativeMediaState(val hidden: Boolean, val order: Int?)

// Only apply metadata to the exact rows that were requested. A newer event,
// edit or deletion can arrive while a reconnect request is still in flight.
internal fun nativeReconcileMedia(
    current: VolnaMessage, requested: Map<Long, VolnaMessage>, state: Map<Long, NativeMediaState>
): VolnaMessage {
    if (requested[current.id] !== current) return current
    // The server omits attachments that are now deleted, blocked or outside
    // this user's visible history. Drop the stale file reference entirely.
    val info = state[current.id] ?: return current.copy(
        mediaSpoiler = true, attachmentId = null, attachmentName = null, attachmentMime = null,
        attachmentSize = 0, albumId = null, albumOrder = null
    )
    return if (current.mediaSpoiler == info.hidden && current.albumOrder == info.order) current
        else current.copy(mediaSpoiler = info.hidden, albumOrder = info.order)
}
