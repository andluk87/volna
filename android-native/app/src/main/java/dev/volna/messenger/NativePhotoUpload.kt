package dev.volna.messenger

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.graphics.Matrix
import android.os.Build
import androidx.exifinterface.media.ExifInterface
import kotlinx.coroutines.ensureActive
import java.io.File
import java.io.RandomAccessFile
import kotlin.coroutines.coroutineContext
import kotlin.math.roundToInt

internal const val nativeAttachmentLimit = 20L * 1024 * 1024
internal const val nativePhotoInputLimit = 30L * 1024 * 1024
internal const val nativeChatPhotoEdge = 2560

internal data class NativeUploadPayload(val file: File, val name: String, val mime: String, val length: Long)

/** Inspect headers only. An animated file must not turn into a single, still frame. */
internal fun nativeAnimationMime(source: File): String? = RandomAccessFile(source, "r").use { input ->
    if (input.length() < 12) return@use null
    when (input.readInt()) {
        0x47494638 -> "image/gif"
        0x52494646 -> {
            input.skipBytes(4)
            if (input.readInt() == 0x57454250 && input.length() >= 21 && input.readInt() == 0x56503858) {
                input.skipBytes(4)
                if (input.readUnsignedByte() and 2 != 0) return@use "image/webp"
            }
            null
        }
        0x89504E47.toInt() -> {
            if (input.readInt() != 0x0D0A1A0A) return@use null
            while (input.length() - input.filePointer >= 12) {
                val length = input.readInt()
                when (input.readInt()) {
                    0x6163544C -> return@use "image/png" // acTL precedes the first IDAT
                    0x49444154, 0x49454E44 -> break
                }
                if (length < 0 || length > input.length() - input.filePointer - 4) break
                input.seek(input.filePointer + length + 4)
            }
            null
        }
        else -> null
    }
}

private fun scaleFor(width: Int, height: Int, edge: Int): Float {
    require(width > 0 && height > 0 && width.toLong() * height <= 100_000_000L) {
        "Не удалось прочитать фото. Попробуйте отправить его как файл."
    }
    return minOf(1f, edge.toFloat() / maxOf(width, height))
}

private fun decodeChatPhoto(source: File, edge: Int): Bitmap {
    if (Build.VERSION.SDK_INT >= 28) {
        try {
            // ImageDecoder applies all EXIF transforms before returning the scaled bitmap.
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(source)) { decoder, info, _ ->
                val w = info.size.width
                val h = info.size.height
                val scale = scaleFor(w, h, edge)
                decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                decoder.setTargetSize((w * scale).roundToInt().coerceAtLeast(1), (h * scale).roundToInt().coerceAtLeast(1))
            }
        } catch (_: java.io.IOException) {
            // A device's file decoder may not support this encoding. The bounded
            // BitmapFactory path below can still read JPEG, PNG and static WebP.
        }
    }
    val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(source.path, opts)
    scaleFor(opts.outWidth, opts.outHeight, edge)
    val orientation = ExifInterface(source)
    opts.inJustDecodeBounds = false
    val longest = maxOf(opts.outWidth, opts.outHeight)
    var sample = Integer.highestOneBit((longest / edge).coerceAtLeast(1))
    val pixelBudget = if (edge <= 1600) 5_000_000L else 12_000_000L
    while (opts.outWidth.toLong() * opts.outHeight / sample / sample > pixelBudget) sample *= 2
    opts.inSampleSize = sample
    // Scale during decoding so a 3072px shot can retain 2560px of detail
    // instead of dropping straight to the next power-of-two sample (1536px).
    if (longest > edge * sample) {
        opts.inScaled = true
        opts.inDensity = longest
        opts.inTargetDensity = edge * sample
    }
    val decoded = BitmapFactory.decodeFile(source.path, opts) ?: error("Не удалось прочитать фото")
    if (!orientation.isFlipped && orientation.rotationDegrees == 0) return decoded
    val matrix = Matrix().apply {
        if (orientation.isFlipped) postScale(-1f, 1f)
        postRotate(orientation.rotationDegrees.toFloat())
    }
    return try { Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true) }
    finally { decoded.recycle() }
}

private fun photoVersion(source: File, extension: String) = File(source.parentFile, source.name + ".photo." + extension)

internal fun existingNativePhoto(source: File): File? {
    for (extension in listOf("jpg", "png", "webp")) {
        val ready = photoVersion(source, extension)
        if (ready.length() in 1..nativeAttachmentLimit) return ready
    }
    return null
}

/** Only private, immutable outbox copies reach here. Reuse an atomic conversion after a restart. */
internal suspend fun nativeUploadPayload(attachment: NativeSelectedAttachment, voice: File? = null): NativeUploadPayload {
    val source = voice ?: File(requireNotNull(attachment.uri.path))
    val length = source.length()
    require(length > 0) { "Не удалось прочитать вложение" }
    fun original(mime: String): NativeUploadPayload {
        require(length <= nativeAttachmentLimit) { "Максимальный размер файла — 20 МБ" }
        return NativeUploadPayload(source, attachment.name, mime, length)
    }
    if (!attachment.optimizePhoto) return original(attachment.mime)
    nativeAnimationMime(source)?.let { return original(it) }
    fun converted(file: File): NativeUploadPayload {
        val name = attachment.name.substringBeforeLast('.').ifBlank { "Фото" } + "." + file.extension
        return NativeUploadPayload(file, name, if (file.extension == "jpg") "image/jpeg" else "image/" + file.extension, file.length())
    }
    existingNativePhoto(source)?.let { return converted(it) }

    val edge = if (Runtime.getRuntime().maxMemory() < 192L * 1024 * 1024) 1600 else nativeChatPhotoEdge
    val bitmap = decodeChatPhoto(source, edge)
    val temporary = photoVersion(source, "part")
    try {
        coroutineContext.ensureActive()
        val lossless = attachment.mime == "image/png" && bitmap.width * bitmap.height <= 2_500_000
        val extension = when {
            lossless -> "png"
            bitmap.hasAlpha() || attachment.mime == "image/webp" -> "webp"
            else -> "jpg"
        }
        @Suppress("DEPRECATION")
        val format = when (extension) {
            "webp" -> if (Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY else Bitmap.CompressFormat.WEBP
            "png" -> Bitmap.CompressFormat.PNG
            else -> Bitmap.CompressFormat.JPEG
        }
        fun encode(quality: Int) = temporary.outputStream().use { out ->
            check(bitmap.compress(format, quality, out)) { "Не удалось обработать фото" }
        }
        encode(if (extension == "jpg") 91 else 94)
        coroutineContext.ensureActive()
        if (extension == "jpg" && temporary.length() > 3L * 1024 * 1024) encode(83)
        require(temporary.length() in 1..nativeAttachmentLimit) { "После обработки фото больше 20 МБ" }
        val destination = photoVersion(source, extension)
        check(temporary.renameTo(destination)) { "Не удалось сохранить обработанное фото" }
        return converted(destination)
    } finally {
        bitmap.recycle()
        temporary.delete()
    }
}
