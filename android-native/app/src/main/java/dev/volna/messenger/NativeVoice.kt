package dev.volna.messenger

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.media.MediaPlayer
import android.util.LruCache
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipRect
import android.os.SystemClock
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.outlined.ArrowForward
import androidx.compose.ui.graphics.Color
import androidx.compose.foundation.background
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Pause
import androidx.compose.material.icons.outlined.PlayArrow
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.File
import java.nio.ByteOrder
import java.security.MessageDigest
import kotlin.math.abs

internal data class NativeVoiceData(val file: File, val durationMs: Int, val wave: List<Float>)

/** Decode the actual recording once. Limit work and disk use; never invent a waveform. */
internal object NativeVoiceRepository {
    private val cache = LruCache<String, NativeVoiceData>(80)
    private val transfers = NativeVoiceTransfers()
    private val api by lazy { NativeApi(BuildConfig.API_BASE_URL) }
    private val decodeLock = Mutex()
    private val trimLock = Mutex()
    private val attachmentPattern = Regex("[a-f0-9]{48}")
    private fun target(context: Context, token: String, message: VolnaMessage): File {
        val id = message.attachmentId ?: error("Нет аудиовложения")
        require(attachmentPattern.matches(id)) { "Некорректное вложение" }
        val session = MessageDigest.getInstance("SHA-256").digest(token.toByteArray()).take(12).joinToString("") { "%02x".format(it.toInt() and 255) }
        return File(context.cacheDir, "voices/$session/$id")
    }

    private fun valid(file: File, expected: Long) = file.isFile && file.length().let { it > 0 && (expected <= 0 || it == expected) }

    // Only scan after adding bytes. Playing an existing file must not cause
    // a walk of every account directory or remove an in-flight download.
    private suspend fun trim(context: Context, keep: File) = trimLock.withLock {
        val files = File(context.cacheDir, "voices").walkTopDown()
            .filter { it.isFile && attachmentPattern.matches(it.name) }.toList()
        var bytes = files.sumOf { it.length() }
        val limit = 64L * 1024 * 1024
        if (bytes <= limit) return@withLock
        for (old in files.sortedBy { it.lastModified() }) {
            if (bytes <= limit) break
            if (old == keep) continue
            val length = old.length()
            if (old.delete()) { bytes -= length; cache.remove(old.path) }
        }
    }

    suspend fun seed(context: Context, token: String, message: VolnaMessage, source: File) = withContext(Dispatchers.IO) {
        val file = target(context, token, message)
        transfers.access(file.path, background = false) {
            if (valid(file, message.attachmentSize)) return@access
            val dir = checkNotNull(file.parentFile)
            dir.mkdirs()
            val temp = File.createTempFile("recording-", ".part", dir)
            try {
                source.copyTo(temp, overwrite = true)
                check(valid(temp, message.attachmentSize) && temp.renameTo(file)) { "Не удалось сохранить аудио" }
                cache.remove(file.path)
                trim(context, file)
            } finally { temp.delete() }
        }
        // The visible bubble requests the waveform separately. Do not hold
        // the sent-message acknowledgement while a codec runs.
    }

    suspend fun load(context: Context, token: String, message: VolnaMessage, waveform: Boolean = true): NativeVoiceData = withContext(Dispatchers.IO) {
        val file = target(context, token, message)
        val key = file.path
        val expected = message.attachmentSize
        cache.get(key)?.takeIf { valid(file, expected) }?.let { return@withContext it }
        transfers.access(key, background = waveform && !valid(file, expected)) {
            if (!valid(file, expected)) {
                cache.remove(key)
                api.downloadMedia(token, message, file)
                check(valid(file, expected)) { "Аудиозапись загружена не полностью" }
                trim(context, file)
            } else file.setLastModified(System.currentTimeMillis())
        }
        if (!waveform) return@withContext NativeVoiceData(file, 0, emptyList())
        decodeLock.withLock {
            cache.get(key) ?: decodeVoice(file).also { cache.put(key, it) }
        }
    }

