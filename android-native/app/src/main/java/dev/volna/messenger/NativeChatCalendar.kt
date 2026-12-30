package dev.volna.messenger

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect
import org.json.JSONArray

private val calendarLocale = Locale.forLanguageTag("ru-RU")
private val monthFormat = DateTimeFormatter.ofPattern("LLLL yyyy", calendarLocale)

// Windows DateJump and /calendar use JS getTimezoneOffset, positive west of UTC.
// Use the offset on the requested date, not today's daylight saving time.
internal fun nativeCalendarOffset(day: LocalDate, zone: ZoneId): Int =
    -day.atTime(12, 0).atZone(zone).offset.totalSeconds / 60

internal fun nativeCalendarDays(month: YearMonth): List<LocalDate> {
    val first = month.atDay(1)
    val monday = first.minusDays(first.dayOfWeek.value - 1L)
    return List(42) { monday.plusDays(it.toLong()) }
}

internal fun nativeCalendarCounts(month: YearMonth, rows: JSONArray): Map<LocalDate, Int> = buildMap {
    for (i in 0 until rows.length()) {
        val row = rows.optJSONObject(i) ?: continue
        val day = runCatching { LocalDate.parse(row.optString("date")) }.getOrNull() ?: continue
        val count = row.optInt("count")
        if (count > 0 && YearMonth.from(day) == month) put(day, count)
    }
}

@Composable
internal fun NativeChatCalendar(
    api: NativeApi, token: String, chatId: Long, onDismiss: () -> Unit,
    initial: String? = null, onJump: (Long, List<VolnaMessage>) -> Unit
) = key(token, chatId) {
    val zone = remember { ZoneId.systemDefault() }
    val start = remember {
        initial?.let { runCatching { Instant.parse(it).atZone(zone).toLocalDate() }.getOrNull() }
            ?: LocalDate.now(zone)
    }
    var month by remember { mutableStateOf(YearMonth.from(start)) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var retry by remember { mutableIntStateOf(0) }
    var counts by remember(month) { mutableStateOf(emptyMap<LocalDate, Int>()) }
    var loading by remember(month) { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    val jump by rememberUpdatedState(onJump)
    val close by rememberUpdatedState(onDismiss)

    LaunchedEffect(month, retry) {
        val current = month
        loading = true
        error = ""
        try {
            val result = withContext(Dispatchers.IO) {
                val rows = api.calendar(token, chatId, current.toString(), nativeCalendarOffset(current.atDay(1), zone))
                nativeCalendarCounts(current, rows)
            }
            if (month == current) counts = result
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            error = "Не удалось получить даты сообщений"
        } finally {
            if (month == current) loading = false
        }
    }

    fun select(day: LocalDate) {
        if (busy) return
        busy = true
        error = ""
        scope.launch {
            try {
                val (id, rows) = withContext(Dispatchers.IO) {
                    api.calendarPage(token, chatId, day.toString(), nativeCalendarOffset(day, zone))
                }
                ensureActive()
                if (id <= 0 || rows.none { it.id == id }) {
                    error = "В истории пока нет сообщений"
                    return@launch
                }
                jump(id, rows)
                close()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                error = (failure as? NativeApiException)?.message ?: "Не удалось открыть историю"
            } finally {
                busy = false
            }
        }
    }

    Dialog(onDismissRequest = onDismiss, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Surface(Modifier.widthIn(max = 480.dp).padding(horizontal = 10.dp).fillMaxWidth(),
            shape = RoundedCornerShape(22.dp), color = Panel, contentColor = TextMain) {
            Column(Modifier.verticalScroll(rememberScrollState()).padding(12.dp)) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    NativeText("Перейти к дате", Modifier.weight(1f).padding(start = 8.dp),
                        fontWeight = FontWeight.SemiBold, fontSize = 18.sp)
                    IconButton(onClick = onDismiss) { Icon(Icons.Outlined.Close, "Закрыть календарь") }
                }
                NativeCalendarGrid(month, counts, start, !busy, { month = it }, ::select)
                if (loading || busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = Accent)
                else Spacer(Modifier.height(4.dp))
                if (error.isNotBlank()) {
                    NativeText(error, Modifier.padding(6.dp), color = MaterialTheme.colorScheme.error)
                    TextButton(onClick = { retry++ }) { NativeText("Обновить календарь") }
                }
                NativeText("Точками отмечены дни с сообщениями. Если в выбранный день сообщений нет, откроются ближайшие.",
                    Modifier.padding(8.dp), color = Muted, fontSize = 13.sp)
                TextButton(enabled = !busy, onClick = { select(LocalDate.now(zone)) },
                    modifier = Modifier.align(Alignment.End)) { NativeText("Сегодня") }
            }
        }
    }
}

