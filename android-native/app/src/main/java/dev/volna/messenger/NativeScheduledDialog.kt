package dev.volna.messenger

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import java.time.LocalDate
import java.time.LocalTime
import java.util.UUID
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collect

private fun scheduleError(e: Exception) = when (e) {
    is IllegalArgumentException, is IllegalStateException ->
        e.message ?: "Не удалось выполнить действие"
    else -> "Нет связи с сервером. Проверьте подключение и повторите попытку."
}

@Composable
internal fun NativeScheduledDialog(
    api: NativeApi, token: String, account: Long, chat: VolnaChat,
    draft: String, entities: List<NativeEmojiEntity>, replyId: Long?, canCreate: Boolean,
    onDismiss: () -> Unit, initialEffect: String? = null, quote: NativeReplyQuote? = null,
    onCreated: (String, List<NativeEmojiEntity>, Long?) -> Unit
) = key(account, token, chat.id) {
    val scope = rememberCoroutineScope()
    var rows by remember { mutableStateOf<List<NativeScheduledItem>?>(null) }
    var problem by remember { mutableStateOf("") }
    var revision by remember { mutableStateOf(0) }
    var editing by remember { mutableStateOf<NativeScheduledItem?>(null) }
    var editor by remember { mutableStateOf(canCreate && draft.isNotBlank()) }
    var action by remember { mutableStateOf<Pair<NativeScheduledItem, String>?>(null) }
    var saving by remember { mutableStateOf(false) }
    var uploadTask by remember { mutableStateOf<Job?>(null) }

    fun read() = nativeScheduledItems(api.scheduled(token, chat.id), chat.id)
    LaunchedEffect(Unit) {
        launch {
            MessagingService.signals.collect { event ->
                if (event.account == account && event.type in setOf("scheduled", "connected")) revision++
            }
        }
        while (isActive) { delay(30_000); revision++ }
    }
    LaunchedEffect(revision) {
        try {
            rows = withContext(Dispatchers.IO) { read() }
            problem = ""
        } catch (cancelled: CancellationException) { throw cancelled }
          catch (e: Exception) { problem = scheduleError(e) }
    }

    fun back() {
        when {
            saving -> Unit
            uploadTask != null -> uploadTask?.cancel()
            editor -> { editor = false; editing = null }
            else -> onDismiss()
        }
    }

    Dialog(onDismissRequest = ::back, properties = DialogProperties(
        usePlatformDefaultWidth = false, decorFitsSystemWindows = false
    )) {
        Surface(Modifier.widthIn(max = 540.dp).fillMaxSize(), color = Panel, contentColor = TextMain) {
            Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding()) {
                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(enabled = !saving, onClick = ::back) {
                        Icon(Icons.Outlined.ArrowBack, if (uploadTask != null) "Остановить загрузку" else "Назад")
                    }
                    Column(Modifier.weight(1f)) {
                        NativeText(if (!editor) "Отложенные сообщения" else if (editing == null)
                            "Отложить отправку" else "Изменить сообщение",
                            fontWeight = FontWeight.SemiBold, fontSize = 17.sp)
                        NativeText(chat.name, color = Muted, fontSize = 13.sp, maxLines = 1,
                            overflow = TextOverflow.Ellipsis)
                    }
                    if (!editor) IconButton(onClick = { revision++ }, enabled = !saving) {
                        Icon(Icons.Outlined.Refresh, "Обновить список", tint = Accent)
                    }
                }
                if (problem.isNotEmpty()) NativeText(problem, Modifier.padding(12.dp),
                    color = MaterialTheme.colorScheme.error, fontSize = 14.sp)
                if (editor) {
                    val original = editing
                    ScheduleEditor(
                        api, token, chat, original, draft, entities, replyId, initialEffect, quote,
                        stale = original != null && rows?.contains(original) == false,
                        busy = saving || uploadTask != null,
                        task = { uploadTask = it }, committing = { saving = it },
                        verify = {
                            if (original != null) check(withContext(Dispatchers.IO) { read().contains(original) }) {
                                "Сообщение изменилось. Откройте его заново."
                            }
                        },
                        saved = { submitted, spans ->
                            if (original == null) onCreated(submitted, spans, replyId)
                            editor = false
                            editing = null
                            revision++
                        }
                    )
                } else {
                    val list = rows
                    if (saving) LinearProgressIndicator(Modifier.fillMaxWidth())
                    if (list.isNullOrEmpty()) {
                        Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                            if (list == null && problem.isEmpty()) CircularProgressIndicator()
                            else NativeText(if (list == null) "Список недоступен" else "Отложенных сообщений пока нет", color = Muted)
                        }
                    } else LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(12.dp)) {
                        items(list, key = { it.id }) { row ->
                            ScheduleCard(row, chat.canSend, !saving) { command ->
                                if (command == "edit") { editing = row; editor = true }
                                else action = row to command
                            }
                        }
                    }
                    if (canCreate) Button(enabled = !saving, onClick = { editing = null; editor = true },
                        modifier = Modifier.fillMaxWidth().padding(12.dp)) { Text("Отложить сообщение") }
                }
            }
        }
        action?.let { (row, command) ->
            val send = command == "send"
            AlertDialog(onDismissRequest = { action = null },
                title = { NativeText(if (send) "Отправить сейчас?" else "Отменить отправку?") },
                text = { NativeText(if (row.plan.repeat == "never") row.text.ifBlank { "Вложения" }
                    else if (send) "Следующие повторы останутся в расписании."
                    else "Все будущие повторы будут отменены.", maxLines = 4, overflow = TextOverflow.Ellipsis) },
                confirmButton = {
                    TextButton(onClick = {
                        action = null
                        saving = true
                        problem = ""
                        scope.launch {
                            try {
                                withContext(Dispatchers.IO) {
                                    check(read().contains(row)) { "Сообщение уже изменилось" }
                                    api.scheduledAction(token, row.id, command)
                                }
                                revision++
                            } catch (cancelled: CancellationException) { throw cancelled }
                              catch (e: Exception) { problem = scheduleError(e) }
                              finally { saving = false }
                        }
                    }) { NativeText(if (send) "Отправить" else "Отменить отправку") }
                }, dismissButton = { TextButton(onClick = { action = null }) { NativeText("Назад") } })
        }
    }
}

