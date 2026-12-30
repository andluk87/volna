package dev.volna.messenger

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import org.json.JSONArray
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeChatCalendarTest {
    @Test fun sixMondayFirstRowsIncludeLeapDayAndCrossYearBoundaries() {
        val cells = nativeCalendarDays(YearMonth.of(2024, 2))
        assertEquals(42, cells.size)
        assertEquals(DayOfWeek.MONDAY, cells.first().dayOfWeek)
        assertEquals(DayOfWeek.SUNDAY, cells.last().dayOfWeek)
        assertEquals(LocalDate.of(2024, 2, 29), cells[31])
        val december = nativeCalendarDays(YearMonth.of(2024, 12))
        assertEquals(2025, december.last().year)
        assertTrue(december.zipWithNext().all { (a, b) -> a.plusDays(1) == b })
    }

    @Test fun offsetsMatchDesktopOnTheRequestedDateIncludingDaylightSavingTransitions() {
        val winter = LocalDate.of(2026, 1, 21)
        val summer = LocalDate.of(2026, 7, 21)
        assertEquals(-180, nativeCalendarOffset(winter, ZoneId.of("Europe/Moscow")))
        assertEquals(-345, nativeCalendarOffset(winter, ZoneId.of("Asia/Kathmandu")))
        val east = ZoneId.of("America/New_York")
        assertEquals(300, nativeCalendarOffset(winter, east))
        assertEquals(240, nativeCalendarOffset(summer, east))
        assertEquals(240, nativeCalendarOffset(LocalDate.of(2026, 3, 8), east))
    }

    @Test fun staleMonthsInvalidDatesAndEmptyDaysDoNotGetDots() {
        val rows = JSONArray("""[
            {"date":"2024-02-29","count":3},
            {"date":"2024-02-30","count":4},
            {"date":"2024-03-01","count":2},
            {"date":"2024-02-02","count":0},null
        ]""")
        assertEquals(mapOf(LocalDate.of(2024, 2, 29) to 3),
            nativeCalendarCounts(YearMonth.of(2024, 2), rows))
    }

    @Test fun tagsKeepOptionalTextAndDoNotSplitMultiCodepointEmoji() {
        val tags = setOf("🔥", "👩‍💻")
        assertEquals("тег:🔥 ", nativeSelectSavedTag("", "🔥", tags))
        assertEquals("тег:👩‍💻 планы", nativeSelectSavedTag("ТЕГ:🔥  планы", "👩‍💻", tags))
        assertEquals("планы", nativeSelectSavedTag("тег:👩‍💻 планы", "👩‍💻", tags))
        assertEquals("", nativeSelectSavedTag("тег:🔥", "🔥", tags))
        assertEquals("тег:🔥 тег:слово", nativeSelectSavedTag("тег:слово", "🔥", tags))
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w360dp-h800dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeChatCalendarUiTest {
    @get:Rule val compose = createEmptyComposeRule()
    private lateinit var activity: ActivityController<ComponentActivity>
    @Before fun start() { activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible() }
    @After fun close() { compose.runOnUiThread { activity.pause().stop().destroy() } }

    @Test fun calendarNavigationAndSavedTagsWorkInCompactLayout() {
        val month = mutableStateOf(YearMonth.of(2024, 2))
        val selected = LocalDate.of(2024, 2, 29)
        val query = mutableStateOf("задача")
        var chosen: LocalDate? = null
        compose.runOnUiThread {
            activity.get().setContent {
                VolnaTheme(NativeAppearance(), updateSystemBars = false) {
                    Column {
                        NativeCalendarGrid(month.value, mapOf(selected to 3), selected, true,
                            { month.value = it }, { chosen = it })
                        NativeSavedTagRow(listOf("🔥" to 3, "👍" to 2), query.value) { query.value = it }
                    }
                }
            }
        }
        compose.onNodeWithContentDescription("2024-02-29 · сообщений 3").assertIsDisplayed().performClick()
        compose.runOnIdle { assertEquals(selected, chosen) }
        compose.onNodeWithContentDescription("Следующий месяц").performClick()
        compose.runOnIdle { assertEquals(YearMonth.of(2024, 3), month.value) }
        compose.onNodeWithContentDescription("Предыдущий год").performClick()
        compose.runOnIdle { assertEquals(YearMonth.of(2023, 3), month.value) }
        val chip = compose.onNodeWithContentDescription("Тег 🔥")
        chip.assertIsNotSelected().performClick()
        compose.runOnIdle { assertEquals("тег:🔥 задача", query.value) }
        chip.assertIsSelected().performClick()
        compose.runOnIdle { assertEquals("задача", query.value) }
    }
}
