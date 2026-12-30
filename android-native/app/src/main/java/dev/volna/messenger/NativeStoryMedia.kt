package dev.volna.messenger

import android.media.AudioManager
import android.media.MediaPlayer
import android.widget.VideoView
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.FileProvider
import coil.compose.AsyncImage
import coil.request.CachePolicy
import coil.request.ImageRequest
import kotlinx.coroutines.*
import okhttp3.Call
import okhttp3.Callback
import okhttp3.Request
import okhttp3.Response
import java.io.File
import java.io.IOException
import java.util.UUID

// Story files never enter the chat gallery, shared media cache or download history.
private object StoryFiles {
    private var cleaned = false

    @Synchronized fun prepare(dir: File) {
        dir.mkdirs()
        if (!cleaned) {
            // Recover from a previous process dying during playback.
            dir.listFiles()?.forEach { it.delete() }
            cleaned = true
        }
    }
}

private suspend fun NativeApi.loadStoryFile(
    story: NativeStory, token: String, destination: File
) = suspendCancellableCoroutine<Unit> { continuation ->
    val request = Request.Builder().url(attachmentUrl(requireNotNull(story.fileId)))
        .header("Authorization", "Bearer $token").build()
    val call = mediaHttp.newCall(request)
    continuation.invokeOnCancellation { call.cancel() }
    call.enqueue(object : Callback {
        override fun onFailure(call: Call, e: IOException) {
            if (continuation.isActive) continuation.resumeWith(Result.failure(e))
        }

        override fun onResponse(call: Call, response: Response) {
            try {
                response.use {
                    if (!it.isSuccessful) throw NativeApiException(it.code, "История недоступна")
                    val body = it.body ?: error("Пустой ответ")
                    require(body.contentLength() < 0 || body.contentLength() == story.size)
                    StoryFiles.prepare(requireNotNull(destination.parentFile))
                    body.byteStream().use { input ->
                        destination.outputStream().use { output ->
                            val buffer = ByteArray(32 * 1024)
                            var received = 0L
                            while (continuation.isActive) {
                                val n = input.read(buffer)
                                if (n < 0) break
                                received += n
                                require(received <= story.size)
                                output.write(buffer, 0, n)
                            }
                            require(received == story.size)
                        }
                    }
                }
                if (continuation.isActive) continuation.resumeWith(Result.success(Unit))
                else destination.delete()
            } catch (problem: Exception) {
                destination.delete()
                if (continuation.isActive) continuation.resumeWith(Result.failure(problem))
            }
        }
    })
}

@Composable
internal fun NativeStoryMedia(
    story: NativeStory, token: String, api: NativeApi, modifier: Modifier,
    playing: Boolean, muted: Boolean, progress: MutableFloatState,
    onReady: () -> Unit, onEnd: () -> Unit, onError: (String) -> Unit, onUnavailable: () -> Unit
) {
    val context = LocalContext.current
    var source by remember { mutableStateOf<File?>(null) }
    LaunchedEffect(story.id, token) {
        val extension = story.mime.substringAfter('/')
        val file = File(context.cacheDir, "attachments/story-view/${UUID.randomUUID()}.$extension")
        try {
            api.loadStoryFile(story, token, file)
            source = file
            awaitCancellation()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (problem: Exception) {
            if (problem is NativeApiException && problem.status in setOf(403, 404, 410)) onUnavailable()
            else onError("Не удалось загрузить историю")
        } finally {
            file.delete()
        }
    }
    val file = source ?: return
    if (story.video) {
        StoryVideo(file, modifier, playing, muted, progress, onReady, onEnd, onError)
    } else {
        val request = remember(context, file) {
            ImageRequest.Builder(context).data(file)
                .diskCachePolicy(CachePolicy.DISABLED)
                .memoryCachePolicy(CachePolicy.DISABLED)
                .build()
        }
        AsyncImage(
            request, "Фото истории", modifier, contentScale = ContentScale.Fit,
            onSuccess = { onReady() }, onError = { onError("Не удалось открыть фото") }
        )
    }
}

@Composable
private fun StoryVideo(
    file: File, modifier: Modifier, playing: Boolean, muted: Boolean,
    progress: MutableFloatState, onReady: () -> Unit, onEnd: () -> Unit, onError: (String) -> Unit
) {
    val context = LocalContext.current
    val video = remember(context, file) {
        VideoView(context).also { it.setAudioFocusRequest(AudioManager.AUDIOFOCUS_NONE) }
    }
    var player by remember(video) { mutableStateOf<MediaPlayer?>(null) }
    val finish by rememberUpdatedState(onEnd)
    val fail by rememberUpdatedState(onError)
    AndroidView(factory = { video }, modifier = modifier)
    DisposableEffect(video) {
        video.setOnPreparedListener {
            it.setVolume(0f, 0f)
            player = it
            onReady()
        }
        video.setOnCompletionListener { finish() }
        video.setOnErrorListener { _, _, _ ->
            player = null
            fail("Формат видео не поддерживается")
            true
        }
        video.setVideoURI(FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file))
        onDispose {
            video.setOnPreparedListener(null)
            video.setOnCompletionListener(null)
            video.setOnErrorListener(null)
            video.stopPlayback()
        }
    }
    LaunchedEffect(player, playing, muted) {
        val movie = player ?: return@LaunchedEffect
        val volume = if (muted || NativeCalls.state.value.call != null) 0f else 1f
        try {
            movie.setVolume(volume, volume)
            if (playing) video.start() else video.pause()
            while (playing && isActive) {
                val duration = video.duration
                if (duration > 0) progress.floatValue = (video.currentPosition.toFloat() / duration).coerceIn(0f, 1f)
                delay(40)
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: IllegalStateException) {
            fail("Не удалось воспроизвести видео")
        }
    }
}
