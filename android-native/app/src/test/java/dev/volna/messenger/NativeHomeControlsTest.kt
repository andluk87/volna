package dev.volna.messenger

import android.app.Application
import androidx.compose.runtime.Composable
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import org.robolectric.Robolectric
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.GraphicsMode
import org.junit.Before
import org.junit.After
import android.graphics.Bitmap
import android.graphics.Canvas
import java.io.File
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w393dp-h850dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeHomeControlsTest {
    @get:Rule val compose = createEmptyComposeRule()
    private lateinit var activity: ActivityController<ComponentActivity>
    @Before fun startActivity() { activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible() }
    @After fun closeActivity() { compose.runOnUiThread { activity.pause().stop().destroy() } }
    private fun content(block: @Composable () -> Unit) { compose.runOnUiThread { activity.get().setContent(content = block) } }

    @Test fun callsReplaceSettingsInTheBottomBarAndOpenCallHistory() {
        var selected = "chats"
        content {
            VolnaTheme(NativeAppearance(theme = "dark", navigationStyle = NativeNavigationStyle.Bottom.copy(thirdTab = "calls")), updateSystemBars = false) {
                NativeHomeNavigation("chats", null, "", 0, { selected = it }, {})
            }
        }
        compose.onNodeWithText("Настройки").assertDoesNotExist()
        compose.onNodeWithText("Звонки").assertIsDisplayed().performClick()
        compose.runOnIdle { assertEquals("calls", selected) }
    }
    @Test fun chatRowMasksSpoilersAndShowsDeliveryAndPresence() {
        val chat = VolnaChat(2, "Ольга", "olga", "Текст ||секрет||", "", 0, false, 2,
            lastId = 8, lastSenderId = 1, peerDelivered = 8, peerOnline = true)
        var opened = false
        content {
            VolnaTheme(NativeAppearance(theme = "light"), updateSystemBars = false) {
                NativeChatRow(chat, 1, "", "", { opened = true }, null)
            }
        }
        compose.onNodeWithText("Текст •••••", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("секрет", substring = true).assertDoesNotExist()
        compose.onNodeWithContentDescription("Доставлено", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithContentDescription("В сети", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithText("Ольга").performClick()
        compose.runOnIdle { assertTrue(opened) }
    }

    @Test fun incomingTextRequiresAChosenRecipientAndCanBeCancelledWithoutSending() {
        var dismissed = false
        val share = NativeIncomingShare("ui-test", "https://example.org/shared", emptyList())
        content {
            VolnaTheme(NativeAppearance(), updateSystemBars = false) {
                NativeIncomingShareDialog(share, listOf(VolnaChat(1, "Получатель", "", "", "", 0, false, 2)), "test", "Аккаунт",
                    NativeApi("https://example.invalid"), false, { dismissed = true }, { _, _, _ -> fail("unexpected attachment send") }, { _, _ -> fail("unexpected automatic send") })
            }
        }
        compose.onNodeWithText("Отправить").assertIsNotEnabled()
        compose.onNodeWithText("Получатель").performClick()
        compose.runOnUiThread {
            val view = (org.robolectric.shadows.ShadowDialog.getShownDialogs().lastOrNull { it.isShowing }?.window?.decorView ?: activity.get().window.decorView)
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            val file = File("build/reports/share/recipient-screen.png").apply { parentFile!!.mkdirs() }
            file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
            bitmap.recycle()
        }
        compose.onNodeWithText("Отправить").assertIsEnabled()
        compose.onNodeWithText("Отмена").performClick()
        compose.runOnIdle { assertTrue(dismissed) }
    }

    @Test fun unsentMessageCanBeRetriedOrRemovedOnlyAfterConfirmation() {
        var retries = 0
        var removals = 0
        var next = 0
        content {
            VolnaTheme(NativeAppearance(), updateSystemBars = false) {
                NativePendingMessageBar("pending", "Давно не виделись", 0, 2, false,
                    onNext = { next++ }, onRetry = { retries++ }, onRemove = { removals++ })
            }
        }
        compose.onNodeWithText("Давно не виделись").assertIsDisplayed()
        compose.onNodeWithText("Далее").performClick()
        compose.onNodeWithContentDescription("Повторить отправку сообщения").performClick()
        compose.runOnIdle { assertEquals(1, next); assertEquals(1, retries) }
        compose.onNodeWithContentDescription("Удалить из очереди").performClick()
        compose.onNodeWithText("Отмена").performClick()
        compose.runOnIdle { assertEquals(0, removals) }
        compose.onNodeWithContentDescription("Удалить из очереди").performClick()
        compose.onNodeWithText("Удалить").performClick()
        compose.runOnIdle { assertEquals(1, removals) }
    }
}