@Composable
private fun ScheduleCard(row: NativeScheduledItem, writable: Boolean, enabled: Boolean, invoke: (String) -> Unit) {
    Card(Modifier.fillMaxWidth().padding(vertical = 5.dp), colors = CardDefaults.cardColors(containerColor = Input)) {
        Column(Modifier.padding(12.dp)) {
            NativeText(row.plan.label(), color = AccentText, fontSize = 14.sp)
            if (row.text.isNotBlank()) NativeText(row.text, Modifier.padding(top = 6.dp),
                fontSize = 16.sp, maxLines = 5, overflow = TextOverflow.Ellipsis)
            if (row.files.isNotEmpty()) NativeText(if (row.spoiler) "Под спойлером · " + row.files.size
                else row.files.joinToString(), color = Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            val note = listOfNotNull("Без звука".takeIf { row.plan.silent }, "Ответ".takeIf { row.reply != null },
                row.effect.takeIf { it.isNotBlank() }).joinToString(" · ")
            if (note.isNotBlank()) NativeText(note, color = Muted, fontSize = 13.sp)
            row.failure?.let { NativeText(it, color = MaterialTheme.colorScheme.error) }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                if (writable) {
                    TextButton(enabled = enabled, onClick = { invoke("send") }) { NativeText("Отправить сейчас", color = AccentText) }
                    Spacer(Modifier.weight(1f))
                    IconButton(enabled = enabled, onClick = { invoke("edit") }) {
                        Icon(Icons.Outlined.Edit, "Изменить", tint = Muted)
                    }
                }
                IconButton(enabled = enabled, onClick = { invoke("cancel") }) {
                    Icon(Icons.Outlined.DeleteOutline, "Отменить отправку", tint = Muted)
                }
            }
        }
    }
}