    private suspend fun decodeVoice(file: File): NativeVoiceData {
        val extractor = MediaExtractor()
        var codec: MediaCodec? = null
        var duration = 0
        val peaks = FloatArray(48)
        try {
            extractor.setDataSource(file.absolutePath)
            val track = (0 until extractor.trackCount).firstOrNull { extractor.getTrackFormat(it).getString(MediaFormat.KEY_MIME)?.startsWith("audio/") == true }
                ?: return NativeVoiceData(file, 0, emptyList())
            val format = extractor.getTrackFormat(track)
            val durationUs = if (format.containsKey(MediaFormat.KEY_DURATION)) format.getLong(MediaFormat.KEY_DURATION) else 0L
            duration = (durationUs / 1000).coerceIn(0, Int.MAX_VALUE.toLong()).toInt()
            // Match Web: long files still play, but aren't fully decoded just to draw bars.
            if (file.length() > 8L * 1024 * 1024 || durationUs <= 0) return NativeVoiceData(file, duration, emptyList())
            extractor.selectTrack(track)
            val decoder = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME) ?: return NativeVoiceData(file, duration, emptyList()))
            codec = decoder
            decoder.configure(format, null, null, 0); decoder.start()
            val info = MediaCodec.BufferInfo()
            var inputEnded = false
            var channels = format.getInteger(MediaFormat.KEY_CHANNEL_COUNT).coerceAtLeast(1)
            var sampleRate = format.getInteger(MediaFormat.KEY_SAMPLE_RATE).coerceAtLeast(1)
            var encoding = AudioFormat.ENCODING_PCM_16BIT
            val deadline = android.os.SystemClock.elapsedRealtime() + 10_000
            var finished = false
            while (android.os.SystemClock.elapsedRealtime() < deadline) {
                currentCoroutineContext().ensureActive()
                if (!inputEnded) {
                    val inputIndex = decoder.dequeueInputBuffer(10_000)
                    if (inputIndex >= 0) {
                        val input = decoder.getInputBuffer(inputIndex) ?: error("Нет буфера аудио")
                        val size = extractor.readSampleData(input, 0)
                        if (size < 0) { decoder.queueInputBuffer(inputIndex, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM); inputEnded = true }
                        else { decoder.queueInputBuffer(inputIndex, 0, size, extractor.sampleTime, 0); extractor.advance() }
                    }
                }
                val outputIndex = decoder.dequeueOutputBuffer(info, 10_000)
                if (outputIndex == MediaCodec.INFO_OUTPUT_FORMAT_CHANGED) {
                    val output = decoder.outputFormat
                    channels = output.getInteger(MediaFormat.KEY_CHANNEL_COUNT).coerceAtLeast(1)
                    sampleRate = output.getInteger(MediaFormat.KEY_SAMPLE_RATE).coerceAtLeast(1)
                    if (output.containsKey(MediaFormat.KEY_PCM_ENCODING)) encoding = output.getInteger(MediaFormat.KEY_PCM_ENCODING)
                } else if (outputIndex >= 0) {
                    val output = decoder.getOutputBuffer(outputIndex)?.order(ByteOrder.LITTLE_ENDIAN)
                    if (output != null) {
                        val bytes = if (encoding == AudioFormat.ENCODING_PCM_FLOAT) 4 else 2
                        val frames = info.size / (bytes * channels)
                        for (frame in 0 until frames step 4) {
                            val bin = (((info.presentationTimeUs + frame * 1_000_000L / sampleRate) * peaks.size) / durationUs).toInt().coerceIn(0, peaks.lastIndex)
                            val offset = info.offset + frame * bytes * channels
                            val peak = if (encoding == AudioFormat.ENCODING_PCM_FLOAT) abs(output.getFloat(offset)) else abs(output.getShort(offset).toFloat() / 32768f)
                            peaks[bin] = maxOf(peaks[bin], peak.coerceIn(0f, 1f))
                        }
                    }
                    decoder.releaseOutputBuffer(outputIndex, false)
                    if (info.flags and MediaCodec.BUFFER_FLAG_END_OF_STREAM != 0) { finished = true; break }
                }
            }
            if (!finished) return NativeVoiceData(file, duration, emptyList())
            val maximum = peaks.maxOrNull()?.coerceAtLeast(.001f) ?: 1f
            return NativeVoiceData(file, duration, peaks.map { (it / maximum).coerceAtLeast(.07f) })
        } catch (cancelled: CancellationException) { throw cancelled }
        catch (_: Exception) { return NativeVoiceData(file, duration, emptyList()) }
        finally { runCatching { codec?.stop() }; runCatching { codec?.release() }; extractor.release() }
    }
}

