package dev.volna.messenger

import android.app.Application
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.drawable.BitmapDrawable
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.unit.*
import coil.Coil
import coil.ImageLoader
import coil.decode.DataSource
import coil.intercept.Interceptor
import coil.request.ImageResult
import coil.request.SuccessResult
import org.junit.*
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.util.concurrent.ConcurrentHashMap

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], qualifiers = "w400dp-h850dp-mdpi", application = Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NativeMediaAlbumUiTest {
    @get:Rule val compose = createEmptyComposeRule()
    private lateinit var activity: ActivityController<ComponentActivity>
    private lateinit var previous: ImageLoader
    private lateinit var loader: ImageLoader
    private val loaded = ConcurrentHashMap.newKeySet<String>()
    private val opened = mutableListOf<Long>()
    private val photos = (0..3).map { index -> VolnaMessage(10L + index, 1, "Иван", "", "2026-10-15T12:30:00Z", false, "Фото ${index + 1}",
        attachmentId = ('a' + index).toString().repeat(48), attachmentMime = "image/jpeg", albumId = "album") }

    @Before fun start() {
        activity = Robolectric.buildActivity(ComponentActivity::class.java).setup().visible()
        val context = activity.get()
        previous = Coil.imageLoader(context)
        loader = ImageLoader.Builder(context).allowHardware(false).memoryCache(null).diskCache(null).components {
            add(object : Interceptor {
                override suspend fun intercept(chain: Interceptor.Chain): ImageResult {
                    val path = chain.request.data.toString()
                    if (!path.contains("/api/files/")) return chain.proceed(chain.request)
                    val index = photos.indexOfFirst { path.endsWith(it.attachmentId!!) }.coerceAtLeast(0)
                    val bitmap = Bitmap.createBitmap(500, 350, Bitmap.Config.ARGB_8888)
                    val canvas = Canvas(bitmap)
                    canvas.drawColor(listOf(0xFFB6DCC8, 0xFFAACCEA, 0xFFE9BDA8, 0xFFD0B9EA)[index].toInt())
                    val paint = Paint().apply { color = android.graphics.Color.WHITE; textSize = 100f; textAlign = Paint.Align.CENTER }
                    canvas.drawText("${index + 1}", 250f, 210f, paint)
                    loaded.add(path)
                    return SuccessResult(BitmapDrawable(context.resources, bitmap), chain.request, DataSource.MEMORY)
                }
            })
        }.build()
        Coil.setImageLoader(loader)
    }
    @After fun close() { compose.runOnUiThread { activity.pause().stop().destroy() }; Coil.setImageLoader(previous); loader.shutdown() }
    private fun content(messages: List<VolnaMessage> = photos, dark: Boolean = true, own: Boolean = true, timeOnTap: Boolean = false) {
        compose.runOnUiThread { activity.get().setContent {
            val context = LocalContext.current
            val voice = remember { NativeVoicePlayback(context) {} }
            NativeSpoilerScope("", messages.first().chatId) {
                NativeEmojiProvider { VolnaTheme(NativeAppearance(theme = if (dark) "dark" else "light", timeOnTap = timeOnTap)) {
                    Box(Modifier.width(360.dp).background(Ink).padding(vertical = 8.dp)) {
                        MessageBubble(messages.first(), messages, own, true, false, false, false, false,
                            {}, {}, {}, {}, { _, _, _ -> }, {}, voice, "", { opened.add(it.id) }, false, false, 1,
                            false, false, {}, {}, {}, false, {}, true)
                    }
                } }
            }
        } }
        compose.waitForIdle()
        compose.waitUntil(5000) { loaded.size >= messages.count { !it.mediaSpoiler } }
        compose.waitForIdle()
    }
    private fun screenshot(name: String) { compose.runOnUiThread {
        val view = activity.get().window.decorView
        val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
        view.draw(Canvas(bitmap))
        val file = File("build/reports/media-album/$name.png").apply { parentFile!!.mkdirs() }
        file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }; bitmap.recycle()
    } }
    @Test fun cachedHistoryFitsBubblesToPortraitAndLandscapeWithoutBarsCroppingOrNetwork() {
        val context = activity.get()
        NativeCredentials.initialize(context)
        val token = "local-history"
        val rows = photos.take(2).mapIndexed { index, photo ->
            val message = photo.copy(chatId = 123, albumId = null, attachmentName = "view-$index.png", attachmentMime = "image/png")
            val file = nativeMediaFile(context, token, message)
            file.parentFile!!.mkdirs()
            val picture = if (index == 0) Bitmap.createBitmap(480, 960, Bitmap.Config.ARGB_8888)
                else Bitmap.createBitmap(960, 480, Bitmap.Config.ARGB_8888)
            val canvas = Canvas(picture)
            canvas.drawColor(0xFF2F76BC.toInt())
            val paint = Paint().apply { color = 0xFFFFB648.toInt() }
            canvas.drawRect(0f, 0f, picture.width.toFloat(), picture.height / 5f, paint)
            paint.color = 0xFF35B79B.toInt()
            canvas.drawRect(0f, picture.height * .8f, picture.width.toFloat(), picture.height.toFloat(), paint)
            file.outputStream().use { picture.compress(Bitmap.CompressFormat.PNG, 100, it) }
            picture.recycle()
            message
        }
        compose.runOnUiThread {
            context.setContent {
                val voice = remember { NativeVoicePlayback(context) {} }
                NativeEmojiProvider { VolnaTheme(NativeAppearance(theme = "dark")) {
                    androidx.compose.foundation.layout.Column(Modifier.width(360.dp).background(Ink)) {
                        rows.forEachIndexed { index, row ->
                            MessageBubble(row, listOf(row), index == 0, true, false, false, false, false,
                                {}, {}, {}, {}, { _, _, _ -> }, {}, voice, token, { opened.add(it.id) }, false, false, 1,
                                false, false, {}, {}, {}, false, {}, true)
                        }
                    }
                } }
            }
        }
        compose.waitUntil(10_000) {
            compose.onAllNodesWithContentDescription("view-1.png", useUnmergedTree = true)
                .fetchSemanticsNodes().isNotEmpty()
        }
        compose.waitUntil(10_000) {
            // The async Coil result posts to the paused Android main looper.
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
            val frames = rows.map {
                compose.onNodeWithTag("message-media-${it.id}", true).getUnclippedBoundsInRoot()
            }
            if (kotlin.math.abs(frames.first().height.value - 2 * frames.first().width.value) > 2f ||
                kotlin.math.abs(frames.last().width.value - 2 * frames.last().height.value) > 2f) return@waitUntil false
            var visible = false
            compose.runOnUiThread {
                val view = context.findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0)
                val image = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
                view.draw(Canvas(image))
                // The mdpi fixture has one pixel per dp. Check all four edges
                // inside the visible frame so a fixed 4:3 mat or a crop both fail.
                visible = frames.all { frame ->
                    val x = ((frame.left.value + frame.right.value) / 2).toInt()
                    val y = ((frame.top.value + frame.bottom.value) / 2).toInt()
                    image.getPixel(frame.left.value.toInt() + 4, y) == 0xFF2F76BC.toInt() &&
                        image.getPixel(frame.right.value.toInt() - 4, y) == 0xFF2F76BC.toInt() &&
                        image.getPixel(x, frame.top.value.toInt() + 4) == 0xFFFFB648.toInt() &&
                        image.getPixel(x, frame.bottom.value.toInt() - 4) == 0xFF35B79B.toInt()
                }
                image.recycle()
            }
            visible
        }
        assertTrue(loaded.isEmpty())
        compose.onNodeWithContentDescription("view-0.png", useUnmergedTree = true).performTouchInput { click() }
        compose.runOnIdle { assertEquals(listOf(10L), opened) }
        screenshot("cached-history-fit")
    }

    @Test fun mixedSpoilersRevealOnlyTheTappedTileBeforeOpeningIt() {
        content(photos.mapIndexed { i, photo -> photo.copy(
            mediaSpoiler = i != 3,
            attachmentMime = if (i == 1) "video/mp4" else "image/jpeg",
            albumOrder = 3 - i
        ) }, own = false)
        val hero = compose.onNodeWithTag("album-item-13", true).getUnclippedBoundsInRoot()
        assertTrue(hero.width > compose.onNodeWithTag("album-item-10", true).getUnclippedBoundsInRoot().width)
        compose.onNodeWithTag("media-spoiler-11", true).assertIsDisplayed()
        compose.onNodeWithTag("media-spoiler-10", true).assertIsDisplayed()
        assertTrue(loaded.single().endsWith(photos[3].attachmentId!!))
        screenshot("spoilers-mixed")
        compose.onNodeWithTag("album-item-11").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("media-spoiler-11", true).assertDoesNotExist()
        compose.waitUntil(5000) { loaded.size == 2 }
        compose.onNodeWithTag("media-spoiler-10", true).assertIsDisplayed()
        assertTrue(loaded.any { it.endsWith(photos[1].attachmentId!!) })
        compose.runOnIdle { assertTrue(opened.isEmpty()) }
        compose.onNodeWithTag("album-item-11").performClick()
        compose.runOnIdle { assertEquals(listOf(11L), opened) }
    }

    @Test fun singleSpoilerStartsHiddenForAuthorToo() {
        content(listOf(photos.first().copy(mediaSpoiler = true)))
        compose.onNodeWithTag("media-spoiler-10", true).assertIsDisplayed()
        assertTrue(loaded.isEmpty())
        compose.onNodeWithContentDescription("Показать скрытое вложение").performClick()
        compose.waitForIdle()
        compose.onNodeWithTag("media-spoiler-10", true).assertDoesNotExist()
        compose.waitUntil(5000) { loaded.size == 1 }
        compose.runOnIdle { assertTrue(opened.isEmpty()) }
    }

    @Test fun fourPhotosUseHeroAndThreeThumbnailsWithOneOverlaidStamp() {
        content()
        val hero = compose.onNodeWithTag("album-item-10", true).getUnclippedBoundsInRoot()
        val thumbs = (11L..13L).map { compose.onNodeWithTag("album-item-$it", true).getUnclippedBoundsInRoot() }
        assertTrue(hero.width > thumbs.first().width * 2.8f)
        assertTrue(thumbs.all { it.top > hero.bottom })
        assertTrue(thumbs.map { it.top }.distinct().size == 1)
        val media = compose.onNodeWithTag("message-media-10", true).getUnclippedBoundsInRoot()
        val stamp = compose.onNodeWithTag("media-stamp-10", true).getUnclippedBoundsInRoot()
        val bubble = compose.onNodeWithTag("message-bubble-10", true).getUnclippedBoundsInRoot()
        assertTrue(stamp.bottom < media.bottom && stamp.right < media.right && stamp.top > thumbs.first().top)
        assertEquals(media.bottom.value, bubble.bottom.value, 1f)
        compose.onAllNodesWithContentDescription("Доставлено").assertCountEquals(1)
        screenshot("four-photos-dark")
    }
    @Test fun photoGapsShowTheChatBackgroundEvenWithCaptions() {
        content(photos.mapIndexed { index, m -> if (index == 0) m.copy(text = "Подпись") else m })
        val a = compose.onNodeWithTag("album-item-11", true).getUnclippedBoundsInRoot()
        val b = compose.onNodeWithTag("album-item-12", true).getUnclippedBoundsInRoot()
        compose.runOnUiThread {
            val view = activity.get().findViewById<android.view.ViewGroup>(android.R.id.content).getChildAt(0)
            val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
            view.draw(Canvas(bitmap))
            val gap = bitmap.getPixel(((a.right.value+b.left.value)/2).toInt(), ((a.top.value+a.bottom.value)/2).toInt())
            assertEquals(bitmap.getPixel(0, 2), gap)
            bitmap.recycle()
        }
    }
    @Test fun singlePhotoHasTimeInsideImageWithoutASeparateFooter() {
        content(listOf(photos.first()))
        val media = compose.onNodeWithTag("message-media-10", true).getUnclippedBoundsInRoot()
        val stamp = compose.onNodeWithTag("media-stamp-10", true).getUnclippedBoundsInRoot()
        val bubble = compose.onNodeWithTag("message-bubble-10", true).getUnclippedBoundsInRoot()
        assertTrue(stamp.bottom < media.bottom)
        assertEquals(media.bottom.value, bubble.bottom.value, 1f)
        screenshot("single-photo")
    }
    @Test fun captionsStayBelowMediaAndUseOneCommonTimestamp() {
        content(photos.mapIndexed { index, message -> if (index == 0) message.copy(text = "Подпись к альбому") else message })
        compose.onNodeWithText("Подпись к альбому").assertIsDisplayed()
        compose.onNodeWithTag("media-stamp-10", true).assertDoesNotExist()
        compose.onAllNodesWithContentDescription("Доставлено").assertCountEquals(1)
        val media = compose.onNodeWithTag("message-media-10", true).getUnclippedBoundsInRoot()
        val tick = compose.onNodeWithContentDescription("Доставлено", useUnmergedTree = true).getUnclippedBoundsInRoot()
        assertTrue(tick.top >= media.bottom)
        screenshot("with-caption")
    }
    @Test fun everyCellOpensItsOwnPhotoAndLongPressKeepsItsTarget() {
        content()
        for (id in 10L..13L) compose.onNodeWithTag("album-item-$id").performClick()
        compose.runOnIdle { assertEquals(listOf(10L, 11L, 12L, 13L), opened) }
        compose.onNodeWithTag("album-item-12").performTouchInput { longClick() }
        compose.onNodeWithText("Открыть или сохранить").performScrollTo().performClick()
        compose.runOnIdle { assertEquals(12L, opened.last()) }
    }
    @Test fun incomingLightAlbumKeepsTimeReadableOnTheImage() {
        content(dark = false, own = false)
        compose.onNodeWithTag("media-stamp-10", true).assertIsDisplayed()
        compose.onAllNodesWithContentDescription("Доставлено").assertCountEquals(0)
        screenshot("four-photos-light")
    }
    @Test fun timeOnTapCanBeRevealedWithoutOpeningThePhoto() {
        content(own = false, timeOnTap = true)
        compose.onNodeWithTag("media-stamp-10", true).assertDoesNotExist()
        compose.onNodeWithContentDescription("Показать время сообщения").performClick()
        compose.onNodeWithTag("media-stamp-10", true).assertIsDisplayed()
        compose.runOnIdle { assertTrue(opened.isEmpty()) }
    }
}
