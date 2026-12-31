@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class, androidx.compose.foundation.layout.ExperimentalLayoutApi::class, androidx.compose.material3.ExperimentalMaterial3Api::class, kotlinx.coroutines.FlowPreview::class)
package dev.volna.messenger

import androidx.compose.ui.graphics.graphicsLayer
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.repeatOnLifecycle

import android.Manifest
import android.content.pm.PackageManager
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.appendInlineContent
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Send
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.TextRange
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeSource
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.input.key.*
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.unit.em
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private val NativeEmoji = listOf("👍", "❤️", "😂", "🔥", "🎉", "😮", "😢", "🙏", "👏", "😍", "🤔", "💯", "🥰", "👎", "✨", "💙", "😎", "🤝", "👋", "💪", "😭", "😡", "🤗", "🤣")

@Composable
internal fun ChatRoomScreen(
    user: VolnaUser?, chat: VolnaChat, messages: List<VolnaMessage>, busy: Boolean, error: String,
    searchQuery: String, searchResults: List<VolnaMessage>, pinnedMessages: List<VolnaMessage>,
    onSearch: (String) -> Unit, onForward: (VolnaMessage) -> Unit, onOpenProfile: (Long) -> Unit,
    token: String, callActive: Boolean, onCall: (VolnaChat) -> Unit, onVideo: (VolnaChat) -> Unit, onCommunity: () -> Unit, onTopics: () -> Unit,
    moreHistory: Boolean, loadingHistory: Boolean, onLoadOlder: () -> Unit, transcribingMessages: Set<Long>,
    onGallery: () -> Unit, onOpenAttachment: (VolnaMessage) -> Unit,
    onBack: () -> Unit, onSend: (String, Long?, List<NativeEmojiEntity>, Long?, NativeSendMode, (() -> Unit)?, (Boolean) -> Unit) -> Unit,
    onInteractiveSent: (VolnaMessage) -> Unit, interactivePending: Set<Long>,
    onCalendarPage: (Long, List<VolnaMessage>) -> Unit, onSearchMore: () -> Unit,
    searchBusy: Boolean, searchMore: Boolean,
    pendingContent: @Composable () -> Unit,
    api: NativeApi, onSendExpression: (NativeExpression, Long?, () -> Unit) -> Unit, onAppearance: () -> Unit,
    onPickFiles: (Boolean, String, Long?, NativeReplyQuote?, () -> Unit) -> Unit,
    onPickExtra: (String, String, Long?, NativeReplyQuote?, () -> Unit) -> Unit,
    onSendVoice: (java.io.File, Long?, () -> Unit) -> Unit,
    onPlayAudio: (VolnaMessage) -> Unit, voicePlayback: NativeVoicePlayback,
    onMessageAction: (VolnaMessage, String, String) -> Unit, onRetry: () -> Unit,
    focusMessageId: Long?, onFocusConsumed: () -> Unit, onJumpToMessage: (Long) -> Unit,
    startSearch: Boolean, onSearchStarted: () -> Unit, onVisibleMessage: (Long) -> Unit, earlierWindow: Boolean, onNewest: () -> Unit,
    onForwardMany: (List<VolnaMessage>) -> Unit, topicNavigation: @Composable () -> Unit = {}, readVisible: Boolean = true, photoReply: VolnaMessage? = null, onPhotoReplyConsumed: () -> Unit = {}, uploadContent: @Composable ()->Unit = {}, uploadKey: String? = null
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current
    val drafts = remember(user?.id) { NativeDrafts(context, user?.id ?: 0) }
    val composer = remember(chat.id, drafts) {
        NativeChatComposer(drafts.input(chat.id), drafts.entities(chat.id)) { value, spans ->
            drafts.setInput(chat.id, value, spans)
        }
    }
    var input by composer.input
    var entities by composer.entities
    var replyTo by composer.reply
    var quoteSource by remember(chat.id, token) { mutableStateOf<VolnaMessage?>(null) }
    var selectedQuote by remember(chat.id, token) { mutableStateOf<Pair<VolnaMessage, NativeReplyQuote>?>(null) }
    val quote = selectedQuote?.takeIf { it.first === replyTo }?.second
    fun replyDefault(message: VolnaMessage) { selectedQuote = null; composer.replyTo(message) }
    var scheduledOpen by remember(chat.id, token) { mutableStateOf(false) }
    var scheduledEffect by remember(chat.id, token) { mutableStateOf<String?>(null) }
    var interactiveKind by remember(chat.id, token) { mutableStateOf("") }
    var sendOptions by remember(chat.id, token) { mutableStateOf(false) }
    var calendarOpen by remember(chat.id, token) { mutableStateOf(false) }
    var calendarDate by remember(chat.id, token) { mutableStateOf<String?>(null) }
    val editTarget by composer.edit
    var failedDraft by remember(chat.id, user?.id) { mutableStateOf(drafts.failed(chat.id)) }
    val panel = remember(chat.id, user?.id) { NativePanelState().apply { tab = NativeExpressionStore(context, user?.id ?: 0).lastTab } }
    var botCommands by remember(chat.id,token){mutableStateOf(emptyList<NativeBotCommand>())}
    var botSending by remember(chat.id,token){mutableStateOf(false)}
    LaunchedEffect(chat.id,token){
        if(chat.kind=="direct")try{botCommands=withContext(Dispatchers.IO){api.botCommands(token,chat.id)}}catch(cancelled:CancellationException){throw cancelled}catch(_:Exception){}
    }
    val inputFocus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    val focus = LocalFocusManager.current
    val catalog = LocalEmojiCatalog.current
    val emojiFont = LocalEmojiFont.current
    val density = LocalDensity.current
    val ime = WindowInsets.ime.getBottom(density) / density.density
    var composerHeight by remember { mutableStateOf(64f) }
    var keyboardHeight by remember { mutableStateOf(300f) }
    val recorder = remember(chat.id) { NativeRecorder(context, scope) { Toast.makeText(context, it, Toast.LENGTH_SHORT).show() } }
    LaunchedEffect(ime) { if (ime >= 160 && !panel.open) keyboardHeight = ime }
    fun changeInput(next: TextFieldValue) { if (next.text.length <= 4000) { entities = NativeEmojiEditing.adjustEntities(input.text, next.text, entities); input = next } }
    fun clearInput() { input = TextFieldValue(); entities = emptyList(); composer.saveDraft() }
    fun showKeyboard() {
        panel.open = false
        panel.searching = false
        if (!recorder.recording && chat.canSend) scope.launch {
            if (!recorder.recording) {
                inputFocus.requestFocus()
                delay(50)
                keyboard?.show()
            }
        }
    }
    fun togglePanel() { if (panel.open) showKeyboard() else { focus.clearFocus(); keyboard?.hide(); panel.open = true; panel.searching = false;  } }

    LaunchedEffect(photoReply?.id) { photoReply?.takeIf { it.chatId == chat.id }?.let { replyDefault(it); showKeyboard(); onPhotoReplyConsumed() } }
    var searchOpen by remember(chat.id) { mutableStateOf(false) }
    var showPins by remember(chat.id) { mutableStateOf(false) }
    var menu by remember(chat.id) { mutableStateOf(false) }
    var formattingSelection by remember(chat.id) { mutableStateOf<TextRange?>(null) }
    var formattingMenu by remember(chat.id) { mutableStateOf(false) }
    var formattingDialog by remember(chat.id) { mutableStateOf<String?>(null) }
    var formattingOption by remember(chat.id) { mutableStateOf("") }
    var formattingError by remember(chat.id) { mutableStateOf("") }
    fun applyFormat(kind: String, option: String? = null) {
        formattingMenu = false
        if (kind in listOf("link", "code") && option == null) { if (formattingSelection == null) formattingSelection = input.selection; formattingDialog = kind; formattingOption = if (kind == "link") "https://" else "js"; formattingError = ""; return }
        try { val result = nativeFormatSelection(input.text, entities, (formattingSelection ?: input.selection).min, (formattingSelection ?: input.selection).max, kind, option.orEmpty()); input = TextFieldValue(result.text, TextRange(result.start,result.end)); entities = result.entities; composer.saveDraft(); formattingDialog = null; formattingSelection = null; inputFocus.requestFocus() } catch (problem: IllegalArgumentException) { formattingError = problem.message.orEmpty(); if (formattingDialog == null) Toast.makeText(context,formattingError,Toast.LENGTH_SHORT).show() }
    }
    var attachmentMenu by remember(chat.id) { mutableStateOf(false) }
    var selection by remember(chat.id) { mutableStateOf(emptySet<Long>()) }
    var deleteSelected by remember { mutableStateOf(false) }
    var firstScroll by remember(chat.id) { mutableStateOf(false) }
    var previousCount by remember(chat.id) { mutableStateOf(0) }
    var previousLastId by remember(chat.id) { mutableStateOf<Long?>(null) }
    var newMessages by remember(chat.id) { mutableStateOf(0) }
    var highlighted by remember(chat.id) { mutableStateOf<Long?>(null) }
    val motion = LocalMotionEnabled.current
    val listState = remember(chat.id) { androidx.compose.foundation.lazy.LazyListState() }
    val canModerate = chat.kind in listOf("group", "channel") && chat.role in listOf("owner", "admin")
    val canPin = chat.kind !in listOf("group", "channel") || canModerate
    val micPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted && !callActive) recorder.start(true) else Toast.makeText(context, "Разрешите микрофон для записи", Toast.LENGTH_SHORT).show()
    }
    SideEffect { recorder.beforeStart = voicePlayback::stop; recorder.onSend = { file ->
        onSendVoice(file, replyTo?.id) { replyTo = null }
    } }
    DisposableEffect(recorder) {
        val owner = context as? androidx.lifecycle.LifecycleOwner
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event -> if (event == androidx.lifecycle.Lifecycle.Event.ON_STOP) recorder.cancel() }
        owner?.lifecycle?.addObserver(observer)
        onDispose { owner?.lifecycle?.removeObserver(observer); recorder.cancel() }
    }
    LaunchedEffect(callActive) { if (callActive) recorder.cancel() }
    LaunchedEffect(recorder.recording) { if (recorder.recording) { panel.open = false; focus.clearFocus(); keyboard?.hide() } }
    LaunchedEffect(composer, input, entities, editTarget) { if (editTarget == null) { delay(300); composer.saveDraft() } }
    DisposableEffect(composer) { onDispose { composer.saveDraft() } }
    LaunchedEffect(startSearch) { if (startSearch) { searchOpen = true; showPins = false; onSearchStarted() } }
    fun closeSearch() {
        searchOpen = false
        onSearch("")
        focus.clearFocus()
        keyboard?.hide()
    }
    fun openSearch() {
        panel.open = false
        showPins = false
        searchOpen = true
    }
    fun leaveMode() {
        when {
            selection.isNotEmpty() -> selection = emptySet()
            recorder.recording -> recorder.cancel()
            panel.open -> {
                if (panel.searching || panel.query.isNotEmpty()) {
                    panel.searching = false
                    panel.query = ""
                    focus.clearFocus()
                    keyboard?.hide()
                } else if (panel.expanded) panel.expanded = false else panel.open = false
            }
            searchOpen -> closeSearch()
            showPins -> showPins = false
            else -> onBack()
        }
    }
    BackHandler { leaveMode() }
    var outgoing by remember(chat.id, user?.id) { mutableStateOf<VolnaMessage?>(null) }
    val visible = when { searchQuery.isNotBlank() -> searchResults; showPins -> pinnedMessages; else -> messages + listOfNotNull(outgoing) }
    val groups = remember(visible) { nativeMessageGroups(visible) }
    var callPages by remember(chat.id) { mutableStateOf(1) }
    val chatCalls = rememberNativeChatCalls(token, user?.id ?: 0, chat, if (moreHistory || earlierWindow) messages.firstOrNull()?.createdAt?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() } else null, !searchOpen && !showPins, callPages)
    val timeline = remember(groups, chatCalls) { nativeChatTimeline(groups, chatCalls) }
    var previousLastEvent by remember(chat.id) { mutableStateOf("") }
    val historyButton = (moreHistory || chatCalls.size >= callPages * 50 && callPages < 20) && !searchOpen && !showPins
    val offset = if (historyButton) 1 else 0
    LaunchedEffect(uploadKey) { if(uploadKey!=null){listState.scrollToItem(timeline.size+offset);firstScroll=true} }
    fun jumpBottom() { if (timeline.isNotEmpty()) scope.launch { if (motion) listState.animateScrollToItem(timeline.lastIndex + offset) else listState.scrollToItem(timeline.lastIndex + offset); newMessages = 0 } }
    fun jump(id: Long) {
        val index = timeline.indexOfFirst { entry -> entry.messages.any { it.id == id } }
        if (index >= 0) scope.launch { if (motion) listState.animateScrollToItem(index + offset) else listState.scrollToItem(index + offset); highlighted = id }
        else { showPins = false; searchOpen = false; onSearch(""); onJumpToMessage(id) }
    }
    LaunchedEffect(timeline.size, timeline.lastOrNull()?.key, visible.lastOrNull()?.id, searchOpen, showPins) {
        if (timeline.isEmpty()) return@LaunchedEffect
        val lastVisible = listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0
        val addedAtEnd = timeline.lastOrNull()?.key != previousLastEvent
        if (!firstScroll || addedAtEnd && !searchOpen && !showPins && nativeShouldFollow(lastVisible, previousCount, visible.lastOrNull()?.senderId ?: user?.id ?: 0, user?.id)) {
            if (firstScroll && motion) listState.animateScrollToItem(timeline.lastIndex + offset) else listState.scrollToItem(timeline.lastIndex + offset)
            firstScroll = true; newMessages = 0
        } else if (addedAtEnd && !searchOpen && !showPins && timeline.size + offset > previousCount) newMessages += timeline.size + offset - previousCount
        previousLastEvent = timeline.lastOrNull()?.key.orEmpty(); previousCount = timeline.size + offset; previousLastId = visible.lastOrNull()?.id ?: 0
    }
    LaunchedEffect(focusMessageId, groups.size) { focusMessageId?.let { id -> if (groups.any { group -> group.any { it.id == id } }) { jump(id); onFocusConsumed() } else if (groups.isNotEmpty()) onJumpToMessage(id) } }
    LaunchedEffect(highlighted) { if (highlighted != null) { delay(1800); highlighted = null } }
    val currentGroups by rememberUpdatedState(timeline)
    val currentOffset by rememberUpdatedState(offset)
    val topicPositions = remember(user?.id) { context.getSharedPreferences("volna-topic-position-${user?.id ?: 0}", android.content.Context.MODE_PRIVATE) }
    LaunchedEffect(chat.id, listState, focusMessageId) {
        if (chat.kind != "group" || focusMessageId != null) return@LaunchedEffect
        snapshotFlow { val index=listState.firstVisibleItemIndex-currentOffset; currentGroups.getOrNull(index)?.messages?.firstOrNull()?.id }.distinctUntilChanged().collect { id ->
            if (id != null && id > 0 && firstScroll) topicPositions.edit().putLong("message:${chat.id}",id).apply()
        }
    }
    NativeHistoryPrefetch(listState, token, api, currentGroups, offset, firstScroll && readVisible && !searchOpen && !showPins)
    val reportVisible by rememberUpdatedState(onVisibleMessage)
    val lifecycle = (context as? LifecycleOwner)?.lifecycle
    LaunchedEffect(chat.id, listState, readVisible, lifecycle, focusMessageId, searchOpen, showPins) {
        if (!readVisible || focusMessageId != null || searchOpen || showPins) return@LaunchedEffect
        suspend fun report() {
            snapshotFlow {
                val last = listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1
                var index = minOf(last - currentOffset, currentGroups.lastIndex)
                while (index >= 0 && currentGroups[index].messages.isEmpty()) index--
                currentGroups.getOrNull(index)?.messages?.lastOrNull()?.id
            }.distinctUntilChanged().debounce(400).collect { id ->
                if (!searchOpen && !showPins && MainActivity.isVisible) id?.takeIf { it > 0 }?.let(reportVisible)
            }
        }
        if (lifecycle != null) lifecycle.repeatOnLifecycle(Lifecycle.State.STARTED) { report() } else report()
    }
    fun select(message: VolnaMessage) { selection = if (message.id in selection) selection - message.id else if (selection.size < 50) selection + message.id else selection }
    fun submit(mode: NativeSendMode = NativeSendMode()) {
        if (input.text.isBlank() || busy || recorder.recording) return
        val submitted = input
        val submittedEntities = entities
        val submittedReply = replyTo
        val submittedEdit = editTarget
        if (submittedEdit != null) {
            onSend(submitted.text, null, submittedEntities, submittedEdit.id, NativeSendMode(), null) { success ->
                if (success) composer.editSaved(submittedEdit.id, submitted.text, submittedEntities)
            }
            return
        }
        onSend(submitted.text, submittedReply?.id, submittedEntities, null, mode.copy(quote = quote), {
            if (editTarget == null && input.text == submitted.text && entities == submittedEntities) {
                clearInput()
                if (replyTo == submittedReply) replyTo = null
            }
            outgoing = VolnaMessage(-System.currentTimeMillis(), user?.id ?: 0, user?.name ?: "", submitted.text, java.time.Instant.now().toString(), false, null, chatId = chat.id, emojiEntities = submittedEntities, reply = submittedReply?.let { VolnaReply(it.id, it.senderName, it.text, it.deleted) })
        }) { outgoing = null }
        inputFocus.requestFocus()
    }
    val selected = (messages + searchResults + pinnedMessages).distinctBy { it.id }.filter { it.id in selection }.sortedBy { it.id }
    val zipSelected = rememberNativeZipExport(token, api, chat.id, selected) { selection = emptySet() }
    val backdrop = remember(chat.id) { HazeState() }
    CompositionLocalProvider(LocalNativeBackdrop provides backdrop) {
    BoxWithConstraints(Modifier.fillMaxSize()) {
        val actualHeight = maxHeight.value
        NativeChatWallpaper(modifier = Modifier.matchParentSize().hazeSource(backdrop),
            scroll = { listState.firstVisibleItemScrollOffset.toFloat() })
        val wideHeader = maxWidth >= 400.dp && density.fontScale <= 1.2f
        val compactInput = maxWidth < 360.dp || density.fontScale > 1.2f
    Column(Modifier.fillMaxSize()) {
        val barInk = if (selection.isEmpty()) NativeBarContent else TextMain
        Row(Modifier.fillMaxWidth().background(if (selection.isEmpty()) NativeBarColor else Panel)
            .heightIn(min = 56.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = ::leaveMode) {
                Icon(if (selection.isNotEmpty()) Icons.Outlined.Close else Icons.Outlined.ArrowBack, "Назад", tint = barInk)
            }
            if (selection.isNotEmpty()) {
                NativeText("Выбрано: ${selection.size}", Modifier.weight(1f), fontWeight = FontWeight.SemiBold,
                    fontSize = 17.sp, color = TextMain, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Box {
                    IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, "Действия с выбранными", tint = Muted) }
                    DropdownMenu(menu, { menu = false }, properties = androidx.compose.ui.window.PopupProperties(focusable = false)) {
                        if (zipSelected != null) DropdownMenuItem(text = { NativeText("Сохранить в ZIP") }, leadingIcon = { Icon(Icons.Outlined.Archive, null) }, onClick = { menu = false; zipSelected() })
                        if (selected.size == 1 && !selected.first().deleted && chat.canSend) DropdownMenuItem(text = { NativeText("Ответить") }, onClick = { menu = false; replyDefault(selected.first()); selection = emptySet() })
                        DropdownMenuItem(text = { NativeText("Копировать") }, onClick = { menu = false; clipboard.setText(AnnotatedString(selected.joinToString("\n") { it.text })); selection = emptySet() })
                    }
                }
                IconButton(onClick = { onForwardMany(selected.filter { !it.deleted }); selection = emptySet() }) { Icon(Icons.Outlined.ArrowForward, "Переслать выбранные", tint = Accent) }
                if (selected.isNotEmpty() && selected.all { !it.deleted && (it.senderId == user?.id || canModerate) }) IconButton(onClick = { deleteSelected = true }) { Icon(Icons.Outlined.DeleteOutline, "Удалить выбранные", tint = MaterialTheme.colorScheme.error) }
            } else if (searchOpen) {
                Box(Modifier.weight(1f)) {
                    NativeSearchField(searchQuery, onSearch, "Найти в переписке", compact = true, requestFocus = true, bar = true)
                }
                IconButton(onClick = { calendarOpen = true }) {
                    Icon(Icons.Outlined.CalendarMonth, "Перейти к дате", tint = barInk)
                }
            } else {
                NativeChatIdentity(chat, token, Modifier.weight(1f), enabled = !recorder.recording) {
                    if (chat.kind in listOf("group", "channel")) onCommunity() else onOpenProfile(chat.peerId)
                }
                val direct = chat.kind == "direct" && !chat.saved
                if (direct) IconButton(onClick = { onCall(chat) }, enabled = !recorder.recording) {
                    Icon(Icons.Outlined.Call, "Позвонить", tint = barInk.copy(alpha = if (recorder.recording) .5f else 1f))
                }
                if (!direct || wideHeader) IconButton(onClick = ::openSearch, enabled = !recorder.recording) {
                    Icon(Icons.Outlined.Search, "Поиск в чате", tint = barInk)
                }
                Box {
                    IconButton(onClick = { menu = true }, enabled = !recorder.recording) {
                        Icon(Icons.Outlined.MoreVert, "Действия чата", tint = barInk)
                    }
                    DropdownMenu(menu, { menu = false }, properties = androidx.compose.ui.window.PopupProperties(focusable = false)) {
                        if (chat.kind == "direct" && !chat.saved) DropdownMenuItem(text = { NativeText("Видеозвонок") }, leadingIcon = { Icon(Icons.Outlined.Videocam, null) }, enabled = !recorder.recording, onClick = { menu = false; onVideo(chat) })
                        if (chat.kind == "group") DropdownMenuItem(text = { NativeText("Темы") }, leadingIcon = { Icon(Icons.Outlined.Forum, null) }, onClick = { menu = false; onTopics() })
                        DropdownMenuItem(text = { NativeText("Профиль и информация") }, leadingIcon = { Icon(Icons.Outlined.Info, null) }, onClick = { menu = false; if (chat.kind in listOf("group", "channel")) onCommunity() else onOpenProfile(chat.peerId) })
                        DropdownMenuItem(text = { NativeText("Изменить оформление") }, leadingIcon = { Icon(Icons.Outlined.Palette, null) }, onClick = { menu = false; onAppearance() })
                        DropdownMenuItem(text = { NativeText("Поиск") }, leadingIcon = { Icon(Icons.Outlined.Search, null) }, onClick = { menu = false; openSearch() })
                        DropdownMenuItem(text = { NativeText("Перейти к дате") }, leadingIcon = { Icon(Icons.Outlined.CalendarMonth, null) }, onClick = { menu = false; calendarOpen = true })
                        DropdownMenuItem(text = { NativeText("Отложенные сообщения") }, leadingIcon = { Icon(Icons.Outlined.Schedule, null) }, onClick = { menu = false; scheduledOpen = true })
                        DropdownMenuItem(text = { NativeText("Общие медиа") }, leadingIcon = { Icon(Icons.Outlined.PhotoLibrary, null) }, onClick = { menu = false; onGallery() })
                        DropdownMenuItem(text = { NativeText("Закреплённые") }, leadingIcon = { Icon(Icons.Outlined.PushPin, null) }, onClick = { menu = false; showPins = !showPins; searchOpen = false; onSearch("") })
                        DropdownMenuItem(text = { NativeText("Выбрать сообщения") }, leadingIcon = { Icon(Icons.Outlined.CheckCircleOutline, null) }, onClick = { menu = false; messages.lastOrNull()?.let(::select) })
                        DropdownMenuItem(text = { NativeText("К последним сообщениям") }, leadingIcon = { Icon(Icons.Outlined.KeyboardArrowDown, null) }, onClick = { menu = false; showPins = false; searchOpen = false; onSearch(""); if (earlierWindow) onNewest() else jumpBottom() })
                    }
                }
            }
        }
        if (pinnedMessages.isNotEmpty() && !showPins && !searchOpen && selection.isEmpty()) {
            NativePinnedMessage(pinnedMessages.last(), { jump(it) }) { showPins = true; searchOpen = false; onSearch("") }
        }
        topicNavigation()
        if (searchOpen) Column(Modifier.fillMaxWidth().background(Panel)) {
            if (chat.saved) NativeSavedTags(api, token, chat.id, searchQuery, onSearch)
            if (searchBusy) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (searchQuery.isNotBlank()) Row(Modifier.fillMaxWidth().heightIn(min = 36.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                NativeText("Найдено · ${searchResults.size}", Modifier.weight(1f), color = Muted, fontSize = 13.sp)
                if (searchMore) TextButton(enabled = !searchBusy, onClick = onSearchMore) { NativeText("Ещё результаты") }
            }
        }
        if (showPins) Row(Modifier.fillMaxWidth().background(Panel).padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) { NativeText("Закреплённые · ${pinnedMessages.size}", Modifier.weight(1f), color = Accent, fontSize = 13.sp); TextButton(onClick = { showPins = false }) { NativeText("Закрыть") } }
        if (error.isNotBlank()) NativeConnectionNotice(error, onRetry)
        val rowSpacing = LocalNativeAppearance.current.spacing
        Box(Modifier.weight(1f).fillMaxWidth().hazeSource(backdrop, zIndex = 1f, key = "history")) {
            if (timeline.isEmpty() && uploadKey == null && !searchBusy) Column(Modifier.fillMaxWidth().align(Alignment.Center)) { NativeEmptyState(Icons.Outlined.ChatBubbleOutline, if (searchQuery.isNotBlank()) "Ничего не найдено" else if (showPins) "Нет закреплённых сообщений" else "Начните разговор") }
            LazyColumn(state = listState, modifier = Modifier.fillMaxSize().graphicsLayer {
                alpha = if (firstScroll || timeline.isEmpty()) 1f else 0f
            }, contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy((rowSpacing - 3).coerceAtLeast(1).dp,
                    if (showPins || searchOpen) Alignment.Top else Alignment.Bottom)) {
                if (historyButton) item(key = "history") { TextButton(onClick = { if (moreHistory) onLoadOlder() else callPages++ }, enabled = !loadingHistory, modifier = Modifier.fillMaxWidth()) { if (loadingHistory) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp) else NativeText(if (moreHistory) "Более ранние сообщения" else "Более ранние звонки", fontSize = 12.sp) } }
                itemsIndexed(timeline, key = { _, entry -> "${chat.id}-${entry.key}" }, contentType = { _, item ->
                    when {
                        item.call != null -> "call"
                        item.messages.size > 1 -> "album"
                        else -> item.messages.firstOrNull()?.attachmentMime?.substringBefore('/') ?: "text"
                    }
                }) { index, entry ->
                    val group = entry.messages
                    val previousEntry = timeline.getOrNull(index - 1)
                    val date = remember(entry.createdIso) { nativeDay(entry.createdIso) }
                    val startsDay = remember(date, previousEntry?.createdIso) {
                        date != previousEntry?.let { nativeDay(it.createdIso) }
                    }
                    if (startsDay) NativeRoomDate(date) {
                        calendarDate = entry.createdIso
                        calendarOpen = true
                    }
                    if (entry.call != null) {
                        NativeChatCallCard(entry.call, enabled = !callActive) { if (entry.call.video) onVideo(chat) else onCall(chat) }
                    } else {
                    val message = group.first()
                    val previous = previousEntry?.messages?.lastOrNull()
                    val following = timeline.getOrNull(index + 1)?.messages?.firstOrNull()
                    val joinedAbove = remember(startsDay, previous, message) {
                        !startsDay && nativeSameAuthor(previous, message)
                    }
                    val joinedBelow = remember(group.last(), following, date) {
                        following != null && nativeSameAuthor(group.last(), following) && nativeDay(following.createdAt) == date
                    }
                    if (!startsDay && !joinedAbove && rowSpacing > 1) Spacer(Modifier.height(3.dp))
                    MessageBubble(message, group, message.senderId == user?.id, group.last().id > 0 && group.last().id <= chat.peerDelivered, group.last().id > 0 && group.last().id <= chat.peerRead, canModerate, canPin, message.id in transcribingMessages,
                        onReply = { replyDefault(it); showKeyboard() },
                        onEdit = { composer.beginEdit(it); panel.tab = "emoji"; showKeyboard() }, onForward = onForward,
                        onCopy = { clipboard.setText(AnnotatedString(it.text)); Toast.makeText(context, "Скопировано", Toast.LENGTH_SHORT).show() }, onAction = { message, action, value -> onMessageAction(message, action, value); if (action == "react" && input.text.isNotBlank()) scope.launch { delay(80); inputFocus.requestFocus(); keyboard?.show() } },
                        onPlayAudio = onPlayAudio, voicePlayback = voicePlayback, token = token, onOpenAttachment = onOpenAttachment,
                        joined = joinedAbove, joinedBelow = joinedBelow, showAuthor = chat.kind == "group", me = user?.id,
                        selected = group.any { it.id in selection }, selectionMode = selection.isNotEmpty(), onSelect = ::select,
                        onSelectGroup = { val ids = group.map { it.id }.toSet(); selection = if (ids.all { it in selection }) selection - ids else (selection + ids).take(50).toSet() },
                    onJump = ::jump, highlighted = group.any { it.id == highlighted }, onProfile = onOpenProfile, canReply = chat.canSend,
                    interactiveBusy = group.first().id in interactivePending,
                    onQuote = { quoteSource = it; panel.open = false },
                    onShowInChat = if (searchOpen || showPins) { target ->
                        searchOpen = false; showPins = false; onSearch(""); onJumpToMessage(target.id)
                    } else null)
                    }
                }
                if(uploadKey != null && !searchOpen && !showPins)item(key="upload-$uploadKey"){ uploadContent() }
            }
            val awayFromBottom by remember(listState, timeline.size, offset) {
                derivedStateOf { (listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0) < timeline.lastIndex + offset - 1 }
            }
            if (timeline.isNotEmpty() && (earlierWindow || awayFromBottom)) {
                NativeJumpButton(newMessages, Modifier.align(Alignment.BottomEnd).padding(10.dp)) {
                    if (earlierWindow) onNewest() else jumpBottom()
                }
            }
        }
        pendingContent()
        NativeCloudDraft(api, token, user?.id ?: 0L, chat.id, composer, pending = busy || outgoing != null)
        if (!chat.canSend) NativeText(
            if (chat.topicClosed) "Тема закрыта" else "Публиковать могут только администраторы",
            Modifier.fillMaxWidth().background(Panel).padding(16.dp), color = Muted, fontSize = 13.sp
        ) else Row(Modifier.fillMaxWidth().padding(horizontal = 6.dp, vertical = 5.dp)
            .onSizeChanged { composerHeight = it.height / density.density }, verticalAlignment = Alignment.Bottom) {
            NativeGlassSurface(Modifier.weight(1f), radius = 24.dp) {
                Column(Modifier.fillMaxWidth()) {
                    if (replyTo != null || editTarget != null) {
                        Row(Modifier.fillMaxWidth().padding(start = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(if (editTarget != null) Icons.Outlined.Edit else Icons.Outlined.Reply, null, tint = Accent)
                            Column(Modifier.weight(1f).padding(horizontal = 10.dp, vertical = 6.dp)) {
                                val label = when {
                                    editTarget != null -> "Редактирование"
                                    quote != null -> "Цитата · ${replyTo?.senderName}"
                                    else -> "Ответ ${replyTo?.senderName}"
                                }
                                NativeText(label, color = Accent, fontWeight = FontWeight.Medium, fontSize = 14.sp,
                                    lineHeight = 18.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                NativeText((editTarget?.text ?: quote?.text ?: replyTo?.text).orEmpty().ifBlank { "Вложение" },
                                    color = Muted, maxLines = 1, overflow = TextOverflow.Ellipsis, fontSize = 13.sp, lineHeight = 17.sp)
                            }
                            IconButton(onClick = { if (editTarget != null) composer.cancelEdit() else replyTo = null }) {
                                Icon(Icons.Outlined.Close, "Отменить ответ или редактирование", tint = Muted)
                            }
                        }
                    }
                    if (failedDraft != null && editTarget == null && !recorder.recording) {
                        TextButton(onClick = {
                            val saved = failedDraft ?: return@TextButton
                            val current = input to entities
                            input = saved.first
                            entities = saved.second
                            drafts.clearFailed(chat.id)
                            if (current.first.text.isNotEmpty()) drafts.saveFailed(chat.id, current.first, current.second)
                            failedDraft = drafts.failed(chat.id)
                            composer.saveDraft()
                            inputFocus.requestFocus()
                        }, modifier = Modifier.fillMaxWidth()) {
                            NativeText("Вернуть неотправленный текст", maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp), verticalAlignment = Alignment.Bottom) {
                        if (recorder.recording) {
                            IconButton(onClick = recorder::cancel) {
                                Icon(Icons.Outlined.DeleteOutline, "Отменить запись", tint = MaterialTheme.colorScheme.error)
                            }
                            Column(Modifier.weight(1f).padding(end = 16.dp, bottom = 3.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    NativeRecordingIndicator()
                                    NativeText("${recorder.seconds / 60}:${(recorder.seconds % 60).toString().padStart(2, '0')}",
                                        color = MaterialTheme.colorScheme.error, fontSize = 14.sp)
                                    NativeRecordingWave(recorder, Modifier.weight(1f).padding(start = 8.dp))
                                }
                                NativeText(if (recorder.locked) "Нажмите для отправки" else "← отмена · ↑ закрепить",
                                    color = Muted, fontSize = 11.sp, lineHeight = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        } else {
                            NativeBotMenu(botCommands, enabled = !busy && !botSending) { command ->
                                botSending = true
                                onSend(command, null, emptyList(), null, NativeSendMode(), null) { botSending = false }
                            }
                            IconButton(onClick = { if (editTarget != null) panel.tab = "emoji"; togglePanel() }) {
                                Icon(if (panel.open) Icons.Outlined.Keyboard else Icons.Outlined.EmojiEmotions,
                                    if (panel.open) "Переключиться на клавиатуру" else "Эмодзи, стикеры и GIF",
                                    tint = if (panel.open) Accent else Muted, modifier = Modifier.size(26.dp))
                            }
                            NativeRichComposer(input, ::changeInput, entities, user?.id ?: 0, token, api,
                                Modifier.weight(1f).focusRequester(inputFocus).onPreviewKeyEvent { event ->
                                    if (event.type == KeyEventType.KeyDown && (event.isCtrlPressed || event.isMetaPressed)) {
                                        val kind = when (event.key) {
                                            Key.B -> "bold"
                                            Key.I -> "italic"
                                            Key.U -> "underline"
                                            Key.K -> "link"
                                            else -> null
                                        }
                                        if (kind != null) { applyFormat(kind); true } else false
                                    } else false
                                }.onFocusChanged { if (it.isFocused && panel.open && !panel.searching) panel.open = false },
                                enabled = true, maxLines = if (LocalConfiguration.current.screenHeightDp < 480) 3 else 6,
                                onFormat = { applyFormat(it) })
                            if (editTarget != null || input.text.isNotEmpty() && !compactInput && botCommands.isEmpty()) {
                                IconButton(onClick = { formattingSelection = input.selection; formattingMenu = true }) {
                                    Icon(Icons.Outlined.TextFormat, "Форматирование текста", tint = Muted)
                                }
                            }
                            if (editTarget == null) IconButton(onClick = { attachmentMenu = true }, enabled = !busy) {
                                Icon(Icons.Outlined.AttachFile, "Вложение", tint = Muted, modifier = Modifier.graphicsLayer {
                                    rotationZ = 32f
                                })
                            }
                        }
                    }
                }
            }
            Spacer(Modifier.width(5.dp))
            if (input.text.isBlank() && editTarget == null || recorder.recording) {
                NativeRecordButton(recorder, enabled = !busy && !callActive) { micPermission.launch(Manifest.permission.RECORD_AUDIO) }
            } else Box {
                    Box(Modifier.size(48.dp).clip(CircleShape).background(NativeActionColor)
                        .combinedClickable(enabled = !busy, onClick = { submit() },
                            onLongClick = if (editTarget == null) ({ sendOptions = true }) else null,
                            onLongClickLabel = "Варианты отправки"), contentAlignment = Alignment.Center) {
                        if (busy) CircularProgressIndicator(Modifier.size(20.dp), color = NativeActionContent, strokeWidth = 2.dp)
                        else Icon(if (editTarget != null) Icons.Outlined.Check else Icons.Filled.Send, "Отправить сообщение", tint = NativeActionContent)
                    }
                    if (sendOptions) NativeSendOptions({ sendOptions = false }, { scheduledEffect = it; sendOptions = false; scheduledOpen = true }) {
                        sendOptions = false
                        submit(it)
                    }
                }
        }
        if (panel.open && !recorder.recording && chat.canSend) {
            val reserved = 108f + composerHeight + (if (searchOpen || showPins || pinnedMessages.isNotEmpty()) 56f else 0f) + (if (error.isNotBlank()) 48f else 0f)
            val available = (actualHeight - reserved - if (panel.searching) ime else 0f).coerceAtLeast(80f)
            val normal = keyboardHeight.coerceIn(220f, 360f).coerceAtMost(available)
            val panelHeight = if (panel.expanded && !panel.searching) available.coerceAtMost(700f) else normal
            NativeExpressionPanel(panel, panelHeight.dp, user?.id ?: 0, token, api, editTarget == null, !busy,
                onEmoji = { changeInput(NativeEmojiEditing.insert(input, it)) },
                onCustomEmoji = { item -> val start = input.selection.min; val next = NativeEmojiEditing.insert(input, item.fallback); if (next.text.length <= 4000) { changeInput(next); entities = (entities + NativeEmojiEntity(item.id, start, item.fallback.length, item.attachmentId, item.mime)).sortedBy { it.start } } },
                onSend = { item, sent -> onSendExpression(item, replyTo?.id) { replyTo = null; sent(); jumpBottom() } },
                onDelete = { changeInput(NativeEmojiEditing.delete(input, catalog)) }, onKeyboard = ::showKeyboard, onSettings = onAppearance)
            if (panel.searching) Spacer(Modifier.windowInsetsBottomHeight(WindowInsets.ime))
        } else Spacer(Modifier.windowInsetsBottomHeight(WindowInsets.ime))
    }
    } }
    if (formattingMenu) ModalBottomSheet(onDismissRequest = { formattingMenu = false; formattingSelection = null }, containerColor = Panel) {
        Column(Modifier.fillMaxWidth().verticalScroll(androidx.compose.foundation.rememberScrollState()).padding(16.dp)) { NativeText("Форматирование текста", fontWeight = FontWeight.Bold); NativeText("Выделите текст или вставьте заготовку", color = Muted, fontSize = 12.sp); nativeFormatOptions.forEach { (kind,label) -> TextButton(onClick = { applyFormat(kind) }, modifier = Modifier.fillMaxWidth()) { NativeText(label) } } }
    }
    if (formattingDialog != null) AlertDialog(onDismissRequest = { formattingDialog = null; formattingSelection = null; inputFocus.requestFocus() }, title = { NativeText(if(formattingDialog == "link") "Гиперссылка" else "Блок кода") }, text = { Column { OutlinedTextField(value = formattingOption, onValueChange = { formattingOption = it }, label = { NativeText(if(formattingDialog == "link") "Адрес ссылки" else "Язык кода") }, singleLine = true); NativeText(if(formattingDialog == "link") "Полный адрес http:// или https://" else "Например: js, python, json, sql. Можно оставить пустым.", color = Muted, fontSize = 12.sp); if(formattingError.isNotBlank()) NativeText(formattingError,color = MaterialTheme.colorScheme.error) } }, confirmButton = { TextButton(onClick = { applyFormat(formattingDialog!!,formattingOption) }) { NativeText("Применить") } }, dismissButton = { TextButton(onClick = { formattingDialog = null; formattingSelection = null; inputFocus.requestFocus() }) { NativeText("Отмена") } })
    if (scheduledOpen) key(chat.id, token) {
        NativeScheduledDialog(api, token, user?.id ?: 0L, chat, input.text, entities, replyTo?.id,
            chat.canSend && editTarget == null, { scheduledOpen = false; scheduledEffect = null }, scheduledEffect, quote) { sent, spans, reply ->
            if (editTarget == null && input.text == sent && entities == spans && replyTo?.id == reply) {
                clearInput(); replyTo = null
            }
        }
    }
    if (calendarOpen) NativeChatCalendar(api, token, chat.id, { calendarOpen = false; calendarDate = null }, calendarDate) { id, rows ->
        calendarDate = null; calendarOpen = false; showPins = false; searchOpen = false; onSearch("")
        onCalendarPage(id, rows)
    }
    quoteSource?.let { original ->
        NativeQuoteDialog(original, { quoteSource = null }) { part ->
            composer.replyTo(original)
            selectedQuote = original to part
            quoteSource = null
            showKeyboard()
        }
    }
    if (interactiveKind.isNotBlank() && chat.canSend) key(chat.id, token, interactiveKind) {
        NativeInteractiveComposer(interactiveKind == "poll", chat.id, token, api, { interactiveKind = "" }) { row ->
            onInteractiveSent(row); jumpBottom()
        }
    }
    if (attachmentMenu) NativeRoomAttachmentSheet(onDismiss = { attachmentMenu = false }) { key ->
        attachmentMenu = false
        val caption = input.text
        val sent = { if (editTarget == null && input.text == caption) clearInput(); replyTo = null }
        when (key) {
            "poll", "checklist" -> interactiveKind = key
            "schedule" -> scheduledOpen = true
            "format" -> { formattingSelection = input.selection; formattingMenu = true }
            "gallery", "file" -> onPickFiles(key == "gallery", caption, replyTo?.id, quote, sent)
            else -> onPickExtra(key, caption, replyTo?.id, quote, sent)
        }
    }
    if (deleteSelected) AlertDialog(onDismissRequest = { deleteSelected = false }, title = { NativeText("Удалить ${selected.size} сообщений?") }, text = { NativeText("Сообщения будут удалены у всех участников переписки.") }, confirmButton = { TextButton(onClick = { selected.forEach { onMessageAction(it, "delete", "") }; selection = emptySet(); deleteSelected = false }) { NativeText("Удалить", color = MaterialTheme.colorScheme.error) } }, dismissButton = { TextButton(onClick = { deleteSelected = false }) { NativeText("Отмена") } })
}

@Composable
internal fun MessageBubble(message: VolnaMessage, group: List<VolnaMessage>, isMine: Boolean, peerDelivered: Boolean, peerRead: Boolean, canModerate: Boolean, canPin: Boolean, transcribing: Boolean,
    onReply: (VolnaMessage) -> Unit, onEdit: (VolnaMessage) -> Unit, onForward: (VolnaMessage) -> Unit, onCopy: (VolnaMessage) -> Unit, onAction: (VolnaMessage, String, String) -> Unit,
    onPlayAudio: (VolnaMessage) -> Unit, voicePlayback: NativeVoicePlayback, token: String, onOpenAttachment: (VolnaMessage) -> Unit,
    joined: Boolean, showAuthor: Boolean, me: Long?, selected: Boolean, selectionMode: Boolean, onSelect: (VolnaMessage) -> Unit, onSelectGroup: () -> Unit, onJump: (Long) -> Unit, highlighted: Boolean, onProfile: (Long) -> Unit, canReply: Boolean,
    interactiveBusy: Boolean = false, onQuote: ((VolnaMessage) -> Unit)? = null, onShowInChat: ((VolnaMessage) -> Unit)? = null,
    joinedBelow: Boolean = false
) {
    var menu by remember(message.id) { mutableStateOf(false) }
    var targetId by remember(message.id) { mutableStateOf(message.id) }
    var detail by remember(message.id) { mutableStateOf(false) }
    var reactionPicker by remember(message.id) { mutableStateOf(false) }
    var reactionPeople by remember(message.id) { mutableStateOf(false) }
    val target = group.firstOrNull { it.id == targetId } ?: message
    val spoilers = rememberNativeSpoilers(token)
    val appearance = LocalNativeAppearance.current
    val emojiText = message.text.trim()
    val emojiCatalog = LocalEmojiCatalog.current
    val emojiAnimation = NativeAnimatedEmojiCatalog.file(LocalContext.current, emojiText)
    var emojiReplay by remember(message.id) { mutableStateOf(0) }
    val standaloneEmoji = message.interactiveJson == null && !message.deleted && message.attachmentId == null && message.expressionKind == null && message.emojiEntities.isEmpty() && message.reply == null && message.forwardedName == null && emojiCatalog?.spans(emojiText)?.let { spans -> spans.size == 1 && spans[0].first == emojiText.indices } == true
    val sticker = message.expressionKind == "sticker" || message.attachmentMime == "image/webp" && message.attachmentName.orEmpty().startsWith("Стикер-")
    val visualMedia = !message.deleted && !sticker && group.all { it.attachmentId != null && (it.attachmentMime?.startsWith("image/") == true || it.attachmentMime?.startsWith("video/") == true) }
    val photoAspect = if (visualMedia && group.size == 1 && message.attachmentMime?.startsWith("image/") == true)
        rememberNativePhotoAspect(token, message) else null
    @Composable fun MediaStamp() {
        if (!appearance.timeOnTap || detail || isMine) Box(Modifier.testTag("media-stamp-${message.id}").clickable { if (selectionMode) onSelectGroup() else detail = !detail }.clip(RoundedCornerShape(12.dp)).background(Color.Black.copy(alpha = .42f)).padding(horizontal = 6.dp, vertical = 2.dp)) {
            NativeMessageStamp(group.last(), isMine, peerDelivered, peerRead, !appearance.timeOnTap || detail, edited = group.any { it.edited }, overMedia = true)
        } else Box(Modifier.size(width = 56.dp, height = 28.dp).semantics { contentDescription = "Показать время сообщения" }.clickable { if (selectionMode) onSelectGroup() else detail = true })
    }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
    val screenWidth = maxWidth
    val available = screenWidth - 20.dp - (if (selectionMode) 44.dp else 0.dp) - (if (appearance.avatars && showAuthor && !isMine) 36.dp else 0.dp)
    val widthLimit = (screenWidth * when { visualMedia -> .82f; message.attachmentId != null -> .75f; else -> .90f }).coerceAtMost(available).coerceAtMost(560.dp).coerceAtLeast(80.dp)
    // Fit the bubble to a single photo. Keep very tall screenshots bounded,
    // allowing the caption and time to be wider if the image is exceptionally narrow.
    val ratio = photoAspect?.value ?: (4f / 3f)
    val photoWidth = if (photoAspect == null) widthLimit
        else ((screenWidth * 1.24f).coerceAtMost(440.dp) * ratio).coerceIn(1.dp, widthLimit)
    val maxWidth = photoWidth.coerceAtLeast(140.dp).coerceAtMost(widthLimit)
    val overlayStamp = visualMedia && group.all { it.text.isBlank() } &&
        (photoAspect == null || photoWidth >= 100.dp && photoWidth / ratio >= 44.dp)
    val compactText = message.interactiveJson == null && !standaloneEmoji && message.text.isNotBlank() &&
        message.attachmentId == null && message.reply == null && message.forwardedName == null &&
        !message.deleted && message.reactions.isEmpty() && message.emojiEntities.isEmpty() &&
        group.size == 1 && !(showAuthor && !isMine && !joined)
    val minWidth = when {
        message.deleted -> 0.dp
        group.size > 1 -> maxWidth
        message.attachmentMime?.startsWith("image/") == true || message.attachmentMime?.startsWith("video/") == true -> (if (sticker) 160.dp else 260.dp).coerceAtMost(maxWidth)
        message.attachmentMime?.startsWith("audio/") == true -> (screenWidth * .58f).coerceIn(200.dp.coerceAtMost(maxWidth), maxWidth).coerceAtMost(300.dp)
        else -> 0.dp
    }
    NativeMessageContent(isMine) { Row(Modifier.fillMaxWidth().background(if (selected || highlighted) Accent.copy(alpha = .12f) else Color.Transparent), horizontalArrangement = if (isMine) Arrangement.End else Arrangement.Start, verticalAlignment = Alignment.Bottom) {
        if (selectionMode) Checkbox(selected, { onSelectGroup() }, enabled = message.id > 0, modifier = Modifier.size(44.dp))
        if (appearance.avatars && showAuthor && !isMine) {
            Box(Modifier.width(36.dp).heightIn(min = 32.dp), contentAlignment = Alignment.BottomStart) {
                if (!joinedBelow) Box(Modifier.clip(CircleShape).clickable { onProfile(message.senderId) }) {
                    Avatar(message.senderName, message.senderId, size = 32.dp)
                }
            }
        }
        val transparent = (sticker || standaloneEmoji || visualMedia) && !message.deleted
        val bubble = remember(appearance.radius, isMine, joined, joinedBelow) {
            NativeChatBubbleShape(appearance.radius.dp, isMine, joined, joinedBelow)
        }
        val shape = if (transparent) RoundedCornerShape(appearance.radius.dp) else bubble
        val edge = if (standaloneEmoji || visualMedia || group.size > 1) 0.dp else if (appearance.density == "minimal") 7.dp else 10.dp
        val tail = if (transparent) 0.dp else bubble.tailSpace
        val vertical = if (visualMedia || group.size > 1) 0.dp else appearance.padding.coerceAtMost(5).dp
        // Reserve the tail on the sender's edge, leaving photos full bleed.
        val alignInset = if (!transparent && joinedBelow && appearance.radius >= 5) 6.dp else 0.dp
        NativeBubbleContent(Modifier.padding(start = if (isMine) 0.dp else alignInset, end = if (isMine) alignInset else 0.dp)
            .testTag("message-bubble-${message.id}")
            .widthIn(min = minWidth, max = maxWidth).clip(shape)
            .background(if (transparent) androidx.compose.ui.graphics.SolidColor(Color.Transparent) else nativeMessageBrush(isMine))
            .combinedClickable(enabled = message.id > 0, onClick = { if (selectionMode) onSelectGroup() else { detail = !detail; if (standaloneEmoji && emojiAnimation != null) emojiReplay++ } }, onLongClick = { if (selectionMode) onSelectGroup() else { targetId = message.id; menu = true } })
            .padding(start = if (isMine) edge else edge + tail, end = if (isMine) edge + tail else edge,
                top = vertical, bottom = vertical), body = {
            val author = showAuthor && !isMine && !joined && !message.deleted
            if (author || message.forwardedName != null || message.reply != null) {
                val header = if (visualMedia || sticker) Modifier.fillMaxWidth().background(nativeMessageBrush(isMine))
                    .padding(horizontal = 10.dp, vertical = 5.dp) else Modifier
                Column(header) {
                    if (author) NativeText(message.senderName, Modifier.clickable { onProfile(message.senderId) },
                        color = Accent, fontSize = 14.sp, lineHeight = 18.sp, fontWeight = FontWeight.SemiBold,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (message.forwardedName != null) NativeText("Переслано от ${message.forwardedName}",
                        color = Accent, fontSize = 13.sp, lineHeight = 17.sp, fontWeight = FontWeight.Medium,
                        maxLines = 2, overflow = TextOverflow.Ellipsis)
                    message.reply?.let { reply ->
                        Row(Modifier.padding(vertical = 3.dp).clip(RoundedCornerShape(6.dp))
                            .background(Accent.copy(alpha = .11f)).clickable(enabled = reply.canJump) { onJump(reply.id) }) {
                            Box(Modifier.width(3.dp).height(42.dp).background(Accent))
                            Column(Modifier.padding(horizontal = 7.dp, vertical = 4.dp)) {
                                NativeText(reply.name, color = Accent, fontSize = 13.sp, lineHeight = 17.sp,
                                    fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                NativeText(reply.text.ifBlank { "Вложение" }, color = TextMain,
                                    fontSize = 13.sp, lineHeight = 17.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            }
            if (message.deleted) NativeText("Сообщение удалено", color = Muted, fontSize = 14.sp)
            else if (group.size > 1) Column {
                Box(Modifier.fillMaxWidth().testTag("message-media-${message.id}")) {
                    NativeMediaAlbum(group, token,
                        { photo -> if (selectionMode) onSelect(photo) else onOpenAttachment(photo) },
                        { photo -> if (selectionMode) onSelect(photo) else { targetId = photo.id; menu = true } }, Modifier.fillMaxWidth(), selectionMode = selectionMode)
                    if (overlayStamp) Box(Modifier.align(Alignment.BottomEnd).padding(6.dp)) { MediaStamp() }
                }
                group.filter { it.text.isNotBlank() || it.reactions.isNotEmpty() }.forEach { photo -> Column(Modifier.fillMaxWidth().background(nativeMessageBrush(isMine)).padding(horizontal = 10.dp, vertical = 4.dp)) {
                    if (photo.text.isNotBlank()) NativeLinkedText(photo.text, entities = photo.emojiEntities, token = token, account = me ?: 0)
                    NativeMessageReactions(photo, me, { onAction(photo, "react", it) }, { targetId = photo.id; reactionPicker = true }, token)
                } }
            } else {
                if (message.attachmentId != null) when {
                    message.attachmentMime?.startsWith("image/") == true || message.attachmentMime?.startsWith("video/") == true -> Box(
                        Modifier.width(photoWidth).align(if (isMine) Alignment.End else Alignment.Start).testTag("message-media-${message.id}")
                    ) {
                        AttachmentThumbnail(message, token, { if (selectionMode) onSelect(message) else onOpenAttachment(message) },
                            if (sticker) Modifier.fillMaxWidth().height(140.dp) else Modifier.fillMaxWidth().aspectRatio(ratio),
                            onLongPress = { if (selectionMode) onSelect(message) else { targetId = message.id; menu = true } }, seamless = visualMedia, cropPhoto = false, selectionMode = selectionMode,
                            onPhotoAspect = if (photoAspect == null) null else { value -> photoAspect.value = value })
                        if (overlayStamp) Box(Modifier.align(Alignment.BottomEnd).padding(6.dp)) { MediaStamp() }
                    }
                    nativeIsMusic(message) -> NativeMusicMessage(message,voicePlayback){ if(selectionMode)onSelect(message) else onPlayAudio(message) }
                    message.attachmentMime?.startsWith("audio/") == true -> NativeVoiceMessage(message, token, voicePlayback, { if (selectionMode) onSelect(message) else onPlayAudio(message) }, transcribing, { onAction(message, "transcribe", "") }, isMine, onRetranscribe={onAction(message,"transcribe","force")},onTranscriptConsumed={onAction(message,"clear-transcript","")})
                    else -> Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable { if (selectionMode) onSelect(message) else onOpenAttachment(message) }, verticalAlignment = Alignment.CenterVertically) { Box(Modifier.size(46.dp).clip(CircleShape).background(Accent.copy(alpha=.24f)),contentAlignment=Alignment.Center){Icon(Icons.Outlined.Description,null,tint=Accent,modifier=Modifier.size(24.dp))}; Column(Modifier.weight(1f).padding(start = 8.dp)) { NativeText(message.attachmentName.orEmpty(), color = TextMain, fontSize = 14.sp, fontWeight=FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis); NativeText(uploadBytesLabel(message.attachmentSize) + message.attachmentName.orEmpty().substringAfterLast('.', "").takeIf{it.isNotBlank()}?.let{" · "+it.uppercase(java.util.Locale.ROOT)}.orEmpty(), color = Accent, fontSize = 12.sp) } }
                }
                if (message.effect != null) NativeMessageEffect(message)
                if (message.interactiveJson != null) NativeInteractiveMessage(message, me, canReply, selectionMode, onSelectGroup, onAction, interactiveBusy)
                else if (message.text.isNotBlank()) {
                    if (standaloneEmoji && emojiAnimation != null) NativeAnimatedEmoji(emojiText, emojiAnimation, emojiReplay)
                    else if (standaloneEmoji) NativeText(emojiText, fontSize = 96.sp, lineHeight = 104.sp)
                    else if (compactText) NativeChatTextLine(content = { lineInfo ->
                        NativeLinkedText(message.text, entities = message.emojiEntities, token = token,
                            account = me ?: 0, onTextLayout = lineInfo)
                    }, stamp = { NativeMessageStamp(message, isMine, peerDelivered, peerRead, !appearance.timeOnTap || detail) })
                    else NativeLinkedText(message.text, Modifier.then(if (visualMedia) Modifier.fillMaxWidth() else Modifier).background(if (visualMedia) nativeMessageBrush(isMine) else androidx.compose.ui.graphics.SolidColor(Color.Transparent)).padding(horizontal = if (visualMedia) 10.dp else 0.dp).padding(top = if (message.attachmentId == null) 0.dp else 5.dp), message.emojiEntities, token, me ?: 0)
                }

            }
        }, footer = {
            Box(Modifier.background(if (visualMedia && !overlayStamp) nativeMessageBrush(isMine) else androidx.compose.ui.graphics.SolidColor(Color.Transparent)).padding(horizontal = if (group.size > 1 || visualMedia) 10.dp else 0.dp, vertical = if ((group.size > 1 || visualMedia) && (!overlayStamp || group.size == 1 && message.reactions.isNotEmpty())) 4.dp else 0.dp), propagateMinConstraints = true) {
                if (!compactText && !overlayStamp) NativeMessagePair(wrapReactions = true, content = {
                    if (group.size == 1 && message.reactions.isNotEmpty()) NativeMessageReactions(message, me, { onAction(message, "react", it) }, { reactionPicker = true }, token)
                }, stamp = { Box(if (standaloneEmoji) Modifier.clip(RoundedCornerShape(6.dp)).background(Panel.copy(alpha = .85f)).padding(horizontal = 6.dp, vertical = 2.dp) else Modifier) { NativeMessageStamp(group.last(), isMine, peerDelivered, peerRead, !appearance.timeOnTap || detail, edited = group.any { it.edited }) } })
                if (overlayStamp && group.size == 1 && message.reactions.isNotEmpty()) NativeMessageReactions(message, me, { onAction(message, "react", it) }, { reactionPicker = true }, token)
                DropdownMenu(menu, { menu = false }, properties = androidx.compose.ui.window.PopupProperties(focusable = false)) {
                    if (!target.deleted) Row(Modifier.padding(horizontal = 4.dp)) { NativeEmoji.take(5).forEach { emoji -> NativeText(emoji, Modifier.size(44.dp).clickable { menu = false; onAction(target, "react", emoji) }.padding(8.dp), fontSize = 22.sp) }; IconButton(onClick = { menu = false; reactionPicker = true }) { Icon(Icons.Outlined.Add, "Другие реакции") } }
                    if (onShowInChat != null && !target.deleted) DropdownMenuItem(text = { NativeText("Показать в чате") }, leadingIcon = { Icon(Icons.Outlined.ChatBubbleOutline, null) }, onClick = { menu = false; onShowInChat(target) })
                    if (onQuote != null && !target.deleted && canReply && target.text.isNotBlank() && target.interactiveJson == null)
                        DropdownMenuItem(text = { NativeText("Цитировать фрагмент") }, leadingIcon = { Icon(Icons.Outlined.FormatQuote, null) }, onClick = { menu = false; onQuote(target) })
                    if (!target.deleted && canReply) DropdownMenuItem(text = { NativeText("Ответить") }, leadingIcon = { Icon(Icons.Outlined.Reply, null) }, onClick = { menu = false; onReply(target) })
                    if (!target.deleted) DropdownMenuItem(text = { NativeText("Переслать") }, leadingIcon = { Icon(Icons.Outlined.ArrowForward, null) }, onClick = { menu = false; onForward(target) })
                    if (target.text.isNotBlank()) DropdownMenuItem(text = { NativeText("Копировать") }, leadingIcon = { Icon(Icons.Outlined.ContentCopy, null) }, onClick = { menu = false; onCopy(target) })
                    DropdownMenuItem(text = { NativeText("Выбрать") }, leadingIcon = { Icon(Icons.Outlined.CheckCircleOutline, null) }, onClick = { menu = false; onSelect(target) })
                    if (target.senderId == me && target.id > 0 && visualMedia && target.expressionKind == null && canReply) {
                        if (target.albumId != null) DropdownMenuItem(text = { NativeText("Изменить порядок") },
                            leadingIcon = { Icon(Icons.Outlined.SwapVert, null) },
                            onClick = { menu = false; onAction(target, "album-order", "") })
                        DropdownMenuItem(text = {
                            NativeText(if (target.mediaSpoiler) "Снять спойлер" else "Скрыть под спойлером")
                        }, leadingIcon = {
                            Icon(if (target.mediaSpoiler) Icons.Outlined.Visibility else Icons.Outlined.VisibilityOff, null)
                        }, onClick = {
                            menu = false
                            onAction(target, "media-spoiler", (!target.mediaSpoiler).toString())
                        })
                    }
                    if (target.senderId == me && !target.deleted && target.interactiveJson == null && canReply) DropdownMenuItem(text = { NativeText("Изменить") }, leadingIcon = { Icon(Icons.Outlined.Edit, null) }, onClick = { menu = false; onEdit(target) })
                    if (canPin && !target.deleted) DropdownMenuItem(text = { NativeText(if (target.pinned) "Открепить" else "Закрепить") }, leadingIcon = { Icon(Icons.Outlined.PushPin, null) }, onClick = { menu = false; onAction(target, "pin", "") })
                    if (target.attachmentId != null && !target.deleted) DropdownMenuItem(text = { NativeText(if (spoilers.hidden(target)) "Показать медиа" else "Открыть или сохранить") }, onClick = {
                        menu = false
                        if (spoilers.hidden(target)) spoilers.reveal(target) else onOpenAttachment(target)
                    })
                    if ((target.senderId == me || canModerate) && !target.deleted) DropdownMenuItem(text = { NativeText("Удалить") }, leadingIcon = { Icon(Icons.Outlined.DeleteOutline, null) }, onClick = { menu = false; onAction(target, "delete", "") })
                }
            }
        })
    }
    }
    } // BoxWithConstraints
    if (reactionPicker) {
        BackHandler { reactionPicker = false }
        androidx.compose.ui.window.Popup(alignment = Alignment.Center, onDismissRequest = { reactionPicker = false }, properties = androidx.compose.ui.window.PopupProperties(focusable = false)) {
        Surface(color = Panel, shape = RoundedCornerShape(20.dp), shadowElevation = 8.dp) { Column(Modifier.widthIn(max = 340.dp).heightIn(max = 280.dp).verticalScroll(androidx.compose.foundation.rememberScrollState())) {
        NativeText("Реакции · можно выбрать несколько", Modifier.padding(16.dp), fontSize = 20.sp, fontWeight = FontWeight.SemiBold)
        FlowRow(Modifier.padding(horizontal = 12.dp), horizontalArrangement = Arrangement.spacedBy(4.dp)) { NativeEmoji.forEach { emoji -> NativeText(emoji, Modifier.size(48.dp).clip(CircleShape).background(if (target.reactions.any { it.emoji == emoji && it.userId == me }) Hover else Color.Transparent).clickable { onAction(target, "react", emoji) }.padding(8.dp), fontSize = 24.sp) } }
        if (target.reactions.isNotEmpty()) TextButton(onClick = { reactionPicker = false; reactionPeople = true }, modifier = Modifier.padding(12.dp)) { NativeText("Кто отреагировал · ${target.reactions.size}") }
        TextButton(onClick = { reactionPicker = false }, modifier = Modifier.align(Alignment.End)) { NativeText("Закрыть") }
        } } }
    }
    if (reactionPeople) AlertDialog(onDismissRequest = { reactionPeople = false }, title = { NativeText("Реакции") }, text = { LazyColumn(Modifier.heightIn(max = 350.dp)) { items(target.reactions, key = { "${it.userId}-${it.emoji}" }) { reaction -> NativeText("${reaction.emoji}  ${reaction.name}", Modifier.fillMaxWidth().clickable { reactionPeople = false; onProfile(reaction.userId) }.padding(12.dp), fontSize = 15.sp) } } }, confirmButton = { TextButton(onClick = { reactionPeople = false }) { NativeText("Закрыть") } })
}

@Composable
private fun NativeMessageReactions(message: VolnaMessage, me: Long?, onReact: (String) -> Unit, onLong: () -> Unit, token: String = "") {
    if (message.reactions.isNotEmpty()) FlowRow(Modifier.testTag("message-reactions-${message.id}"), horizontalArrangement = Arrangement.spacedBy(4.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
        message.reactions.groupBy { it.emoji }.forEach { (emoji, reactions) ->
            Box(Modifier.heightIn(min = 26.dp).combinedClickable(onClick = { onReact(emoji) }, onLongClick = onLong), contentAlignment = Alignment.Center) {
                Row(Modifier.clip(RoundedCornerShape(14.dp)).background(Accent.copy(alpha = if (reactions.any { it.userId == me }) .28f else .14f)).padding(horizontal = 5.dp, vertical = 2.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(1.dp)) {
                    NativeText(emoji, fontSize = 17.sp)
                    Row(horizontalArrangement = Arrangement.spacedBy((-9).dp)) {
                        reactions.take(3).forEach { reaction -> Avatar(reaction.name, reaction.userId, reaction.avatarUrl, token, size = 18.dp) }
                    }
                    if (reactions.size > 3) NativeText("+${reactions.size - 3}", fontSize = 11.sp)
                }
            }
        }
    }
}

@Composable
internal fun NativeLinkedText(text: String, modifier: Modifier = Modifier, entities: List<NativeEmojiEntity> = emptyList(),
    token: String = "", account: Long = 0, onTextLayout: ((androidx.compose.ui.text.TextLayoutResult) -> Unit)? = null) {
    val accent = Accent
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val openLink: (String) -> Unit = { url ->
        if (nativeCommunityInvite(url, BuildConfig.API_BASE_URL) != null) {
            context.startActivity(android.content.Intent(context, MainActivity::class.java)
                .setAction(android.content.Intent.ACTION_VIEW).setData(android.net.Uri.parse(url))
                .addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP or android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP))
        } else uriHandler.openUri(url)
    }
    val formatted = remember(text) { nativeFormatted(text) }
    var revealed by remember(text) { mutableStateOf(emptySet<Int>()) }
    val body = formatted.text
    val renderedEntities = remember(text,entities) { entities.mapNotNull { e -> val start = formatted.offsets.getOrNull(e.start) ?: -1; val end = formatted.offsets.getOrNull(e.start+e.length) ?: -1; if(start >= 0 && end-start == e.length)e.copy(start=start) else null } }
    val linked = buildAnnotatedString {
        val masked = body.toCharArray()
        formatted.spans.filter { it.kind == "spoiler" && it.start !in revealed }.forEach { span -> for(i in span.start until span.end) if(!masked[i].isWhitespace()) masked[i] = '•' }
        append(String(masked))
        Regex("https?://[^\\s<>]+", RegexOption.IGNORE_CASE).findAll(body).forEach { match -> if(formatted.spans.none { it.kind in listOf("inline","code","link","spoiler") && match.range.first >= it.start && match.range.first < it.end }) addLink(LinkAnnotation.Url(match.value.trimEnd('.', ',', ')'), TextLinkStyles(style = SpanStyle(color = accent, textDecoration = TextDecoration.Underline)),linkInteractionListener={openLink(match.value.trimEnd('.', ',', ')'))}), match.range.first, match.range.last + 1) }
        formatted.spans.forEach { span -> if(span.start < span.end) {
            val style = when(span.kind){"bold" -> SpanStyle(fontWeight=FontWeight.Bold); "italic" -> SpanStyle(fontStyle=FontStyle.Italic); "underline" -> SpanStyle(textDecoration=TextDecoration.Underline); "strike" -> SpanStyle(textDecoration=TextDecoration.LineThrough); "inline","code" -> SpanStyle(fontFamily=FontFamily.Monospace,background=Muted.copy(alpha=0.12f)); "quote" -> SpanStyle(background=accent.copy(alpha=0.10f)); "syntax-keyword" -> SpanStyle(color=accent); "syntax-string" -> SpanStyle(color=Color(0xff33966b)); "syntax-number" -> SpanStyle(color=Color(0xffc27727)); "syntax-comment" -> SpanStyle(color=Muted,fontStyle=FontStyle.Italic); else -> SpanStyle() }
            addStyle(style,span.start,span.end)
            if(span.kind == "link") addLink(LinkAnnotation.Url(span.url,TextLinkStyles(style=SpanStyle(color=accent,textDecoration=TextDecoration.Underline)),linkInteractionListener={openLink(span.url)}),span.start,span.end)
            if(span.kind == "spoiler") { val visible=span.start in revealed; addStyle(SpanStyle(color=if(visible)TextMain else Color.Transparent,background=Muted.copy(alpha=if(visible)0.12f else 0.65f)),span.start,span.end); addLink(LinkAnnotation.Clickable("spoiler-${span.start}",linkInteractionListener={ revealed=if(visible)revealed-span.start else revealed+span.start }),span.start,span.end) }
        } }
    }

    if (renderedEntities.isEmpty()) NativeText(linked, modifier, color = TextMain, fontSize = 16.sp,
        lineHeight = 21.sp, letterSpacing = 0.sp, onTextLayout = onTextLayout)
    else {
        val context = LocalContext.current; val api = NativeExpressionHttp.api; val store = remember(account) { NativeExpressionStore(context, account) }
        val builder = androidx.compose.ui.text.AnnotatedString.Builder()
        var cursor = 0
        val inline = mutableMapOf<String, androidx.compose.foundation.text.InlineTextContent>()
        renderedEntities.filter { e -> formatted.spans.none { it.kind == "spoiler" && it.start !in revealed && e.start >= it.start && e.start < it.end } }.sortedBy { it.start }.forEach { e -> if (e.start >= cursor && e.length > 0 && e.start + e.length <= body.length && e.attachmentId.matches(Regex("[a-f0-9]{48}"))) {
            builder.append(linked.subSequence(cursor, e.start))
            val key = "emoji-${e.start}"; builder.appendInlineContent(key, body.substring(e.start, e.start + e.length))
            inline[key] = androidx.compose.foundation.text.InlineTextContent(androidx.compose.ui.text.Placeholder(1.2.em, 1.2.em, androidx.compose.ui.text.PlaceholderVerticalAlign.TextCenter)) {
                val item = NativeExpression(e.id, "", "emoji", "Пользовательский эмодзи", emptyList(), body.substring(e.start, e.start + e.length), e.attachmentId, e.mime, 0, "")
                NativeExpressionImage(item, token, api, store, Modifier.fillMaxSize(), play = true)
            }; cursor = e.start + e.length
        } }
        builder.append(linked.subSequence(cursor, body.length))
        val annotated = emojiAnnotated(builder.toAnnotatedString(), LocalEmojiCatalog.current, LocalEmojiFont.current)
        androidx.compose.material3.Text(annotated, modifier, color = TextMain, fontSize = 16.sp, lineHeight = 21.sp,
            letterSpacing = 0.sp, style = nativeEmojiTextStyle(LocalTextStyle.current), inlineContent = inline,
            onTextLayout = onTextLayout ?: {})
    }
}

@Composable
private fun NativeMessageStamp(message: VolnaMessage, isMine: Boolean, delivered: Boolean, read: Boolean, visible: Boolean, edited: Boolean = message.edited, overMedia: Boolean = false) {
    val appearance = LocalNativeAppearance.current
    val accentStamp = isMine && appearance.design == null && appearance.outgoing == 0L
    val stamp = when {
        overMedia -> Color.White
        !accentStamp -> Muted
        Outgoing.luminance() > .5f -> Color(0xFF388040)
        else -> Color(0xFFA8D6F4)
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        if (visible) {
            if (edited) NativeText("изменено ", color = stamp, fontSize = 11.sp,
                lineHeight = 15.sp, letterSpacing = 0.sp, maxLines = 1)
            NativeText(nativeClock(message.createdAt), color = stamp, fontSize = 12.sp,
                lineHeight = 15.sp, letterSpacing = 0.sp, maxLines = 1)
        }
        if (isMine) {
            val icon = when {
                message.id < 0 -> Icons.Outlined.Schedule
                delivered || read -> Icons.Outlined.DoneAll
                else -> Icons.Outlined.Done
            }
            val status = when {
                message.id < 0 -> "Отправляется"
                read -> "Прочитано"
                delivered -> "Доставлено"
                else -> "Отправлено"
            }
            val tint = when {
                overMedia -> Color.White
                read && !accentStamp -> Accent
                read -> stamp
                else -> stamp.copy(alpha = .7f)
            }
            Icon(icon, status, tint = tint, modifier = Modifier.padding(start = 3.dp).size(17.dp))
        }
    }
}
