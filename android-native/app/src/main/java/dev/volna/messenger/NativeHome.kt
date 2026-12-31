@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class, androidx.compose.foundation.ExperimentalFoundationApi::class)
package dev.volna.messenger

import androidx.compose.foundation.border
import androidx.compose.material.icons.filled.Edit as ComposeChat
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withStyle
import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.toArgb
import dev.chrisbanes.haze.HazeState
import dev.chrisbanes.haze.hazeSource
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.time.Instant

@Composable
internal fun ChatListScreen(
    user: VolnaUser?, chats: List<VolnaChat>, query: String, people: List<VolnaUser>, error: String, token: String,
    onQuery: (String) -> Unit, onSelect: (VolnaChat) -> Unit, onChatPreference: (VolnaChat, String, Boolean) -> Unit,
    onStartChat: (VolnaUser) -> Unit, update: VolnaUpdate?, updateBusy: Boolean, updateStatus: String,
    autoInstallIdle:Boolean,onAutoInstallIdle:(Boolean)->Unit,autoUpdateDownload: Boolean, onAutoUpdateDownload: (Boolean) -> Unit, updateReady: Boolean, onUpdateLater: () -> Unit, onCheckUpdate: () -> Unit,
    onUpdate: () -> Unit, onScanQr: () -> Unit, onOpenProfile: (Long) -> Unit, onLogout: () -> Unit,
    onAppearance: () -> Unit, onCommunityEntry: (String) -> Unit, onSavedMessages: () -> Unit,
    api: NativeApi, cache: NativeCache, onCall: (VolnaChat) -> Unit, onVideo: (VolnaChat) -> Unit, onSearchMessage: (VolnaMessage) -> Unit,
    onSwitchAccount: (NativeAccount?) -> Unit, onRetry: () -> Unit, onAppearanceChange: (NativeAppearance) -> Unit,
    onOpenAttachment: (VolnaMessage) -> Unit = onSearchMessage, pendingChats: Set<Long> = emptySet()
) {
    val context = LocalContext.current
    var tab by rememberSaveable(user?.id) { mutableStateOf("chats") }
    var settingsOrigin by rememberSaveable(user?.id) { mutableStateOf("chats") }
    var searchOpen by rememberSaveable(user?.id) { mutableStateOf(false) }
    var filter by rememberSaveable(user?.id) { mutableStateOf("all") }
    var menu by remember { mutableStateOf(false) }
    var storyComposer by remember(user?.id, token) { mutableStateOf(false) }
    val searching = tab == "chats" && (searchOpen || query.isNotBlank())
    val storiesVisible = tab == "chats" && filter != "archived" && !searching && token.isNotBlank()
    fun closeSearch() {
        searchOpen = false
        onQuery("")
    }
    var drawerOpen by rememberSaveable { mutableStateOf(false) }
    BackHandler(drawerOpen) { drawerOpen = false }
    var settings by remember { mutableStateOf("") }
    var accountsOpen by remember { mutableStateOf(false) }
    var folders by remember(user?.id) { mutableStateOf(NativeFolders.load(context, user?.id ?: 0)) }
    var folderEditing by remember(user?.id) { mutableStateOf(false) }
    var folderVersion by remember(user?.id) { mutableStateOf(-1L) }
    var folderBusy by remember(user?.id) { mutableStateOf(false) }
    var folderError by remember(user?.id) { mutableStateOf("") }
    suspend fun applyFolderCloud(result: org.json.JSONObject) {
        val version = result.getLong("version")
        if (version < folderVersion) return
        folderVersion = version
        folders = NativeFolders.decode(result.getJSONArray("folders"))
        NativeFolders.save(context, user?.id ?: 0, folders)
    }
    LaunchedEffect(user?.id, token) {
        val account = user?.id ?: return@LaunchedEffect
        val prefs = context.getSharedPreferences("volna-folders-$account", 0)
        while (true) {
            if (!folderBusy && !folderEditing) try {
                var remote = withContext(Dispatchers.IO) { api.folders(token) }
                if (!prefs.getBoolean("cloud_migrated", false)) {
                    prefs.edit().putString("legacy_backup", NativeFolders.encode(folders).toString()).apply()
                    if (remote.getLong("version") == 0L) {
                        val ids = withContext(Dispatchers.IO) { api.chats(token).map { it.id }.toSet() }
                        val local = folders.map { it.copy(chats = it.chats.intersect(ids), excluded = it.excluded.intersect(ids), pinned = it.pinned.filter { id -> id in ids }) }
                        remote = withContext(Dispatchers.IO) { api.saveFolders(token, 0, local) }
                    }
                    prefs.edit().putBoolean("cloud_migrated", true).apply()
                }
                if (!folderBusy && !folderEditing) applyFolderCloud(remote)
                folderError = ""
            } catch (e: CancellationException) { throw e } catch (e: Exception) { if (folderVersion < 0) folderError = e.message ?: "Папки недоступны" }
            delay(5000)
        }
    }
    suspend fun saveCloudFolders(items: List<NativeFolder>): Boolean {
        if (folderBusy || folderVersion < 0) return false
        folderBusy = true
        return try { val result = withContext(Dispatchers.IO) { api.saveFolders(token, folderVersion, items) }; applyFolderCloud(result); folderError = ""; true }
        catch (e: CancellationException) { throw e }
        catch (e: Exception) { folderError = e.message ?: "Не удалось сохранить папки"; if (e is NativeApiException && e.status == 409) runCatching { applyFolderCloud(withContext(Dispatchers.IO) { api.folders(token) }) }; false }
        finally { folderBusy = false }
    }
    LaunchedEffect(folders, chats) { if (filter.startsWith("folder:") && nativeNavigationFolders(folders, chats).none { "folder:${it.id}" == filter }) filter = "all" }
    val appearance = LocalNativeAppearance.current
    val motion = LocalMotionEnabled.current
    val pageState = rememberSaveableStateHolder()
    val folderPageState = rememberSaveableStateHolder()
    val drafts = remember(user?.id) { NativeDrafts(context, user?.id ?: 0) }
    BackHandler(tab != "chats") { tab = if (tab == "profile") settingsOrigin else "chats" }
    BackHandler(tab=="chats"&&filter=="archived"){filter="all"}
    BackHandler(searching) { closeSearch() }
    val backdrop = remember { HazeState() }
    val chromeDensity = LocalDensity.current
    var headerHeight by remember { mutableStateOf(56.dp) }
    var navigationHeight by remember { mutableStateOf(74.dp) }
    CompositionLocalProvider(LocalNativeBackdrop provides backdrop) {
    Box(Modifier.fillMaxSize()) {
    NativeWallpaperView(if (appearance.design != null) LocalThemeVariant.current.wallpaper else NativeWallpaper(colors = listOf(Ink.toArgb().toLong() and 0xFFFFFFFFL)), Modifier.matchParentSize().hazeSource(backdrop))
    Column(Modifier.fillMaxSize().padding(top = if (tab == "profile") 0.dp else headerHeight)) {
        CallAlertsSettings(automatic = true)

        if (error.isNotBlank()) NativeConnectionNotice(error, onRetry)
        AnimatedContent(tab, transitionSpec = { val duration=if(motion)240 else 0;val forward=nativeHomeTabIndex(targetState,appearance.navigationStyle.thirdTab)>nativeHomeTabIndex(initialState,appearance.navigationStyle.thirdTab);(slideInHorizontally(tween(duration)){if(forward)it else -it}+fadeIn(tween(duration))) togetherWith (slideOutHorizontally(tween(duration)){if(forward)-it else it}+fadeOut(tween(duration))) using SizeTransform(clip=true) }, label = "main-section", modifier = Modifier.weight(1f).hazeSource(backdrop, zIndex = 1f, key = "home-content")) { page ->
            pageState.SaveableStateProvider("${user?.id}:$page") {
            when (page) {
                "account" -> user?.let { own -> NativeProfileDialog(own.id,user,token,api,{tab="chats"},{},chats,{person,_->onStartChat(person)},{chat,_->onSelect(chat)},onCall,onVideo,{chat->onChatPreference(chat,"muted",!chat.muted)},onOpenAttachment,cache,embedded=true,bottomInset=navigationHeight+16.dp,onSettings={settingsOrigin="account";tab="profile"}) }
                "contacts" -> NativeAccountContactsScreen(user?.id ?: 0, token, api, onStartChat, onOpenProfile, onCall, onVideo,onRecentCalls={tab="calls"},bottomInset=navigationHeight)
                "calls" -> NativeCallHistoryScreen(user?.id ?: 0, token, api, cache, chats, onCall, onVideo, { tab = "contacts" }, navigationHeight)
                "profile" -> NativeSettingsScreen(user, token, appearance, headerHeight, onOpenProfile, onAppearance, onScanQr, onSavedMessages, { settings = it }, { accountsOpen = true }, onAppearanceChange, { tab = "contacts" })
                else -> Column(Modifier.fillMaxSize().background(Panel)) {
                    if (storiesVisible && user != null) key(user.id, token) {
                        NativeStoryStrip(user, chats, token, api, storyComposer) { storyComposer = it }
                    }
                    if (searching) {
                        NativeGlobalSearch(query, token, api, chats, people, user?.id, onSelect, onStartChat, onSearchMessage)
                    } else Box(Modifier.weight(1f)) {
                        val folderContent: @Composable (String) -> Unit = { key ->
                            NativeChatFolderList(chats, folders, key, user?.id, token, drafts, navigationHeight + (if (key == "archived") 12.dp else 84.dp),
                                onSelect, onChatPreference, { filter = "archived" }, pendingChats)
                        }
                        if (filter == "archived") {
                            folderContent("archived")
                        } else folderPageState.SaveableStateProvider("folder-pager-${user?.id}") {
                            NativeFolderPager(folders, chats, filter, { filter = it }, Modifier.fillMaxSize(), folderContent)
                        }
                        if (filter != "archived") FloatingActionButton(
                            onClick = { tab = "contacts" },
                            modifier = Modifier.align(Alignment.BottomEnd).padding(end = 16.dp, bottom = navigationHeight + 14.dp),
                            containerColor = NativeActionColor, contentColor = NativeActionContent, shape = CircleShape,
                            elevation = FloatingActionButtonDefaults.elevation(defaultElevation = 3.dp)
                        ) { Icon(Icons.Filled.ComposeChat, "Новый чат", Modifier.size(25.dp)) }
                    }
                }
            }
        }
        }
    }
        Row(
            Modifier.align(Alignment.TopCenter).fillMaxWidth().background(NativeBarColor)
                .onSizeChanged { headerHeight = with(chromeDensity) { it.height.toDp() } }
                .heightIn(min = 56.dp).padding(horizontal = 4.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            val root = tab == "chats" && filter != "archived" && !searching
            IconButton(onClick = {
                when {
                    searching -> closeSearch()
                    root -> drawerOpen = true
                    tab == "chats" -> filter = "all"
                    tab == "profile" -> tab = settingsOrigin
                    else -> tab = "chats"
                }
            }) {
                Icon(if (root) Icons.Outlined.Menu else Icons.Outlined.ArrowBack,
                    if (root) "Открыть меню" else "Назад", tint = NativeBarContent)
            }
            if (searching) {
                NativeSearchField(query, onQuery, "Поиск чатов", Modifier.weight(1f),
                    compact = true, requestFocus = true, bar = true)
            } else {
                val title = when (tab) {
                    "contacts" -> "Контакты"
                    "calls" -> "Звонки"
                    "profile" -> "Настройки"
                    "account" -> "Профиль"
                    else -> if (filter == "archived") "Архив" else "Волна"
                }
                Column(Modifier.weight(1f).padding(start = 16.dp, end = 4.dp)) {
                    NativeText(title, color = NativeBarContent, fontSize = 20.sp, lineHeight = 24.sp,
                        letterSpacing = 0.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (tab == "chats" && error.isNotBlank()) {
                        NativeText("Ожидание сети…", fontSize = 12.sp, lineHeight = 16.sp,
                            color = NativeBarContent.copy(alpha = .8f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                if (storiesVisible && user != null) IconButton(onClick = { storyComposer = true }) {
                    Icon(Icons.Outlined.PhotoCamera, "Опубликовать историю", tint = NativeBarContent)
                }
                if (tab == "chats") IconButton(onClick = { searchOpen = true }) {
                    Icon(Icons.Outlined.Search, "Поиск чатов", tint = NativeBarContent)
                }
                if (tab == "profile") IconButton(onClick = { user?.id?.let(onOpenProfile) }, enabled = user != null) {
                    Icon(Icons.Outlined.Edit, "Редактировать профиль", tint = NativeBarContent)
                }
                Box {
                    IconButton(onClick = { menu = true }) {
                        Icon(Icons.Outlined.MoreVert, "Действия", tint = NativeBarContent)
                    }
                    NativeHomeMenu(menu, { menu = false },
                        onTheme = { dark -> onAppearanceChange(appearance.copy(theme = if (dark) "dark" else "light")) },
                        onGroup = { onCommunityEntry("create-group") }, onSaved = onSavedMessages,
                        onSettings = { if (tab != "profile") settingsOrigin = tab; tab = "profile" }, onNewChat = { tab = "contacts" },
                        onChannel = { onCommunityEntry("create-channel") }, onJoin = { onCommunityEntry("join") },
                        onArchive = { filter = "archived"; tab = "chats" }, onAccounts = { accountsOpen = true })
                }
            }
        }
        if(tab=="calls")FloatingActionButton(onClick={tab="contacts"},shape=CircleShape,containerColor=NativeActionColor,contentColor=NativeActionContent,modifier=Modifier.align(Alignment.BottomEnd).padding(end=16.dp,bottom=navigationHeight+16.dp)){Icon(Icons.Outlined.AddIcCall,"Начать новый звонок")}
        if (!searching && tab != "account") {
            val bottom = if (tab == "profile") Ink else Panel
            Box(Modifier.align(Alignment.BottomCenter).fillMaxWidth().height(navigationHeight + 8.dp)
                .background(androidx.compose.ui.graphics.Brush.verticalGradient(
                    listOf(bottom.copy(alpha = 0f), bottom.copy(alpha = .92f), bottom)
                )))
        }
        if (!searching) NativeHomeNavigation(tab, user, token,
            chats.count { !it.archived && (it.unread > 0 || it.manualUnread) },
            onSelect = { if (it == "profile" && tab != "profile") settingsOrigin = tab; tab = it; onQuery("") }, onProfile = { tab="account";onQuery("") },
            modifier = Modifier.align(Alignment.BottomCenter).widthIn(max = 520.dp)
                .onSizeChanged { navigationHeight = with(chromeDensity) { it.height.toDp() } }
                .padding(horizontal = appearance.navigationStyle.sideInset.dp, vertical = 8.dp).fillMaxWidth())
        val drawerDuration = if (motion) 200 else 0
        androidx.compose.animation.AnimatedVisibility(
            visible = drawerOpen, enter = fadeIn(tween(drawerDuration)), exit = fadeOut(tween(drawerDuration))
        ) {
            Box(Modifier.fillMaxSize().background(Color.Black.copy(alpha = .45f))
                .clickable(onClickLabel = "Закрыть меню") { drawerOpen = false })
        }
        androidx.compose.animation.AnimatedVisibility(
            visible = drawerOpen, enter = slideInHorizontally(tween(drawerDuration)) { -it },
            exit = slideOutHorizontally(tween(drawerDuration)) { -it }
        ) {
            Column(Modifier.fillMaxHeight().widthIn(max = 360.dp).fillMaxWidth(.85f).background(Panel)) {
                Column(Modifier.fillMaxWidth().background(NativeBarColor)
                    .clickable(onClickLabel = "Переключить аккаунт") { drawerOpen = false; accountsOpen = true }
                    .padding(start = 16.dp, top = 14.dp, end = 8.dp, bottom = 12.dp)) {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Top) {
                        user?.let { Avatar(it.name, it.id, it.avatarUrl, token, size = 64.dp) }
                        Spacer(Modifier.weight(1f))
                        IconButton(onClick = { drawerOpen = false; onScanQr() }) {
                            Icon(Icons.Outlined.QrCodeScanner, "Сканировать QR-код", tint = NativeBarContent)
                        }
                        val dark = Ink.luminance() < .5f
                        IconButton(onClick = { onAppearanceChange(appearance.copy(theme = if (dark) "light" else "dark")) }) {
                            Icon(if (dark) Icons.Outlined.LightMode else Icons.Outlined.DarkMode,
                                if (dark) "Дневной режим" else "Ночной режим", tint = NativeBarContent)
                        }
                    }
                    Row(Modifier.padding(top = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            NativeText(user?.name ?: "Волна", color = NativeBarContent, fontSize = 16.sp,
                                fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            user?.username?.takeIf { it.isNotBlank() }?.let {
                                NativeText("@$it", color = NativeBarContent.copy(alpha = .82f), fontSize = 14.sp,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        Icon(Icons.Outlined.ExpandMore, null, tint = NativeBarContent, modifier = Modifier.padding(end = 12.dp))
                    }
                }
                val entries = listOf(
                    Triple("account", "Мой профиль", Icons.Outlined.AccountCircle),
                    Triple("group", "Создать группу", Icons.Outlined.Groups),
                    Triple("contacts", "Контакты", Icons.Outlined.Contacts),
                    Triple("calls", "Звонки", Icons.Outlined.Call),
                    Triple("saved", "Избранное", Icons.Outlined.BookmarkBorder),
                    Triple("profile", "Настройки", Icons.Outlined.Settings),
                    Triple("channel", "Создать канал", Icons.Outlined.Campaign),
                    Triple("join", "Войти по приглашению", Icons.Outlined.Link),
                    Triple("archived", "Архив", Icons.Outlined.Archive),
                    Triple("accounts", "Аккаунты", Icons.Outlined.PersonOutline)
                )
                LazyColumn(Modifier.weight(1f)) {
                    items(entries, key = { it.first }) { (key, title, icon) ->
                        if (key == "group" || key == "channel") {
                            HorizontalDivider(Modifier.padding(vertical = 5.dp), color = TextMain.copy(alpha = .10f))
                        }
                        Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable {
                            drawerOpen = false
                            when(key) {
                                "group" -> onCommunityEntry("create-group")
                                "channel" -> onCommunityEntry("create-channel")
                                "join" -> onCommunityEntry("join")
                                "saved" -> onSavedMessages()
                                "archived" -> { filter = "archived"; tab = "chats" }
                                "accounts" -> accountsOpen = true
                                "profile" -> { settingsOrigin = "chats"; tab = "profile" }
                                else -> tab = key
                            }
                        }.padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                            Icon(icon, null, tint = Muted, modifier = Modifier.size(24.dp))
                            NativeText(title, Modifier.padding(start = 26.dp), color = TextMain,
                                fontWeight = FontWeight.Medium, fontSize = 15.sp)
                        }
                    }
                }
            }
        }
    } }
    if (accountsOpen) ModalBottomSheet(onDismissRequest = { accountsOpen = false }, containerColor = Panel) {
        NativeText("Аккаунты", Modifier.padding(16.dp), fontWeight = FontWeight.SemiBold, fontSize = 20.sp)
        NativeAccounts.list(context).forEach { account ->
            Row(Modifier.fillMaxWidth().clickable { accountsOpen = false; onSwitchAccount(account) }.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(account.user.name, account.user.id, account.user.avatarUrl, account.token)
                Column(Modifier.weight(1f).padding(start = 12.dp)) { NativeText(account.user.name); NativeText("@${account.user.username}", color = Muted, fontSize = 13.sp) }
                if (account.user.id == user?.id) Icon(Icons.Outlined.Check, "Текущий аккаунт", tint = Accent)
            }
        }
        TextButton(onClick = { accountsOpen = false; onSwitchAccount(null) }, modifier = Modifier.padding(horizontal = 16.dp)) { Icon(Icons.Outlined.Add, null); NativeText("Добавить аккаунт") }
        TextButton(onClick = { accountsOpen = false; onLogout() }, modifier = Modifier.padding(horizontal = 16.dp)) { NativeText("Выйти из текущего аккаунта", color = MaterialTheme.colorScheme.error) }
        Spacer(Modifier.height(24.dp))
    }
    when (settings) {
        "call-privacy" -> NativeCallPrivacyScreen(token, api) { settings = "" }
        "updates" -> NativeUpdatesScreen(update, updateBusy, updateStatus, autoUpdateDownload, onAutoUpdateDownload, autoInstallIdle,onAutoInstallIdle,updateReady, onCheckUpdate, onUpdate, onUpdateLater) { settings = "" }
        "notifications" -> NativeNotificationSettings(user?.id ?: 0) { settings = "" }
        "security", "devices" -> NativeSessionsScreen(token, api, onScanQr) { settings = "" }
        "storage" -> NativeStorageScreen { settings = "" }
        "folders" -> NativeFoldersDialog(user?.id ?: 0, token, api, chats, folders, { saveCloudFolders(it) }, folderBusy || folderVersion < 0, folderError, { folderEditing = it }) { folderEditing = false; settings = "" }
        "language" -> AlertDialog(onDismissRequest = { settings = "" }, title = { NativeText("Язык") }, text = { NativeText("Русский. Язык клавиатуры и голосового ввода выбирается в настройках Android.") }, confirmButton = { TextButton(onClick = { settings = "" }) { NativeText("Готово") } })
    }
}

@Composable
internal fun NativeChatFolderList(
    chats: List<VolnaChat>, folders: List<NativeFolder>, filter: String, userId: Long?, token: String,
    drafts: NativeDrafts, bottomInset: androidx.compose.ui.unit.Dp, onSelect: (VolnaChat) -> Unit,
    onPreference: (VolnaChat, String, Boolean) -> Unit, onArchive: () -> Unit, pendingChats: Set<Long> = emptySet()
) {
    val visible = nativeVisibleFolderChats(chats, folders, filter)
    LazyColumn(Modifier.fillMaxSize().testTag("chat-folder-list-$filter"), contentPadding = PaddingValues(bottom = bottomInset)) {
        if (filter == "all" && chats.any { it.archived }) item(key = "archive") {
            val archived = chats.filter { it.archived }
            val unread = archived.count { it.unread > 0 || it.manualUnread }
            Row(Modifier.fillMaxWidth().clickable(onClick = onArchive).padding(horizontal = 10.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(54.dp).clip(CircleShape).background(Muted.copy(alpha = .80f)),
                    contentAlignment = Alignment.Center) {
                    Icon(Icons.Outlined.Archive, null, tint = Panel, modifier = Modifier.size(28.dp))
                }
                Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                    NativeText("Архив чатов", color = TextMain, fontSize = 16.sp, fontWeight = FontWeight.SemiBold)
                    NativeText(archived.take(4).joinToString(", ") { it.name }, color = Muted, fontSize = 15.sp,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
                NativeUnreadBadge(unread, containerColor = Muted, contentColor = Panel, countDescription = "Непрочитанных чатов в архиве")
            }
            ChatDivider()
        }
        if (visible.isEmpty()) item {
            NativeEmptyState(Icons.Outlined.ChatBubbleOutline,
                if (filter == "archived") "Архив пуст" else if (chats.isEmpty()) "Чатов пока нет" else "Здесь пока пусто",
                if (filter == "archived") "Здесь появятся чаты, перенесённые в архив" else "Найдите человека или создайте группу")
        }
        items(visible, key = { it.id }) { chat ->
            NativeChatRow(chat, userId, token, drafts.get(chat.id), { onSelect(chat) },
                { key, value -> onPreference(chat, key, value) }, chat.id in pendingChats)
        }
    }
}

@Composable
internal fun NativeSearchField(
    value: String, onChange: (String) -> Unit, hint: String, modifier: Modifier = Modifier,
    compact: Boolean = false, requestFocus: Boolean = false, bar: Boolean = false
) {
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    LaunchedEffect(requestFocus) {
        if (requestFocus) { focus.requestFocus(); keyboard?.show() }
    }
    if (compact) {
        val foreground = if (bar) NativeBarContent else TextMain
        val secondary = if (bar) foreground.copy(alpha = .80f) else Muted
        val font = if (bar) 18.sp else 15.sp
        val container = if (bar) modifier.fillMaxWidth().heightIn(min = 48.dp)
            else modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp)
                .clip(CircleShape).background(Input.copy(alpha = .64f)).heightIn(min = 44.dp).padding(horizontal = 12.dp)
        Row(container, verticalAlignment = Alignment.CenterVertically) {
            if (!bar) Icon(Icons.Outlined.Search, null, tint = secondary, modifier = Modifier.size(20.dp))
            BasicTextField(value, onChange, Modifier.weight(1f).focusRequester(focus).padding(horizontal = 10.dp)
                .semantics { contentDescription = hint }, singleLine = true,
                textStyle = nativeEmojiTextStyle(LocalTextStyle.current.copy(color = foreground, fontSize = font)),
                visualTransformation = NativeEmojiTransformation(LocalEmojiCatalog.current, LocalEmojiFont.current),
                cursorBrush = SolidColor(if (bar) foreground else Accent),
                decorationBox = { field -> Box { if (value.isEmpty()) NativeText(hint, color = secondary,
                    fontSize = font, maxLines = 1, overflow = TextOverflow.Ellipsis); field() } })
            if (value.isNotEmpty()) IconButton(onClick = { onChange("") }) {
                Icon(Icons.Outlined.Close, "Очистить поиск", tint = foreground)
            }
        }
        return
    }
    NativeOutlinedTextField(value, onChange, modifier.focusRequester(focus).fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp), placeholder = { NativeText(hint, color = Muted) },
        singleLine = true, shape = RoundedCornerShape(24.dp), leadingIcon = { Icon(Icons.Outlined.Search, null, tint = Muted) },
        trailingIcon = { if (value.isNotEmpty()) IconButton(onClick = { onChange("") }) { Icon(Icons.Outlined.Close, "Очистить поиск", tint = Muted) } },
        colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = Accent, unfocusedBorderColor = Color.Transparent, focusedContainerColor = Input, unfocusedContainerColor = Input, focusedTextColor = TextMain, unfocusedTextColor = TextMain))
}

@Composable
internal fun NativeConnectionNotice(error: String, onRetry: () -> Unit) {
    Row(Modifier.fillMaxWidth().background(Input).padding(start = 12.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Outlined.CloudOff, null, tint = Muted, modifier = Modifier.size(20.dp))
        NativeText(error, Modifier.weight(1f).padding(horizontal = 8.dp), color = Muted, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
        TextButton(onClick = onRetry) { NativeText("Повторить", fontSize = 12.sp) }
    }
}

@Composable
internal fun NativeEmptyState(icon: ImageVector, title: String, description: String = "") {
    Column(Modifier.fillMaxWidth().padding(horizontal = 24.dp, vertical = 56.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Box(Modifier.size(72.dp).clip(CircleShape).background(Hover), contentAlignment = Alignment.Center) { Icon(icon, null, tint = Accent, modifier = Modifier.size(34.dp)) }
        NativeText(title, fontWeight = FontWeight.SemiBold, fontSize = 17.sp, color = TextMain, modifier = Modifier.padding(top = 16.dp))
        if (description.isNotBlank()) NativeText(description, color = Muted, fontSize = 13.sp, modifier = Modifier.padding(top = 8.dp))
    }
}

@Composable
private fun NativeGlobalSearch(
    query: String, token: String, api: NativeApi, chats: List<VolnaChat>, people: List<VolnaUser>, me: Long?,
    onSelect: (VolnaChat) -> Unit, onPerson: (VolnaUser) -> Unit, onMessage: (VolnaMessage) -> Unit
) {
    var found by remember { mutableStateOf(emptyList<VolnaMessage>()) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    val remote = query.trim().length >= 2
    LaunchedEffect(query, token) {
        found = emptyList()
        error = ""
        busy = remote
        if (!remote) return@LaunchedEffect
        delay(300)
        try { found = withContext(Dispatchers.IO) { api.searchAllMessages(token, query.trim()) } }
        catch (cancelled: CancellationException) { throw cancelled }
        catch (problem: Exception) { error = problem.message ?: "Поиск сообщений недоступен" }
        finally { busy = false }
    }
    val needle = query.trim().removePrefix("@")
    val matching = if (needle.isBlank()) chats.filterNot { it.archived }.take(12)
        else chats.filter { it.name.contains(needle, ignoreCase = true) || it.username.contains(needle, ignoreCase = true) }
    val results = if (remote) people else emptyList()
    LazyColumn(Modifier.fillMaxSize().imePadding(), contentPadding = PaddingValues(bottom = 16.dp)) {
        if (busy) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
        if (error.isNotBlank()) item { NativeText(error, Modifier.padding(16.dp), color = Muted, fontSize = 13.sp) }
        if (matching.isNotEmpty()) item { SectionTitle(if (needle.isBlank()) "НЕДАВНИЕ" else "ЧАТЫ") }
        items(matching, key = { "chat-${it.id}" }) { NativeChatRow(it, me, token, "", { onSelect(it) }, null) }
        if (results.isNotEmpty()) item { SectionTitle("ЛЮДИ") }
        items(results, key = { "person-${it.id}" }) { PersonRow(it, token) { onPerson(it) } }
        if (found.isNotEmpty()) item { SectionTitle("СООБЩЕНИЯ") }
        items(found, key = { "message-${it.id}" }) { message ->
            val chat = chats.firstOrNull { it.id == message.chatId }
            val name = chat?.name ?: message.senderName
            val preview = remember(message.text, message.attachmentName, message.mediaSpoiler) {
                nativeChatPreview(message.text).ifBlank {
                    if (message.mediaSpoiler) "Вложение под спойлером" else message.attachmentName ?: "Вложение"
                }
            }
            Row(Modifier.fillMaxWidth().clickable { onMessage(message) }.padding(horizontal = 10.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Avatar(name, chat?.peerId ?: message.senderId, chat?.avatarUrl, token, size = 48.dp)
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        NativeText(name, Modifier.weight(1f), fontWeight = FontWeight.SemiBold, color = TextMain,
                            fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        ChatDate(message.createdAt)
                    }
                    NativeText(preview, color = Muted, fontSize = 15.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        if (!busy && error.isBlank() && matching.isEmpty() && results.isEmpty() && found.isEmpty()) item {
            NativeEmptyState(Icons.Outlined.SearchOff, if (needle.isBlank()) "Введите имя или @username" else "Ничего не найдено")
        }
    }
}

@Composable
private fun ChatDivider() {
    HorizontalDivider(Modifier.padding(start = 76.dp), thickness = androidx.compose.ui.unit.Dp.Hairline,
        color = TextMain.copy(alpha = .11f))
}

@Composable
private fun ChatDate(value: String) {
    if (value.isBlank()) return
    val zone = java.time.ZoneId.systemDefault()
    val today = java.time.LocalDate.now(zone)
    val label = remember(value, today, zone) { nativeChatDate(value, today, zone) }
    NativeText(label, Modifier.padding(start = 4.dp), color = Muted, fontSize = 13.sp, lineHeight = 17.sp,
        maxLines = 1, letterSpacing = 0.sp)
}

@Composable
private fun ChatAvatar(chat: VolnaChat, token: String, surface: Color) {
    Box(Modifier.size(54.dp), contentAlignment = Alignment.Center) {
        if (chat.saved) {
            Box(Modifier.fillMaxSize().background(Accent, CircleShape), contentAlignment = Alignment.Center) {
                Icon(Icons.Outlined.BookmarkBorder, null, tint = AccentText, modifier = Modifier.size(29.dp))
            }
        } else {
            Avatar(chat.name, chat.peerId.takeIf { it != 0L } ?: chat.id, chat.avatarUrl, token, size = 54.dp)
            if (chat.kind == "direct" && chat.peerOnline && !chat.isBot) {
                Box(Modifier.align(Alignment.BottomEnd).size(16.dp).background(Color(0xFF42BF65), CircleShape)
                    .border(2.dp, surface, CircleShape).semantics { contentDescription = "В сети" })
            }
        }
    }
}

@Composable
internal fun NativeChatRow(
    chat: VolnaChat, me: Long?, token: String, draft: String, onSelect: () -> Unit,
    onPreference: ((String, Boolean) -> Unit)?, pending: Boolean = false
) {
    var menu by remember(chat.id) { mutableStateOf(false) }
    var historyAction by remember(chat.id) { mutableStateOf("") }
    val surface = if (chat.pinned) lerp(Panel, TextMain, .045f) else Panel
    val draftShown = !pending && draft.isNotBlank()
    val messageShown = !pending && !draftShown
    val outgoing = messageShown && chat.lastSenderId == me && chat.lastId > 0 && !chat.lastCall && !chat.saved
    val preview = remember(pending, draft, chat.lastText) {
        when {
            pending -> "Не отправлено"
            draftShown -> nativeChatPreview(draft)
            else -> nativeChatPreview(chat.lastText).ifBlank { "Начните разговор" }
        }
    }
    Row(Modifier.fillMaxWidth().background(surface)
        .combinedClickable(onClick = onSelect, onLongClick = if (onPreference == null) null else ({ menu = true }),
            onLongClickLabel = "Управление чатом")
        .heightIn(min = 72.dp).padding(start = 10.dp, end = 12.dp, top = 8.dp, bottom = 8.dp),
        verticalAlignment = Alignment.CenterVertically) {
        ChatAvatar(chat, token, surface)
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                val kind = when {
                    chat.kind == "channel" -> Icons.Outlined.Campaign to "Канал"
                    chat.kind == "group" -> Icons.Outlined.Group to "Группа"
                    chat.isBot -> Icons.Outlined.SmartToy to "Бот"
                    else -> null
                }
                if (kind != null) Icon(kind.first, kind.second, tint = TextMain, modifier = Modifier.padding(end = 4.dp).size(16.dp))
                Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) {
                    NativeText(chat.name, Modifier.weight(1f, fill = false), color = TextMain,
                        fontSize = 16.sp, lineHeight = 21.sp, letterSpacing = 0.sp, fontWeight = FontWeight.SemiBold,
                        maxLines = 1, overflow = TextOverflow.Ellipsis)
                    if (chat.muted) Icon(Icons.Outlined.NotificationsOff, "Уведомления отключены",
                        tint = Muted, modifier = Modifier.padding(start = 4.dp).size(15.dp))
                }
                if (outgoing) {
                    val read = chat.lastId <= chat.peerRead
                    val delivered = read || chat.lastId <= chat.peerDelivered
                    Icon(if (delivered) Icons.Outlined.DoneAll else Icons.Outlined.Done,
                        if (read) "Прочитано" else if (delivered) "Доставлено" else "Отправлено",
                        tint = if (read) Accent else Muted, modifier = Modifier.padding(start = 4.dp).size(18.dp))
                }
                ChatDate(chat.lastAt)
            }
            Row(Modifier.fillMaxWidth().padding(top = 3.dp).heightIn(min = 23.dp), verticalAlignment = Alignment.CenterVertically) {
                val errorColor = MaterialTheme.colorScheme.error
                val accent = Accent
                if (pending) Icon(Icons.Outlined.ErrorOutline, null, tint = errorColor, modifier = Modifier.padding(end = 4.dp).size(17.dp))
                if (messageShown && chat.lastCall) Icon(if (chat.lastCallIncoming) Icons.Outlined.CallReceived else Icons.Outlined.CallMade,
                    null, tint = Accent, modifier = Modifier.padding(end = 4.dp).size(16.dp))
                NativeText(buildAnnotatedString {
                    if (draftShown) withStyle(SpanStyle(color = errorColor)) { append("Черновик: ") }
                    if (outgoing && chat.kind == "group") withStyle(SpanStyle(color = accent)) { append("Вы: ") }
                    append(preview)
                }, Modifier.weight(1f), color = if (pending) errorColor else if (messageShown && chat.lastCall) Accent else Muted,
                    fontSize = 15.sp, lineHeight = 20.sp, letterSpacing = 0.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (chat.unread > 0 || chat.manualUnread) {
                    NativeUnreadBadge(chat.unread, Modifier.padding(start = 8.dp), containerColor = if (chat.muted) Muted else Accent,
                        contentColor = if (chat.muted) Panel else AccentText, manualUnread = chat.manualUnread, fontSize = 12.sp)
                } else if (chat.pinned) {
                    Icon(Icons.Outlined.PushPin, "Закреплённый чат", tint = Muted, modifier = Modifier.padding(start = 6.dp).size(18.dp))
                }
            }
        }
        if (onPreference != null && menu) DropdownMenu(true, { menu = false },
            shape = RoundedCornerShape(14.dp), containerColor = Panel) {
            @Composable fun preference(key: String, active: Boolean, label: String, icon: ImageVector) {
                DropdownMenuItem(text = { NativeText(label) }, leadingIcon = { Icon(icon, null, tint = Muted) },
                    onClick = { menu = false; onPreference(key, !active) })
            }
            preference("pinned", chat.pinned, if (chat.pinned) "Открепить" else "Закрепить", Icons.Outlined.PushPin)
            preference("muted", chat.muted, if (chat.muted) "Включить уведомления" else "Без звука",
                if (chat.muted) Icons.Outlined.Notifications else Icons.Outlined.NotificationsOff)
            preference("archived", chat.archived, if (chat.archived) "Вернуть из архива" else "В архив",
                if (chat.archived) Icons.Outlined.Unarchive else Icons.Outlined.Archive)
            preference("manual_unread", chat.manualUnread,
                if (chat.manualUnread) "Убрать отметку непрочитанного" else "Пометить как непрочитанное",
                Icons.Outlined.MarkChatUnread)
            HorizontalDivider(color = TextMain.copy(alpha = .12f))
            DropdownMenuItem(text = { NativeText("Очистить историю") },
                leadingIcon = { Icon(Icons.Outlined.History, null, tint = Muted) },
                onClick = { menu = false; historyAction = "clear-history" })
            DropdownMenuItem(text = { NativeText("Удалить чат", color = MaterialTheme.colorScheme.error) },
                leadingIcon = { Icon(Icons.Outlined.DeleteOutline, null, tint = MaterialTheme.colorScheme.error) },
                onClick = { menu = false; historyAction = "delete-chat" })
        }
    }
    ChatDivider()
    if (historyAction.isNotBlank()) AlertDialog(onDismissRequest = { historyAction = "" }, title = { NativeText(if (historyAction == "delete-chat") "Удалить чат?" else "Очистить историю?") }, text = { NativeText("История исчезнет только у вас. История собеседников сохранится. Чат вернётся при новом сообщении; вы останетесь участником сообщества.") }, dismissButton = { TextButton(onClick = { historyAction = "" }) { NativeText("Отмена") } }, confirmButton = { TextButton(onClick = { onPreference?.invoke(historyAction, true); historyAction = "" }) { NativeText("Подтвердить") } })
}

@Composable
private fun NativeContactsScreen(account: Long, token: String, api: NativeApi, cache: NativeCache, onPerson: (VolnaUser) -> Unit, onProfile: (Long) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    var contacts by remember(account) { mutableStateOf(emptyList<VolnaUser>()) }
    var found by remember { mutableStateOf(emptyList<VolnaUser>()) }
    var error by remember { mutableStateOf("") }
    var retry by remember { mutableStateOf(0) }
    var busy by remember { mutableStateOf(false) }
    var reverse by rememberSaveable { mutableStateOf(false) }
    var personMenu by remember { mutableStateOf<VolnaUser?>(null) }
    LaunchedEffect(account, token, retry) {
        busy = true
        contacts = withContext(Dispatchers.IO) { cache.contacts(account) }
        try { contacts = withContext(Dispatchers.IO) { api.contacts(token) }; withContext(Dispatchers.IO) { cache.saveContacts(account, contacts) }; error = "" }
        catch (cancelled: CancellationException) { throw cancelled }
        catch (problem: Exception) { error = problem.message ?: "Не удалось загрузить контакты" }
        finally { busy = false }
    }
    LaunchedEffect(query, token) {
        found = emptyList()
        if (query.trim().length < 2) return@LaunchedEffect
        delay(300)
        try { found = withContext(Dispatchers.IO) { api.searchPeople(token, query.trim()) } }
        catch (cancelled: CancellationException) { throw cancelled }
        catch (problem: Exception) { error = problem.message ?: "Поиск недоступен" }
    }
    val needle = query.trim().removePrefix("@").lowercase()
    val visible = (contacts.filter { needle.isBlank() || (it.name + " " + it.username).lowercase().contains(needle) } + found).distinctBy { it.id }.sortedBy { it.name.lowercase() }.let { if (reverse) it.reversed() else it }
    Column(Modifier.fillMaxSize()) {
        NativeSearchField(query, { query = it }, "Имя или @username")
        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) { NativeText("${visible.size} контактов", Modifier.weight(1f), color = Muted, fontSize = 12.sp); TextButton(onClick = { reverse = !reverse }) { Icon(Icons.Outlined.SortByAlpha, "Сортировать по имени"); NativeText(if (reverse) "Я–А" else "А–Я", fontSize = 12.sp) } }
        if (error.isNotBlank()) NativeConnectionNotice(error) { retry++ }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = 90.dp)) {
            if (visible.isEmpty() && !busy) item { NativeEmptyState(Icons.Outlined.Contacts, "Контактов пока нет", "Введите имя или username, чтобы начать диалог") }
            items(visible, key = { it.id }) { person ->
                Row(Modifier.fillMaxWidth().combinedClickable(onClick = { onPerson(person) }, onLongClick = { personMenu = person }).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Avatar(person.name, person.id, person.avatarUrl, token, size = 44.dp)
                    Column(Modifier.weight(1f).padding(start = 12.dp)) { NativeText(person.name, color = TextMain, fontSize = 16.sp, fontWeight = FontWeight.Medium); NativeText(if (person.online) "в сети" else "@${person.username}", color = if (person.online) Accent else Muted, fontSize = 13.sp) }
                    IconButton(onClick = { onProfile(person.id) }) { Icon(Icons.Outlined.Info, "Профиль ${person.name}", tint = Muted) }
                }
            }
        }
    }
    personMenu?.let { person -> AlertDialog(onDismissRequest = { personMenu = null }, title = { NativeText(person.name) }, text = { Column { TextButton(onClick = { personMenu = null; onPerson(person) }) { NativeText("Написать") }; TextButton(onClick = { personMenu = null; onProfile(person.id) }) { NativeText("Открыть профиль") } } }, confirmButton = { TextButton(onClick = { personMenu = null }) { NativeText("Закрыть") } }) }
}

@Composable
private fun NativeCallHistoryScreen(account: Long, token: String, api: NativeApi, cache: NativeCache, chats: List<VolnaChat>, onCall: (VolnaChat) -> Unit, onVideo: (VolnaChat) -> Unit, onNew: () -> Unit, bottomInset: androidx.compose.ui.unit.Dp) {
    val contactNames = rememberNativeContactNames(account)
    val state by NativeCalls.state.collectAsState()
    var history by remember(token) { mutableStateOf(emptyList<VolnaCallRecord>()) }
    var busy by remember { mutableStateOf(false) }
    var more by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var retry by remember { mutableStateOf(0) }
    val scope = rememberCoroutineScope()
    fun load(older: Boolean = false) {
        if (busy) return
        busy = true
        scope.launch {
            try { val page = withContext(Dispatchers.IO) { api.callHistory(token, if (older) history.lastOrNull()?.created else null) }; history = if (older) (history + page).distinctBy { it.id } else page; more = page.size == 50; withContext(Dispatchers.IO) { cache.saveCalls(account, history) }; error = "" }
            catch (cancelled: CancellationException) { throw cancelled }
            catch (problem: Exception) { error = problem.message ?: "Не удалось загрузить звонки" }
            finally { busy = false }
        }
    }
    LaunchedEffect(token, state.call?.id, retry) { if (history.isEmpty()) history = withContext(Dispatchers.IO) { cache.calls(account) }; load() }
    Column(Modifier.fillMaxSize().background(Panel)) {
        TextButton(onClick = onNew, modifier = Modifier.padding(horizontal = 12.dp)) { Icon(Icons.Outlined.Call, null); NativeText("Новый звонок", Modifier.padding(start = 8.dp)) }
        if (error.isNotBlank()) NativeConnectionNotice(error) { retry++ }
        if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
        LazyColumn(Modifier.weight(1f), contentPadding = PaddingValues(bottom = bottomInset + 84.dp)) {
            if (history.isEmpty() && !busy && error.isBlank()) item { NativeEmptyState(Icons.Outlined.Call, "Звонков пока нет", "Здесь появится история ваших звонков") }
            items(history, key = { it.id }) { call ->
                val missed = call.incoming && call.status in listOf("missed", "cancelled", "declined", "interrupted") && call.duration == 0
                val chat = chats.firstOrNull { it.id == call.chatId }
                Row(Modifier.fillMaxWidth().heightIn(min = 60.dp).padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Avatar(contactNames[call.peer?.id] ?: call.peer?.name ?: "Собеседник", call.peer?.id ?: 0, call.peer?.avatarUrl, token, size = 52.dp)
                    Column(Modifier.weight(1f).padding(start = 12.dp)) {
                        NativeText(contactNames[call.peer?.id] ?: call.peer?.name ?: "Собеседник", color = if (missed) MaterialTheme.colorScheme.error else TextMain, fontSize = 16.sp, lineHeight = 22.sp, letterSpacing = 0.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        val direction = when { missed -> "Пропущенный"; call.status == "declined" -> "Отклонён"; call.status in listOf("preparing", "ringing", "connecting", "active") -> "В процессе"; call.incoming -> "Входящий"; else -> "Исходящий" }
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(if (missed) Icons.Outlined.CallMissed else if (call.incoming) Icons.Outlined.CallReceived else Icons.Outlined.CallMade, direction + if (call.screenShared) ", с показом экрана" else "", tint = if (missed) MaterialTheme.colorScheme.error else Color(0xFF38A967), modifier = Modifier.size(17.dp))
                            NativeText(nativeDay(Instant.ofEpochMilli(call.created).toString()) + " · " + nativeClock(Instant.ofEpochMilli(call.created).toString()) + if (call.duration > 0) " · ${call.duration / 60}:${(call.duration % 60).toString().padStart(2, '0')}" else "", color = Muted, fontSize = 14.sp, lineHeight = 19.sp, letterSpacing = 0.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(start = 4.dp))
                        }
                    }
                    IconButton(onClick = { chat?.let { if (call.video) onVideo(it) else onCall(it) } }, enabled = chat != null) { Icon(if (call.video) Icons.Outlined.Videocam else Icons.Outlined.Call, "Позвонить ${call.peer?.name.orEmpty()}", tint = if (chat == null) Muted else Accent) }
                }
                ChatDivider()
            }
            if (more) item { TextButton(onClick = { load(true) }, enabled = !busy, modifier = Modifier.fillMaxWidth()) { NativeText("Более ранние звонки") } }
        }
    }
}

@Composable
private fun NativeSettingsScreen(user: VolnaUser?, token: String, appearance: NativeAppearance, topInset: androidx.compose.ui.unit.Dp, onProfile: (Long) -> Unit, onAppearance: () -> Unit, onScanQr: () -> Unit, onSaved: () -> Unit, onSection: (String) -> Unit, onAccounts: () -> Unit, onAppearanceChange: (NativeAppearance) -> Unit, onContacts: () -> Unit) {
    LazyColumn(Modifier.fillMaxSize(), contentPadding = PaddingValues(start = 12.dp, top = topInset + 12.dp, end = 12.dp, bottom = 90.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item { Surface(color = Panel, shape = RoundedCornerShape(16.dp)) {
            Row(Modifier.fillMaxWidth().clickable { user?.id?.let(onProfile) }.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                Avatar(user?.name ?: "VLN", user?.id ?: 0, user?.avatarUrl, token, size = 52.dp)
                Column(Modifier.weight(1f).padding(start = 12.dp)) {
                    NativeText(user?.name ?: "Подключение…", color = TextMain, fontWeight = FontWeight.SemiBold, fontSize = 18.sp, lineHeight = 22.sp)
                    NativeText("@${user?.username.orEmpty()}", color = Accent, fontSize = 13.sp, lineHeight = 18.sp)
                    user?.phone?.takeIf { it.isNotBlank() }?.let { NativeText(it, color = Muted, fontSize = 12.sp, lineHeight = 16.sp) }
                }
                Icon(Icons.Outlined.ChevronRight, "Редактировать аккаунт", tint = Muted)
            }
        } }
        item { NativeSettingsCard {
            NativeSettingRow(Icons.Outlined.PersonOutline, "Аккаунт", "Имя, фото и описание") { user?.id?.let(onProfile) }
            NativeSettingRow(Icons.Outlined.Palette, "Настройки чатов", "Оформление, текст и плотность") { onAppearance() }
            NativeSettingRow(Icons.Outlined.Lock, "Конфиденциальность и безопасность", "QR-вход и активные сеансы") { onSection("security") }
            NativeSettingRow(Icons.Outlined.Call, "Звонки", "Доступ и защита IP-адреса") { onSection("call-privacy") }
            NativeSettingRow(Icons.Outlined.NotificationsNone, "Уведомления", "Сообщения, ответы и реакции") { onSection("notifications") }
        } }
        item { NativeSettingsCard {
            NativeSettingRow(Icons.Outlined.Storage, "Данные и память", "Очистка медиа без удаления переписок") { onSection("storage") }
            NativeSettingRow(Icons.Outlined.FolderOpen, "Папки с чатами", "Собственные подборки переписок") { onSection("folders") }
            NativeSettingRow(Icons.Outlined.Devices, "Устройства", "Просмотр и завершение сессий") { onSection("devices") }
            NativeSettingRow(Icons.Outlined.BookmarkBorder, "Избранное", "Ваши сохранённые сообщения") { onSaved() }
        } }
        item { NativeSettingsCard {
            Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 16.dp), verticalAlignment = Alignment.CenterVertically) { Icon(Icons.Outlined.BatterySaver, null, tint = Accent); Column(Modifier.weight(1f).padding(start = 12.dp)) { NativeText("Энергосбережение", color = TextMain, fontSize = 15.sp); NativeText("Меньше анимаций и эффектов", color = Muted, fontSize = 12.sp) }; Switch(appearance.powerSaving, { onAppearanceChange(appearance.copy(powerSaving = it)) }) }
            NativeSettingRow(Icons.Outlined.Language, "Язык", "Русский") { onSection("language") }
            NativeSettingRow(Icons.Outlined.Contacts, "Контакты и синхронизация", "Телефонная книга и приватность") { onContacts() }
            NativeSettingRow(Icons.Outlined.SystemUpdate, "Обновления", "Автоматическая загрузка и установка") { onSection("updates") }
            NativeSettingRow(Icons.Outlined.ManageAccounts, "Аккаунты", "Добавить или переключить") { onAccounts() }
        } }
        item { NativeText("Эмодзи: Telegram Desktop · GPL-3.0\nАнимации: Telegram TGS · Lottie Android 6.6.7 · Apache 2.0\nДанные: Unicode 17 / CLDR 48 · Unicode License\nСтеклянные эффекты: Haze 1.5.4 · Apache 2.0", color = Muted, fontSize = 11.sp, modifier = Modifier.padding(12.dp)) }
        item { NativeText("VLN ${BuildConfig.VERSION_NAME} · Android\n${android.net.Uri.parse(BuildConfig.API_BASE_URL).host}", color = Muted, fontSize = 12.sp, modifier = Modifier.fillMaxWidth().padding(12.dp)) }
    }
}

@Composable
internal fun NativeSettingsCard(content: @Composable ColumnScope.() -> Unit) { NativeGlassSurface(radius = 16.dp, backgroundOnly = true) { Column(Modifier.fillMaxWidth(), content = content) } }

@Composable
internal fun NativeSettingRow(icon: ImageVector, title: String, detail: String = "", enabled: Boolean = true, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(enabled = enabled, onClick = onClick).padding(horizontal = 16.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(30.dp).clip(RoundedCornerShape(9.dp)).background(Accent.copy(alpha = .16f)), contentAlignment = Alignment.Center) { Icon(icon, null, tint = Accent, modifier = Modifier.size(21.dp)) }
        Column(Modifier.weight(1f).padding(start = 12.dp)) { NativeText(title, color = TextMain, fontSize = 14.sp, lineHeight = 18.sp, letterSpacing = 0.sp, maxLines = 2, overflow = TextOverflow.Ellipsis); if (detail.isNotBlank()) NativeText(detail, color = Muted, fontSize = 12.sp, lineHeight = 16.sp, letterSpacing = 0.sp, maxLines = 2, overflow = TextOverflow.Ellipsis) }
        Icon(Icons.Outlined.ChevronRight, null, tint = Muted, modifier = Modifier.size(20.dp))
    }
}