/** One player for all bubbles; stale callbacks cannot stop a newer recording. */
@Stable
internal class NativeVoicePlayback(context: Context, private val onError: (String) -> Unit) {
    private val app = context.applicationContext
    private val prefs = app.getSharedPreferences("volna-native", 0)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var player: MediaPlayer? = null
    private var prepared = false
    private var generation = 0
    private var load: Job? = null
    private var ticker: Job? = null
    private var pendingSeek = 0
    private var playWhenReady = false
    var messageId by mutableStateOf(0L)
        private set
    var playing by mutableStateOf(false)
        private set
    var loading by mutableStateOf(false)
        private set
    var positionMs by mutableStateOf(0)
        private set
    var durationMs by mutableStateOf(0)
        private set
    var speed by mutableStateOf(prefs.getFloat("voice_speed", 1f).takeIf { it in listOf(1f, 1.5f, 2f) } ?: 1f)
        private set

    private val audioManager=app.getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
    private var focusRequest: android.media.AudioFocusRequest? = null
    var musicSpeed by mutableStateOf(prefs.getFloat("music_speed",1f).takeIf{it in listOf(1f,1.5f,2f)}?:1f)
        private set
    private var sampledAt = 0L
    private var seekPending = false

    /** Read this from draw/frame code, never poll MediaPlayer on every frame. */
    fun displayedPosition(): Int =
        if (!playing || seekPending) positionMs
        else nativeVoiceFrame(positionMs, SystemClock.elapsedRealtime() - sampledAt, if (isMusic) musicSpeed else speed, durationMs)

    private fun releaseFocus() {
        focusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
        focusRequest = null
    }

    fun pauseMusic() {
        if (loading) { stop(); return }
        if (playing) {
            val current = player
            runCatching { current?.pause() }
            if (current != null && !seekPending) sample(current)
        }
        playing = false
        ticker?.cancel()
        releaseFocus()
    }

