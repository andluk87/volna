package dev.volna.messenger

import android.app.Application
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.util.DataSource
import java.io.File

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w412dp-h915dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeVoiceUiTest {
    @get:Rule val compose = createEmptyComposeRule()

    @Test fun cachedMessageSeeksWithoutAutoplayAndRetainsSpeedAcrossPauses() {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible()
        val context = activity.get()
        val errors = mutableListOf<String>()
        val playback = NativeVoicePlayback(context) { errors += it }
        val token = "voice-local-test"
        val source = File.createTempFile("test-voice", ".m4a", context.cacheDir)
        try {
            source.writeBytes(ByteArray(256))
            val message = VolnaMessage(48L, 7L, "Собеседник", "", "", false,
                "Голосовое-48.m4a", "a".repeat(48), "audio/mp4", attachmentSize = source.length())
            val file = runBlocking {
                NativeVoiceRepository.seed(context, token, message, source)
                source.delete()
                NativeVoiceRepository.load(context, token, message, waveform = false).file
            }
            assertEquals(256L, file.length())
            ShadowMediaPlayer.addMediaInfo(DataSource.toDataSource(file.absolutePath), ShadowMediaPlayer.MediaInfo(12_000, 0))
            compose.runOnUiThread {
                context.setContent {
                    VolnaTheme(NativeAppearance(theme = "dark"), updateSystemBars = false) {
                        NativeVoiceMessage(message, token, playback, { playback.toggle(token, message) }, false, {})
                    }
                }
                playback.seek(token, message, 3_000)
            }
            compose.waitUntil(10_000) {
                shadowOf(Looper.getMainLooper()).idle()
                assertTrue(errors.toString(), errors.isEmpty())
                playback.durationMs == 12_000
            }
            assertFalse(playback.playing)
            compose.onNodeWithText("00:03 / 00:12").assertIsDisplayed()
            compose.onNodeWithContentDescription("Перемотка голосового")
                .performSemanticsAction(SemanticsActions.SetProgress) { it(.75f) }
            compose.onNodeWithText("00:09 / 00:12").assertIsDisplayed()
            assertEquals(9_000, playback.positionMs)
            compose.runOnUiThread {
                playback.changeSpeed()
                assertFalse(playback.playing)
                assertEquals(1.5f, playback.speed, 0f)
                playback.toggle(token, message)
                assertTrue(playback.playing)
                playback.toggle(token, message)
                assertFalse(playback.playing)
                assertEquals(1.5f, playback.speed, 0f)
            }
            assertTrue(errors.toString(), errors.isEmpty())
        } finally {
            source.delete()
            compose.runOnUiThread { playback.close(); activity.pause().stop().destroy() }
        }
    }
}