@Composable
internal fun NativeCalendarGrid(
    month: YearMonth, counts: Map<LocalDate, Int>, initial: LocalDate, enabled: Boolean,
    onMonth: (YearMonth) -> Unit, onDay: (LocalDate) -> Unit
) {
    val cells = remember(month) { nativeCalendarDays(month) }
    val title = month.format(monthFormat).replaceFirstChar { it.titlecase(calendarLocale) }
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween) {
        IconButton(onClick = { onMonth(month.minusYears(1)) }, enabled = enabled && month.year > 1,
            modifier = Modifier.size(36.dp)) {
            Icon(Icons.Outlined.KeyboardDoubleArrowLeft, "Предыдущий год")
        }
        IconButton(onClick = { onMonth(month.minusMonths(1)) }, enabled = enabled && month > YearMonth.of(1, 1),
            modifier = Modifier.size(36.dp)) {
            Icon(Icons.Outlined.ChevronLeft, "Предыдущий месяц")
        }
        Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
            NativeText(title, color = TextMain, fontWeight = FontWeight.Medium, fontSize = 15.sp)
        }
        IconButton(onClick = { onMonth(month.plusMonths(1)) }, enabled = enabled && month < YearMonth.of(9999, 12),
            modifier = Modifier.size(36.dp)) {
            Icon(Icons.Outlined.ChevronRight, "Следующий месяц")
        }
        IconButton(onClick = { onMonth(month.plusYears(1)) }, enabled = enabled && month.year < 9999,
            modifier = Modifier.size(36.dp)) {
            Icon(Icons.Outlined.KeyboardDoubleArrowRight, "Следующий год")
        }
    }
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
        for (day in listOf("Пн","Вт","Ср","Чт","Пт","Сб","Вс")) {
            Box(Modifier.weight(1f), contentAlignment = Alignment.Center) {
                NativeText(day, fontSize = 13.sp, color = Muted)
            }
        }
    }
    for (week in cells.chunked(7)) {
        Row(Modifier.fillMaxWidth()) {
            for (day in week) {
                val selected = day == initial
                val count = counts[day] ?: 0
                val label = if (count > 0) "$day · сообщений $count" else day.toString()
                val color = when {
                    selected -> AccentText
                    count > 0 -> Accent
                    day.month != month.month -> Muted.copy(alpha = .5f)
                    else -> TextMain
                }
                Box(Modifier.weight(1f).height(44.dp).clip(CircleShape)
                    .background(if (selected) Accent else Color.Transparent)
                    .semantics { contentDescription = label }
                    .clickable(enabled = enabled && day.year in 1..9999, role = Role.Button) { onDay(day) },
                    contentAlignment = Alignment.Center) {
                    NativeText(day.dayOfMonth.toString(), color = color, fontSize = 15.sp,
                        fontWeight = if (count > 0) FontWeight.Bold else FontWeight.Normal)
                    if (count > 0) Box(Modifier.align(Alignment.BottomCenter).padding(bottom = 4.dp)
                        .size(4.dp).background(color, CircleShape))
                }
            }
        }
    }
}

private val savedPrefix = Regex("""^тег:(\S+)(?:\s+|$)""", RegexOption.IGNORE_CASE)

internal fun nativeSelectSavedTag(query: String, tag: String, known: Set<String>): String {
    val trimmed = query.trim()
    val match = savedPrefix.find(trimmed)?.takeIf { it.groupValues[1] in known }
    val text = if (match == null) trimmed else trimmed.drop(match.value.length)
    return if (match?.groupValues?.get(1) == tag) text else "тег:$tag $text"
}

@Composable
internal fun NativeSavedTags(
    api: NativeApi, token: String, chatId: Long, searchQuery: String, onSearch: (String) -> Unit
) = key(token, chatId) {
    var tags by remember { mutableStateOf(emptyList<Pair<String, Int>>()) }
    var revision by remember { mutableIntStateOf(0) }
    LaunchedEffect(token, chatId) {
        launch { MessagingService.events.collect { if (it.message.chatId == chatId) revision++ } }
        MessagingService.signals.collect { if (it.type == "connected") revision++ }
    }
    LaunchedEffect(revision) {
        if (revision > 0) delay(180)
        try {
            val values = withContext(Dispatchers.IO) { api.searchTags(token, chatId) }
            tags = values.filter { it.first.isNotBlank() && it.second > 0 }.distinctBy { it.first }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // Search remains usable when the optional shortcuts are unavailable.
        }
    }
    if (tags.isNotEmpty()) NativeSavedTagRow(tags, searchQuery, onSearch)
    Unit
}

@Composable
internal fun NativeSavedTagRow(tags: List<Pair<String, Int>>, query: String, onSearch: (String) -> Unit) {
    val known = remember(tags) { tags.mapTo(mutableSetOf()) { it.first } }
    val active = savedPrefix.find(query.trim())?.groupValues?.get(1)
    LazyRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)) {
        items(tags, key = { it.first }) { (emoji, count) ->
            val selected = active == emoji
            Row(Modifier.clip(CircleShape).background(if (selected) Accent else Input)
                .selectable(selected = selected, role = Role.Button) {
                    onSearch(nativeSelectSavedTag(query, emoji, known))
                }.semantics { contentDescription = "Тег $emoji" }
                .padding(horizontal = 12.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                NativeText(emoji, fontSize = 17.sp)
                NativeText(count.toString(), Modifier.padding(start = 6.dp),
                    fontSize = 13.sp, color = if (selected) AccentText else TextMain)
            }
        }
    }
}
