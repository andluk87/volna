package dev.volna.messenger

import android.app.Application
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

class NativeChatChromeTest {
    @Test fun roomSubtitleUsesTheConversationTypeAndRussianPluralForms() {
        val chat = VolnaChat(4, "Проект", "", "", "", 0, false, 3)
        fun subtitle(row: VolnaChat) = nativeRoomSubtitle(row, "в сети")
        assertEquals("в сети", subtitle(chat))
        assertEquals("", subtitle(chat.copy(saved = true)))
        assertEquals("бот", subtitle(chat.copy(isBot = true)))
        assertEquals("Проект", subtitle(chat.copy(parentId = 99L, parentName = "Проект")))
        assertEquals("21 участник", subtitle(chat.copy(kind = "group", memberCount = 21)))
        assertEquals("12 участников", subtitle(chat.copy(kind = "group", memberCount = 12)))
        assertEquals("32 подписчика", subtitle(chat.copy(kind = "channel", memberCount = 32)))
        assertEquals("114 подписчиков", subtitle(chat.copy(kind = "channel", memberCount = 114)))
    }

    @Test fun tailsOnlyBelongToTheLastBubbleOfARoundedGroup() {
        val end = NativeChatBubbleShape(14.dp, outgoing = true, joinedAbove = true, joinedBelow = false)
        assertEquals(6.dp, end.tailSpace)
        assertEquals(6.dp, end.copy(outgoing = false).tailSpace)
        assertEquals(0.dp, end.copy(joinedBelow = true).tailSpace)
        assertEquals(0.dp, end.copy(radius = 0.dp).tailSpace)
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w360dp-h640dp-mdpi", application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeChatTimestampLayoutTest {
    @get:Rule val compose = createEmptyComposeRule()

    @Test fun timestampUsesFreeSpaceOnLastLineOrWrapsBelowTheText() {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible()
        try {
            compose.runOnUiThread {
                activity.get().setContent {
                    Column(Modifier.width(176.dp)) {
                        listOf(46.dp, 174.dp).forEachIndexed { index, stampWidth ->
                            NativeChatTextLine(content = { measured ->
                                NativeText("Привет\nДа", Modifier.width(176.dp).testTag("text-$index"),
                                    fontSize = 16.sp, lineHeight = 22.sp, onTextLayout = measured)
                            }, stamp = {
                                Box(Modifier.size(stampWidth, 14.dp).testTag("time-$index"))
                            })
                        }
                    }
                }
            }
            fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).getUnclippedBoundsInRoot()
            val body = bounds("text-0")
            val inline = bounds("time-0")
            assertTrue(inline.top < body.bottom && inline.left > body.left + 80.dp)
            assertTrue(bounds("time-1").top >= bounds("text-1").bottom)
        } finally {
            compose.runOnUiThread { activity.pause().stop().destroy() }
        }
    }
}
