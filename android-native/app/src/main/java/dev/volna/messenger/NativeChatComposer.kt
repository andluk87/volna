package dev.volna.messenger

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue

/** A message edit temporarily replaces the composer, keeping the unsent draft intact. */
internal class NativeChatComposer(
    initialInput: TextFieldValue,
    initialEntities: List<NativeEmojiEntity>,
    private val save: (TextFieldValue, List<NativeEmojiEntity>) -> Unit
) {
    val input = mutableStateOf(initialInput)
    val entities = mutableStateOf(initialEntities)
    val reply = mutableStateOf<VolnaMessage?>(null)
    val edit = mutableStateOf<VolnaMessage?>(null)
    private var draft: TextFieldValue? = null
    private var draftEntities = emptyList<NativeEmojiEntity>()
    private var draftReply: VolnaMessage? = null

    fun saveDraft() {
        if (edit.value == null) save(input.value, entities.value)
    }

    fun beginEdit(message: VolnaMessage) {
        if (edit.value == null) {
            // Flush immediately, even when the typing debounce hasn't fired yet.
            saveDraft()
            draft = input.value.copy(composition = null)
            draftEntities = entities.value
            draftReply = reply.value
        }
        edit.value = message
        reply.value = null
        input.value = TextFieldValue(message.text, TextRange(message.text.length))
        entities.value = message.emojiEntities
    }

    fun cancelEdit() {
        input.value = draft ?: return
        entities.value = draftEntities
        reply.value = draftReply
        edit.value = null
        draft = null
        draftEntities = emptyList()
        draftReply = null
    }

    fun replyTo(message: VolnaMessage) {
        cancelEdit()
        reply.value = message
    }

    fun editSaved(id: Long, text: String, sentEntities: List<NativeEmojiEntity>) {
        // The user may have continued typing or opened a different edit during the request.
        if (edit.value?.id == id && input.value.text == text && entities.value == sentEntities) cancelEdit()
    }
}
