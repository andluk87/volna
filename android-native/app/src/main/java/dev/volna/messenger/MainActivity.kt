@file:OptIn(androidx.compose.foundation.ExperimentalFoundationApi::class)
package dev.volna.messenger

import android.os.Bundle
import android.content.Intent
import android.content.Context
import android.net.Uri
import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.enableEdgeToEdge
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBars
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.displayCutout
import androidx.compose.foundation.layout.union
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ArrowBack
import androidx.compose.material.icons.outlined.ArrowForward
import androidx.compose.material.icons.outlined.ChatBubbleOutline
import androidx.compose.material.icons.outlined.PersonOutline
import androidx.compose.material.icons.outlined.Search
import androidx.compose.material.icons.outlined.Send
import androidx.compose.material.icons.outlined.AttachFile
import androidx.compose.material.icons.outlined.EmojiEmotions
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Reply
import androidx.compose.material.icons.outlined.Edit
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.outlined.PushPin
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Mic
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material.icons.outlined.Call
import androidx.compose.material.icons.outlined.Groups
import androidx.compose.material.icons.outlined.PhotoLibrary
import androidx.compose.material3.Button
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.runtime.collectAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.layout.ContentScale
import coil.compose.AsyncImage
import androidx.compose.ui.text.AnnotatedString
import android.widget.Toast
import android.media.MediaRecorder
import java.io.File
import java.util.UUID
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.collect
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private suspend fun startApkInstaller(context: Context, file: File) { installVolnaApk(context,file) }
private val QuickEmoji = listOf("👍", "❤️", "😂", "🔥", "🎉", "😮", "😢", "🙏", "👏", "😍", "🤔", "💯", "🥰", "👎", "✨", "💙", "😎", "🤝", "👋", "💪", "😭", "😡", "🤗", "🤣")

class MainActivity : ComponentActivity() {
    override fun onResume() { super.onResume(); NativeCalls.debug("activity_resumed") }
    override fun onPause() { NativeCalls.debug("activity_paused"); super.onPause() }
    override fun onDestroy() { NativeCalls.debug("activity_destroyed"); super.onDestroy() }
    private val incomingShare = mutableStateOf<NativeIncomingShare?>(null)
    private var incomingShareSource: Intent? = null
    private val authReturn = mutableStateOf<String?>(null)
    private val openInviteRequest = mutableStateOf<String?>(null)
    private val openChatRequest = mutableStateOf<Long?>(null)
    private val openMessageRequest = mutableStateOf<Long?>(null)
    private val openAccountRequest = mutableStateOf<Long?>(null)
    override fun onStart() { super.onStart(); isVisible = true; NativeForegroundPresence.visible(hasWindowFocus()) }
    override fun onStop() { isVisible = false; NativeForegroundPresence.visible(false); super.onStop() }
    override fun onWindowFocusChanged(hasFocus: Boolean) { super.onWindowFocusChanged(hasFocus); NativeForegroundPresence.visible(hasFocus && isVisible) }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState?.getBoolean("share_handled", false) != true) {
            val source = savedInstanceState?.getParcelable<Intent>("share_intent") ?: intent
            incomingShare.value = NativeIncomingShare.parse(source, savedInstanceState?.getString("share_id") ?: UUID.randomUUID().toString())
            if (incomingShare.value != null) incomingShareSource = source?.let(::Intent)
        }
        enableEdgeToEdge()
        configureCallPip()
        authReturn.value = intent?.dataString
        openInviteRequest.value = nativeCommunityInvite(intent?.dataString, BuildConfig.API_BASE_URL)
        if (intent?.getBooleanExtra("open_call", false) == true) NativeCalls.minimize(false)
        openChatRequest.value = intent?.getLongExtra("chat_id", 0L)?.takeIf { it > 0 } ?: nativeLinkedTopicChat(intent?.dataString, BuildConfig.API_BASE_URL)
        openMessageRequest.value = intent?.getLongExtra("message_id", 0L)?.takeIf { it > 0 }
        openAccountRequest.value = intent?.getLongExtra("account_id", 0L)?.takeIf { it > 0 }
        window.statusBarColor = android.graphics.Color.TRANSPARENT
        window.navigationBarColor = android.graphics.Color.TRANSPARENT
        setContent { NativeEmojiProvider {
            Box(Modifier.fillMaxSize()) {
                VolnaNativeApp(authReturn.value, openChatRequest.value, openMessageRequest.value, openAccountRequest.value, openInviteRequest.value,
                    incomingShare.value, { incomingShare.value = null; incomingShareSource = null; setIntent(Intent(this@MainActivity, MainActivity::class.java)) }) { openChatRequest.value = null; openMessageRequest.value = null; openAccountRequest.value = null; openInviteRequest.value = null }
                if (NativeCallLayout.inPip) { val state by NativeCalls.state.collectAsState(); val account = getSharedPreferences("volna-native", MODE_PRIVATE).getLong("user_id", 0); VolnaTheme(rememberNativeCallAppearance(account)) { NativeCallScreen(state, NativeCredentials.access(account), standalone = true, pip = true) } }
            }
        } }
    }

    override fun onSaveInstanceState(outState: Bundle) {
        incomingShare.value?.let { outState.putString("share_id", it.id); outState.putParcelable("share_intent", incomingShareSource) }
        outState.putBoolean("share_handled", incomingShare.value == null)
        super.onSaveInstanceState(outState)
    }

    override fun onUserLeaveHint() { super.onUserLeaveHint(); enterCallPip() }
    override fun onPictureInPictureModeChanged(inPip: Boolean, config: android.content.res.Configuration) { super.onPictureInPictureModeChanged(inPip, config); NativeCallLayout.inPip = inPip }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        NativeIncomingShare.parse(intent)?.let { incomingShare.value = it; incomingShareSource = Intent(intent) }
        authReturn.value = intent.dataString
        openInviteRequest.value = nativeCommunityInvite(intent.dataString, BuildConfig.API_BASE_URL)
        if (intent.getBooleanExtra("open_call", false)) NativeCalls.minimize(false)
        openChatRequest.value = intent.getLongExtra("chat_id", 0L).takeIf { it > 0 } ?: nativeLinkedTopicChat(intent.dataString, BuildConfig.API_BASE_URL)
        openMessageRequest.value = intent.getLongExtra("message_id", 0L).takeIf { it > 0 }
        openAccountRequest.value = intent.getLongExtra("account_id", 0L).takeIf { it > 0 }
    }

    companion object { @Volatile var isVisible: Boolean = false; @Volatile var visibleChatId: Long = 0; @Volatile var visibleAccountId: Long = 0 }
}

