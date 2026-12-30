package dev.volna.messenger

import android.app.Application
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeScheduledTest {
    private val now = 1_800_000_000_000L
    private val key = "1234567890abcdef"
    private val plan = NativeSchedule(now + 3_600_000L, repeat = "fortnightly", zone = "Europe/Moscow", silent = true)

    @Test fun repeatUsesTheOriginalNamedTimeZoneAndServerClockBounds() {
        val data = plan.parameters(now)
        assertEquals(plan.due, data.getLong("schedule_at"))
        assertEquals("fortnightly", data.getString("repeat"))
        assertEquals("Europe/Moscow", data.getString("time_zone"))
        assertFalse(data.getBoolean("when_online"))
        assertTrue(data.getBoolean("silent"))
        assertTrue(runCatching { plan.copy(due = now + 999).parameters(now) }.isFailure)
        assertTrue(runCatching { plan.copy(due = now + 367L * 86_400_000).parameters(now) }.isFailure)
        assertTrue(runCatching { plan.copy(repeat = "invalid").parameters(now) }.isFailure)
        assertEquals(8, scheduleRepeats.size)
    }

    @Test fun waitingForPresenceIgnoresAStaleDateAndPreventsRepeatedDelivery() {
        val data = plan.copy(due = now - 60_000L, online = true).parameters(now)
        assertTrue(data.getBoolean("when_online"))
        assertEquals("never", data.getString("repeat"))
        assertFalse(data.has("time_zone"))
        assertFalse(data.has("schedule_at"))
    }

    @Test fun replyCustomEmojiAndAlbumSurviveCreateRetryWithOneIdentity() {
        val album = listOf("b".repeat(48), "a".repeat(48))
        fun request() = nativeScheduleBody(plan, "☀", key, 18,
            listOf(NativeEmojiEntity("sun", 0, 1, "id")), album, true, "🔥", now)
        val data = request()
        assertEquals(key, data.getString("client_id"))
        assertEquals(18L, data.getLong("reply_to"))
        assertEquals(1, data.getJSONArray("emoji_entities").length())
        assertEquals("🔥", data.getString("effect"))
        assertTrue(data.getBoolean("media_spoiler"))
        assertFalse(data.has("attachment_id"))
        assertEquals(album.first(), data.getJSONArray("attachment_ids").getString(0))
        assertEquals(data.toString(), request().toString())
    }

    @Test fun patchNeverOverwritesExistingFilesReplyOrMediaVisibility() {
        val data = nativeScheduleBody(plan, "Новый текст", null, 2, emptyList(),
            listOf("a".repeat(48)), true, "🔥", now)
        assertEquals("Новый текст", data.getString("text"))
        for (field in listOf("client_id", "attachment_id", "attachment_ids", "media_spoiler", "effect", "reply_to"))
            assertFalse(data.has(field))
        assertTrue(runCatching {
            nativeScheduleBody(plan, " ", key, null, emptyList(), emptyList(), false, "", now)
        }.isFailure)
    }

    @Test fun desktopJobsAreScopedByChatAndChangedOccurrencesInvalidateAnOpenAction() {
        fun job(chat: Long, status: String) = JSONObject("""
            {"id":22,"chat_id":$chat,"due":${plan.due},"when_online":0,"occurrence":5,"status":"$status",
             "error":"Нет доступа","repeat_rule":{"kind":"fortnightly","time_zone":"Europe/Moscow"},
             "payload":{"client_id":"$key","text":"Альбом","media_spoiler":true,"silent":true,
                "reply_to":18,"effect":"🔥"},"attachments":[{"name":"b.jpg"},{"name":"a.jpg"}]}
        """.trimIndent())
        val first = job(27, "failed")
        val rows = JSONArray().put(first).put(job(30, "pending")).put(job(27, "sent"))
        val row = nativeScheduledItems(rows, 27).single()
        assertEquals("Нет доступа", row.failure)
        assertEquals(plan, row.plan)
        assertEquals(listOf("b.jpg", "a.jpg"), row.files)
        assertTrue(row.spoiler)
        assertEquals("🔥", row.effect)
        assertEquals(18L, row.reply)
        first.put("occurrence", 6)
        assertNotEquals(row, nativeScheduledItems(rows, 27).single())
    }
}
