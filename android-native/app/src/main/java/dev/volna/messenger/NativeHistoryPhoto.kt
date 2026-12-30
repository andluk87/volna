package dev.volna.messenger

import android.content.Context
import android.net.ConnectivityManager
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import coil.compose.AsyncImage
import coil.imageLoader
import coil.memory.MemoryCache
import coil.request.ImageRequest
import coil.size.Precision
import coil.size.Scale
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.collectLatest
import java.io.File

private val historyApi by lazy { NativeApi(BuildConfig.API_BASE_URL) }

internal fun nativeHistoryImageRequest(context: Context, token: String, message: VolnaMessage, file: File): ImageRequest =
    ImageRequest.Builder(context).data(file)
        .memoryCacheKey(nativeMediaPreviewKey(token, message))
        .size(900, 900).scale(Scale.FIT).precision(Precision.INEXACT)
        .build()

// Load only the two closest small, static pictures outside the viewport. Never traverse
// arbitrarily deep into the conversation or pull an entire adjacent album.
internal fun nativeUpcomingPhotos(rows: List<NativeChatEvent>, first: Int, last: Int): List<VolnaMessage> {
    if (first < 0 || last < first || last !in rows.indices) return emptyList()
    val result = mutableListOf<VolnaMessage>()
    var budget = 3L * 1024 * 1024
    for (distance in 1..4) {
        for (index in intArrayOf(first - distance, last + distance)) {
            val item = rows.getOrNull(index)?.messages?.firstOrNull {
                it.id > 0 && !it.deleted && !it.mediaSpoiler && it.attachmentId != null && it.expressionKind == null &&
                    it.attachmentMime in listOf("image/jpeg", "image/png", "image/webp") &&
                    it.attachmentSize in 1L..minOf(budget, 2L * 1024 * 1024)
            } ?: continue
            result.add(item)
            budget -= item.attachmentSize
            if (result.size == 2) return result
        }
    }
    return result
}

@Composable
internal fun NativeHistoryPrefetch(
    state: LazyListState, token: String, api: NativeApi, timeline: List<NativeChatEvent>, offset: Int, enabled: Boolean
) {
    if (!enabled || timeline.isEmpty() || token.isBlank()) return
    val owner = LocalLifecycleOwner.current
    val context = LocalContext.current.applicationContext
    val spoilers = rememberNativeSpoilers(token)
    val latest by rememberUpdatedState(timeline)
    LaunchedEffect(owner, state, token, api, offset, spoilers) {
        owner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            snapshotFlow {
                if (state.isScrollInProgress) null else {
                    val visible = state.layoutInfo.visibleItemsInfo
                    val first = visible.firstOrNull()?.index ?: return@snapshotFlow null
                    nativeUpcomingPhotos(latest, (first - offset).coerceAtLeast(0), visible.last().index - offset)
                        .filterNot(spoilers::hidden)
                }
            }.collectLatest { candidates ->
                if (candidates.isNullOrEmpty()) return@collectLatest
                delay(240)
                withContext(Dispatchers.IO) {
                    val manager = context.getSystemService(ConnectivityManager::class.java)
                    for (photo in candidates) {
                        try {
                            if (manager == null || manager.isActiveNetworkMetered ||
                                manager.restrictBackgroundStatus == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED) break
                            val file = cachedNativePreview(context, token, photo, api, prefetch = true)
                            context.imageLoader.execute(nativeHistoryImageRequest(context, token, photo, file))
                        } catch (cancelled: CancellationException) { throw cancelled }
                        catch (_: Exception) { break }
                    }
                }
            }
        }
    }
}

// Reuse Coil's already oriented preview to lay out a recycled row immediately.
// Reading a file or its EXIF header on the UI thread would stall scrolling.
@Composable
internal fun rememberNativePhotoAspect(token: String, message: VolnaMessage): MutableState<Float> {
    val context = LocalContext.current
    val hidden = rememberNativeSpoilers(token).hidden(message)
    return remember(token, message.chatId, message.id, message.attachmentId, hidden) {
        val bitmap = if (!hidden && message.chatId > 0 && message.id > 0)
            context.imageLoader.memoryCache?.get(MemoryCache.Key(nativeMediaPreviewKey(token, message)))?.bitmap
        else null
        mutableFloatStateOf(if (bitmap != null && bitmap.height > 0) bitmap.width.toFloat() / bitmap.height else if (hidden) 1.3f else .75f)
    }
}

internal fun nativePhotoAspect(drawable: android.graphics.drawable.Drawable, onAspect: ((Float) -> Unit)?) {
    if (onAspect != null && drawable.intrinsicWidth > 0 && drawable.intrinsicHeight > 0) {
        onAspect(drawable.intrinsicWidth.toFloat() / drawable.intrinsicHeight)
    }
}

@Composable
internal fun NativeHistoryPhoto(message: VolnaMessage, token: String, crop: Boolean, onAspect: ((Float) -> Unit)? = null) {
    val context = LocalContext.current
    val motion = LocalMotionEnabled.current
    key(token, message.id, message.attachmentId) {
        var attempt by remember { mutableIntStateOf(0) }
        var file by remember { mutableStateOf<File?>(null) }
        var ready by remember { mutableStateOf(false) }
        var error by remember { mutableStateOf(false) }
        var spinner by remember { mutableStateOf(false) }
        LaunchedEffect(attempt) {
            error = false
            ready = false
            spinner = false
            try {
                if (attempt > 0) evictNativeMedia(context, token, message.chatId, message.id)
                file = cachedNativePreview(context, token, message, historyApi)
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (_: Exception) { error = true }
        }
        LaunchedEffect(ready, error, attempt) {
            if (!error && !ready) { delay(190); spinner = true }
        }
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            file?.let { local ->
                val request = remember(local, motion, attempt) {
                    nativeHistoryImageRequest(context, token, message, local).newBuilder()
                        .crossfade(if (motion) 105 else 0).build()
                }
                AsyncImage(
                    model = request, contentDescription = message.attachmentName,
                    modifier = Modifier.fillMaxSize(),
                    contentScale = if (crop) ContentScale.Crop else ContentScale.Fit,
                    onSuccess = { result ->
                        nativePhotoAspect(result.result.drawable, onAspect)
                        ready = true
                    },
                    onError = { error = true }
                )
            }
            if (error) {
                IconButton(onClick = { file = null; attempt++ }) {
                    Icon(Icons.Outlined.Refresh, "Повторить загрузку фото", tint = Accent)
                }
            } else if (spinner && !ready) {
                CircularProgressIndicator(Modifier.size(24.dp), color = Accent, strokeWidth = 2.dp)
            }
        }
    }
}
