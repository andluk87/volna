package dev.volna.messenger

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import org.json.JSONObject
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

private const val cardClient = "client-poll-0123456789"
private fun pollFixture(selected: Boolean = false): JSONObject {
    val data = nativeInteractiveBody(true, "Когда?", listOf("Завтра", "В пятницу"), cardClient)
        .put("id", 70).put("chat_id", 9).put("sender_id", 8)
    val rows = data.getJSONObject("poll").getJSONArray("options")
    rows.getJSONObject(0).getJSONArray("voters").put(42)
    if (selected) rows.getJSONObject(1).getJSONArray("voters").put(17).put(19)
    return data
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeInteractiveTest {
    @Test fun windowsFieldsAndCachePreserveVotesAndAccountSpecificSelection() {
        val message = NativeApi("https://example.invalid").parseMessage(pollFixture(true))
        val cached = NativeCodec.message(NativeCodec.message(message))
        val card = requireNotNull(nativeInteractiveCard(cached.interactiveJson, 17))
        assertTrue(card.voted)
        assertEquals(3, card.total)
        assertEquals(listOf(false, true), card.entries.map { it.done })
        assertEquals(listOf(1, 2), card.entries.map { it.votes })
        assertFalse(requireNotNull(nativeInteractiveCard(cached.interactiveJson, 99)).voted)
        assertNull(nativeInteractiveJson(pollFixture(true).put("deleted_at", "2026-10-01")))
        assertNull(nativeInteractiveJson(JSONObject().put("text", "Обычное сообщение")))
        assertNull(nativeInteractiveCard("{}", 17))
        assertNull(nativeInteractiveCard("invalid", 17))
    }

    @Test fun creationMatchesDesktopLimitsAndNeverPreselectsAnswersOrTasks() {
        val id = cardClient
        val data = nativeInteractiveBody(true, " Вопрос ", listOf(" да", " нет "), id)
        assertEquals("Вопрос", data.getString("text"))
        assertEquals(id, data.getString("client_id"))
        val options = data.getJSONObject("poll").getJSONArray("options")
        assertEquals("нет", options.getJSONObject(1).getString("text"))
        assertEquals(0, options.getJSONObject(0).getJSONArray("voters").length())
        val tasks = nativeInteractiveBody(false, "Список", List(30) { "я".repeat(200) }, id)
        val items = tasks.getJSONObject("checklist").getJSONArray("items")
        assertEquals(30, items.length())
        assertFalse(items.getJSONObject(29).getBoolean("done"))
        items.getJSONObject(9).put("done", true)
        val updated = requireNotNull(nativeInteractiveCard(nativeInteractiveJson(tasks), 17))
        assertFalse(updated.poll)
        assertEquals(1, updated.total)
        assertTrue(updated.entries[9].done)
        assertFalse(updated.voted)
    }

    @Test fun duplicateAnswersBlankFieldsAndInvalidSizesAreRejectedBeforePosting() {
        fun invalid(poll: Boolean, rows: List<String>, title: String = "Название") {
            assertTrue(runCatching { nativeInteractiveBody(poll, title, rows, cardClient) }.isFailure)
        }
        invalid(true, listOf("Да", " ДА "))
        invalid(true, listOf("Нет"))
        invalid(true, listOf("Нет", " "))
        invalid(true, List(11) { it.toString() })
        invalid(true, listOf("Да", "x".repeat(101)))
        invalid(false, listOf("дом"), " ")
        invalid(false, listOf("дом"), "x".repeat(256))
        invalid(false, List(31) { "ок" })
        invalid(false, listOf("x".repeat(201)))
        invalid(false, emptyList())
        assertEquals("11 голосов", nativeVoteCount(11))
        assertEquals("21 голос", nativeVoteCount(21))
        assertEquals("22 голоса", nativeVoteCount(22))
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w393dp-h850dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeInteractiveUiTest {
    @get:Rule val compose = createEmptyComposeRule()
    private lateinit var activity: ActivityController<ComponentActivity>
    private val api = NativeApi("https://example.invalid")
    @Before fun start() { activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible() }
    @After fun close() { compose.runOnUiThread { activity.pause().stop().destroy() } }

    private fun content(draw: @Composable () -> Unit) {
        compose.runOnUiThread {
            activity.get().setContent { VolnaTheme(NativeAppearance(), updateSystemBars = false, content = draw) }
        }
        compose.waitForIdle()
    }

    @Test fun pollAcceptsReadOnlyChannelVotersAndUpdatesResultsFromAnotherSession() {
        val message = mutableStateOf(api.parseMessage(pollFixture()))
        val actions = mutableListOf<Pair<String, JSONObject>>()
        content {
            NativeInteractiveMessage(message.value, 17, false, false, {},
                { _, action, body -> actions.add(action to JSONObject(body)) })
        }
        compose.onNodeWithText("67%").assertDoesNotExist()
        compose.onNodeWithTag("interactive-70-1").assertIsNotSelected().performClick()
        compose.runOnIdle {
            assertEquals("vote", actions.single().first)
            assertEquals(1, actions.single().second.getInt("option"))
            message.value = api.parseMessage(pollFixture(true))
        }
        compose.onNodeWithTag("interactive-70-1").assertIsSelected()
        compose.onNodeWithText("67%", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("3 голоса").assertIsDisplayed()
        compose.onNodeWithText("Отменить голос").performClick()
        compose.runOnIdle {
            assertEquals(2, actions.size)
            assertTrue(actions.last().second.has("option"))
            assertTrue(actions.last().second.isNull("option"))
        }
    }

    @Test fun checklistOnlyWritesWithPermissionAndSelectionModeNeverTogglesIt() {
        val row = nativeInteractiveBody(false, "Покупки", listOf("Хлеб"), cardClient)
            .put("id", 72).put("chat_id", 9).put("sender_id", 11)
        val canWrite = mutableStateOf(false)
        val select = mutableStateOf(false)
        var selected = false
        val message = mutableStateOf(api.parseMessage(row))
        val actions = mutableListOf<Pair<String, JSONObject>>()
        content {
            NativeInteractiveMessage(message.value, 17, canWrite.value, select.value, { selected = true },
                { _, action, body -> actions.add(action to JSONObject(body)) })
        }
        val item = compose.onNodeWithTag("interactive-72-0")
        item.assertIsNotEnabled()
        compose.runOnIdle { canWrite.value = true }
        item.assertIsEnabled().assertIsOff().performClick()
        compose.runOnIdle {
            assertEquals("check", actions.single().first)
            assertEquals(0, actions.single().second.getInt("item"))
            assertTrue(actions.single().second.getBoolean("done"))
            row.getJSONObject("checklist").getJSONArray("items").getJSONObject(0).put("done", true)
            message.value = api.parseMessage(row)
        }
        compose.onNodeWithText("Выполнено 1 из 1").assertIsDisplayed()
        item.assertIsOn().performClick()
        compose.runOnIdle {
            assertFalse(actions.last().second.getBoolean("done"))
            select.value = true
        }
        item.performClick()
        compose.runOnIdle {
            assertTrue(selected)
            assertEquals(2, actions.size)
        }
    }

    @Test fun composerValidatesAndIsolatesTheChat() {
        val chatId = mutableStateOf(8L)
        content {
            NativeInteractiveComposer(true, chatId.value, "test", api, {}, { fail("unexpected post") })
        }
        val send = compose.onNodeWithText("Отправить опрос")
        send.assertIsNotEnabled()
        compose.onNodeWithTag("card-title").performTextInput("Когда?")
        compose.onNodeWithTag("card-item-0").performTextInput("Сегодня")
        compose.onNodeWithTag("card-item-1").performTextInput(" СЕГОДНЯ ")
        compose.onNodeWithText("Варианты ответа должны отличаться").assertIsDisplayed()
        send.assertIsNotEnabled()
        compose.onNodeWithTag("card-item-1").performTextReplacement("В пятницу")
        send.assertIsEnabled()
        compose.onNodeWithText("Добавить вариант").performScrollTo().performClick()
        send.assertIsNotEnabled()
        compose.onNodeWithContentDescription("Убрать вариант 3").performScrollTo().performClick()
        send.assertIsEnabled()
        compose.runOnIdle { chatId.value = 11L }
        send.assertIsNotEnabled()
        compose.onNodeWithText("Когда?").assertDoesNotExist()
    }
}
