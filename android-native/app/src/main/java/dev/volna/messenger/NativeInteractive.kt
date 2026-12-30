package dev.volna.messenger

import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

/** Keep only the public poll/checklist payload, never the whole event or reply. */
internal fun nativeInteractiveJson(row: JSONObject): String? {
    if (!row.isNull("deleted_at")) return null
    val poll = row.optJSONObject("poll")
    val list = row.optJSONObject("checklist")
    if ((poll == null) == (list == null)) return null
    return if (poll != null) JSONObject().put("poll", poll).toString()
        else JSONObject().put("checklist", list).toString()
}

internal data class NativeInteractiveEntry(val text: String, val done: Boolean, val votes: Int)
internal data class NativeInteractiveCard(
    val poll: Boolean, val title: String, val entries: List<NativeInteractiveEntry>
) {
    val total = if (poll) entries.sumOf { it.votes } else entries.count { it.done }
    val voted = poll && entries.any { it.done }
}

internal fun nativeInteractiveCard(raw: String?, viewer: Long?): NativeInteractiveCard? {
    if (raw == null) return null
    return runCatching {
        val root = JSONObject(raw)
        val poll = root.optJSONObject("poll") != null
        val body = root.getJSONObject(if (poll) "poll" else "checklist")
        val title = body.getString(if (poll) "question" else "title")
        val rows = body.getJSONArray(if (poll) "options" else "items")
        require(title.isNotBlank() && title.length <= 255)
        require(rows.length() in (if (poll) 2..10 else 1..30))
        val entries = List(rows.length()) { index ->
            val item = rows.getJSONObject(index)
            val text = item.getString("text")
            require(text.isNotBlank() && text.length <= (if (poll) 100 else 200))
            if (poll) {
                val votes = item.getJSONArray("voters")
                val selected = viewer != null && viewer > 0 &&
                    (0 until votes.length()).any { votes.optLong(it) == viewer }
                NativeInteractiveEntry(text, selected, votes.length())
            } else NativeInteractiveEntry(text, item.getBoolean("done"), 0)
        }
        NativeInteractiveCard(poll, title, entries)
    }.getOrNull()
}

// Same UTF-16 limits and case-insensitive answer checks as shared/interactive.mjs.
internal fun nativeInteractiveBody(
    poll: Boolean, title: String, entries: List<String>, clientId: String
): JSONObject {
    val heading = title.trim()
    require(heading.length in 1..255)
    val options = entries.map { it.trim() }
    require(options.size in (if (poll) 2..10 else 1..30))
    require(options.all { it.length in (if (poll) 1..100 else 1..200) })
    if (poll) require(!nativeRepeatedOptions(options))
    val rows = JSONArray()
    for (text in options) {
        val item = JSONObject().put("text", text)
        if (poll) item.put("voters", JSONArray()) else item.put("done", false)
        rows.put(item)
    }
    val card = JSONObject()
        .put(if (poll) "question" else "title", heading)
        .put(if (poll) "options" else "items", rows)
    return JSONObject().put("client_id", clientId).put("text", heading)
        .put(if (poll) "poll" else "checklist", card)
}

internal fun nativeRepeatedOptions(entries: List<String>): Boolean {
    val unique = hashSetOf<String>()
    return entries.any { it.isNotBlank() && !unique.add(it.trim().lowercase(Locale.forLanguageTag("ru-RU"))) }
}