@Composable
private fun VolnaNativeApp(authReturnUrl: String?, openChatId: Long?, openMessageId: Long?, openAccountId: Long?, openInvite: String?, externalIncomingShare: NativeIncomingShare?, consumeExternalShare: () -> Unit, onIntentConsumed: () -> Unit) {
    val context = androidx.compose.ui.platform.LocalContext.current
    val api = remember { NativeApi(BuildConfig.API_BASE_URL) }
    val cache = remember { NativeCache(context) }
    DisposableEffect(cache) { onDispose { cache.close() } }
    val prefs = remember { context.getSharedPreferences("volna-native", 0) }
    val appearanceAccount = prefs.getLong("user_id", 0)
    val appearancePrefs = remember(appearanceAccount) { context.getSharedPreferences("volna-appearance-$appearanceAccount", 0) }
    var appearance by remember(appearanceAccount) { mutableStateOf(NativeAppearance.load(if (appearancePrefs.all.isEmpty()) context.getSharedPreferences("volna-appearance", 0) else appearancePrefs)) }
    val themeStore = remember(appearanceAccount) { NativeThemeStore(context, appearanceAccount) }
    var themeRevision by remember(appearanceAccount) { mutableStateOf(0) }
    var appearanceChat by remember { mutableStateOf<Long?>(null) }
    var appearanceOpen by remember { mutableStateOf(false) }
    LaunchedEffect(appearanceAccount) { appearanceOpen = false; appearanceChat = null }
    var communityEntry by remember { mutableStateOf<String?>(null) }
    var topicsGroup by remember { mutableStateOf<VolnaChat?>(null) }
    var manageCommunity by remember { mutableStateOf<VolnaChat?>(null) }
    var galleryChat by remember { mutableStateOf<VolnaChat?>(null) }
    var photoShare by remember { mutableStateOf<NativeIncomingShare?>(null) }
    val incomingShare = externalIncomingShare ?: photoShare
    val onShareConsumed: () -> Unit = { if (externalIncomingShare != null) consumeExternalShare() else photoShare = null }
    var photoReply by remember { mutableStateOf<VolnaMessage?>(null) }
    var photoGallery by remember { mutableStateOf(emptyList<VolnaMessage>()) }
    var attachmentPreview by remember { mutableStateOf<VolnaMessage?>(null) }
    val callState by NativeCalls.state.collectAsState()
    val incomingAccountCalls by NativeBackgroundCalls.calls.collectAsState()
    val callDiagnosticReport by NativeCallDiagnostics.report.collectAsState()
    var callDiagnosticsOpen by remember { mutableStateOf(false) }
    var pendingCall by remember { mutableStateOf<VolnaChat?>(null) }
    var pendingVideoChat by remember { mutableStateOf<VolnaChat?>(null) }
    val scope = rememberCoroutineScope()
    val homeState = rememberSaveableStateHolder()
    var token by remember { mutableStateOf(NativeCredentials.access(prefs.getLong("user_id",0))) }
    var addingAccount by rememberSaveable { mutableStateOf(false) }
    DisposableEffect(token,addingAccount) { NativeForegroundPresence.session(if(addingAccount) "" else token); onDispose { NativeForegroundPresence.session("") } }
    var me by remember { mutableStateOf(NativeAccounts.list(context).firstOrNull { it.user.id == prefs.getLong("user_id", 0) }?.user) }
    NativeContactSyncHost(me?.id ?: 0, token, api)
    val cloudAppearanceError = NativeCloudAppearance(me?.id ?: 0, token, api) { appearance = NativeAppearance.load(appearancePrefs); themeRevision++ }
    val contactNames = rememberNativeContactNames(me?.id ?: 0)
    val chats = remember { mutableStateListOf<VolnaChat>() }
    val messages = remember { mutableStateListOf<VolnaMessage>() }
    val messageSearchResults = remember { mutableStateListOf<VolnaMessage>() }
    val pinnedMessages = remember { mutableStateListOf<VolnaMessage>() }
    val transcribingMessages = remember { mutableStateListOf<Long>() }
    val interactivePending = remember(token) { mutableStateListOf<Long>() }
    var selectedChat by remember { mutableStateOf<VolnaChat?>(null) }
    LaunchedEffect(contactNames) {
        chats.indices.forEach { index -> val row = chats[index]; val alias = contactNames[row.peerId]; if (row.kind == "direct" && alias != null && alias != row.name) chats[index] = row.copy(name = alias) }
        selectedChat?.let { row -> contactNames[row.peerId]?.let { selectedChat = row.copy(name = it) } }
    }
    androidx.compose.runtime.SideEffect { MainActivity.visibleChatId = selectedChat?.id ?: 0; MainActivity.visibleAccountId = me?.id ?: 0 }
    var moreHistory by remember { mutableStateOf(false) }
    var historyStartId by remember(token, selectedChat?.id) { mutableStateOf<Long?>(null) }
    var retryGeneration by remember { mutableStateOf(0) }
    var focusMessageId by remember { mutableStateOf<Long?>(null) }
    var profileSearchRequested by remember { mutableStateOf(false) }
    var earlierWindow by remember(selectedChat?.id) { mutableStateOf(false) }
    var loadingHistory by remember { mutableStateOf(false) }
    var query by remember { mutableStateOf("") }
    var messageQuery by remember { mutableStateOf("") }
    var searchCursor by remember(token, selectedChat?.id, messageQuery) { mutableStateOf<Long?>(null) }
    var searchMore by remember(token, selectedChat?.id, messageQuery) { mutableStateOf(false) }
    var searchBusy by remember(token, selectedChat?.id, messageQuery) { mutableStateOf(false) }
    var forwardTargetMessage by remember { mutableStateOf<VolnaMessage?>(null) }
    var forwardBatch by remember { mutableStateOf(emptyList<VolnaMessage>()) }
    var forwardNonce by remember { mutableStateOf(UUID.randomUUID().toString()) }
    var extraAttachment by remember { mutableStateOf("") }
    var visibleReadId by remember(selectedChat?.id) { mutableStateOf(0L) }
    var people by remember { mutableStateOf(emptyList<VolnaUser>()) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var qrOpen by remember { mutableStateOf(false) }
    var initialQr by remember { mutableStateOf("") }
    var profileRevision by remember { mutableStateOf(0) }
    var profileTargetId by remember { mutableStateOf<Long?>(null) }
    var updateAvailable by remember { mutableStateOf<VolnaUpdate?>(null) }
    var dismissedUpdate by remember { mutableStateOf<Long?>(prefs.getLong("update_notice_dismissed",0).takeIf{it>0}) }
    var updateBusy by remember { mutableStateOf(false) }
    var updateStatus by remember { mutableStateOf("") }
    var pendingUpdateFile by remember { mutableStateOf<File?>(null) }
    DisposableEffect(Unit){
        val installPrefs=context.getSharedPreferences("volna-update-install",0)
        val listener=android.content.SharedPreferences.OnSharedPreferenceChangeListener{store,key->if(key=="error"){updateStatus=store.getString("error","").orEmpty();dismissedUpdate=null}}
        installPrefs.registerOnSharedPreferenceChangeListener(listener)
        onDispose{installPrefs.unregisterOnSharedPreferenceChangeListener(listener)}
    }

    var autoUpdateDownload by remember { if(!prefs.getBoolean("auto_download_v38",false))prefs.edit().putBoolean("updates_auto_download",true).putBoolean("auto_download_v38",true).apply(); mutableStateOf(prefs.getBoolean("updates_auto_download", true)) }
    var autoInstallIdle by remember { mutableStateOf(prefs.getBoolean("updates_install_idle",false)) }
    val updateOnLaunch = remember { prefs.getLong("update_on_restart", 0) }
    val voicePlayback = remember { NativeVoicePlayback(context) { error = it } }
    val outboxAccount = me?.id ?: 0L
    val outbox = remember(token, outboxAccount) { NativeOutbox(context, outboxAccount) }
    var outboxRevision by remember(outbox) { mutableStateOf(0) }
    var pendingMessages by remember(outbox) { mutableStateOf(emptyList<NativePendingMessage>()) }
    var pendingFiles by remember(outbox) { mutableStateOf(emptyList<NativeAttachmentBatch>()) }
    var sendingClient by remember(outbox) { mutableStateOf<String?>(null) }
    DisposableEffect(outbox) {
        val stopObserving = outbox.observe { outboxRevision++ }
        onDispose { stopObserving() }
    }
    LaunchedEffect(outbox, outboxRevision) {
        if (token.isBlank() || outboxAccount <= 0) return@LaunchedEffect
        val restored = withContext(Dispatchers.IO) {
            outbox.list() to NativeAttachmentOutbox.list(context, outboxAccount)
        }
        pendingMessages = restored.first
        pendingFiles = restored.second
    }
    var attachmentSending by remember { mutableStateOf(false) }
    var mediaTransfer by remember(outbox) { mutableStateOf<NativeAttachmentTransfer?>(null) }
    // A server event or a history refresh may arrive after the original request lost its response.
    LaunchedEffect(outbox, pendingMessages, pendingFiles, messages.toList(), attachmentSending) {
        val history = messages.toList()
        val confirmed = pendingMessages.filter { item -> history.any(item::confirmedBy) }
        // Do not remove the files while the active transfer is still copying the confirmed media.
        val completed = if (attachmentSending) emptyList() else pendingFiles.filter { batch ->
            batch.files.indices.all { i -> history.any { message ->
                message.chatId == batch.chatId && message.senderId == batch.account &&
                    message.clientId == "${batch.clientId}-$i" && message.id > 0
            } }
        }
        if (confirmed.isEmpty() && completed.isEmpty()) return@LaunchedEffect
        try {
            withContext(Dispatchers.IO) {
                confirmed.forEach { outbox.remove(it) }
                completed.forEach { NativeAttachmentOutbox.remove(context, it) }
            }
            outboxRevision++
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
        catch (problem: Exception) { error = problem.message.orEmpty() }
    }
    var attachmentBatch by remember(outbox) { mutableStateOf<NativeAttachmentBatch?>(null) }
    var attachmentJob by remember { mutableStateOf<kotlinx.coroutines.Job?>(null) }
    var uploadProgress by remember { mutableStateOf(NativeUploadProgress()) }
    DisposableEffect(attachmentBatch?.clientId) {
        val directory = attachmentBatch?.ownedDirectory
        onDispose { directory?.deleteRecursively() }
    }
    DisposableEffect(attachmentSending, sendingClient, incomingShare?.id, attachmentBatch?.clientId,(voicePlayback.currentMessage != null)){NativeIdleUpdater.transferBusy=attachmentSending || sendingClient != null || incomingShare != null || attachmentBatch != null || (voicePlayback.currentMessage != null);onDispose{NativeIdleUpdater.transferBusy=false}}
    var attachmentStatus by remember { mutableStateOf("") }
    var attachmentError by remember { mutableStateOf("") }
    var pickedChat by remember(outbox) { mutableStateOf<Long?>(null) }
    var pickedCaption by remember { mutableStateOf("") }
    var pickedReply by remember { mutableStateOf<Long?>(null) }
    var pickedQuote by remember { mutableStateOf<NativeReplyQuote?>(null) }
    var pickedOnSent by remember { mutableStateOf<(() -> Unit)?>(null) }
    var pickedKind by remember { mutableStateOf("file") }
    var cameraUri by remember { mutableStateOf<Uri?>(null) }
    val callPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) pendingCall?.let { voicePlayback.stop(); NativeCalls.start(it) } else error = "Разрешите микрофон для звонка"
        pendingCall = null
    }
    val videoPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        val chat = pendingVideoChat; pendingVideoChat = null
        if (chat != null && granted[Manifest.permission.RECORD_AUDIO] == true) { voicePlayback.stop(); NativeCalls.start(chat, video = granted[Manifest.permission.CAMERA] == true) }
        else error = "Разрешите микрофон и камеру для видеозвонка"
    }
    val startVideo: (VolnaChat) -> Unit = { chat ->
        if (callState.call != null) NativeCalls.minimize(false)
        else { pendingVideoChat = chat; videoPermission.launch(arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.CAMERA)) }
    }
    val installPermission = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) {
        val file = pendingUpdateFile
        if (file != null && Build.VERSION.SDK_INT >= 26 && context.packageManager.canRequestPackageInstalls()) {
            scope.launch { try { startApkInstaller(context, file); updateStatus = "Подтвердите установку в окне Android" }
            catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { updateStatus = problem.message ?: "Не удалось открыть установщик Android" } }
        } else updateStatus = "Разрешите установку приложений для VLN и нажмите «Обновить» ещё раз"
    }
    val installUpdate: (VolnaUpdate?) -> Unit = { release ->
        if (callState.call != null || incomingAccountCalls.isNotEmpty() || attachmentSending) updateStatus = "Завершите звонок или отправку вложения перед обновлением"
        else if (release != null && !updateBusy) scope.launch {
            updateBusy = true; updateStatus = "Скачиваем VLN ${release.versionName}…"
            try {
                val file = pendingUpdateFile?.takeIf { it.name == "volna-${release.versionCode}.apk" && it.isFile } ?: File(context.filesDir, "updates/volna-${release.versionCode}.apk")
                withContext(Dispatchers.IO) { api.downloadUpdate(release, file) }
                pendingUpdateFile = file
                if (Build.VERSION.SDK_INT >= 26 && !context.packageManager.canRequestPackageInstalls()) {
                    updateStatus = "Разрешите установку приложений для VLN"
                    installPermission.launch(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
                } else {
                    startApkInstaller(context, file); updateStatus = "Подтвердите установку в окне Android"
                }
            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { updateStatus = problem.message ?: "Не удалось установить обновление"; dismissedUpdate=null }
            finally { updateBusy = false }
        }
    }
    LaunchedEffect(updateAvailable, autoUpdateDownload) {
        val release = updateAvailable ?: return@LaunchedEffect
        if (updateBusy || !autoUpdateDownload) return@LaunchedEffect
        updateBusy = true; updateStatus = "Скачиваем VLN ${release.versionName}…"
        try {
            val file = File(context.filesDir, "updates/volna-${release.versionCode}.apk")
            withContext(Dispatchers.IO) { api.downloadUpdate(release, file) }
            pendingUpdateFile = file; updateStatus = "Обновление скачано и проверено"

        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
        catch (problem: Exception) { updateStatus = problem.message ?: "Не удалось скачать обновление" }
        finally { updateBusy = false }
    }

    LaunchedEffect(pendingUpdateFile, updateBusy, callState.call?.id, attachmentSending, sendingClient, incomingShare?.id, attachmentBatch?.clientId) {
        val release = updateAvailable
        if (release != null && updateOnLaunch == release.versionCode && prefs.getLong("update_on_restart", 0) == release.versionCode && pendingUpdateFile?.isFile == true && !updateBusy && callState.call == null && !attachmentSending && sendingClient == null && incomingShare == null && attachmentBatch == null) {
            prefs.edit().remove("update_on_restart").apply()
            dismissedUpdate = release.versionCode
            installUpdate(release)
        }
    }

    DisposableEffect(Unit) { onDispose { voicePlayback.close() } }
    LaunchedEffect(me?.id) { voicePlayback.stop() }
    LaunchedEffect(selectedChat?.id) { if(!voicePlayback.isMusic)voicePlayback.stop() }
    LaunchedEffect(callState.call?.id) {
        if (callState.call != null) voicePlayback.stop()
    }
    fun sendPending(item: NativePendingMessage, onQueued: (() -> Unit)? = null, onSent: (Boolean) -> Unit = {}) {
        val session = token
        if (session.isBlank() || item.account <= 0 || item.account != me?.id || item.chat != selectedChat?.id ||
            sendingClient != null || attachmentSending) {
            onSent(false)
            return
        }
        sendingClient = item.clientId
        busy = true
        error = ""
        scope.launch {
            try {
                withContext(Dispatchers.IO) {
                    check(NativeCredentials.accountId(session) == item.account) { "Аккаунт изменился" }
                    outbox.enqueue(item, fromComposer = onQueued != null)
                }
                onQueued?.invoke()
                val created = withContext(Dispatchers.IO) {
                    val message = item.send(api, session)
                    outbox.remove(item)
                    message
                }
                if (token == session && selectedChat?.id == item.chat) {
                    if (earlierWindow) { earlierWindow = false; messages.clear() }
                    if (messages.none { it.id == created.id }) { messages.add(created); messages.sortBy { it.id } }
                    focusMessageId = null
                }
                onSent(true)
            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
            catch (problem: Exception) {
                if (token == session) error = problem.message ?: "Не удалось отправить сообщение"
                onSent(false)
            } finally {
                sendingClient = null
                outboxRevision++
                busy = false
            }
        }
    }

    fun prepareAttachments(uris: List<Uri>) {
        val chatId = pickedChat ?: return
        if (outboxAccount <= 0 || attachmentBatch != null) {
            error = "Сначала завершите предыдущую отправку"
            return
        }
        if (uris.isNotEmpty() && token.isNotBlank() && selectedChat?.id == chatId) scope.launch {
            busy = true; error = ""
            try {
                val kind = pickedKind
                val files = withContext(Dispatchers.IO) {
                    selectedAttachments(context.contentResolver, uris, photos = kind == "gallery" || kind == "camera")
                }.map { file -> nativeChatSelection(file, kind) }
                if (me?.id != outboxAccount || selectedChat?.id != chatId) throw IllegalStateException("Чат изменился. Выберите вложения ещё раз.")
                attachmentBatch = NativeAttachmentBatch(chatId, files, pickedCaption, pickedReply, pickedOnSent ?: {}, account = outboxAccount).also { it.quote = pickedQuote }
                attachmentError = ""; attachmentStatus = ""
            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось выбрать вложения" }
            finally { busy = false }
        }
    }
    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.GetMultipleContents(), ::prepareAttachments)
    val mediaPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(10), ::prepareAttachments)
    val cameraPicker = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { saved ->
        cameraUri?.let { uri -> if (saved) prepareAttachments(listOf(uri)) else runCatching { context.contentResolver.delete(uri, null, null) } }; cameraUri = null
    }
    val cameraPermission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) cameraUri?.let { cameraPicker.launch(it) } else error = "Разрешите доступ к камере"
    }
    fun discardBatch(batch: NativeAttachmentBatch) {
        if (batch.account != me?.id || batch.account <= 0 || attachmentSending) return
        val session = token
        pendingFiles = pendingFiles.filterNot { it.clientId == batch.clientId }
        if (attachmentBatch === batch) { attachmentBatch = null; attachmentError = "" }
        scope.launch {
            withContext(Dispatchers.IO) { NativeAttachmentOutbox.remove(context, batch) }
            outboxRevision++
            withContext(Dispatchers.IO) { batch.uploads.values.forEach { id -> runCatching { api.discardAttachment(session, id) } } }
        }
    }
    fun sendBatch(batch: NativeAttachmentBatch, caption: String) {
        if (attachmentSending || sendingClient != null || token.isBlank() || batch.account <= 0 ||
            batch.account != me?.id || batch.chatId != selectedChat?.id) return
        attachmentBatch = batch
        val session = token
        batch.caption = batch.caption ?: caption
        val text = batch.caption.orEmpty()
        attachmentSending = true; busy = true; attachmentError = ""; uploadProgress = NativeUploadProgress()
        attachmentJob = scope.launch {
            var persisted = false
            try {
                attachmentStatus = "Сохраняем на устройстве…"
                val localFiles = withContext(Dispatchers.IO) {
                    check(NativeCredentials.accountId(session) == batch.account) { "Аккаунт изменился" }
                    NativeAttachmentOutbox.prepare(context, batch)
                }
                persisted = true
                batch.onSent()
                val transfer = NativeAttachmentTransfer(context, batch, localFiles, session, api) {
                    if (attachmentBatch === batch) uploadProgress = it
                }
                mediaTransfer = transfer
                fun committing() {
                    attachmentStatus = "Отправляем…"
                    uploadProgress = uploadProgress.copy(committing = true)
                }
                transfer.upload(localFiles.indices.filterNot { it in batch.uploads })
                val album = nativeCanSendAlbum(localFiles)
                val created = if (album) {
                    nativeRetryExpiredUpload(refresh = { transfer.upload(localFiles.indices.toList()) }) {
                        committing()
                        val ids = localFiles.indices.map { batch.uploads.getValue(it) }
                        withContext(Dispatchers.IO) { api.sendAlbum(session, batch.chatId, ids, text, batch.replyId, batch.clientId, mediaSpoiler = batch.mediaSpoiler, silent = batch.silent, quote = batch.quote) }
                    }
                } else localFiles.indices.map { index ->
                    nativeRetryExpiredUpload(refresh = { transfer.upload(listOf(index)) }) {
                        committing()
                        withContext(Dispatchers.IO) {
                            api.send(session, batch.chatId, if (index == 0) text else "", batch.replyId,
                                batch.uploads.getValue(index), "${batch.clientId}-$index", mediaSpoiler = batch.mediaSpoiler, silent = batch.silent, quote = batch.quote)
                        }
                    }
                }
                check(created.size == localFiles.size && created.all { it.id > 0 && it.senderId == batch.account && it.chatId == batch.chatId }) {
                    "Сервер не подтвердил отправку вложений"
                }
                transfer.seedPhotos(created)
                batch.voiceFile?.let { local -> created.forEach { message -> if (message.attachmentId != null) withContext(Dispatchers.IO) { runCatching { NativeVoiceRepository.seed(context, session, message, local) } } } }
                if (token == session && selectedChat?.id == batch.chatId) {
                    if (earlierWindow) { earlierWindow = false; messages.clear() }
                    focusMessageId = null
                    created.forEach { message -> if (messages.none { it.id == message.id }) messages.add(message) }
                    messages.sortBy { it.id }
                }
                withContext(Dispatchers.IO) { NativeAttachmentOutbox.remove(context, batch) }
                pendingFiles = pendingFiles.filterNot { it.clientId == batch.clientId }
                if (token == session) attachmentBatch = null
            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
            catch (problem: Exception) {
                if (token == session) {
                    attachmentError = problem.message ?: "Не удалось отправить вложения. Повторите отправку."
                    if (persisted) {
                        error = attachmentError
                        attachmentBatch = null
                    }
                }
            } finally { mediaTransfer = null; attachmentSending = false; busy = false; outboxRevision++ }
        }
    }
    val sendVoice: (File, Long?, () -> Unit) -> Unit = { file, replyId, onSent ->
        val chat = selectedChat
        val account = me
        if (chat == null || account == null || token.isBlank() || attachmentBatch != null) { file.delete(); error = "Не удалось подготовить запись. Повторите запись в открытом чате." }
        else {
            val batch = NativeVoiceOutbox.batch(context, account.id, chat.id, file, replyId, onSent)
            attachmentBatch = batch; attachmentError = ""; attachmentStatus = "Отправляем голосовое…"
            sendBatch(batch, "")
        }
    }
    LaunchedEffect(openChatId, openAccountId, chats.toList()) {
        if (openChatId == null) return@LaunchedEffect
        if (openAccountId != null && openAccountId != me?.id) {
            val account = NativeAccounts.list(context).firstOrNull { it.user.id == openAccountId }
            if (account != null && account.token != token && callState.call == null && !attachmentSending && sendingClient == null && incomingShare == null && attachmentBatch == null) {
                MessagingService.stop(context); messages.clear(); chats.clear(); selectedChat = null
                attachmentBatch = null; attachmentError = ""
                prefs.edit().remove("token").putLong("user_id", account.user.id).apply(); me = account.user; token = account.token
            }
            return@LaunchedEffect
        }
        val target = chats.firstOrNull { it.id == openChatId }
        if (target != null) { selectedChat = target; messages.clear(); focusMessageId = openMessageId; onIntentConsumed() }
    }
    var mediaRevision by remember { mutableStateOf(0) }
    var connectionRevision by remember { mutableStateOf(0) }
    fun applyMessageUpdate(updated: VolnaMessage) {
        if (messages.any { it.id == updated.id && it.revision > updated.revision }) return
        listOf(messages, messageSearchResults, pinnedMessages).forEach { list ->
            val index = list.indexOfFirst { it.id == updated.id }
            if (index >= 0) {
                if (list[index].revision > updated.revision) return@forEach
                if (list === pinnedMessages && (updated.deleted || !updated.pinned)) list.removeAt(index)
                else list[index] = updated
            }
        }
        if (updated.pinned && !updated.deleted && pinnedMessages.none { it.id == updated.id }) {
            pinnedMessages.add(updated)
            pinnedMessages.sortByDescending { it.id }
        }
        if (attachmentPreview?.id == updated.id) attachmentPreview = updated.takeUnless { it.deleted }
        if (photoGallery.any { it.id == updated.id }) {
            photoGallery = photoGallery.mapNotNull { if (it.id == updated.id) updated.takeUnless { row -> row.deleted } else it }
        }
    }

    LaunchedEffect(token, selectedChat?.id, mediaRevision, connectionRevision, retryGeneration) {
        val chatId = selectedChat?.id ?: return@LaunchedEffect
        val session = token
        val snapshot = messages.toList()
        if (session.isBlank() || snapshot.isEmpty()) return@LaunchedEffect
        val delta = try {
            withContext(Dispatchers.IO) { api.changedMessages(session, chatId, snapshot) }
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
          catch (_: Exception) { return@LaunchedEffect }
        if (token != session || selectedChat?.id != chatId) return@LaunchedEffect
        if (delta.second.isNotEmpty()) {
            listOf(messages, messageSearchResults, pinnedMessages).forEach { list -> list.removeAll { it.id in delta.second } }
            photoGallery = photoGallery.filterNot { it.id in delta.second }
            if (attachmentPreview?.id in delta.second) attachmentPreview = null
        }
        delta.first.forEach { row ->
            if (messages.any { it.id == row.id && it.revision <= row.revision }) applyMessageUpdate(row)
        }
    }

    LaunchedEffect(token, selectedChat?.id, mediaRevision, connectionRevision) {
        val chatId = selectedChat?.id ?: return@LaunchedEffect
        if (token.isBlank()) return@LaunchedEffect
        val requested = messages.filter {
            it.id > 0 && !it.deleted && it.chatId == chatId && it.attachmentId != null &&
                (it.attachmentMime?.startsWith("image/") == true || it.attachmentMime?.startsWith("video/") == true)
        }.takeLast(1000).associateBy { it.id }
        if (requested.isEmpty()) return@LaunchedEffect
        val session = token
        val state = try {
            withContext(Dispatchers.IO) { api.mediaState(session, chatId, requested.keys) }
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
          catch (_: Exception) { return@LaunchedEffect }
        if (token != session || selectedChat?.id != chatId) return@LaunchedEffect
        messages.toList().forEach { row ->
            val fresh = nativeReconcileMedia(row, requested, state)
            if (fresh !== row) applyMessageUpdate(fresh)
        }
    }

    LaunchedEffect(token, selectedChat?.id) {
        MessagingService.events.collect { event ->
            if (event.account != me?.id || event.message.chatId != selectedChat?.id) return@collect
            // The event may beat the POST response. Seed from confirmed outbox bytes
            // before rendering the new row, so the thumbnail need not hit the network.
            if (event.type == "message" && event.message.senderId == event.account) {
                mediaTransfer?.seedPhotos(listOf(event.message))
            }
            val position = messages.indexOfFirst { it.id == event.message.id }
            applyMessageUpdate(event.message)
            if (position < 0 && event.type == "message" && !earlierWindow) { messages.add(event.message); messages.sortBy { it.id }; while (messages.size > 1000) messages.removeAt(0) }
        }
    }

    LaunchedEffect(token) {
        MessagingService.signals.collect { event ->
            if(event.account!=me?.id)return@collect
            if (event.type == "connected") connectionRevision++
            if(event.type in listOf("read", "delivered", "topics", "community", "chats", "connected")) {
                try {
                    val rows = withContext(Dispatchers.IO) { api.chats(token) }
                    chats.clear(); chats.addAll(rows)
                    selectedChat?.let { selected ->
                        val found=rows.firstOrNull { it.id == selected.id }
                        val parent=if(found==null&&selected.parentId!=0L)rows.firstOrNull{it.id==selected.parentId} else null
                        selectedChat=found?:parent;if(parent!=null){topicsGroup=parent;messages.clear()}
                    }
                    withContext(Dispatchers.IO) { cache.saveChats(event.account, rows) }
                } catch(cancelled:kotlinx.coroutines.CancellationException) { throw cancelled } catch(_:Exception) {}
            }
            if (event.type == "history-cleared" && selectedChat?.id == event.chatId) {
                messages.clear()
                messageSearchResults.clear()
                pinnedMessages.clear()
                messageQuery = ""
                focusMessageId = null
                if (event.deleted) selectedChat = null
            }
            if(event.type=="removed"&&topicsGroup?.id==event.chatId)topicsGroup=null
            if(event.type=="removed"&&(selectedChat?.id==event.chatId||selectedChat?.parentId==event.chatId)){val parent=selectedChat?.parentId?.takeIf{it!=0L&&it!=event.chatId}?.let{id->chats.firstOrNull{it.id==id}};selectedChat=parent;messages.clear();topicsGroup=parent}
            if(event.type=="profile") {
                profileRevision++
                if(event.userId==me?.id)try{val user=withContext(Dispatchers.IO){api.me(token)};me=user;NativeAccounts.remember(context,user,token);withContext(Dispatchers.IO){cache.saveMe(user)}}catch(cancelled:kotlinx.coroutines.CancellationException){throw cancelled}catch(_:Exception){}
            }
        }
    }

    LaunchedEffect(Unit) {
        while (true) {
            try { updateAvailable = withContext(Dispatchers.IO) { api.checkUpdate(BuildConfig.VOLNA_VERSION_CODE) } }
            catch (_: Exception) { /* Offline, or the update manifest is not published yet. */ }
            delay(15 * 60 * 1000L)
        }
    }

    LaunchedEffect(token) { NativeCalls.configure(context, token, "main_activity") }
    LaunchedEffect(openInvite, token, addingAccount, me?.id, me?.profileSetupRequired) {
        if (openInvite != null && token.isNotBlank() && !addingAccount && me != null && me?.profileSetupRequired != true) {
            communityEntry = "join:$openInvite"; onIntentConsumed()
        }
    }
    LaunchedEffect(authReturnUrl, token) {
        if (!authReturnUrl.isNullOrBlank() && authReturnUrl.startsWith("volna://profile/") && token.isNotBlank()) {
            try { val nick=android.net.Uri.parse(authReturnUrl).path.orEmpty().trim('/');if(nick.matches(Regex("[a-zA-Z0-9_]{4,32}"))){val user=withContext(Dispatchers.IO){api.publicProfile(nick)};profileTargetId=user.id} } catch(cancelled:kotlinx.coroutines.CancellationException){throw cancelled}catch(problem:Exception){error=problem.message.orEmpty()};onIntentConsumed()
        }
        if (!authReturnUrl.isNullOrBlank() && authReturnUrl.startsWith("volna://login/") && token.isNotBlank()) { initialQr = authReturnUrl; qrOpen = true; onIntentConsumed() }
    }

    LaunchedEffect(token) {
        if (token.isBlank()) {
            MessagingService.stop(context)
            profileTargetId = null; appearanceOpen = false; communityEntry = null
            manageCommunity = null; topicsGroup = null; galleryChat = null; attachmentPreview = null; photoReply = null; photoGallery = emptyList(); photoShare = null
            voicePlayback.stop()
            me = null
            qrOpen = false
            chats.clear()
            messages.clear()
            selectedChat = null
            return@LaunchedEffect
        }
        val cachedUser = withContext(Dispatchers.IO) { cache.me(prefs.getLong("user_id", 0)) }
        if (cachedUser != null) {
            me = cachedUser
            chats.clear(); chats.addAll(withContext(Dispatchers.IO) { cache.chats(cachedUser.id).map { row -> row.copy(name = if (row.kind == "direct") contactNames[row.peerId] ?: row.name else row.name) } })
            MessagingService.start(context, token, cachedUser.id)
        }
        try {
            me = withContext(Dispatchers.IO) { api.me(token) }
            me?.let { prefs.edit().putLong("user_id", it.id).apply(); NativeAccounts.remember(context, it, token); withContext(Dispatchers.IO) { cache.saveMe(it) }; MessagingService.start(context, token, it.id) }
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) {
            error = problem.message ?: "Не удалось подключиться к VLN"
            if (problem is NativeApiException && problem.status == 401) {
                me?.id?.let { NativeAccounts.remove(context, it) }
                prefs.edit().remove("token").apply()
                token = ""
            }
        }
    }

    LaunchedEffect(token, me?.id) {
        if (token.isNotBlank() && me != null) MessagingService.start(context, token, me!!.id)
    }

    LaunchedEffect(token, selectedChat?.id, me?.id, retryGeneration) {
        if (token.isBlank()) return@LaunchedEffect
        moreHistory = false; loadingHistory = false
        var lastDeliveredId = 0L
        val account = me?.id ?: prefs.getLong("user_id", 0)
        selectedChat?.id?.let { id ->
            if (messages.isEmpty()) {
                val restored = withContext(Dispatchers.IO) { cache.messages(account, id) }
                if (selectedChat?.id == id && messages.isEmpty()) {
                    messages.addAll(restored)
                    if (restored.isNotEmpty()) mediaRevision++
                }
            }
        }
        while (true) {
            if (!MainActivity.isVisible) { delay(1500); continue }
            try {
                val rows = withContext(Dispatchers.IO) { api.chats(token) }
                if (chats.toList() != rows) { chats.clear(); chats.addAll(rows) }
                withContext(Dispatchers.IO) { cache.saveChats(account, rows); NativeNotificationPolicy.muted(context, account, rows) }
                selectedChat?.let { selected ->
                    val found=rows.firstOrNull{it.id==selected.id};val parent=if(found==null&&selected.parentId!=0L)rows.firstOrNull{it.id==selected.parentId} else null
                    selectedChat=found?:parent;if(parent!=null){topicsGroup=parent;messages.clear()}
                }
                val current = selectedChat
                if (current != null) {
                    val requested = messages.toList()
                    val wasEarlier = earlierWindow
                    val before = if (wasEarlier) requested.lastOrNull()?.id?.plus(1) else null
                    val fresh = withContext(Dispatchers.IO) { api.messages(token, current.id, before) }
                    val merged = nativeMergeHistory(requested, messages.toList(), fresh)
                    if (merged != null && selectedChat?.id == current.id && wasEarlier == earlierWindow) {
                        if (fresh.size < 50) historyStartId = merged.firstOrNull()?.id
                        moreHistory = fresh.size == 50 && merged.firstOrNull()?.id != historyStartId
                        if (requested != merged) { messages.clear(); messages.addAll(merged) }
                        if (!wasEarlier) withContext(Dispatchers.IO) { cache.saveMessages(account, current.id, merged) }
                        val latest = fresh.lastOrNull { it.senderId != account }
                        if (!wasEarlier && latest != null && account > 0 && latest.id > lastDeliveredId) {
                            withContext(Dispatchers.IO) { api.markDelivered(token, current.id, latest.id) }
                            lastDeliveredId = latest.id
                        }
                    }
                }
                error = ""
            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) {
                error = problem.message ?: "Проверьте соединение с сервером"
                if (problem is NativeApiException && problem.status == 401) { me?.id?.let { NativeAccounts.remove(context, it) }; prefs.edit().remove("token").apply(); token = ""; return@LaunchedEffect }
            }
            delay(if (appearance.powerSaving) 7500 else 3500)
        }
    }

    LaunchedEffect(token, selectedChat?.id, connectionRevision) { searchCursor = null }
    LaunchedEffect(token, selectedChat?.id, messageQuery, searchCursor, connectionRevision) {
        val chat = selectedChat
        val term = messageQuery.trim()
        val before = searchCursor
        if (before == null) messageSearchResults.clear()
        if (token.isBlank() || chat == null || term.isBlank()) return@LaunchedEffect
        val session = token
        searchBusy = true
        try {
            if (before == null) delay(240)
            val found = withContext(Dispatchers.IO) { api.searchMessages(session, chat.id, term, before, chat.saved) }
            if (token != session || chat.id != selectedChat?.id || messageQuery.trim() != term) return@LaunchedEffect
            val known = messageSearchResults.mapTo(mutableSetOf()) { it.id }
            val fresh = found.filter { known.add(it.id) }
            messageSearchResults.addAll(fresh)
            searchMore = found.size == 50 && fresh.isNotEmpty()
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
          catch (problem: Exception) { error = problem.message ?: "Поиск сообщений недоступен" }
        finally { searchBusy = false }
    }

    LaunchedEffect(token, selectedChat?.id, connectionRevision) {
        val chatId = selectedChat?.id
        if (token.isBlank() || chatId == null) { pinnedMessages.clear(); return@LaunchedEffect }
        try {
            val pinned = withContext(Dispatchers.IO) { api.pinnedMessages(token, chatId) }
            pinnedMessages.clear(); pinnedMessages.addAll(pinned)
        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось загрузить закреплённые" }
    }

    LaunchedEffect(query, token) {
        if (token.isBlank() || query.trim().length < 2) { people = emptyList(); return@LaunchedEffect }
        delay(250)
        try { people = withContext(Dispatchers.IO) { api.searchPeople(token, query.trim()) } }
        catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Поиск недоступен" }
    }

    val withToolbar = token.isNotBlank() && me?.profileSetupRequired != true
    VolnaTheme(appearance, withToolbar = withToolbar) {
      NativeSpoilerScope(token, selectedChat?.id) {
        val mediaSpoilers = rememberNativeSpoilers(token)
        var editAlbum by remember(token, selectedChat?.id) { mutableStateOf<VolnaMessage?>(null) }
        editAlbum?.let { anchor ->
            NativeAlbumEditor(token, api, anchor, { rows ->
                if (selectedChat?.id == anchor.chatId) rows.forEach { row -> applyMessageUpdate(row) }
            }, { editAlbum = null })
        }
        NativeBackgroundCallHost(api)
        val readyUpdate=updateAvailable?.takeIf{it.versionCode!=dismissedUpdate&&pendingUpdateFile?.name=="volna-${it.versionCode}.apk"&&!updateBusy}
        if(readyUpdate!=null&&callState.call==null&&incomingAccountCalls.isEmpty()&&!attachmentSending&&incomingShare==null&&attachmentBatch==null) androidx.compose.ui.window.Popup(alignment=Alignment.BottomCenter){
            Surface(color=Panel,shape=RoundedCornerShape(16.dp),modifier=Modifier.padding(12.dp).fillMaxWidth()){
                Column(Modifier.padding(12.dp)){NativeText("VLN ${readyUpdate.versionName} скачана и готова к установке",fontSize=13.sp)
                    if(updateStatus.isNotBlank())NativeText(updateStatus,color=Muted,fontSize=12.sp)
                    Row{TextButton(onClick={dismissedUpdate=readyUpdate.versionCode;installUpdate(readyUpdate)}){NativeText("Обновить сейчас")};TextButton(onClick={prefs.edit().putLong("update_notice_dismissed",readyUpdate.versionCode).apply();dismissedUpdate=readyUpdate.versionCode}){NativeText("Не сейчас")}}
                }
            }
        }

            Surface(Modifier.fillMaxSize().nativeWindowBackground(withToolbar).windowInsetsPadding(WindowInsets.systemBars.union(WindowInsets.displayCutout)), color = Ink) {
            Column(Modifier.fillMaxSize()) {
            if (voicePlayback.isMusic) NativeMusicBar(voicePlayback)
            else NativeVoiceBar(voicePlayback, token, selectedChat?.id, messages.toList()) { id -> focusMessageId = id }
            if (attachmentSending && attachmentBatch?.voiceFile != null) LinearProgressIndicator(Modifier.fillMaxWidth(), color = Accent)
            if (callState.call != null && callState.minimized) NativeCallScreen(callState, token)
            if ((callState.error.isNotBlank() || callDiagnosticReport.isNotBlank()) && callState.call == null) Column {
                ErrorBanner(callState.error.ifBlank { "Прошлый звонок был прерван. Сохранена диагностика запуска." }, Modifier.fillMaxWidth())
                Row {
                    if (callDiagnosticReport.isNotBlank()) TextButton(onClick = { callDiagnosticsOpen = true }) { NativeText("Диагностика звонка") }
                    TextButton(onClick = NativeCalls::clearError) { NativeText("Закрыть") }
                }
            }
            Box(Modifier.weight(1f)) {
            when {
                addingAccount || token.isBlank() -> {
                    val returnAccount = NativeAccounts.list(context).firstOrNull { it.user.id == me?.id } ?: NativeAccounts.list(context).firstOrNull()
                    NativeSmsLogin(api, updateAvailable, updateBusy, updateStatus,
                        { installUpdate(updateAvailable) }, onCancel = returnAccount?.let { account -> {
                            addingAccount = false
                            if (token.isBlank()) {
                                prefs.edit().putLong("user_id", account.user.id).apply()
                                me = account.user; token = account.token; error = ""
                            }
                        } }) { session ->
                        NativeAccounts.remember(context, session.user, session.token)
                        addingAccount = false
                        if (callState.call != null && token.isNotBlank()) error = "Аккаунт добавлен. Завершите звонок перед переключением"
                        else {
                            MessagingService.stop(context); selectedChat = null; messages.clear(); chats.clear()
                            profileTargetId = null; manageCommunity = null; topicsGroup = null; galleryChat = null
                            attachmentPreview = null; photoReply = null; photoGallery = emptyList(); photoShare = null
                            forwardTargetMessage = null; attachmentBatch = null; query = ""; qrOpen = false; error = ""
                            prefs.edit().remove("token").putLong("user_id", session.user.id).apply()
                            me = session.user; token = session.token
                        }
                    }
                }
                me?.profileSetupRequired == true -> NativeInitialProfile(me!!, token, api) { updated -> me = updated; NativeAccounts.remember(context, updated, token); scope.launch(Dispatchers.IO) { cache.saveMe(updated) } }
                selectedChat == null -> homeState.SaveableStateProvider("home-${me?.id ?: 0}") { ChatListScreen(
                    user = me, chats = chats.filter { it.parentId == 0L }, query = query, people = people, token = token,
                    pendingChats = (pendingMessages.map { it.chat } + pendingFiles.map { it.chatId }).toSet(),
                    error = error,
                    api = api, cache = cache,
                    onRetry = { retryGeneration++ },
                    onAppearanceChange = { appearance = it; it.save(appearancePrefs) },
                    onOpenAttachment = { photoGallery=messages.toList();attachmentPreview=it },
                    onSearchMessage = { message -> selectedChat = chats.firstOrNull { it.id == message.chatId }; messages.clear(); focusMessageId = message.id },
                    onSwitchAccount = { account ->
                        if (callState.call != null || busy || attachmentSending || sendingClient != null) error = "Завершите звонок или дождитесь отправки перед переключением аккаунта"
                        else if (account == null) addingAccount = true
                        else {
                            addingAccount = false
                            MessagingService.stop(context); selectedChat = null; messages.clear(); chats.clear(); me = account.user
                            profileTargetId = null; manageCommunity = null; topicsGroup = null; galleryChat = null; attachmentPreview = null; photoReply = null; photoGallery = emptyList(); photoShare = null; forwardTargetMessage = null; attachmentBatch = null
                            prefs.edit().remove("token").putLong("user_id", account?.user?.id ?: 0).apply()
                            token = account?.token.orEmpty(); error = ""; query = ""; qrOpen = false
                        }
                    },
                    onVideo = startVideo,
                    onCall = { chat ->
                        if (callState.call != null) NativeCalls.minimize(false)
                        else if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { voicePlayback.stop(); NativeCalls.start(chat) }
                        else { pendingCall = chat; callPermission.launch(Manifest.permission.RECORD_AUDIO) }
                    },
                    update = updateAvailable, updateBusy = updateBusy, updateStatus = updateStatus,
                    autoInstallIdle=autoInstallIdle, onAutoInstallIdle={autoInstallIdle=it;prefs.edit().putBoolean("updates_install_idle",it).apply()},
                    autoUpdateDownload = autoUpdateDownload,
                    onAutoUpdateDownload = { autoUpdateDownload = it; prefs.edit().putBoolean("updates_auto_download", it).apply() },
                    updateReady = updateAvailable?.let { pendingUpdateFile?.name == "volna-${it.versionCode}.apk" && pendingUpdateFile?.isFile == true } == true,
                    onUpdateLater = { updateAvailable?.let { prefs.edit().putLong("update_on_restart", it.versionCode).apply(); dismissedUpdate = it.versionCode; updateStatus = "Установка при следующем запуске" } },
                    onCheckUpdate = { scope.launch { if (!updateBusy) { updateStatus = "Проверяем обновления…"; try { updateAvailable = withContext(Dispatchers.IO) { api.checkUpdate(BuildConfig.VOLNA_VERSION_CODE) }; dismissedUpdate=null; prefs.edit().remove("update_notice_dismissed").apply(); updateStatus = if (updateAvailable == null) "Установлена последняя версия" else "Доступна VLN ${updateAvailable?.versionName}" } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (e: Exception) { updateStatus = e.message ?: "Не удалось проверить обновления" } } } },
                    onUpdate = { installUpdate(updateAvailable) }, onScanQr = { if (callState.call == null) { initialQr = ""; qrOpen = true } else error = "Завершите звонок перед сканированием" },
                    onOpenProfile = { profileTargetId = it },
                    onAppearance = { appearanceChat = null; appearanceOpen = true }, onCommunityEntry = { communityEntry = it },
                    onSavedMessages = {
                        scope.launch { try {
                            val id = withContext(Dispatchers.IO) { api.savedChat(token) }
                            chats.clear(); chats.addAll(withContext(Dispatchers.IO) { api.chats(token) })
                            selectedChat = chats.firstOrNull { it.id == id }; messages.clear()
                        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось открыть избранное" } }
                    },
                    onQuery = { query = it },
                    onSelect = { chat -> selectedChat = chat; messages.clear(); messageQuery = ""; focusMessageId = null; if(chat.kind=="group"&&chat.parentId==0L&&(chat.topicsEnabled||chats.any{it.parentId==chat.id}))topicsGroup=chat },
                    onChatPreference = { chat, key, value ->
                        scope.launch {
                            try { withContext(Dispatchers.IO) { if (key in listOf("clear-history", "delete-chat")) api.contactRequest("/chats/${chat.id}/$key", token, org.json.JSONObject()) else api.updateChatPreference(token, chat.id, key, value) }; chats.clear(); chats.addAll(withContext(Dispatchers.IO) { api.chats(token) }) }
                            catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось изменить чат" }
                        }
                    },
                    onStartChat = { person ->
                        scope.launch {
                            try {
                                busy = true
                                val id = withContext(Dispatchers.IO) { api.startChat(token, person.id) }
                                selectedChat = chats.firstOrNull { it.id == id } ?: VolnaChat(id, person.name, person.username, "", "", 0, false, person.id)
                                query = ""; people = emptyList()
                            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось открыть чат" }
                            finally { busy = false }
                        }
                    },
                    onLogout = {
                        if (callState.call != null || busy || attachmentSending || sendingClient != null) { error = "Завершите звонок или дождитесь отправки перед выходом"; return@ChatListScreen }
                        val session = token; val account = me?.id
                        scope.launch { try { withContext(Dispatchers.IO) { api.logout(session) } } catch (_: Exception) { }
                            account?.let { id -> NativeAccounts.remove(context, id); withContext(Dispatchers.IO) { cache.clear(id); NativeAttachmentOutbox.clear(context, id) }; NativeDrafts(context, id).clear() }
                            if (token == session) {
                                MessagingService.stop(context); NativeCalls.configure(context, "", "account_logout"); attachmentBatch = null; selectedChat = null
                                prefs.edit().remove("token").remove("user_id").apply(); token = ""; error = ""
                            } }
                    }
                ) }
                else -> {
                    val individual = remember(selectedChat!!.id, themeRevision, appearanceAccount) { themeStore.chat(selectedChat!!.id) }
                    VolnaTheme(if (individual == null) appearance else appearance.copy(design = individual, radius = individual.radius), updateSystemBars = false) {
                    ChatRoomScreen(
                    user = me, chat = selectedChat!!, messages = messages.toList(), busy = busy,
                    pendingContent = {
                        val waiting = pendingMessages.filter { it.chat == selectedChat?.id && it.clientId != sendingClient }
                        val files = pendingFiles.filter { it.chatId == selectedChat?.id && it.clientId != attachmentBatch?.clientId }
                        val count = waiting.size + files.size
                        var position by remember(outbox, selectedChat?.id, count) { mutableStateOf(0) }
                        val next = { position = (position + 1) % count.coerceAtLeast(1) }
                        val item = waiting.getOrNull(position)
                        val batch = files.getOrNull(position - waiting.size)
                        if (item != null) NativePendingMessageBar(
                            item.clientId, item.text.ifBlank { "Стикер или GIF" }, position, count, busy, next,
                            onRetry = { sendPending(item) },
                            onRemove = {
                                scope.launch {
                                    try { withContext(Dispatchers.IO) { outbox.remove(item) }; outboxRevision++ }
                                    catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
                                    catch (problem: Exception) { error = problem.message.orEmpty() }
                                }
                            }
                        ) else if (batch != null) NativePendingMessageBar(
                            batch.clientId, batch.caption?.takeIf { it.isNotBlank() } ?: batch.files.joinToString { it.name },
                            position, count, busy || attachmentBatch != null, next, onRetry = { sendBatch(batch, batch.caption.orEmpty()) },
                            onRemove = { discardBatch(batch) }
                        )
                    },
                    uploadContent = { attachmentBatch?.takeIf { it.chatId==selectedChat?.id && it.voiceFile==null && it.caption!=null }?.let { batch -> NativeUploadCards(batch,uploadProgress,attachmentError,attachmentSending,onCancel={ if(!uploadProgress.committing||!attachmentSending){val job=attachmentJob;job?.cancel();scope.launch{job?.join();if(attachmentBatch===batch)discardBatch(batch)}} },onRetry={sendBatch(batch,batch.caption.orEmpty())}) } },
                    uploadKey = attachmentBatch?.takeIf{it.chatId==selectedChat?.id&&it.voiceFile==null&&it.caption!=null}?.clientId,
                    searchQuery = messageQuery, searchResults = messageSearchResults.toList(), pinnedMessages = pinnedMessages.toList(),
                    searchBusy = searchBusy, searchMore = searchMore,
                    onSearchMore = { if (!searchBusy && searchMore) searchCursor = messageSearchResults.minOfOrNull { it.id } },
                    onCalendarPage = { id, rows ->
                        if (id > 0 && rows.any { it.id == id && it.chatId == selectedChat?.id }) {
                            earlierWindow = true; messages.clear(); messages.addAll(rows)
                            historyStartId = null; moreHistory = rows.isNotEmpty(); focusMessageId = id
                        }
                    },
                    interactivePending = interactivePending.toSet(),
                    onInteractiveSent = { row ->
                        if (selectedChat?.id == row.chatId && row.senderId == me?.id) {
                            if (earlierWindow) { earlierWindow = false; messages.clear(); retryGeneration++ }
                            if (messages.none { it.id == row.id }) {
                                messages.add(row); messages.sortBy { it.id }
                                while (messages.size > 1000) messages.removeAt(0)
                            }
                            focusMessageId = row.id
                        }
                    },
                    onSearch = { messageQuery = it }, onForward = { forwardTargetMessage = it; forwardBatch = listOf(it); forwardNonce = UUID.randomUUID().toString() },
                    onForwardMany = { batch -> if (batch.isNotEmpty()) { forwardBatch = batch; forwardTargetMessage = batch.first(); forwardNonce = UUID.randomUUID().toString() } },
                    onVisibleMessage = { id ->
                        val chatId = selectedChat?.id ?: return@ChatRoomScreen
                        val session = token
                        if (id > visibleReadId) {
                            visibleReadId = id
                            scope.launch {
                                nativeSendReadReceipt({ token == session && selectedChat?.id == chatId && visibleReadId == id }) {
                                    withContext(Dispatchers.IO) { api.markRead(session, chatId, id) }
                                }
                            }
                        }
                    },
                    onOpenProfile = { profileTargetId = it },
                    onRetry = { retryGeneration++ }, focusMessageId = focusMessageId, onFocusConsumed = { focusMessageId = null },
                    onJumpToMessage = { id ->
                        val chatId = selectedChat!!.id
                        scope.launch {
                            try { val page = withContext(Dispatchers.IO) { api.messagesAround(token, chatId, id) }; if (selectedChat?.id == chatId) { earlierWindow = true; messages.clear(); messages.addAll(page); focusMessageId = id } }
                            catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { if(selectedChat?.id==chatId)focusMessageId=null; error = problem.message ?: "Сообщение недоступно" }
                        }
                    },
                    startSearch = profileSearchRequested, onSearchStarted = { profileSearchRequested = false },
                    earlierWindow = earlierWindow, onNewest = { earlierWindow = false; messages.clear(); focusMessageId = selectedChat?.lastId?.takeIf { it > 0 }; retryGeneration++ },
                    token = token, callActive = callState.call != null, readVisible = (callState.call == null || callState.minimized) && topicsGroup == null,
                    transcribingMessages = transcribingMessages.toSet(),
                    moreHistory = moreHistory, loadingHistory = loadingHistory, onLoadOlder = {
                        val chatId = selectedChat?.id
                        val before = messages.firstOrNull()?.id
                        if (chatId != null && before != null && !loadingHistory) scope.launch {
                            loadingHistory = true
                            try {
                                val page = withContext(Dispatchers.IO) { api.messages(token, chatId, before) }
                                if (selectedChat?.id == chatId && messages.firstOrNull()?.id == before) {
                                    messages.addAll(0, page.filter { row -> messages.none { it.id == row.id } })
                                    if (messages.size > 1000) {
                                        earlierWindow = true
                                        while (messages.size > 1000) messages.removeAt(messages.lastIndex)
                                    }
                                    moreHistory = page.size == 50
                                    if (!moreHistory) historyStartId = messages.firstOrNull()?.id
                                }
                            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось загрузить историю" }
                            finally { if (selectedChat?.id == chatId) loadingHistory = false }
                        }
                    },
                    onVideo = startVideo,
                    onCall = { chat ->
                        if (callState.call != null) NativeCalls.minimize(false)
                        else if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { voicePlayback.stop(); NativeCalls.start(chat) }
                        else { pendingCall = chat; callPermission.launch(Manifest.permission.RECORD_AUDIO) }
                    },
                    onCommunity = { if(selectedChat?.parentId != 0L && selectedChat?.parentId != null) topicsGroup=chats.firstOrNull { it.id==selectedChat?.parentId } else manageCommunity = selectedChat },
                    topicNavigation = { selectedChat?.takeIf { it.kind == "group" }?.let { chat -> NativeTopicTabs(chat,token,api) { id -> selectedChat=chats.firstOrNull{it.id==id};messages.clear();focusMessageId=context.getSharedPreferences("volna-topic-position-${me?.id ?: 0}",android.content.Context.MODE_PRIVATE).getLong("message:$id",0).takeIf{it>0} } } },
                    onTopics = { topicsGroup=chats.firstOrNull { it.id==(selectedChat?.parentId?.takeIf { id -> id != 0L } ?: selectedChat?.id) } }, onGallery = { galleryChat = selectedChat },
                    onOpenAttachment = { photoGallery = messages.toList(); attachmentPreview = it },
                    photoReply = photoReply, onPhotoReplyConsumed = { photoReply = null },
                    error = error,
                    onBack = { val parent = nativeTopicParent(selectedChat,chats); selectedChat = parent; topicsGroup = parent; messages.clear(); messageQuery = "" },
                    api = api,
                    onAppearance = { appearanceChat = selectedChat?.id; appearanceOpen = true },
                    onSendExpression = { item, replyId, onSent ->
                        val chatId = selectedChat!!.id
                        sendPending(NativePendingMessage(outboxAccount, chatId, "", replyId, expression = item.id)) { success ->
                            if (success && selectedChat?.id == chatId) onSent()
                        }
                    },
                    onSend = { text, replyId, entities, editId, mode, onQueued, onSent ->
                        val chatId = selectedChat!!.id
                        val session = token
                        if (editId == null) {
                            sendPending(NativePendingMessage(outboxAccount, chatId, text, replyId, entities,
                                silent = mode.silent, effect = mode.effect, quote = mode.quote), onQueued, onSent)
                        } else scope.launch {
                            busy = true; error = ""
                            try {
                                val updated = withContext(Dispatchers.IO) { api.updateRichMessage(session, editId, text, entities) }
                                if (token == session && selectedChat?.id == chatId) {
                                    listOf(messages, messageSearchResults, pinnedMessages).forEach { rows ->
                                        val position = rows.indexOfFirst { it.id == updated.id }
                                        if (position >= 0) rows[position] = updated
                                    }
                                }
                                onSent(true)
                            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled }
                            catch (problem: Exception) {
                                if (token == session) error = problem.message ?: "Не удалось изменить сообщение"
                                onSent(false)
                            } finally { busy = false }
                        }
                    },
                    onPickFiles = { media, caption, replyId, replyQuote, onSent ->
                        pickedChat = selectedChat?.id; pickedCaption = caption; pickedReply = replyId; pickedQuote = replyQuote; pickedOnSent = onSent; pickedKind = if (media) "gallery" else "file"
                        if (media) mediaPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo)) else filePicker.launch("*/*")
                    },
                    onPickExtra = { kind, caption, replyId, replyQuote, onSent ->
                        pickedChat = selectedChat?.id; pickedCaption = caption; pickedReply = replyId; pickedQuote = replyQuote; pickedOnSent = onSent; pickedKind = kind
                        when (kind) {
                            "music" -> filePicker.launch("audio/*")
                            "sticker" -> filePicker.launch("image/webp")
                            "gif" -> filePicker.launch("image/gif")
                            "camera" -> {
                                val file = File(context.cacheDir, "attachments/camera/${UUID.randomUUID()}.jpg"); file.parentFile?.mkdirs()
                                cameraUri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
                                if (context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) cameraPicker.launch(cameraUri!!)
                                else cameraPermission.launch(Manifest.permission.CAMERA)
                            }
                            else -> extraAttachment = kind
                        }
                    },
                    onSendVoice = sendVoice,
                    onPlayAudio = { message ->
                        if (callState.call != null) { error = "Аудиосообщения доступны после завершения звонка"; return@ChatRoomScreen }
                        if(nativeIsMusic(message))voicePlayback.setMusicQueue(token,messages.toList())
                        voicePlayback.toggle(token, message)
                    },
                    voicePlayback = voicePlayback,
                    onMessageAction = { message, action, value ->
                        if (action == "album-order") { editAlbum = message; return@ChatRoomScreen }
                        val interactive = action == "vote" || action == "check"
                        if (interactive) {
                            if (message.id in interactivePending) return@ChatRoomScreen
                            interactivePending.add(message.id)
                        }
                        if (action == "clear-transcript") {
                            listOf(messages,messageSearchResults,pinnedMessages).forEach { rows -> val at=rows.indexOfFirst { it.id==message.id };if(at>=0)rows[at]=rows[at].copy(transcript=null) }
                            return@ChatRoomScreen
                        }
                        val chatId = selectedChat!!.id
                        val session = token
                        if (action == "transcribe") transcribingMessages.add(message.id)
                        scope.launch {
                            try {
                                if (action == "media-spoiler") {
                                    val rows = withContext(Dispatchers.IO) { api.setMediaSpoiler(session, message.id, value == "true") }
                                    if (token == session && selectedChat?.id == chatId) rows.forEach { row ->
                                        mediaSpoilers.update(row)
                                        applyMessageUpdate(row)
                                    }
                                    return@launch
                                }
                                val updated = withContext(Dispatchers.IO) {
                                    when (action) {
                                        "vote", "check" -> api.updateInteractive(session, message.id, action, value)
                                        "edit" -> api.updateMessage(session, message.id, value)
                                        "delete" -> api.deleteMessage(session, message.id)
                                        "pin" -> api.pin(session, message.id, !message.pinned)
                                        "transcribe" -> message.copy(transcript = api.transcribe(session, message.id, force = value == "force"))
                                        "react" -> api.react(session, message.id, value, message.reactions.none { it.emoji == value && it.userId == me?.id })
                                        else -> message
                                    }
                                }
                                if (token != session || selectedChat?.id != chatId) return@launch
                                if (action == "transcribe") error = ""
                                applyMessageUpdate(updated)
                                if (action == "pin") {
                                    val refreshedPins = withContext(Dispatchers.IO) { api.pinnedMessages(token, chatId) }
                                    pinnedMessages.clear(); pinnedMessages.addAll(refreshedPins)
                                }
                            } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Действие не выполнено" }
                            finally {
                                if (interactive) interactivePending.remove(message.id)
                                if (action == "transcribe") transcribingMessages.remove(message.id)
                            }
                        }
                    }
                )
                } }
            }
            }
            }
            if (qrOpen && token.isNotBlank()) NativeQrScanner(token, api, initialQr) { qrOpen = false; initialQr = "" }
            profileTargetId?.let { profileId ->
                NativeProfileDialog(
                    userId = profileId, currentUser = me, token = token, api = api, cache = cache, chats = chats.toList(), refresh = profileRevision,
                    onDismiss = { profileTargetId = null },
                    onAppearance = { chat -> appearanceChat = chat.id; appearanceOpen = true },
                    onOpenAttachment = { photoGallery = messages.toList(); attachmentPreview = it },
                    onOpenChat = { chat, search -> profileTargetId = null; selectedChat = chat; messages.clear(); profileSearchRequested = search },
                    onMute = { chat -> scope.launch { try { withContext(Dispatchers.IO) { api.updateChatPreference(token, chat.id, "muted", !chat.muted) }; val rows = withContext(Dispatchers.IO) { api.chats(token) }; chats.clear(); chats.addAll(rows) } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось изменить уведомления" } } },
                    onVideo = startVideo,
                    onCall = { chat -> profileTargetId = null; if (callState.call != null) NativeCalls.minimize(false) else if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { voicePlayback.stop(); NativeCalls.start(chat) } else { pendingCall = chat; callPermission.launch(Manifest.permission.RECORD_AUDIO) } },
                    onStartChat = { person, call -> scope.launch { try {
                        val id = withContext(Dispatchers.IO) { api.startChat(token, person.id) }
                        val chat = VolnaChat(id, person.name, person.username, "", "", 0, false, person.id, avatarUrl = person.avatarUrl)
                        profileTargetId = null; selectedChat = chat; messages.clear()
                        if (call) { if (context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) { voicePlayback.stop(); NativeCalls.start(chat) } else { pendingCall = chat; callPermission.launch(Manifest.permission.RECORD_AUDIO) } }
                    } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось открыть чат" } } },
                    onSaved = { updated -> if (updated.id == me?.id) { val saved = updated; me = saved; NativeAccounts.remember(context, saved, token); scope.launch(Dispatchers.IO) { cache.saveMe(saved) } } }
                )
            }
            if (appearanceOpen) {
                val individual = appearanceChat?.let { remember(it, themeRevision, appearanceAccount) { themeStore.chat(it) } }
                AppearanceDialog(if (individual == null) appearance else appearance.copy(design = individual, radius = individual.radius),
                    { updated -> if (appearanceChat == null) { appearance = updated; updated.save(appearancePrefs) } else { appearance = appearance.copy(font = updated.font, textScale = updated.textScale, uiScale = updated.uiScale, density = updated.density); appearance.save(appearancePrefs); themeStore.setChat(appearanceChat!!, updated.design); themeRevision++ } },
                    { appearanceOpen = false }, appearanceAccount, appearanceChat,
                    if (appearanceChat == null) null else ({ themeStore.setChat(appearanceChat!!, null); themeRevision++ }), cloudAppearanceError)
            }
            communityEntry?.let { mode -> CommunityEntryDialog(mode, token, api, { communityEntry = null }) { id ->
                communityEntry = null
                scope.launch { try { chats.clear(); chats.addAll(withContext(Dispatchers.IO) { api.chats(token) }); selectedChat = chats.firstOrNull { it.id == id }; messages.clear() }
                    catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось открыть чат" } }
            } }
            topicsGroup?.let { group -> NativeTopicsDialog(group,token,api,{topicsGroup=null;selectedChat=null;messages.clear()},{
                scope.launch { try { val current=selectedChat?.id;val rows=withContext(Dispatchers.IO){api.chats(token)};chats.clear();chats.addAll(rows);selectedChat=rows.firstOrNull{it.id==current} } catch(cancelled:kotlinx.coroutines.CancellationException){throw cancelled}catch(problem:Exception){error=problem.message.orEmpty()} }
            }) { id, messageId -> topicsGroup=null;scope.launch {try {val rows=withContext(Dispatchers.IO){api.chats(token)};chats.clear();chats.addAll(rows);selectedChat=rows.firstOrNull{it.id==id};messages.clear();focusMessageId=messageId?:context.getSharedPreferences("volna-topic-position-${me?.id ?: 0}",android.content.Context.MODE_PRIVATE).getLong("message:$id",0).takeIf{it>0}}catch(cancelled:kotlinx.coroutines.CancellationException){throw cancelled}catch(problem:Exception){error=problem.message.orEmpty()}} } }
            manageCommunity?.let { chat -> CommunityManageDialog(chat, me, token, api, { manageCommunity = null }, {
                scope.launch { try { chats.clear(); chats.addAll(withContext(Dispatchers.IO) { api.chats(token) }); selectedChat = chats.firstOrNull { it.id == selectedChat?.id } }
                    catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось обновить чаты" } }
            }, { manageCommunity = null; selectedChat = null; messages.clear() }, onOpenAttachment = { photoGallery = messages.toList(); attachmentPreview = it }) }
            galleryChat?.let { chat -> AttachmentGallery(chat, token, api, { photo, gallery -> photoGallery = gallery; attachmentPreview = photo }, { galleryChat = null }) }
            attachmentPreview?.let { message ->
                if (isTimelineMedia(message)) NativePhotoViewer(message, photoGallery, token, api, albumOnly = galleryChat == null,
                    onEditedReady = { file -> photoShare = NativeIncomingShare(UUID.randomUUID().toString(), "", listOf(FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file))); attachmentPreview = null },
                    canReply = { photo -> chats.firstOrNull { it.id == photo.chatId }?.canSend == true },
                    canDelete = { it.senderId == me?.id || chats.firstOrNull { chat -> chat.id == it.chatId }?.role in listOf("owner", "admin") },
                    onAction = { photo, action -> when (action) {
                        "forward" -> { forwardTargetMessage = photo; forwardBatch = emptyList(); forwardNonce = UUID.randomUUID().toString() }
                        "reply", "show" -> { selectedChat = chats.firstOrNull { it.id == photo.chatId } ?: selectedChat; galleryChat = null; profileTargetId = null; manageCommunity = null; focusMessageId = photo.id; if (action == "reply") photoReply = photo }
                        "deleted" -> { val updated=photo; listOf(messages, messageSearchResults, pinnedMessages).forEach { rows -> val pos = rows.indexOfFirst { it.id == photo.id }; if (pos >= 0) { if (rows === pinnedMessages) rows.removeAt(pos) else rows[pos] = updated } } }
                    } }, onDismiss = { attachmentPreview = null })
                else AttachmentViewer(message, token, api, { attachmentPreview = null })
            }
            if (incomingShare != null && token.isNotBlank() && me?.profileSetupRequired != true) key(incomingShare.id, me?.id) {
                NativeIncomingShareDialog(incomingShare, chats, token, me?.name.orEmpty(), api,
                    attachmentSending || attachmentBatch != null, onShareConsumed,
                    onFiles = { target, text, data ->
                        selectedChat = target; messages.clear(); focusMessageId = null
                        attachmentBatch = NativeAttachmentBatch(target.id, data.files, text, null, {}, account = outboxAccount, ownedDirectory = data.directory)
                        attachmentError = ""; attachmentStatus = ""; onShareConsumed()
                    }, onTextSent = { target, sent ->
                        if (selectedChat?.id != target.id) messages.clear()
                        selectedChat = target; focusMessageId = null
                        if (messages.none { it.id == sent.id }) messages.add(sent)
                        onShareConsumed()
                    })
            }
            attachmentBatch?.takeIf { it.voiceFile == null && it.caption == null || it.voiceFile != null && attachmentError.isNotBlank() }?.let { batch -> NativeAttachmentComposer(batch, attachmentSending, attachmentStatus, attachmentError,
                onDismiss = { discardBatch(batch) }, onSend = { sendBatch(batch, it) }) }
            if (callDiagnosticsOpen) {
                val clipboard = LocalClipboardManager.current
                AlertDialog(onDismissRequest = { callDiagnosticsOpen = false }, title = { NativeText("Диагностика звонка") }, text = {
                    androidx.compose.foundation.text.selection.SelectionContainer {
                        NativeText(callDiagnosticReport, fontSize = 11.sp, modifier = Modifier.height(350.dp).verticalScroll(rememberScrollState()))
                    }
                }, confirmButton = { TextButton(onClick = { clipboard.setText(AnnotatedString(callDiagnosticReport)); Toast.makeText(context, "Диагностика скопирована", Toast.LENGTH_SHORT).show() }) { NativeText("Копировать") } },
                    dismissButton = { TextButton(onClick = { callDiagnosticsOpen = false }) { NativeText("Закрыть") } })
            }
            val forwarding = forwardTargetMessage
            if (forwarding != null) {
                AlertDialog(
                    onDismissRequest = { if (!busy) forwardTargetMessage = null },
                    title = { NativeText(if (forwardBatch.size > 1) "Переслать ${forwardBatch.size} сообщений" else "Переслать сообщение") },
                    text = {
                        if (chats.isEmpty()) NativeText("Нет переписок для пересылки", color = Muted)
                        else LazyColumn(Modifier.height(280.dp)) {
                            items(chats, key = { "forward-${it.id}" }) { target ->
                                TextButton(enabled = !busy, onClick = {
                                    scope.launch {
                                        busy = true
                                        try {
                                            val session = token
                                            val batch = forwardBatch.ifEmpty { listOf(forwarding) }.map { message ->
                                                val clientId = UUID.nameUUIDFromBytes((forwardNonce + ":" + target.id + ":" + message.id).toByteArray()).toString()
                                                NativePendingMessage(outboxAccount, target.id, "Пересланное сообщение", clientId = clientId, source = message.id)
                                            }
                                            withContext(Dispatchers.IO) {
                                                check(NativeCredentials.accountId(session) == outboxAccount) { "Аккаунт изменился" }
                                                batch.forEach { outbox.enqueue(it, false) }
                                            }
                                            forwardTargetMessage = null
                                            for (item in batch) {
                                                val sent = withContext(Dispatchers.IO) {
                                                    item.send(api, session).also { outbox.remove(item) }
                                                }
                                                if (token == session && selectedChat?.id == target.id && messages.none { it.id == sent.id }) messages.add(sent)
                                            }
                                            if (token != session) return@launch
                                            chats.clear(); chats.addAll(withContext(Dispatchers.IO) { api.chats(token) })
                                            forwardTargetMessage = null
                                        } catch (cancelled: kotlinx.coroutines.CancellationException) { throw cancelled } catch (problem: Exception) { error = problem.message ?: "Не удалось переслать сообщение" }
                                        finally { busy = false }
                                    }
                                }) { NativeText(target.name, color = TextMain, maxLines = 1) }
                            }
                        }
                    },
                    confirmButton = { TextButton(onClick = { forwardTargetMessage = null }) { NativeText("Закрыть", color = Muted) } },
                    containerColor = Panel, titleContentColor = TextMain, textContentColor = TextMain
                )
            }
            if (extraAttachment.isNotBlank()) NativeShareSheet(extraAttachment, token, api, { extraAttachment = "" }) { text ->
                val chatId = pickedChat
                extraAttachment = ""
                if (chatId != null) {
                    val sent = pickedOnSent
                    sendPending(NativePendingMessage(outboxAccount, chatId, text, pickedReply, quote = pickedQuote)) { success ->
                        if (success) sent?.invoke()
                    }
                }
            }
            if ((callState.call != null || callState.busy) && !callState.minimized && !NativeCallLayout.inPip) NativeCallScreen(callState, token)
        }
      }
    }
}

@Composable
internal fun UpdateBanner(update: VolnaUpdate, busy: Boolean, status: String, onUpdate: () -> Unit, modifier: Modifier = Modifier) {
    Card(modifier = modifier, colors = CardDefaults.cardColors(containerColor = Panel), shape = RoundedCornerShape(14.dp)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 13.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                NativeText("Доступно обновление ${update.versionName}", color = TextMain, fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                NativeText(status.ifBlank { "Нажмите «Обновить», чтобы установить его" }, color = Muted, fontSize = 10.sp, modifier = Modifier.padding(top = 3.dp))
            }
            Button(onClick = onUpdate, enabled = !busy, shape = RoundedCornerShape(10.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp, vertical = 7.dp)) {
                if (busy) CircularProgressIndicator(Modifier.size(16.dp), color = AccentText, strokeWidth = 2.dp)
                else NativeText("Обновить", fontSize = 12.sp)
            }
        }
    }
}

@Composable
internal fun PersonRow(person: VolnaUser, token: String, onClick: () -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(onClick = onClick).padding(horizontal = 16.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically) {
        Avatar(person.name, person.id, person.avatarUrl, token)
        Column(Modifier.weight(1f).padding(start = 12.dp)) {
            NativeText(person.name, color = TextMain, fontSize = 16.sp, fontWeight = FontWeight.Medium, maxLines = 1, overflow = TextOverflow.Ellipsis)
            NativeText("@${person.username}", color = Muted, fontSize = 14.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Icon(Icons.Outlined.ArrowForward, null, tint = Accent, modifier = Modifier.size(18.dp))
    }
}

@Composable
internal fun Avatar(name: String, seed: Long, url: String? = null, token: String = "", size: androidx.compose.ui.unit.Dp = 48.dp) {
    val fill = remember(seed) { avatarGradient(seed) }
    val initials = remember(name) { nativeInitials(name) }
    Box(Modifier.size(size).clip(CircleShape).background(fill), contentAlignment = Alignment.Center) {
        val textSize = (size.value * .37f).coerceIn(9f, 38f)
        NativeText(initials, color = Color.White, fontSize = textSize.sp, lineHeight = (textSize * 1.15f).sp,
            maxLines = 1, letterSpacing = 0.sp, fontWeight = FontWeight.Medium)
        if (!url.isNullOrBlank()) AsyncImage(imageRequest(androidx.compose.ui.platform.LocalContext.current, url, token), null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
    }
}

@Composable
internal fun SectionTitle(title: String, count: Int? = null) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        NativeText(title, color = Muted, fontSize = 10.sp, letterSpacing = 1.5.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        if (count != null) NativeText(count.toString(), color = Muted, fontSize = 10.sp)
    }
}

@Composable
private fun EmptyChats() {
    Column(Modifier.fillMaxWidth().padding(top = 76.dp), horizontalAlignment = Alignment.CenterHorizontally) {
        Icon(Icons.Outlined.ChatBubbleOutline, null, tint = Muted, modifier = Modifier.size(37.dp))
        NativeText("Здесь будут ваши чаты", color = TextMain, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, modifier = Modifier.padding(top = 16.dp))
        NativeText("Найдите человека по имени, телефону или @username", color = Muted, fontSize = 12.sp, modifier = Modifier.padding(top = 6.dp))
    }
}

@Composable
private fun EmptyNote(text: String) {
    NativeText(text, color = Muted, fontSize = 13.sp, modifier = Modifier.fillMaxWidth().padding(24.dp))
}

@Composable
internal fun ErrorBanner(message: String, modifier: Modifier = Modifier) {
    NativeText(message, color = Color(0xFFFFB3B3), fontSize = 12.sp, lineHeight = 17.sp,
        modifier = modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(Color(0xFF442830)).padding(12.dp))
}

private fun clock(value: String): String = try {
    DateTimeFormatter.ofPattern("HH:mm", Locale("ru")).withZone(ZoneId.systemDefault()).format(Instant.parse(value))
} catch (_: Exception) { "" }
