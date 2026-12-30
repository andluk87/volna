package dev.volna.messenger

import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import coil.compose.AsyncImage
import coil.decode.VideoFrameDecoder
import coil.request.CachePolicy
import coil.request.ImageRequest
import java.util.UUID
import kotlinx.coroutines.*

private enum class StoryStage(val title: String) {
    Idle(""), Preparing("Готовим файл…"), Uploading("Загрузка…"), Publishing("Публикация…")
}

@Composable
internal fun NativeStoryComposer(
    user: VolnaUser, chats: List<VolnaChat>, token: String, api: NativeApi,
    onDismiss: () -> Unit, onPublished: () -> Unit
) = key(user.id, token) {
    val context = LocalContext.current.applicationContext
    val scope = rememberCoroutineScope()
    val peers = remember(chats) { storyRecipients(chats, user.id) }
    val ids = remember(peers) { peers.map { it.peerId }.toSet() }
    val available by rememberUpdatedState(ids)
    var selected by remember { mutableStateOf(emptySet<Long>()) }
    val chosen = remember(ids, selected) { selected.intersect(ids) }
    var caption by remember { mutableStateOf("") }
    var media by remember { mutableStateOf<StorySelection?>(null) }
    var error by remember { mutableStateOf("") }
    var stage by remember { mutableStateOf(StoryStage.Idle) }
    var progress by remember { mutableFloatStateOf(0f) }
    var task by remember { mutableStateOf<Job?>(null) }
    val busy = stage != StoryStage.Idle
    val committing = stage == StoryStage.Publishing
    val id = remember(caption.trim(), chosen, media) { UUID.randomUUID().toString() }
    var query by remember { mutableStateOf("") }
    val visible = remember(peers, query) {
        if (query.isBlank()) peers else peers.filter { (it.name + " @" + it.username).contains(query.trim(), ignoreCase = true) }
    }
    LaunchedEffect(ids) {
        if (selected.any { it !in ids }) selected = selected.intersect(ids)
    }
    val local = media
    LaunchedEffect(local) {
        if (local == null) return@LaunchedEffect
        try {
            awaitCancellation()
        } finally {
            // A committed story owns its upload. Only abandoned receipts can
            // be discarded, and the server also verifies ownership and usage.
            withContext(NonCancellable + Dispatchers.IO) {
                local.remove()
                local.receipt?.let { receipt -> runCatching { api.discardAttachment(token, receipt) } }
            }
        }
    }

    fun stopOrClose() {
        when (stage) {
            StoryStage.Publishing -> Unit
            StoryStage.Idle -> onDismiss()
            else -> task?.cancel()
        }
    }

    fun prepare(uri: Uri) {
        if (stage != StoryStage.Idle) return
        stage = StoryStage.Preparing
        error = ""
        task = scope.launch {
            var pending: StorySelection? = null
            try {
                withContext(Dispatchers.IO) {
                    require(uri.scheme == "content") { "Выберите файл из галереи" }
                    val resolver = context.contentResolver
                    val file = selectedAttachments(resolver, listOf(uri), photos = true).single()
                    pending = prepareStorySelection(context.cacheDir, file) { resolver.openInputStream(uri) }
                }
                ensureActive()
                media = pending
                pending = null
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (problem: Exception) {
                error = if (problem is IllegalArgumentException || problem is IllegalStateException)
                    problem.message ?: "Проверьте выбранный файл" else "Не удалось открыть файл. Выберите другой."
            } finally {
                pending?.let { withContext(NonCancellable + Dispatchers.IO) { it.remove() } }
                stage = StoryStage.Idle
            }
        }
    }
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) prepare(uri)
    }

    fun publish() {
        if (stage != StoryStage.Idle || chosen.isEmpty() || caption.isBlank() && local == null) return
        val text = caption
        progress = 0f
        error = ""
        stage = if (local != null && local.receipt == null) StoryStage.Uploading else StoryStage.Publishing
        task = scope.launch {
            try {
                publishNativeStory(local, id, text, chosen, checkSession = {
                    val active = context.getSharedPreferences("volna-native", 0).getLong("user_id", 0)
                    check(active == user.id && token.isNotBlank() && NativeCredentials.accountId(token) == user.id) { "Аккаунт изменился" }
                    check(available.containsAll(chosen)) { "Изменился список собеседников. Проверьте получателей." }
                }, upload = { body ->
                    api.uploadTracked(token, body) { sent, total ->
                        launch {
                            if (stage == StoryStage.Uploading && total > 0) progress = (sent.toFloat() / total).coerceIn(0f, 1f)
                        }
                    }
                }, commit = { data ->
                    // The server can accept the post even if a response is lost.
                    // Do not suggest that the POST can still be cancelled.
                    stage = StoryStage.Publishing
                    withContext(Dispatchers.IO) { api.publishStory(token, data) }
                })
                ensureActive()
                onPublished()
                onDismiss()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (problem: Exception) {
                error = when (problem) {
                    is NativeApiException -> if (problem.status == 404) "Истории пока недоступны на этом сервере" else problem.message
                    is IllegalStateException, is IllegalArgumentException -> problem.message
                    else -> null
                } ?: "Не удалось подтвердить публикацию. Проверьте соединение и повторите."
            } finally {
                stage = StoryStage.Idle
            }
        }
    }

    Dialog(onDismissRequest = ::stopOrClose, properties = DialogProperties(
        usePlatformDefaultWidth = false, decorFitsSystemWindows = false,
        dismissOnClickOutside = !committing, dismissOnBackPress = !committing
    )) {
        val focus = LocalFocusManager.current
        Surface(Modifier.widthIn(max = 540.dp).fillMaxSize(), color = Panel, contentColor = TextMain) {
            Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing).imePadding()) {
                Row(Modifier.fillMaxWidth().padding(end = 16.dp), verticalAlignment = Alignment.CenterVertically) {
                    IconButton(enabled = !committing, onClick = ::stopOrClose) {
                        Icon(Icons.Outlined.ArrowBack, if (busy) "Остановить загрузку" else "Закрыть редактор истории")
                    }
                    NativeText("Новая история", Modifier.weight(1f), fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Icon(Icons.Outlined.Schedule, null, Modifier.size(16.dp), tint = Muted)
                    NativeText(" 24 ч", color = Muted, fontSize = 13.sp)
                }
                LazyColumn(Modifier.weight(1f).fillMaxWidth(), contentPadding = PaddingValues(bottom = 12.dp)) {
                    item(key = "preview") {
                        StorySample(local?.payload, caption, !busy) { media = null; error = "" }
                        TextButton(enabled = !busy, onClick = {
                            focus.clearFocus()
                            try {
                                picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
                            } catch (_: android.content.ActivityNotFoundException) {
                                error = "На устройстве нет приложения для выбора фото и видео"
                            }
                        }, modifier = Modifier.fillMaxWidth()) {
                            Icon(Icons.Outlined.PhotoLibrary, null, Modifier.size(19.dp))
                            Spacer(Modifier.width(8.dp))
                            NativeText(if (local == null) "Добавить фото или видео" else "Заменить вложение")
                        }
                        if (local?.payload?.mime?.startsWith("video/") == true) {
                            NativeText("Видео отправится без обработки. В нём могут сохраниться звук и данные о месте съёмки.",
                                Modifier.padding(start = 16.dp, end = 16.dp, bottom = 10.dp), fontSize = 13.sp, color = Muted)
                        }
                    }
                    item(key = "text") {
                        OutlinedTextField(
                            value = caption, onValueChange = { if (it.length <= 1000) { caption = it; error = "" } },
                            enabled = !busy, minLines = 2, maxLines = 5, shape = RoundedCornerShape(14.dp),
                            label = { NativeText(if (local == null) "Текст истории" else "Подпись") },
                            supportingText = { NativeText(caption.length.toString() + " / 1000") },
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp)
                        )
                    }
                    item(key = "audience") {
                        NativeText("Кто увидит историю", Modifier.padding(start = 16.dp, top = 14.dp),
                            color = Accent, fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
                        NativeText("Доступна 24 часа только выбранным людям. Они могут сохранить копию.",
                            Modifier.padding(horizontal = 16.dp, vertical = 6.dp), color = Muted, fontSize = 13.sp)
                        if (peers.size > 5 || query.isNotEmpty()) {
                            OutlinedTextField(
                                query, { query = it }, Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp),
                                placeholder = { NativeText("Поиск по имени") },
                                leadingIcon = { Icon(Icons.Outlined.Search, null) },
                                trailingIcon = { if (query.isNotEmpty()) IconButton(onClick = { query = "" }) { Icon(Icons.Outlined.Close, "Очистить поиск") } },
                                singleLine = true, enabled = !busy, shape = RoundedCornerShape(24.dp)
                            )
                        }
                        if (visible.isEmpty()) NativeText(if (peers.isEmpty()) "Сначала начните личный чат" else "Никого не найдено",
                            Modifier.fillMaxWidth().padding(20.dp), color = Muted, textAlign = TextAlign.Center)
                    }
                    items(visible, key = { it.peerId }) { peer ->
                        val checked = peer.peerId in chosen
                        val enabled = !busy && (checked || chosen.size < 100)
                        Row(
                            Modifier.fillMaxWidth().toggleable(checked, enabled = enabled, role = Role.Checkbox) {
                                focus.clearFocus()
                                selected = if (it) chosen + peer.peerId else chosen - peer.peerId
                                error = ""
                            }.padding(horizontal = 16.dp, vertical = 7.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Avatar(peer.name, peer.peerId, peer.avatarUrl, token, 40.dp)
                            Column(Modifier.weight(1f).padding(horizontal = 12.dp)) {
                                NativeText(peer.name, fontSize = 15.sp, fontWeight = FontWeight.Medium,
                                    maxLines = 1, overflow = TextOverflow.Ellipsis)
                                if (peer.username.isNotBlank() && peer.username != "null") NativeText("@" + peer.username,
                                    color = Muted, fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            Checkbox(checked, onCheckedChange = null, enabled = enabled)
                        }
                    }
                }
                HorizontalDivider(color = Muted.copy(alpha = 0.18f))
                if (error.isNotBlank()) NativeText(error, Modifier.padding(horizontal = 16.dp, vertical = 6.dp),
                    color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
                if (stage == StoryStage.Uploading) LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth())
                Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 9.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    NativeText(if (busy) stage.title else "Выбрано " + chosen.size + " из 100",
                        Modifier.weight(1f), color = Muted, fontSize = 13.sp, maxLines = 2)
                    if (committing) CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
                    else if (busy) TextButton(onClick = ::stopOrClose) { NativeText("Остановить") }
                    else Button(
                        enabled = chosen.isNotEmpty() && (caption.isNotBlank() || local != null),
                        onClick = { focus.clearFocus(); publish() }
                    ) {
                        Icon(Icons.Outlined.Send, null, Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        NativeText("Опубликовать", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}

@Composable
private fun StorySample(media: NativeUploadPayload?, caption: String, enabled: Boolean, remove: () -> Unit) {
    val context = LocalContext.current
    Box(
        Modifier.fillMaxWidth().padding(horizontal = 16.dp).height(154.dp).clip(RoundedCornerShape(16.dp))
            .background(Brush.linearGradient(listOf(Color(0xff246493), Color(0xff54408d)))),
        contentAlignment = Alignment.Center
    ) {
        if (media == null) {
            NativeText(caption.ifBlank { "Ваша история" }, Modifier.padding(14.dp), maxLines = 4,
                color = Color.White, fontWeight = FontWeight.Medium, fontSize = 21.sp,
                lineHeight = 26.sp, textAlign = TextAlign.Center, overflow = TextOverflow.Ellipsis)
        } else {
            val video = media.mime.startsWith("video/")
            val model = remember(media, context) {
                ImageRequest.Builder(context).data(media.file)
                    .memoryCachePolicy(CachePolicy.DISABLED).diskCachePolicy(CachePolicy.DISABLED)
                    .apply { if (video) decoderFactory(VideoFrameDecoder.Factory()) }.build()
            }
            AsyncImage(model, "Предпросмотр истории", Modifier.fillMaxSize().background(Color.Black.copy(alpha = .58f)),
                contentScale = ContentScale.Fit)
            NativeText((if (video) "Видео · " else "Фото · ") + uploadBytesLabel(media.length),
                Modifier.align(Alignment.BottomStart).padding(8.dp).clip(CircleShape)
                    .background(Color.Black.copy(.65f)).padding(horizontal = 10.dp, vertical = 4.dp),
                color = Color.White, fontSize = 12.sp)
            IconButton(onClick = remove, enabled = enabled, modifier = Modifier.align(Alignment.TopEnd)) {
                Icon(Icons.Outlined.Close, "Убрать вложение истории",
                    Modifier.size(32.dp).clip(CircleShape).background(Color.Black.copy(.65f)).padding(5.dp),
                    tint = Color.White)
            }
        }
    }
}
