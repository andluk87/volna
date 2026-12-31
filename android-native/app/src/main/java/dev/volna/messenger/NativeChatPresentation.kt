package dev.volna.messenger

import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private val chatTime = DateTimeFormatter.ofPattern("HH:mm", Locale.ROOT)
private val chatMonth = DateTimeFormatter.ofPattern("dd.MM", Locale.ROOT)
private val chatYear = DateTimeFormatter.ofPattern("dd.MM.yy", Locale.ROOT)
private val weekday = listOf("пн", "вт", "ср", "чт", "пт", "сб", "вс")

internal fun nativeChatDate(iso: String, today: LocalDate, zone: ZoneId): String {
    val time = try { Instant.parse(iso).atZone(zone) } catch (_: DateTimeException) { return "" }
    val date = time.toLocalDate()
    return when (today.toEpochDay() - date.toEpochDay()) {
        0L -> time.format(chatTime)
        1L -> "вчера"
        in 2L..6L -> weekday[date.dayOfWeek.value - 1]
        else -> date.format(if (today.year == date.year) chatMonth else chatYear)
    }
}

// Lists and search results never expose hidden text, including to accessibility
// services. A preview from the server can end partway through a spoiler.
internal fun nativeChatPreview(source: String): String {
    val clipped = source.take(384).dropLastWhile { it.isHighSurrogate() }
    val safe = if ("||" !in clipped) clipped else clipped.split("||")
        .mapIndexed { index, text -> if (index % 2 == 0) text else "•••••" }.joinToString("")
    val body = if (safe.any { it in "*_~<>[]`" }) nativeFormatted(safe).text else safe
    return body.replace('\r', ' ').replace('\n', ' ').trim()
}