    private fun requestFocus(): Boolean {
        val music = isMusic
        lateinit var request: android.media.AudioFocusRequest
        request = android.media.AudioFocusRequest.Builder(
            if (music) android.media.AudioManager.AUDIOFOCUS_GAIN else android.media.AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
        ).setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(if (music) AudioAttributes.CONTENT_TYPE_MUSIC else AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setOnAudioFocusChangeListener { change ->
                if (change < 0) scope.launch { if (focusRequest === request) pauseMusic() }
            }.build()
        if (audioManager.requestAudioFocus(request) != android.media.AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            onError("Другому приложению нужен звук. Повторите воспроизведение позже.")
            return false
        }
        focusRequest = request
        return true
    }

    private fun resume(current: MediaPlayer) {
        if (!requestFocus()) return
        // Android can implicitly start a paused MediaPlayer when a nonzero
        // playback speed is applied. Only do that after acquiring focus.
        current.playbackParams = android.media.PlaybackParams().setPitch(1f).setSpeed(if (isMusic) musicSpeed else speed)
        current.start()
        playing = true
        sampledAt = SystemClock.elapsedRealtime()
        startTicker(current)
    }

    private fun seekPrepared(current: MediaPlayer, position: Int) {
        positionMs = position.coerceIn(0, durationMs)
        sampledAt = SystemClock.elapsedRealtime()
        seekPending = true
        current.seekTo(positionMs.toLong(), MediaPlayer.SEEK_CLOSEST)
    }

    private fun sample(current: MediaPlayer) {
        val now = SystemClock.elapsedRealtime()
        if (seekPending && now - sampledAt < 1200L) return
        val observed = runCatching { current.currentPosition }.getOrNull() ?: return
        if (observed < 0) return
        seekPending = false
        positionMs = observed.coerceAtMost(durationMs)
        sampledAt = now
    }

    private val noisyReceiver=object:android.content.BroadcastReceiver(){override fun onReceive(context:Context,intent:android.content.Intent){if(intent.action==android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY)pauseMusic()}}
    init { androidx.core.content.ContextCompat.registerReceiver(app,noisyReceiver,android.content.IntentFilter(android.media.AudioManager.ACTION_AUDIO_BECOMING_NOISY),androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED) }
    var currentMessage by mutableStateOf<VolnaMessage?>(null)
        private set
    val isMusic: Boolean get() = currentMessage?.let { nativeIsMusic(it) } == true
    private var queue = emptyList<VolnaMessage>()
    private var playbackToken = ""
    var voiceVolume by mutableStateOf(nativeVoiceGain(prefs.getFloat("voice_volume", 1f)))
        private set
    var voiceAutoplay by mutableStateOf(prefs.getBoolean("voice_autoplay", true))
        private set
    private var neighbors = NativeVoiceNeighbors()

    fun bindVoice(token: String, current: VolnaMessage, upcoming: NativeVoiceNeighbors) {
        if (isMusic || currentMessage !== current) return
        if (playbackToken != token || upcoming.revoked) stop()
        else neighbors = upcoming
    }

    fun stepVoice(direction: Int): Boolean {
        val message = currentMessage ?: return false
        if (isMusic || NativeCalls.state.value.call != null) return false
        val target = when (direction) {
            -1 -> neighbors.previous
            1 -> neighbors.next
            else -> null
        } ?: return false
        if (target.chatId != message.chatId || target.id == message.id) return false
        open(playbackToken, target, 0, true)
        return true
    }

    fun changeVoiceVolume(value: Float) {
        voiceVolume = nativeVoiceGain(value)
        if (!isMusic) runCatching { player?.setVolume(voiceVolume, voiceVolume) }
        prefs.edit().putFloat("voice_volume", voiceVolume).apply()
    }

    fun changeVoiceAutoplay(value: Boolean) {
        voiceAutoplay = value
        prefs.edit().putBoolean("voice_autoplay", value).apply()
    }
    var volume by mutableStateOf(1f)
        private set
    var shuffle by mutableStateOf(false)
        private set
    var repeatMode by mutableStateOf("off")
        private set
    fun setMusicQueue(token: String, messages: List<VolnaMessage>) { playbackToken=token;queue=messages.filter(::nativeIsMusic) }
    fun toggleCurrent() { currentMessage?.let { toggle(playbackToken,it) } }
    fun seekCurrent(fraction: Float) { currentMessage?.let { seek(playbackToken,it,(fraction.coerceIn(0f,1f)*durationMs).toInt()) } }
    fun changeVolume(value: Float) { volume=value.coerceIn(0f,1f);player?.setVolume(volume,volume) }
    fun toggleShuffle() { shuffle=!shuffle }
    fun changeRepeat() { repeatMode=when(repeatMode){"off"->"all";"all"->"one";else->"off"} }
    fun nextMusic(direction: Int=1, completed: Boolean=false) {
        if(NativeCalls.state.value.call!=null)return
        val message=currentMessage?:return
        if(direction<0&&positionMs>3000){seekCurrent(0f);return}
        val next=nativeMusicNext(queue.map{it.id},message.id,direction,shuffle,repeatMode=="all")
        if(next!=null)queue.firstOrNull{it.id==next}?.let{open(playbackToken,it,0,true)}
        else if(completed){playing=false;positionMs=durationMs;ticker?.cancel();releaseFocus()}
    }

    fun toggle(token: String, message: VolnaMessage) {
        if (NativeCalls.state.value.call != null) { onError("Аудиосообщения доступны после завершения звонка"); return }
        if (messageId == message.id && prepared) {
            try { if (playing) pauseMusic() else player?.let(::resume) }
            catch (problem: Exception) { fail(problem) }
        } else if (messageId == message.id && loading) {
            if (playWhenReady) stop() else playWhenReady = true
        } else open(token, message, 0, play = true)
    }
    fun seek(token: String, message: VolnaMessage, milliseconds: Int) {
        if (NativeCalls.state.value.call != null) { onError("Аудиосообщения доступны после завершения звонка"); return }
        if (messageId == message.id && prepared) {
            try { player?.let { seekPrepared(it, milliseconds) } }
            catch (problem: Exception) { fail(problem) }
        } else if (messageId == message.id && loading) { pendingSeek = milliseconds; positionMs = milliseconds }
        else open(token, message, milliseconds, play = false)
    }
    fun changeSpeed() {
        val selectedSpeed=if(isMusic)musicSpeed else speed
        val next = when (selectedSpeed) { 1f -> 1.5f; 1.5f -> 2f; else -> 1f }
        try {
            if (prepared && playing) {
                player?.let { current ->
                    sample(current)
                    current.playbackParams = android.media.PlaybackParams().setPitch(1f).setSpeed(next)
                }
            }
            if(isMusic)musicSpeed=next else speed=next; prefs.edit().putFloat(if(isMusic)"music_speed" else "voice_speed", next).apply()
        } catch (problem: Exception) { onError(problem.message ?: "Не удалось изменить скорость") }
    }
    private fun open(token: String, message: VolnaMessage, seekMs: Int, play: Boolean) {
        stop(clearQueue=false)
        val version = generation
        playbackToken = token
        if (!nativeIsMusic(message)) queue = emptyList()
        currentMessage=message
        messageId = message.id; loading = true
        pendingSeek = seekMs; playWhenReady = play
        load = scope.launch {
            try {
                val audio = NativeVoiceRepository.load(app, token, message, waveform = false)
                if (version != generation) return@launch
                val next = MediaPlayer().also { player = it }
                next.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(if(nativeIsMusic(message))AudioAttributes.CONTENT_TYPE_MUSIC else AudioAttributes.CONTENT_TYPE_SPEECH).build())
                val gain=if(nativeIsMusic(message))volume else voiceVolume
                next.setVolume(gain,gain)
                next.setDataSource(audio.file.absolutePath)
                next.setOnPreparedListener {
                    if (version != generation || player !== it) return@setOnPreparedListener
                    try {
                        prepared = true; loading = false; durationMs = it.duration.coerceAtLeast(0)
                        if (pendingSeek > 0) seekPrepared(it, pendingSeek)
                        if (playWhenReady) resume(it)
                    } catch (problem: Exception) { fail(problem) }
                }
                next.setOnSeekCompleteListener {
                    if (version == generation && player === it) {
                        seekPending = false
                        sampledAt = SystemClock.elapsedRealtime()
                    }
                }
                next.setOnCompletionListener {
                    if (version != generation || player !== it) return@setOnCompletionListener
                    seekPending = false
                    if (isMusic) {
                        if (repeatMode == "one") open(playbackToken, message, 0, true)
                        else nextMusic(completed = true)
                    } else {
                        // Pausing, losing focus and changing chats must never
                        // launch another recording via a late completion.
                        val advance = nativeAdvanceVoice(playing, voiceAutoplay, MainActivity.isVisible,
                            MainActivity.visibleChatId, message.chatId)
                        if (!advance || !stepVoice(1)) stop()
                    }
                }
                next.setOnErrorListener { failed, _, _ -> if (version == generation && player === failed) fail(IllegalStateException("Не удалось воспроизвести аудио")); true }
                next.prepareAsync()
            } catch (cancelled: CancellationException) { throw cancelled }
            catch (problem: Exception) { if (version == generation) fail(problem) }
        }
    }
    private fun startTicker(current: MediaPlayer) {
        ticker?.cancel()
        ticker = scope.launch {
            while (isActive && playing && player === current) {
                sample(current)
                delay(if (isMusic) 100L else 160L)
            }
        }
    }
    private fun fail(problem: Exception) { stop(); onError(problem.message ?: "Не удалось открыть аудио") }
    fun stop(clearQueue: Boolean = true) {
        releaseFocus()
        neighbors = NativeVoiceNeighbors()
        currentMessage=null;if(clearQueue){queue=emptyList();playbackToken=""}
        generation++; load?.cancel(); load = null; ticker?.cancel(); ticker = null
        val old = player; player = null; prepared = false
        old?.setOnPreparedListener(null); old?.setOnCompletionListener(null); old?.setOnErrorListener(null); old?.setOnSeekCompleteListener(null)
        runCatching { old?.release() }
        playing = false; loading = false; messageId = 0; positionMs = 0; durationMs = 0
        pendingSeek = 0; playWhenReady = false; seekPending = false
    }
    fun close() { stop();runCatching{app.unregisterReceiver(noisyReceiver)}; scope.cancel() }
}

