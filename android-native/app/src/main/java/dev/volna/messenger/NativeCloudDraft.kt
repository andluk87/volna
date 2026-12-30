package dev.volna.messenger

import android.content.Context
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.lifecycleScope
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.material3.TextButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.security.MessageDigest
import java.util.Base64
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.collectLatest
import org.json.JSONArray
import org.json.JSONObject

/** The local composer remains authoritative until the server confirms the exact content.
 * Only a revision and content fingerprints are added to the existing per-account preferences. */
internal data class NativeDraftValue(val text: String, val entities: List<NativeEmojiEntity> = emptyList()) {
    val digest: String by lazy {
        // Ignore server-generated emoji file metadata. It is not part of an edit.
        val parts = JSONArray().put(text)
        for (span in entities) parts.put(JSONArray().put(span.id).put(span.start).put(span.length))
        Base64.getEncoder().encodeToString(MessageDigest.getInstance("SHA-256")
            .digest(parts.toString().toByteArray(Charsets.UTF_8)))
    }
}

internal data class NativeDraftMark(val version: Long, val digest: String)
internal data class NativeDraftSnapshot(val version: Long, val value: NativeDraftValue) {
    val mark get() = NativeDraftMark(version, value.digest)
}

internal fun nativeDraftSnapshot(row: JSONObject): NativeDraftSnapshot {
    val version = row.getLong("version")
    val text = row.getString("text")
    require(version >= 0 && text.length <= 4000)
    val raw = row.getJSONArray("emoji_entities")
    val spans = List(raw.length()) { NativeEmojiEntity.parse(raw.getJSONObject(it)) }
    var end = 0
    for (span in spans) {
        require(span.id.isNotBlank() && span.start >= end && span.length > 0 &&
            span.start <= text.length && span.length <= text.length - span.start)
        end = span.start + span.length
    }
    return NativeDraftSnapshot(version, NativeDraftValue(text, spans))
}

internal class NativeDraftSync(
    initial: NativeDraftValue, previous: NativeDraftMark?, pendingDigest: String?
) {
    var local = initial
        private set
    var mark = previous
        private set
    var dirty = pendingDigest == initial.digest
        private set
    var conflict by mutableStateOf<NativeDraftSnapshot?>(null)
        private set
    // A pre-upgrade local draft is never published just because the chat opened.
    private var restored = !dirty && (initial.text.isNotEmpty() ||
        previous != null && previous.digest != initial.digest)
    private var fetched = false
    private var outstanding: String? = null
    fun posting() { outstanding = local.digest }
    // Finish a pending debounce if the user switches chats. Never start a
    // second write when an earlier request is already in flight.
    fun onLeave(): Pair<Long, NativeDraftValue>? {
        val known = mark ?: return null
        return if (canWrite && outstanding == null) known.version to local else null
    }
    val canWrite get() = fetched && dirty && conflict == null && mark != null

    fun observe(next: NativeDraftValue) {
        if (next == local) return
        local = next
        restored = false
        // Clearing immediately after starting a POST is still an edit, even
        // when the prior baseline was empty. Queue that clear after the ACK.
        dirty = next.digest != mark?.digest || outstanding != null && outstanding != next.digest
        conflict?.takeIf { it.value.digest == next.digest }?.let { accept(it) }
    }

    private fun accept(snapshot: NativeDraftSnapshot) {
        mark = snapshot.mark
        restored = false
        dirty = false
        conflict = null
    }

    /** Return a replacement only if it is safe to install it in the current composer. */
    fun receive(remote: NativeDraftSnapshot, protect: Boolean = false): NativeDraftValue? {
        val known = mark
        if (remote.version < (conflict?.version ?: known?.version ?: 0L)) return null
        val sent = outstanding
        outstanding = null
        fetched = true
        when {
            local.digest == remote.value.digest -> accept(remote)
            remote.version == 0L && remote.value.text.isEmpty() && known == null -> {
                mark = remote.mark
                // Keep an unrelated restored draft on the phone until the user edits it.
            }
            known?.digest == remote.value.digest || sent == remote.value.digest -> mark = remote.mark
            dirty || restored || protect || conflict != null -> conflict = remote
            else -> {
                accept(remote)
                local = remote.value
                return local
            }
        }
        return null
    }

    /** A slow POST must never overwrite text entered after it started. */
    fun confirmed(snapshot: NativeDraftSnapshot) {
        outstanding = null
        mark = snapshot.mark
        fetched = true
        restored = false
        dirty = local.digest != snapshot.value.digest
        conflict = null
    }

    fun keep(expected: NativeDraftSnapshot) {
        if (conflict != expected) return
        confirmed(expected)
    }

    fun take(expected: NativeDraftSnapshot): NativeDraftValue? {
        if (conflict != expected) return null
        accept(expected)
        local = expected.value
        return local
    }
}

