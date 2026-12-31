package dev.volna.messenger

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageShader
import androidx.compose.ui.graphics.ShaderBrush
import androidx.compose.ui.graphics.TileMode
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import androidx.core.graphics.PathParser

private val avatarColors = listOf(
    0xFFFF986C to 0xFFEB5555, 0xFFFFC155 to 0xFFF08A3E,
    0xFFB494FF to 0xFF815BDB, 0xFF81D96E to 0xFF3EB565,
    0xFF5ADDD2 to 0xFF2CAAC6, 0xFF61C6FF to 0xFF3689E0,
    0xFFFF91B9 to 0xFFE86094
)

internal fun avatarGradient(seed: Long): Brush {
    val index = kotlin.math.abs((seed % avatarColors.size).toInt())
    val (top, bottom) = avatarColors[index]
    return Brush.verticalGradient(listOf(Color(top), Color(bottom)))
}

private val nameSpaces = Regex("\\s+")
internal fun nativeInitials(name: String): String {
    val parts = name.trim().split(nameSpaces).filter(String::isNotBlank)
    if (parts.isEmpty()) return "В"
    // Read a Unicode code point so a supplementary character never leaves a lone surrogate.
    fun initial(part: String) = String(Character.toChars(Character.toUpperCase(part.codePointAt(0))))
    return initial(parts.first()) + if (parts.size > 1) initial(parts.last()) else ""
}

internal fun classicWallpaper(night: Boolean) = NativeWallpaper(
    type = "pattern",
    colors = if (night) listOf(0xFF152534, 0xFF101D2C, 0xFF192B3E)
        else listOf(0xFFB4DBB1, 0xFFDAE4A4, 0xFF9ED9C0),
    pattern = "sketches", patternOpacity = if (night) .14f else .20f
)

@Composable
internal fun NativeChatWallpaper(modifier: Modifier = Modifier, scroll: () -> Float = { 0f }) {
    val appearance = LocalNativeAppearance.current
    val current = LocalThemeVariant.current.wallpaper
    val wallpaper = when {
        appearance.design != null -> current
        appearance.background == "plain" -> classicWallpaper(Panel.luminance() < .5f)
        else -> NativeWallpaper(colors = listOf(ChatBackground.toArgb().toLong() and 0xFFFFFFFFL))
    }
    // The usual static wallpaper never observes list position during a fling.
    val parallax = wallpaper.type == "image" && wallpaper.motion && LocalMotionEnabled.current
    NativeWallpaperView(wallpaper, modifier, if (parallax) scroll() else 0f)
}