@Composable
internal fun NativeVoiceMessage(message: VolnaMessage, token: String, playback: NativeVoicePlayback, onPlay: () -> Unit, transcribing: Boolean, onTranscribe: () -> Unit, isMine: Boolean = false, onRetranscribe: ()->Unit = onTranscribe, onTranscriptConsumed: ()->Unit = {}) {
    val context = androidx.compose.ui.platform.LocalContext.current
    var metadata by remember(message.attachmentId, token) { mutableStateOf<NativeVoiceData?>(null) }
    var showTranscript by remember(message.id,token) { mutableStateOf(false) }
    var requestedTranscript by remember(message.id,token) { mutableStateOf(false) }
    var localTranscript by remember(message.id,token) { mutableStateOf<String?>(null) }
    val selected = playback.messageId == message.id
    val ready = selected && playback.durationMs > 0
    LaunchedEffect(message.attachmentId, token, ready) {
        if (metadata != null || !ready && message.attachmentSize > 5L * 1024 * 1024) return@LaunchedEffect
        if (!ready) delay(150) // Skip recordings scrolled past during a fling.
        try { metadata = NativeVoiceRepository.load(context, token, message) }
        catch (cancelled: CancellationException) { throw cancelled }
        catch (_: Exception) { /* Play can retry. Re-read metadata once the player is prepared. */ }
    }
    DisposableEffect(message.id,token) { onDispose { onTranscriptConsumed() } }
    LaunchedEffect(message.transcript) { if (requestedTranscript && !message.transcript.isNullOrBlank()) { localTranscript=message.transcript;showTranscript = true; requestedTranscript = false;onTranscriptConsumed() } }
    val duration = if (ready) playback.durationMs else metadata?.durationMs ?: 0
    val wave = metadata?.wave?.takeIf { it.isNotEmpty() } ?: emptyVoiceWave
    val accent = Accent
    val waveColor = if (isMine) TextMain else accent
    Column(Modifier.fillMaxWidth()) {
        if (!message.attachmentName.orEmpty().startsWith("Голосовое-")) NativeText(message.attachmentName.orEmpty(), fontSize = 11.sp, color = Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Row(Modifier.fillMaxWidth().heightIn(min = 50.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(7.dp)) {
            IconButton(onClick = onPlay, modifier = Modifier.size(42.dp).clip(CircleShape).background(accent)) {
                if (selected && playback.loading) CircularProgressIndicator(Modifier.size(20.dp).semantics { contentDescription = "Отменить загрузку аудио" }, color = Color.White, strokeWidth = 2.dp)
                else Icon(if (selected && playback.playing) Icons.Outlined.Pause else Icons.Outlined.PlayArrow, if (selected && playback.playing) "Пауза" else "Воспроизвести голосовое", tint = Color.White, modifier = Modifier.size(25.dp))
            }
            NativeVoiceScrubber(message, token, playback, selected, duration, wave, waveColor, Modifier.weight(1f))
            if (selected) Box(Modifier.size(36.dp).clip(CircleShape).background(waveColor.copy(alpha = .1f)).clickable(onClickLabel = "Скорость воспроизведения", onClick = playback::changeSpeed), contentAlignment = Alignment.Center) {
                NativeText(if (playback.speed == 1.5f) "1.5×" else "${playback.speed.toInt()}×", color = waveColor, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
            }
            if (message.attachmentName.orEmpty().startsWith("Голосовое-")) Box(Modifier.align(Alignment.Top).padding(top = 2.dp).width(36.dp).height(26.dp).clip(RoundedCornerShape(8.dp)).background(waveColor.copy(alpha = .16f)).semantics { contentDescription = "Расшифровать голосовое" }.clickable(enabled = !transcribing, onClickLabel = "Расшифровать голосовое") {
                if (showTranscript) { showTranscript=false;localTranscript=null;onTranscriptConsumed() } else { requestedTranscript = true; onTranscribe() }
            }, contentAlignment = Alignment.Center) {
                if (transcribing) CircularProgressIndicator(Modifier.size(18.dp), color = waveColor, strokeWidth = 2.dp)
                else Row(verticalAlignment = Alignment.CenterVertically) { Icon(Icons.Outlined.ArrowForward, null, tint = waveColor, modifier = Modifier.size(13.dp)); NativeText("А", color = waveColor, fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
            }
        }
        if (showTranscript && !localTranscript.isNullOrBlank()) NativeText(localTranscript.orEmpty(), color = TextMain, fontSize = 14.sp, lineHeight = 19.sp, modifier = Modifier.fillMaxWidth().padding(top = 8.dp))
    }
}

private val emptyVoiceWave = List(48) { .12f }

@Composable
private fun NativeVoiceScrubber(
    message: VolnaMessage, token: String, playback: NativeVoicePlayback, selected: Boolean,
    duration: Int, wave: List<Float>, color: Color, modifier: Modifier
) {
    val preview = remember(message.id, duration) { mutableFloatStateOf(-1f) }
    val frame = remember(message.id) { mutableIntStateOf(0) }
    val animate = selected && playback.playing && LocalMotionEnabled.current && duration > 0
    LaunchedEffect(animate, message.id) {
        if (animate) while (isActive) withFrameNanos { frame.intValue = playback.displayedPosition() }
    }
    fun seek(fraction: Float) {
        if (duration > 0) playback.seek(token, message, (fraction.coerceIn(0f, 1f) * duration).toInt())
    }
    fun position(): Int = when {
        preview.floatValue >= 0f -> (preview.floatValue * duration).toInt()
        selected -> playback.positionMs.coerceIn(0, duration)
        else -> 0
    }
    // Changes to the animation invalidate only drawing. Recompose the time
    // label at second boundaries, rather than the whole message on every tick.
    val seconds by remember(message.id, duration, selected, playback) {
        derivedStateOf { position() / 1000 }
    }
    val total = remember(duration) { if (duration > 0) nativeVoiceTime(duration) else "—:—" }
    val elapsed = remember(seconds) { nativeVoiceTime(seconds * 1000) }
    val dragging by remember(preview) { derivedStateOf { preview.floatValue >= 0f } }
    Column(modifier) {
        Spacer(Modifier.fillMaxWidth().height(32.dp)
            .semantics {
                contentDescription = "Перемотка голосового"
                progressBarRangeInfo = if (duration > 0) ProgressBarRangeInfo(position().toFloat() / duration, 0f..1f)
                    else ProgressBarRangeInfo.Indeterminate
                if (duration > 0) setProgress { fraction ->
                    if (!fraction.isFinite()) false else { seek(fraction); true }
                }
            }
            .pointerInput(message.id, duration, token) {
                if (duration > 0) detectTapGestures { seek(nativeVoiceFraction(it.x, size.width)) }
            }
            .pointerInput(message.id, duration, token) {
                if (duration > 0) {
                    try {
                        detectHorizontalDragGestures(
                            onDragStart = { preview.floatValue = nativeVoiceFraction(it.x, size.width) },
                            onDragEnd = {
                                if (preview.floatValue >= 0f) seek(preview.floatValue)
                                preview.floatValue = -1f
                            },
                            onDragCancel = { preview.floatValue = -1f }
                        ) { change, _ ->
                            change.consume()
                            preview.floatValue = nativeVoiceFraction(change.position.x, size.width)
                        }
                    } finally { preview.floatValue = -1f }
                }
            }
            .drawWithCache {
                val peaks = nativeVoicePeaks(wave, (size.width / 4.dp.toPx()).toInt())
                val step = size.width / peaks.size
                val stroke = Stroke(width = 2.4.dp.toPx().coerceAtMost(step * .65f), cap = StrokeCap.Round)
                val center = size.height / 2
                val shape = Path()
                peaks.forEachIndexed { index, peak ->
                    val x = step * (index + .5f)
                    val half = (peak * 11.dp.toPx()).coerceAtLeast(.75.dp.toPx())
                    shape.moveTo(x, center - half)
                    shape.lineTo(x, center + half)
                }
                val unplayed = color.copy(alpha = .37f)
                onDrawBehind {
                    drawPath(shape, unplayed, style = stroke)
                    val fraction = when {
                        duration <= 0 -> 0f
                        preview.floatValue >= 0f -> preview.floatValue
                        animate -> frame.intValue.toFloat() / duration
                        else -> position().toFloat() / duration
                    }.coerceIn(0f, 1f)
                    val x = size.width * fraction
                    if (x > 0f) clipRect(right = x) { drawPath(shape, color, style = stroke) }
                    if (preview.floatValue >= 0f || selected && fraction > 0f && fraction < 1f) {
                        drawCircle(color, if (preview.floatValue >= 0f) 5.dp.toPx() else 2.5.dp.toPx(), Offset(x, center))
                    }
                }
            })
        NativeText(if (dragging || selected && (seconds > 0 || playback.playing && duration > 0)) "$elapsed / $total" else total,
            color = Muted, fontSize = 11.sp, maxLines = 1)
    }
}