internal class NativeDraftStore(context: Context, account: Long, chat: Long) {
    private val prefs = context.getSharedPreferences("volna-drafts-$account", Context.MODE_PRIVATE)
    private val key = "cloud:$chat"

    fun restore(value: NativeDraftValue): NativeDraftSync {
        val revision = prefs.getLong("$key:version", -1)
        val hash = prefs.getString("$key:base", null)
        val mark = if (revision >= 0 && hash != null) NativeDraftMark(revision, hash) else null
        return NativeDraftSync(value, mark, prefs.getString("$key:edited", null))
    }

    fun save(sync: NativeDraftSync) {
        val edit = prefs.edit()
        sync.mark?.let { edit.putLong("$key:version", it.version).putString("$key:base", it.digest) }
        if (sync.dirty) edit.putString("$key:edited", sync.local.digest) else edit.remove("$key:edited")
        edit.apply()
    }
}

private fun NativeChatComposer.draftValue() = NativeDraftValue(input.value.text, entities.value)
private fun NativeChatComposer.install(value: NativeDraftValue) {
    input.value = TextFieldValue(value.text, TextRange(value.text.length))
    entities.value = value.entities
    saveDraft()
}

@Composable
internal fun NativeCloudDraft(
    api: NativeApi, token: String, account: Long, chat: Long, composer: NativeChatComposer,
    pending: Boolean = false
) {
    if (account <= 0 || chat <= 0 || token.isBlank()) return
    key(account, token, chat, composer) {
        val context = LocalContext.current.applicationContext
        val activity = LocalContext.current as? LifecycleOwner
        val store = remember { NativeDraftStore(context, account, chat) }
        val sync = remember {
            val value = if (composer.edit.value == null) composer.draftValue() else {
                val drafts = NativeDrafts(context, account)
                NativeDraftValue(drafts.get(chat), drafts.entities(chat))
            }
            store.restore(value)
        }
        val sending by rememberUpdatedState(pending)
        val requests = remember { Channel<Unit>(Channel.CONFLATED) }
        var refresh by remember { mutableStateOf(true) }
        var ready by remember { mutableStateOf<String?>(null) }
        var failed by remember { mutableStateOf(false) }
        fun active() = runCatching { NativeCredentials.accountId(token) == account }.getOrDefault(false)
        fun blocked() = sending || composer.edit.value != null || composer.input.value.composition != null
        fun capture() {
            if (composer.edit.value == null) sync.observe(composer.draftValue())
        }
        fun reload() {
            refresh = true
            requests.trySend(Unit)
        }
        DisposableEffect(sync) {
            onDispose {
                requests.close()
                if (active()) {
                    capture()
                    store.save(sync)
                    if (!blocked()) sync.onLeave()?.let { (version, value) ->
                        activity?.lifecycleScope?.launch(Dispatchers.IO) {
                            if (!active()) return@launch
                            try {
                                // The next GET reconciles the acknowledgement. This
                                // coroutine must never write into a newly opened editor.
                                api.saveCloudDraft(token, chat, version, value.text, value.entities)
                            } catch (cancelled: CancellationException) { throw cancelled }
                              catch (_: Exception) { /* The local draft remains pending. */ }
                        }
                    }
                }
            }
        }

        // Separate the input debounce from the serial HTTP worker. Cancelling an
        // in-flight POST on every keypress would lose its confirmed revision.
        LaunchedEffect(sync) {
            if (!active()) return@LaunchedEffect
            var retryConflict = true
            launch {
                MessagingService.signals.collect { event ->
                    if (event.account == account && (event.type == "connected" ||
                            (event.type == "draft" || event.type == "history-cleared") && event.chatId == chat)) reload()
                }
            }
            launch {
                snapshotFlow {
                    if (composer.edit.value != null) null else (composer.draftValue() to blocked())
                }.collectLatest { pair ->
                    ready = null
                    if (pair == null) return@collectLatest
                    sync.observe(pair.first)
                    if (pair.second) return@collectLatest
                    if (refresh) requests.trySend(Unit)
                    if (sync.dirty && sync.conflict == null) {
                        delay(650)
                        if (!active()) return@collectLatest
                        ready = pair.first.digest
                        store.save(sync)
                        if (failed) refresh = true
                        requests.trySend(Unit)
                    }
                }
            }
            for (event in requests) {
                if (blocked() || !active()) continue
                try {
                    if (refresh) {
                        refresh = false
                        val remote = withContext(Dispatchers.IO) { nativeDraftSnapshot(api.cloudDraft(token, chat)) }
                        ensureActive()
                        if (!active()) return@LaunchedEffect
                        if (blocked()) { refresh = true; continue }
                        capture()
                        val protect = composer.reply.value != null || !composer.input.value.selection.collapsed
                        sync.receive(remote, protect)?.let { composer.install(it) }
                        failed = false
                        store.save(sync)
                    }
                    if (!sync.canWrite || ready != sync.local.digest || blocked()) {
                        retryConflict = true
                        continue
                    }
                    val value = sync.local
                    if (composer.draftValue() != value) continue
                    val version = sync.mark?.version ?: continue
                    sync.posting()
                    val saved = withContext(Dispatchers.IO) {
                        nativeDraftSnapshot(api.saveCloudDraft(token, chat, version, value.text, value.entities))
                    }
                    ensureActive()
                    if (!active()) return@LaunchedEffect
                    capture()
                    if (saved.value.digest == value.digest) sync.confirmed(saved) else sync.receive(saved, true)
                    retryConflict = true
                    failed = false
                    store.save(sync)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (problem: Exception) {
                    if (problem is NativeApiException && problem.status == 409 && retryConflict) {
                        retryConflict = false
                        reload()
                    } else {
                        retryConflict = true
                        failed = true
                    }
                }
            }
        }

        val remote = sync.conflict
        if (!blocked() && remote != null) {
            Column(Modifier.fillMaxWidth().background(Panel).padding(horizontal = 12.dp, vertical = 4.dp)) {
                NativeText("Черновик изменён на другом устройстве", color = TextMain, fontSize = 14.sp)
                NativeText(remote.value.text.ifBlank { "Черновик удалён" }, color = Muted, fontSize = 13.sp,
                    maxLines = 2, overflow = TextOverflow.Ellipsis)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                    TextButton(onClick = {
                        if (active() && !blocked()) {
                            capture()
                            sync.keep(remote)
                            store.save(sync)
                            ready = sync.local.digest
                            requests.trySend(Unit)
                        }
                    }) { NativeText("Оставить мой") }
                    TextButton(onClick = {
                        if (active() && !blocked() && composer.draftValue() == sync.local) {
                            sync.take(remote)?.let { composer.install(it) }
                            store.save(sync)
                        }
                    }) { NativeText(if (remote.value.text.isBlank()) "Удалить и здесь" else "Загрузить другой") }
                }
            }
        } else if (!blocked() && failed && sync.dirty) {
            Row(Modifier.fillMaxWidth().background(Panel).padding(horizontal = 12.dp),
                verticalAlignment = Alignment.CenterVertically) {
                NativeText("Черновик сохранён на телефоне", Modifier.weight(1f), color = Muted, fontSize = 13.sp)
                TextButton(onClick = { capture(); ready = sync.local.digest; reload() }) { NativeText("Повторить") }
            }
        }
    }
}