// One small repeatable vector tile. Rasterize the outlines once, independent of list scroll.
private fun sketchTile(px: Int): Brush {
    val bitmap = Bitmap.createBitmap(px, px, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.scale(px / 192f, px / 192f)
    val ink = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = android.graphics.Color.WHITE
        strokeWidth = 1.45f
        strokeJoin = Paint.Join.ROUND
        strokeCap = Paint.Cap.ROUND
        style = Paint.Style.STROKE
    }
    fun sketch(x: Float, y: Float, tilt: Float, data: String) {
        canvas.save()
        canvas.translate(x, y)
        canvas.rotate(tilt)
        PathParser.createPathFromPathData(data)?.let { canvas.drawPath(it, ink) }
        canvas.restore()
    }
    // Wave, crescent, camera and orbit.
    sketch(21f, 20f, -22f, "M-14,4 Q-9,8 -5,2 Q1,-10 9,-4 Q4,-4 5,1 Q6,6 14,3 M-11,9 Q-5,12 0,7 Q6,12 12,8")
    sketch(70f, 22f, 14f, "M-2,-12 A12,12 0,1 0 11,5 Q-5,8 -2,-12 Z M7,-11 V-4 M3.5,-7.5 H10.5")
    sketch(113f, 23f, 17f, "M-11,-7 H-5 L-3,-11 H4 L6,-7 H11 Q14,-7 14,-4 V7 Q14,10 11,10 H-11 Q-14,10 -14,7 V-4 Q-14,-7 -11,-7 Z M5,1 A5,5 0,1 1 -5,1 A5,5 0,1 1 5,1 M9,-3 H10")
    sketch(164f, 22f, -34f, "M11,0 A11,11 0,1 1 -11,0 A11,11 0,1 1 11,0 M-11,-3 C-32,3 30,5 11,-3 M-5,-5 H-3")
    // Sail, smile, notes and heart.
    sketch(31f, 69f, 14f, "M-13,5 H13 L8,11 H-7 Z M-2,1 V-13 L-11,1 Z M2,-9 V1 H10 Z")
    sketch(88f, 66f, -12f, "M12,0 A12,12 0,1 1 -12,0 A12,12 0,1 1 12,0 M-4,-4 V-2 M4,-4 V-2 M-6,3 Q0,10 6,3")
    sketch(134f, 62f, 18f, "M-5,6 V-10 L9,-13 V3 M-5,-5 L9,-8 M-5,6 A4,3 0,1 1 -13,6 A4,3 0,1 1 -5,6 M9,3 A4,3 0,1 1 1,3 A4,3 0,1 1 9,3")
    sketch(176f, 70f, -16f, "M0,10 C-22,-4 -5,-14 0,-6 C6,-14 21,-4 0,10 Z")
    // Cup, comet, cat and a speech balloon.
    sketch(17f, 119f, -11f, "M-10,-5 H7 Q7,10 -2,10 Q-10,10 -10,-5 Z M7,-3 C15,-5 13,5 6,4 M-5,-9 Q-7,-11 -4,-14 M1,-9 Q-1,-11 2,-14")
    sketch(63f, 113f, 13f, "M4,-12 L7,-6 L14,-5 L9,0 L10,7 L4,4 L-2,7 L-1,0 L-6,-5 L1,-6 Z M-7,1 L-14,8 M-6,6 L-12,12")
    sketch(110f, 120f, 10f, "M-10,-11 L-5,-6 Q0,-8 5,-6 L11,-11 L11,1 Q12,11 0,11 Q-12,11 -11,1 Z M-5,0 V1 M5,0 V1 M-2,4 Q0,7 2,4 M8,4 L14,3 M-8,4 L-14,3")
    sketch(161f, 114f, -18f, "M-7,8 L-10,13 L-1,10 C20,10 16,-12 0,-12 C-16,-12 -16,5 -7,8 Z M-6,-1 H-5 M0,-1 H1 M6,-1 H7")
    sketch(36f, 166f, -14f, "M-13,-8 L-9,11 H9 L13,-8 L5,-2 L0,-12 L-5,-2 Z M-9,6 H9")
    sketch(82f, 164f, 15f, "M-13,7 A14,14 0,0 1 13,7 H-13 M-8,7 A8,8 0,0 1 8,7 M0,-10 V-14 M-9,-7 L-12,-10 M9,-7 L12,-10")
    sketch(129f, 164f, -24f, "M-12,-2 L0,-13 L12,-2 L0,9 Z M0,-13 V9 M-11,-2 H11 M0,9 Q-3,16 5,14")
    sketch(175f, 165f, 20f, "M-11,1 Q-7,-8 -4,-1 Q0,7 4,-1 Q8,-8 11,1 M-11,7 Q-7,-2 -4,5 Q0,13 4,5 Q8,-2 11,7")
    for (i in 0..3) for (j in 0..3) {
        val x = i * 48f + 6f
        val y = j * 48f + 45f
        if ((i + j) % 2 == 0) sketch(x, y, 15f, "M-3,0 H3 M0,-3 V3")
        else canvas.drawCircle(x, y, 1.7f, ink)
        canvas.drawCircle(x + 27f, y - 2f, .85f, ink)
    }
    return ShaderBrush(ImageShader(bitmap.asImageBitmap(), TileMode.Repeated, TileMode.Repeated))
}

@Composable
internal fun NativeSketchPattern(color: Color, modifier: Modifier) {
    val px = with(LocalDensity.current) { 192.dp.roundToPx().coerceIn(96, 768) }
    val tile = remember(px) { sketchTile(px) }
    val filter = androidx.compose.ui.graphics.ColorFilter.tint(color)
    Box(modifier.drawBehind { drawRect(brush = tile, colorFilter = filter) })
}
