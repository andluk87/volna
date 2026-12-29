package dev.volna.messenger

import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import org.junit.Assert.*
import org.junit.Test

class NativeChatComposerTest {
    private val draft = TextFieldValue("A☀B", TextRange(1, 2))
    private val spans = listOf(NativeEmojiEntity("sun", 1, 1))
    private val message = VolnaMessage(12, 9, "Имя", "Отправлено", "", false, null)
    private val saved = mutableListOf<Pair<TextFieldValue, List<NativeEmojiEntity>>>()
    private val composer = NativeChatComposer(draft, spans) { value, entities -> saved.add(value to entities) }

    @Test fun cancelRestoresUnflushedDraftAndSelectionAfterSwitchingEdits() {
        composer.replyTo(message)
        composer.beginEdit(message)
        assertEquals(listOf(draft to spans), saved)
        assertNull(composer.reply.value)
        composer.input.value = TextFieldValue("**Изменено**")
        composer.saveDraft()
        composer.beginEdit(message.copy(id = 13))
        composer.cancelEdit()
        assertEquals(draft, composer.input.value)
        assertEquals(spans, composer.entities.value)
        assertEquals(message, composer.reply.value)
        assertEquals(listOf(draft to spans), saved)
    }

    @Test fun successfulEditRestoresDraftWithoutResendingIt() {
        composer.beginEdit(message)
        composer.input.value = TextFieldValue("Новый текст")
        composer.editSaved(message.id, "Новый текст", emptyList())
        assertNull(composer.edit.value)
        assertEquals(draft, composer.input.value)
        assertEquals(spans, composer.entities.value)
    }

    @Test fun lateEditResponseCannotOverwriteFurtherChangesOrAnotherTarget() {
        composer.beginEdit(message)
        composer.input.value = TextFieldValue("Пишу дальше")
        composer.editSaved(message.id, message.text, emptyList())
        assertEquals("Пишу дальше", composer.input.value.text)
        assertEquals(message, composer.edit.value)
        val newer = message.copy(id = 13)
        composer.beginEdit(newer)
        composer.editSaved(message.id, message.text, emptyList())
        assertEquals(newer, composer.edit.value)
        composer.replyTo(message)
        assertEquals(draft, composer.input.value)
        assertEquals(message, composer.reply.value)
        assertNull(composer.edit.value)
    }

    @Test fun historyPollCannotUndoLiveEventsOrResurrectClearedMessages() {
        val history = (1L..60L).map { message.copy(id = it) }
        val fresh = history.takeLast(50)
        assertNull(nativeMergeHistory(history, history + message.copy(id = 61), fresh))
        assertNull(nativeMergeHistory(history, history.dropLast(1) + message.copy(id = 60, text = "Правка"), fresh))
        assertNull(nativeMergeHistory(history, emptyList(), fresh))
        assertEquals(history, nativeMergeHistory(history, history, fresh))
        assertEquals(fresh.takeLast(2), nativeMergeHistory(history, history, fresh.takeLast(2)))
        assertEquals(emptyList<VolnaMessage>(), nativeMergeHistory(history, history, emptyList()))
    }
}
