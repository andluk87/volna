package dev.volna.messenger

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Add
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.util.UUID
import kotlinx.coroutines.*

@Composable
internal fun NativeInteractiveComposer(
    poll: Boolean, chatId: Long, token: String, api: NativeApi,
    onDismiss: () -> Unit, onSent: (VolnaMessage) -> Unit
) = key(token, chatId, poll) {
    val scope = rememberCoroutineScope()
    val min = if (poll) 2 else 1
    val max = if (poll) 10 else 30
    val limit = if (poll) 100 else 200
    var title by rememberSaveable { mutableStateOf("") }
    var entries by rememberSaveable { mutableStateOf(ArrayList(List(min) { "" })) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val repeated = poll && nativeRepeatedOptions(entries)
    val valid = title.isNotBlank() && entries.all { it.isNotBlank() } && !repeated
    // A timeout may happen after the server commits the message. Keep the
    // request ID when retrying, including through activity recreation.
    val requestId = rememberSaveable(title.trim(), entries) { UUID.randomUUID().toString() }
    val sent by rememberUpdatedState(onSent)
    val close by rememberUpdatedState(onDismiss)
    fun send() {
        if (busy || !valid) return
        val body = nativeInteractiveBody(poll, title, entries, requestId)
        busy = true
        error = ""
        scope.launch {
            val result = try {
                withContext(Dispatchers.IO) { api.sendInteractive(token, chatId, body) }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                busy = false
                error = (failure as? NativeApiException)?.message
                    ?: "Не удалось подтвердить отправку. Проверьте соединение и повторите."
                return@launch
            }
            ensureActive()
            sent(result)
            close()
        }
    }

    Dialog(onDismissRequest = { if (!busy) close() }, properties = DialogProperties(
        usePlatformDefaultWidth = false, decorFitsSystemWindows = false,
        dismissOnClickOutside = !busy, dismissOnBackPress = !busy
    )) {
        val focus = LocalFocusManager.current
        val scroll = rememberScrollState()
        Surface(Modifier.widthIn(max = 540.dp).fillMaxSize(), color = Panel, contentColor = TextMain) {
            Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding()) {
                Row(Modifier.fillMaxWidth().padding(end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(enabled = !busy, onClick = { close() }) {
                        Icon(Icons.Outlined.Close, "Закрыть редактор")
                    }
                    NativeText(if (poll) "Новый опрос" else "Новый список",
                        Modifier.weight(1f), fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    NativeText("${entries.size} / $max", color = Muted, fontSize = 13.sp)
                }
                Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(scroll).padding(horizontal = 16.dp)) {
                    OutlinedTextField(
                        value = title,
                        onValueChange = { if (it.length <= 255) { title = it; error = "" } },
                        label = { NativeText(if (poll) "Вопрос" else "Название списка") },
                        supportingText = { NativeText("${title.length} / 255") },
                        enabled = !busy, shape = RoundedCornerShape(14.dp), maxLines = 5,
                        modifier = Modifier.fillMaxWidth().testTag("card-title")
                    )
                    NativeText(if (poll) "Варианты ответа" else "Пункты списка",
                        Modifier.padding(vertical = 8.dp), color = Accent,
                        fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                    entries.forEachIndexed { index, text ->
                        Row(Modifier.fillMaxWidth().padding(vertical = 3.dp),
                            verticalAlignment = Alignment.CenterVertically) {
                            val label = (if (poll) "Вариант" else "Пункт") + " " + (index + 1)
                            OutlinedTextField(
                                value = text,
                                onValueChange = { value ->
                                    if (value.length <= limit) {
                                        entries = ArrayList(entries).apply { set(index, value) }
                                        error = ""
                                    }
                                },
                                label = { NativeText(label) }, enabled = !busy, maxLines = 4,
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.weight(1f).testTag("card-item-$index")
                            )
                            if (entries.size > min) IconButton(enabled = !busy, onClick = {
                                focus.clearFocus()
                                entries = ArrayList(entries).apply { removeAt(index) }
                                error = ""
                            }) {
                                Icon(Icons.Outlined.DeleteOutline,
                                    if (poll) "Убрать вариант ${index + 1}" else "Убрать пункт ${index + 1}",
                                    tint = Muted)
                            }
                        }
                    }
                    if (entries.size < max) {
                        TextButton(enabled = !busy, onClick = {
                            entries = ArrayList(entries).apply { add("") }
                            error = ""
                            scope.launch {
                                withFrameNanos { }
                                scroll.animateScrollTo(scroll.maxValue)
                            }
                        }) {
                            Icon(Icons.Outlined.Add, null)
                            NativeText(if (poll) "Добавить вариант" else "Добавить пункт")
                        }
                    }
                    NativeText(if (poll) "Можно выбрать один ответ, изменить его или отменить голос. Опрос не анонимный."
                        else "Отмечать выполненные пункты могут все, кому разрешено отправлять сообщения в этот чат.",
                        Modifier.padding(vertical = 10.dp), color = Muted, fontSize = 13.sp)
                }
                if (error.isNotBlank() || repeated) {
                    NativeText(if (repeated) "Варианты ответа должны отличаться" else error,
                        Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
                        fontSize = 14.sp, color = MaterialTheme.colorScheme.error)
                }
                Button(
                    onClick = { focus.clearFocus(); send() }, enabled = valid && !busy,
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
                ) {
                    if (busy) CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    else Text(if (poll) "Отправить опрос" else "Отправить список")
                }
            }
        }
    }
}
