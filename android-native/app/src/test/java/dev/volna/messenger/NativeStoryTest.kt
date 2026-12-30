package dev.volna.messenger

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.key
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

private fun sampleStory(id: Long, author: Long = 2L, seen: Boolean = false) =
    NativeStory(id, author, "Автор $author", null, 100, 500, "История $id", seen)

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeStoryTest {
    @Test fun parsesDesktopMediaAndIgnoresInvalidOrOversizedAttachments() {
        val file = "a".repeat(48)
        val rows = JSONArray()
        fun entry(id: Long) = JSONObject().put("id", id).put("user_id", 9L)
            .put("name", "Мария").put("created", 100).put("expires", 900)
            .put("avatar_url", "/api/files/$file")
        fun attachment(id: String, size: Long) = JSONObject()
            .put("id", id).put("mime", "video/webm").put("size", size)
        rows.put(entry(1).put("seen", true).put("attachment", attachment(file, 20L * 1024 * 1024)))
        rows.put(entry(2).put("text", "Привет").put("attachment", JSONObject.NULL))
        rows.put(entry(3).put("attachment", attachment(file, 20L * 1024 * 1024 + 1)))
        rows.put(entry(4).put("attachment", attachment("../path", 100)))
        rows.put(entry(5).put("text", JSONObject.NULL))
        val parsed = parseNativeStories(rows)
        assertEquals(listOf(1L, 2L), parsed.map { it.id })
        assertTrue(parsed.first().video)
        assertTrue(parsed.first().seen)
        assertEquals("/api/files/$file", parsed.first().avatar)
        assertEquals("Привет", parsed.last().text)
        assertEquals(7_000L, parsed.last().duration)
        assertEquals(60_000L, parsed.last().copy(text = "я".repeat(2_000)).duration)
    }

    @Test fun receiptsRequireDisplayedUnexpiredStoriesAndSurviveStaleRefreshes() {
        val feed = NativeStoryFeed(1L)
        val rows = listOf(sampleStory(9), sampleStory(8, 1), sampleStory(7, seen = true))
        feed.replace(0L, rows, 120)
        assertEquals(listOf(7L, 9L, 8L), feed.rows.map { it.id })
        feed.open(2)
        assertEquals(9L, feed.current)
        feed.viewed(8, 125)
        feed.viewed(9, 500)
        assertTrue(feed.pending.isEmpty())
        feed.viewed(9, 125)
        feed.navigate(1)
        feed.viewed(8, 130)
        feed.replace(0L, rows, 140)
        assertEquals(setOf(9L), feed.pending.keys)
        assertTrue(feed.rows.all { it.seen })
        feed.onSignal(NativeSessionSignal(1, "connected", 0, 0))
        assertEquals(1L, feed.connections)
        feed.onSignal(NativeSessionSignal(5, "story-seen", 0, 5, seenStoryId = 9))
        assertEquals(setOf(9L), feed.pending.keys)
        feed.onSignal(NativeSessionSignal(1, "story-seen", 0, 1, seenStoryId = 9))
        assertTrue(feed.pending.isEmpty())
        feed.navigate(1)
        assertNull(feed.current)
    }

    @Test fun visibilityDeletionExpiryAndAccountChangesInvalidateTheOpenStory() {
        val rows = listOf(sampleStory(7), sampleStory(5, 3))
        val feed = NativeStoryFeed(1)
        feed.replace(0L, rows, 120)
        feed.open(2)
        feed.onSignal(NativeSessionSignal(4, "stories", 0, 2, deletedStoryId = 7))
        assertEquals(7L, feed.current)
        feed.onSignal(NativeSessionSignal(1, "stories", 0, 2, deletedStoryId = 7))
        feed.replace(0L, rows, 121)
        assertNull(feed.current)
        assertEquals(listOf(5L), feed.rows.map { it.id })
        feed.open(3)
        feed.onSignal(NativeSessionSignal(1, "stories", 0, 3))
        assertTrue(feed.rows.isEmpty())
        assertNull(feed.current)
        feed.replace(feed.revision, rows, 125)
        feed.open(2)
        val oldRequest = feed.revision
        feed.hide()
        feed.replace(oldRequest, rows, 126)
        assertTrue(feed.rows.isEmpty())
        assertNull(feed.current)
        feed.replace(feed.revision, rows, 127)
        feed.open(2)
        feed.prune(500)
        assertNull(feed.current)
        assertTrue(feed.rows.isEmpty())
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w360dp-h720dp-mdpi", application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeStoryUiTest {
    @get:Rule val compose = createEmptyComposeRule()

    @Test fun openPauseNavigateAndDismissDeleteConfirmation() {
        val controller = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible()
        val feed = NativeStoryFeed(1L)
        val api = NativeApi("https://example.invalid")
        val expires = System.currentTimeMillis() + 120_000L
        feed.replace(0, listOf(sampleStory(1), sampleStory(2, 1)).map {
            it.copy(expires = expires)
        }, System.currentTimeMillis())
        try {
            compose.runOnUiThread {
                controller.get().setContent {
                    VolnaTheme(NativeAppearance(theme = "dark")) {
                        StoryAuthors(VolnaUser(1, "", "Я"), "", feed.rows, feed::open) {}
                        val i = feed.rows.indexOfFirst { it.id == feed.current }
                        val active = feed.rows.getOrNull(i)
                        if (active != null) key(active.id) {
                            NativeStoryViewer(active, i, feed.rows.size, active.userId == 1L,
                                "", api, feed::close, feed::navigate,
                                { feed.viewed(active.id, System.currentTimeMillis()) }, {})
                        }
                    }
                }
            }
            compose.onNodeWithContentDescription("Истории, Автор 2, новых 1").performClick()
            compose.onNodeWithText("История 1").assertIsDisplayed()
            compose.onNodeWithContentDescription("Пауза").performClick()
            compose.onNodeWithContentDescription("Продолжить").assertIsDisplayed()
            compose.onNodeWithContentDescription("Удалить историю").assertDoesNotExist()
            compose.onNodeWithContentDescription("Следующая история").performClick()
            compose.onNodeWithText("История 2").assertIsDisplayed()
            compose.onNodeWithContentDescription("Удалить историю").performClick()
            compose.onNodeWithText("Отмена").performClick()
            compose.onNodeWithContentDescription("Закрыть истории").performClick()
            compose.onNodeWithContentDescription("Истории, Автор 2, новых 0").assertIsDisplayed()
            compose.runOnIdle { assertEquals(setOf(1L), feed.pending.keys) }
        } finally {
            compose.runOnUiThread { controller.pause().stop().destroy() }
        }
    }
}