@Composable
private fun ScheduleEditor(
    api: NativeApi, token: String, chat: VolnaChat, original: NativeScheduledItem?,
    draft: String, spans: List<NativeEmojiEntity>, replyId: Long?, initialEffect: String?, quote: NativeReplyQuote?, stale: Boolean, busy: Boolean,
    task: (Job?) -> Unit, committing: (Boolean) -> Unit, verify: suspend () -> Unit,
    saved: (String, List<NativeEmojiEntity>) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var text by remember { mutableStateOf(original?.text ?: draft) }
    var plan by remember {
        val nextHour = java.time.ZonedDateTime.now().plusHours(1).withSecond(0).withNano(0)
        val due = nextHour.toInstant().toEpochMilli()
        val previous = original?.plan
        mutableStateOf(when {
            previous == null -> NativeSchedule(due)
            previous.due < System.currentTimeMillis() + 1000 -> previous.copy(due = due)
            else -> previous
        })
    }
    var effect by remember { mutableStateOf(initialEffect.orEmpty()) }
    var spoiler by remember { mutableStateOf(false) }
    var uploads by remember { mutableStateOf(NativeScheduleUploads(emptyList())) }
    var error by remember { mutableStateOf("") }
    var progress by remember { mutableStateOf("") }
    var picking by remember { mutableStateOf(false) }
    val ready = text.isNotBlank() || !original?.files.isNullOrEmpty() || uploads.files.isNotEmpty()
    val editable = !busy && !picking && !stale && chat.canSend
    val id = remember(plan, text, uploads, replyId, spans, spoiler, effect) { UUID.randomUUID().toString() }
    val onlineAllowed = chat.kind == "direct" && !chat.saved && chat.peerId > 0 && !chat.isBot
    val current = uploads
    val files = current.files
    LaunchedEffect(current) {
        try { awaitCancellation() } finally { current.discard(api, token) }
    }

    fun select(uris: List<Uri>, media: Boolean) {
        if (uris.isEmpty() || !editable) return
        picking = true
        error = ""
        scope.launch {
            try {
                val picked = withContext(Dispatchers.IO) {
                    selectedAttachments(context.contentResolver, uris, photos = media)
                        .map { if (media) it else it.imageAsFile() }
                }
                check(!media || picked.all { it.mime.startsWith("image/") || it.mime.startsWith("video/") }) {
                    "Выберите фотографии или видео"
                }
                uploads = NativeScheduleUploads(picked)
                spoiler = false
            } catch (cancelled: CancellationException) { throw cancelled }
              catch (e: Exception) { error = scheduleError(e) }
              finally { picking = false }
        }
    }
    val mediaPicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { select(it, true) }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { select(listOfNotNull(it), false) }

    fun submit() {
        if (!editable) return
        val submitted = text
        val entities = if (original == null && submitted == draft) spans else emptyList()
        error = ""
        val operation = scope.launch(start = CoroutineStart.LAZY) {
            try {
                plan.parameters(System.currentTimeMillis())
                val ids = current.upload(context, api, token) { index, sent, size ->
                    launch {
                        progress = "Файл " + (index + 1) + " из " + files.size +
                            if (size > 0) " · " + (sent * 100 / size) + "%" else ""
                    }
                }
                ensureActive()
                val body = nativeScheduleBody(plan, submitted, id.takeIf { original == null },
                    replyId, entities, ids, spoiler, effect)
                if (original == null && replyId != null && quote != null) body.put("reply_quote", quote.json())
                committing(true)
                progress = "Сохраняем на сервере…"
                verify()
                withContext(Dispatchers.IO) {
                    if (original == null) api.schedule(token, chat.id, body)
                    else api.scheduledAction(token, original.id, "edit", body)
                }
                current.submitted()
                saved(submitted, entities)
            } catch (cancelled: CancellationException) { throw cancelled }
              catch (e: Exception) {
                if (e is NativeApiException && e.errorCode == "UPLOAD_EXPIRED") current.discard(api, token)
                error = scheduleError(e)
            } finally {
                progress = ""
                committing(false)
                task(null)
            }
        }
        task(operation)
        operation.start()
    }

    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if ((original?.reply ?: replyId.takeIf { original == null }) != null)
                NativeText("Ответ на сообщение", color = Muted)
            NativeOutlinedTextField(text, { if (it.length <= 4000) text = it }, enabled = editable,
                label = { NativeText("Сообщение или подпись") }, modifier = Modifier.fillMaxWidth(), maxLines = 6)
            if (original == null) {
                Row(Modifier.fillMaxWidth()) {
                    TextButton(onClick = { mediaPicker.launch(arrayOf("image/*", "video/*")) }, enabled = editable) {
                        NativeText("Фото и видео", color = AccentText)
                    }
                    TextButton(onClick = { filePicker.launch(arrayOf("*/*")) }, enabled = editable) {
                        NativeText("Файл", color = AccentText)
                    }
                }
                if (files.isNotEmpty()) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        NativeText(files.joinToString { it.name }, Modifier.weight(1f), maxLines = 3,
                            overflow = TextOverflow.Ellipsis, color = Muted)
                        IconButton(enabled = editable, onClick = {
                            uploads = NativeScheduleUploads(emptyList())
                            spoiler = false
                        }) { Icon(Icons.Outlined.Clear, "Убрать вложения", tint = Muted) }
                    }
                    if (nativeCanSpoil(files)) ScheduleToggle("Скрыть под спойлером", spoiler, editable) { spoiler = it }
                }
            } else if (original.files.isNotEmpty()) {
                NativeText(if (original.spoiler) "Вложения под спойлером" else original.files.joinToString(),
                    color = Muted, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            if (onlineAllowed || plan.online) {
                ScheduleToggle("Когда собеседник будет в сети", plan.online, editable) { plan = plan.copy(online = it) }
            }
            if (!plan.online) {
                val timestamp = plan.dateTime()
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(onClick = {
                        DatePickerDialog(context, { _, y, m, d ->
                            plan = plan.copy(due = timestamp.with(LocalDate.of(y, m + 1, d)).toInstant().toEpochMilli())
                        }, timestamp.year, timestamp.monthValue - 1, timestamp.dayOfMonth).show()
                    }, enabled = editable, modifier = Modifier.weight(1f)) {
                        Text(timestamp.toLocalDate().format(java.time.format.DateTimeFormatter.ofPattern("dd.MM.yyyy")))
                    }
                    OutlinedButton(onClick = {
                        TimePickerDialog(context, { _, hour, minute ->
                            plan = plan.copy(due = timestamp.with(LocalTime.of(hour, minute)).toInstant().toEpochMilli())
                        }, timestamp.hour, timestamp.minute, true).show()
                    }, enabled = editable) { Text(timestamp.toLocalTime().withSecond(0).withNano(0).toString()) }
                }
                NativeText("Часовой пояс · " + plan.zone, color = Muted, fontSize = 13.sp)
                var repeatMenu by remember { mutableStateOf(false) }
                Box {
                    TextButton(enabled = editable, onClick = { repeatMenu = true }) {
                        Icon(Icons.Outlined.Repeat, null, tint = AccentText)
                        NativeText(scheduleRepeats[plan.repeat] ?: "Повторять", Modifier.padding(start = 8.dp), color = AccentText)
                    }
                    DropdownMenu(expanded = repeatMenu, onDismissRequest = { repeatMenu = false }) {
                        scheduleRepeats.forEach { (kind, label) ->
                            DropdownMenuItem(text = { NativeText(label) }, onClick = {
                                repeatMenu = false
                                plan = plan.copy(repeat = kind)
                            })
                        }
                    }
                }
            }
            ScheduleToggle("Отправить без звука", plan.silent, editable) { plan = plan.copy(silent = it) }
            if (original == null) {
                var effectsOpen by remember { mutableStateOf(false) }
                Box {
                    TextButton(enabled = editable, onClick = { effectsOpen = true }) {
                        NativeText(effect.ifEmpty { "Без эффекта" }, color = AccentText)
                    }
                    DropdownMenu(expanded = effectsOpen, onDismissRequest = { effectsOpen = false }) {
                        for (choice in listOf("", "👍", "👎", "❤️", "🔥", "🎉", "💩", "🥰")) {
                            DropdownMenuItem(text = { NativeText(choice.ifEmpty { "Без эффекта" }) },
                                onClick = { effect = choice; effectsOpen = false })
                        }
                    }
                }
            }
        }
        if (busy) {
            LinearProgressIndicator(Modifier.fillMaxWidth())
            NativeText(progress, color = Muted, fontSize = 13.sp)
        }
        if (error.isNotEmpty() || stale) NativeText(if (stale) "Сообщение изменилось. Откройте его заново." else error,
            color = MaterialTheme.colorScheme.error, fontSize = 14.sp)
        Button(onClick = ::submit, enabled = editable && ready, modifier = Modifier.fillMaxWidth().padding(vertical = 10.dp)) {
            Text(if (original == null) "Запланировать" else "Сохранить")
        }
    }
}

@Composable
private fun ScheduleToggle(text: String, checked: Boolean, enabled: Boolean, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().toggleable(value = checked, enabled = enabled, onValueChange = change)
        .padding(vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(checked, onCheckedChange = null, enabled = enabled)
        NativeText(text, Modifier.padding(start = 10.dp), fontSize = 15.sp)
    }
}
