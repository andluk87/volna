package dev.volna.messenger

import java.time.LocalDate
import java.time.ZoneId
import org.junit.Assert.*
import org.junit.Test

class NativeChatPresentationTest {
    @Test fun listTimesUseLocalCalendarAndPreviousYear() {
        val today = LocalDate.of(2026, 1, 5)
        fun stamp(iso: String) = nativeChatDate(iso, today, ZoneId.of("Europe/Moscow"))
        assertEquals("00:05", stamp("2026-01-04T21:05:00Z"))
        assertEquals("вчера", stamp("2026-01-04T20:59:00Z"))
        assertEquals("сб", stamp("2026-01-03T08:30:00Z"))
        assertEquals("12.12.25", stamp("2025-12-12T08:30:00Z"))
        assertEquals("", stamp("not-a-date"))
    }

    @Test fun listPreviewsMaskSpoilersAndCollapseFormatting() {
        assertEquals("Привет •••••!", nativeChatPreview("**Привет** ||секрет||!"))
        assertEquals("••••• и •••••", nativeChatPreview("||встреча|| и ||место||"))
        assertEquals("•••••", nativeChatPreview("||оборванный текст"))
        assertFalse(nativeChatPreview("||" + "скрыто".repeat(90) + "||").contains("скрыто"))
        assertEquals("много строк", nativeChatPreview("много\nстрок"))
    }
}
