package dev.volna.messenger

import android.app.Application
import android.graphics.Bitmap
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import java.io.File
import java.io.IOException
import kotlinx.coroutines.runBlocking
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class, qualifiers = "w393dp-h850dp-mdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeStoryComposerTest {
    @get:Rule val compose = createEmptyComposeRule()
    private lateinit var activity: ActivityController<ComponentActivity>
    @Before fun startActivity() { activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible() }
    @After fun closeActivity() { compose.runOnUiThread { activity.pause().stop().destroy() } }

    @Test fun requiresAnExplicitAudienceAndResetsOnAccountChange() {
        var dismissed = false
        val owner = mutableStateOf(VolnaUser(1, "alice", "Алиса"))
        val peers = listOf(VolnaChat(71, "Лена", "lena", "", "", 0, false, 2))
        val api = NativeApi("https://example.invalid")
        compose.runOnUiThread {
            activity.get().setContent {
                VolnaTheme(NativeAppearance(), updateSystemBars = false) {
                    NativeStoryComposer(owner.value, peers, "test", api,
                        { dismissed = true }, { fail("unexpected publish") })
                }
            }
        }
        compose.onNodeWithText("Опубликовать").assertIsNotEnabled()
        compose.onNode(hasSetTextAction()).performTextInput("Не публиковать автоматически")
        compose.onNodeWithText("Опубликовать").assertIsNotEnabled()
        compose.onNodeWithText("Лена").performScrollTo().performClick()
        compose.onNodeWithText("Опубликовать").assertIsEnabled()
        compose.runOnIdle { owner.value = VolnaUser(3, "alex", "Алексей") }
        compose.onNodeWithText("Опубликовать").assertIsNotEnabled()
        compose.onNodeWithText("Не публиковать автоматически").assertDoesNotExist()
        compose.onNodeWithContentDescription("Закрыть редактор истории").performClick()
        compose.runOnIdle { assertTrue(dismissed) }
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class StoryPublicationTest {
    @get:Rule val tmp = TemporaryFolder()
    private val id = "32b56e82-d610-4c76-9941-b58cf927d932"
    private val attachment = "a".repeat(48)

    @Test fun audienceUsesDistinctPeopleAndNeverSavedChatsBotsOrGroups() {
        val chat = VolnaChat(71, "Лена", "lena", "", "", 0, false, 2)
        val all = listOf(chat, chat.copy(id = 72), chat.copy(peerId = 0), chat.copy(peerId = 1),
            chat.copy(peerId = 3, saved = true), chat.copy(peerId = 4, kind = "group"),
            chat.copy(peerId = 5, isBot = true), chat.copy(peerId = 6, parentId = 71))
        assertEquals(listOf(chat), storyRecipients(all, 1))
        val text = storyPublicationBody(id, " Текст ", setOf(2L), null)
        assertEquals("Текст", text.getString("text"))
        assertFalse(text.has("attachment_id"))
        assertTrue(runCatching { storyPublicationBody(id, " ", setOf(2L), null) }.isFailure)
        assertTrue(runCatching { storyPublicationBody(id, "a", emptySet(), null) }.isFailure)
        assertTrue(runCatching { storyPublicationBody(id, "a", (1L..101).toSet(), null) }.isFailure)
        assertTrue(runCatching { storyPublicationBody(id, "a".repeat(1001), setOf(2L), null) }.isFailure)
    }

    private fun video(): StorySelection {
        val dir = tmp.newFolder()
        val file = File(dir, "test.mp4").apply { writeBytes(ByteArray(16)) }
        return StorySelection(NativeUploadPayload(file, "История.mp4", "video/mp4", file.length()), dir)
    }

    @Test fun ambiguousCommitReusesExactUploadIdAudienceAndClientId() = runBlocking {
        val media = video()
        val requests = mutableListOf<String>()
        var uploads = 0
        suspend fun post() = publishNativeStory(media, id, " Текст ", setOf(7L, 3L), {}, {
            uploads++
            attachment
        }) { body ->
            requests += body.toString()
            if (requests.size == 1) throw IOException("response lost")
            22L
        }
        assertTrue(runCatching { post() }.exceptionOrNull() is IOException)
        assertEquals(attachment, media.receipt)
        assertEquals(22L, post())
        assertNull(media.receipt)
        assertEquals(1, uploads)
        assertEquals(requests.first(), requests.last())
        val body = org.json.JSONObject(requests.last())
        assertEquals(id, body.getString("client_id"))
        assertEquals(attachment, body.getString("attachment_id"))
        assertEquals("[3,7]", body.getJSONArray("recipients").toString())
        assertEquals("Текст", body.getString("text"))
    }

    @Test fun changedSessionAfterUploadCannotPublish() = runBlocking {
        val media = video()
        var active = true
        var committed = false
        val result = runCatching {
            publishNativeStory(media, id, "", setOf(2L), { check(active) },
                { active = false; attachment }, { committed = true; 22L })
        }
        assertTrue(result.isFailure)
        assertFalse(committed)
        assertEquals(attachment, media.receipt)
    }

    @Test fun photoIsConvertedInPrivateStagingWithoutOriginalName() = runBlocking {
        val original = tmp.newFile("private-location.jpg")
        val bitmap = Bitmap.createBitmap(40, 30, Bitmap.Config.ARGB_8888)
        original.outputStream().use { assertTrue(bitmap.compress(Bitmap.CompressFormat.JPEG, 99, it)) }
        bitmap.recycle()
        val selected = NativeSelectedAttachment(Uri.fromFile(original), original.name, "image/jpeg", true, original.length())
        val media = prepareStorySelection(tmp.root, selected) { original.inputStream() }
        val payload = media.payload
        assertTrue(payload.name.startsWith("История."))
        assertTrue(payload.file.name.contains(".photo."))
        assertTrue(payload.length in 1..storyUploadBytes)
        assertEquals(listOf(payload.file), payload.file.parentFile!!.listFiles()!!.toList())
        media.remove()
        assertFalse(payload.file.exists())
        assertTrue(original.exists())
    }

    @Test fun checksSizeBeforeOpeningAndRejectsRenamedFilesWithoutLeaks() = runBlocking {
        val selected = NativeSelectedAttachment(Uri.EMPTY, "fake.mp4", "video/mp4", size = storyUploadBytes + 1)
        var opened = false
        val tooLarge = runCatching { prepareStorySelection(tmp.root, selected) { opened = true; null } }
        assertFalse(opened)
        assertTrue(tooLarge.exceptionOrNull() is IllegalArgumentException)
        val fake = runCatching { prepareStorySelection(tmp.root, selected.copy(size = 0)) { ByteArray(64).inputStream() } }
        assertTrue(fake.exceptionOrNull() is IllegalArgumentException)
        assertTrue(File(tmp.root, "story-selection").listFiles().orEmpty().isEmpty())
    }
}
