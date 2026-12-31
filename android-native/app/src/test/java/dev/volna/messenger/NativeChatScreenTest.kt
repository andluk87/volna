package dev.volna.messenger

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.*
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import kotlinx.coroutines.test.StandardTestDispatcher
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w360dp-h640dp-mdpi", application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeChatScreenTest {
    @OptIn(ExperimentalTestApi::class)
    @get:Rule val compose = createEmptyComposeRule(effectContext = StandardTestDispatcher())

    @Test fun classicThemeAndInitials() {
        val theme = NativeTheme.parse(NativeTheme.classic().json())
        assertEquals(classicWallpaper(false), theme.light.wallpaper)
        assertEquals(classicWallpaper(true), theme.dark.wallpaper)
        assertEquals("АБ", nativeInitials("  алёна  Борисова "))
        assertEquals("В", nativeInitials(" "))
        assertEquals("Л", nativeInitials("Лена"))
        assertEquals("😀", nativeInitials("😀"))
        avatarGradient(Long.MIN_VALUE)
    }

    @Test fun lightSmallScreen() = show("light")
    @Test @Config(qualifiers = "w412dp-h915dp-mdpi")
    fun darkLargeScreen() = show("dark")

    private fun show(theme: String) {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible()
        try {
            val context = activity.get()
            NativeCredentials.initialize(context.applicationContext)
            val api = NativeApi("http://127.0.0.1:1")
            val me = VolnaUser(1, "ivan", "Иван")
            val chat = VolnaChat(4, "Анна Белова", "anna", "", "", 0, false, 2, peerRead = 8, peerDelivered = 8, peerOnline = true)
            val rows = listOf("Как прошла встреча?", "Отлично! Всё успели обсудить.",
                "В субботу поедем на озеро. Ты с нами?", "Конечно", "Во сколько выезжаем?",
                "В девять у набережной", "Возьми с собой фотоаппарат, если сможешь.", "Договорились!")
                .mapIndexed { index, text ->
                    val mine = index in listOf(1, 2, 5, 6)
                    VolnaMessage(index + 1L, if (mine) 1L else 2L, if (mine) me.name else chat.name, text,
                        "2026-10-25T09:1${index}:${if (index % 2 == 0) "02" else "04"}Z", false, null, chatId = chat.id)
                }
            compose.runOnUiThread {
                context.setContent {
                    val voice = remember { NativeVoicePlayback(context) {} }
                    NativeEmojiProvider { VolnaTheme(NativeAppearance(theme = theme, animations = false)) {
                        NativeSpoilerScope("", chat.id) {
                            ChatRoomScreen(me, chat, rows, false, "", "", emptyList(), emptyList(),
                                onSearch = {}, onForward = {}, onOpenProfile = {}, token = "", callActive = false,
                                onCall = {}, onVideo = {}, onCommunity = {}, onTopics = {},
                                moreHistory = false, loadingHistory = false, onLoadOlder = {}, transcribingMessages = emptySet(),
                                onGallery = {}, onOpenAttachment = {}, onBack = {}, onSend = { _,_,_,_,_,_,_ -> },
                                onInteractiveSent = {}, interactivePending = emptySet(), onCalendarPage = { _,_ -> },
                                onSearchMore = {}, searchBusy = false, searchMore = false, pendingContent = {},
                                api = api, onSendExpression = { _,_,_ -> }, onAppearance = {},
                                onPickFiles = { _,_,_,_,_ -> }, onPickExtra = { _,_,_,_,_ -> }, onSendVoice = { _,_,_ -> },
                                onPlayAudio = {}, voicePlayback = voice, onMessageAction = { _,_,_ -> },
                                onRetry = {}, focusMessageId = null, onFocusConsumed = {}, onJumpToMessage = {},
                                startSearch = false, onSearchStarted = {}, onVisibleMessage = {}, earlierWindow = false,
                                onNewest = {}, onForwardMany = {})
                        }
                    } }
                }
            }
            compose.waitForIdle()
            compose.mainClock.advanceTimeBy(500)
            compose.waitForIdle()
            compose.onNodeWithText(chat.name, useUnmergedTree = true).assertIsDisplayed()
            val last = compose.onNodeWithText("Договорились!", useUnmergedTree = true).assertIsDisplayed()
            val clip = compose.onNodeWithContentDescription("Вложение").assertIsDisplayed()
            val distance = clip.getUnclippedBoundsInRoot().top - last.getUnclippedBoundsInRoot().bottom
            assertTrue("Short history stays by the composer: $distance", distance.value in 0f..44f)
            compose.runOnUiThread {
                val view = context.window.decorView
                val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
                view.draw(Canvas(bitmap))
                val file = File("build/reports/rooms/$theme.png")
                file.parentFile?.mkdirs()
                file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
                bitmap.recycle()
            }
            compose.onNodeWithContentDescription("Вложение").performClick()
            compose.onNodeWithText("Файл").assertIsDisplayed()
            compose.onNodeWithText("Опрос").assertIsDisplayed()
        } finally {
            compose.runOnUiThread { activity.pause().stop().destroy() }
        }
    }
}
