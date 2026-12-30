package dev.volna.messenger

import android.app.Application
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import java.io.File
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeAlbumEditorTest {
    private val first = VolnaMessage(50, 1, "Автор", "Раз", "", false, "Фото", "p", "image/jpeg",
        albumId = "album", chatId = 24, mediaSpoiler = true)
    private val second = first.copy(id = 51, attachmentName = "Видео", attachmentId = "v", attachmentMime = "video/mp4")

    @Test fun reorderKeepsContentsCaptionsAndFlagsOnTheSameMessage() {
        val album = listOf(first, second, first.copy(id = 52))
        val moved = nativeMoveAlbumItem(album, 0, 2)
        assertSame(first, moved.last())
        assertEquals(album, nativeMoveAlbumItem(moved, 2, 0))
        assertEquals(album, nativeMoveAlbumItem(album, 1, -1))
        assertEquals(album, nativeMoveAlbumItem(album, 3, 0))
    }

    @Test fun onlyAcceptsAnEditableSetContainingTheOriginalMessage() {
        assertTrue(nativeEditableAlbum(first, listOf(second, first)))
        assertFalse(nativeEditableAlbum(first, listOf(first)))
        assertFalse(nativeEditableAlbum(first, listOf(second, second.copy(id = 52))))
        for (invalid in listOf(first, second.copy(attachmentId = null), second.copy(chatId = 20),
            second.copy(senderId = 9), second.copy(albumId = "different"), second.copy(deleted = true),
            second.copy(attachmentMime = "text/plain"), second.copy(expressionKind = "sticker"))) {
            assertFalse(nativeEditableAlbum(first, listOf(first, invalid)))
        }
    }

    @Test fun selectedOrderAndSilentFlagSurviveRestartAndCannotShiftAfterUpload() = runBlocking {
        val context = RuntimeEnvironment.getApplication()
        val files = (1..3).map { i ->
            val file = File(context.cacheDir, "$i.jpg").apply { writeText("test-$i") }
            NativeSelectedAttachment(Uri.fromFile(file), file.name, "image/jpeg", true)
        }
        val batch = NativeAttachmentBatch(24, files, "Подпись", 9, {}, account = 91)
        assertFalse(batch.silent)
        for (invalid in listOf(emptyList(), listOf(1, 1), listOf(0, 3))) {
            assertTrue(runCatching { batch.select(invalid) }.isFailure)
            assertEquals(files, batch.files)
        }
        batch.select(listOf(2, 0))
        batch.silent = true
        batch.mediaSpoiler = true
        batch.caption = batch.initialCaption
        NativeAttachmentOutbox.prepare(context, batch)
        batch.uploads[0] = "third-upload"
        NativeAttachmentOutbox.save(context, batch)
        assertTrue(runCatching { batch.select(listOf(1, 0)) }.isFailure)
        val restored = NativeAttachmentOutbox.list(context, 91).single()
        assertTrue(restored.silent && restored.mediaSpoiler)
        assertEquals("third-upload", restored.uploads[0])
        assertEquals(listOf("3.jpg", "1.jpg"), restored.files.map { it.name })
        assertEquals(listOf("test-3", "test-1"), restored.files.map { File(it.uri.path!!).readText() })
        assertTrue(runCatching { restored.select(listOf(0)) }.isFailure)
        NativeAttachmentOutbox.remove(context, restored)
    }
}

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h850dp-mdpi", application = Application::class)
class NativeAlbumGridUiTest {
    @get:Rule val compose = createEmptyComposeRule()

    @Test fun moveSelectionAndRemoveItWithoutRemovingTheLastItem() {
        val activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible()
        try {
            val names = mutableStateOf(listOf("A", "B", "C"))
            compose.runOnUiThread {
                activity.get().setContent {
                    VolnaTheme(NativeAppearance()) {
                        Column {
                            NativeAlbumGrid(names.value, true,
                                onMove = { from, to -> names.value = nativeMoveAlbumItem(names.value, from, to) },
                                onRemove = { at -> names.value = names.value.filterIndexed { i, _ -> i != at } }
                            ) { NativeText(names.value[it]) }
                        }
                    }
                }
            }
            compose.waitForIdle()
            compose.onNodeWithContentDescription("Переместить раньше").assertIsNotEnabled()
            compose.onNodeWithTag("album-position-2").performClick()
            compose.onNodeWithContentDescription("Переместить раньше").performClick()
            compose.runOnIdle { assertEquals(listOf("A", "C", "B"), names.value) }
            compose.onNodeWithContentDescription("Убрать из отправки").performClick()
            compose.runOnIdle { assertEquals(listOf("A", "B"), names.value) }
            compose.onNodeWithContentDescription("Убрать из отправки").performClick()
            compose.runOnIdle { assertEquals(listOf("A"), names.value) }
            compose.onNodeWithContentDescription("Убрать из отправки").assertDoesNotExist()
        } finally {
            compose.runOnUiThread { activity.pause().stop().destroy() }
        }
    }
}
