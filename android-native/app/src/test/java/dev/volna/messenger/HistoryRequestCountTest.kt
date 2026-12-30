package dev.volna.messenger
import android.app.Application
import android.os.Looper
import org.robolectric.Shadows.shadowOf
import android.graphics.Bitmap
import coil.ImageLoader
import coil.request.SuccessResult
import java.net.ServerSocket
import java.io.ByteArrayOutputStream
import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.*
import kotlin.concurrent.thread
import org.junit.*
import org.junit.runner.RunWith
import org.robolectric.RuntimeEnvironment
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[35], application=Application::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class HistoryRequestCountTest {
 @Test fun httpPreviewAndOriginalStaySeparateAndFullServerFallbackIsReused() {
    val context = RuntimeEnvironment.getApplication()
    NativeCredentials.initialize(context)
    val token = "preview-roundtrip"
    val id = "b".repeat(48)
    val original = ByteArray(192 * 1024) { (it % 239).toByte() }
    val thumbnail = ByteArray(4096) { (it % 191).toByte() }
    val row = VolnaMessage(177L, 1L, "Test", "", "", false, "image.jpg", id, "image/jpeg",
        attachmentSize = original.size.toLong(), chatId = 772L)
    val requests = CopyOnWriteArrayList<String>()
    val server = ServerSocket(0, 8, java.net.InetAddress.getByName("127.0.0.1"))
    val api = NativeApi("http://127.0.0.1:${server.localPort}")
    thread(isDaemon = true) {
        try {
            while (!server.isClosed) server.accept().use { socket ->
                val input = socket.getInputStream().bufferedReader()
                val path = input.readLine()?.substringAfter("GET ")?.substringBefore(" HTTP") ?: return@use
                while (!input.readLine().isNullOrEmpty()) {}
                requests.add(path)
                val small = path.endsWith("message_id=177&preview=1")
                val bytes = if (small) thumbnail else original
                // 178 simulates an old server, 179 a wrongly tagged response on the original URL.
                val header = if (small || path.endsWith("message_id=179")) "X-Volna-Preview: 1\r\n" else ""
                socket.getOutputStream().apply {
                    write(("HTTP/1.1 200 OK\r\n" + header + "Content-Type: image/jpeg\r\n" +
                        "Content-Length: ${bytes.size}\r\nConnection: close\r\n\r\n").toByteArray())
                    write(bytes)
                    flush()
                }
            }
        } catch (_: java.io.IOException) { /* closed by the test */ }
    }
    try {
        runBlocking {
            withTimeout(15_000) {
                val path = "/api/files/$id?message_id="
                val preview = cachedNativePreview(context, token, row, api, prefetch = true)
                Assert.assertArrayEquals(thumbnail, preview.readBytes())
                Assert.assertFalse(nativeMediaFile(context, token, row).exists())
                Assert.assertEquals(preview, cachedNativePreview(context, token, row, api))
                Assert.assertEquals(listOf(path + "177&preview=1"), requests.toList())
                val full = cachedNativeMedia(context, token, row, api)
                Assert.assertNotEquals(preview, full)
                Assert.assertArrayEquals(original, full.readBytes())
                Assert.assertEquals(full, cachedNativePreview(context, token, row, api))
                val legacy = row.copy(id = 178L)
                val fallback = cachedNativePreview(context, token, legacy, api)
                Assert.assertEquals(nativeMediaFile(context, token, legacy), fallback)
                Assert.assertEquals(fallback, cachedNativeMedia(context, token, legacy, api))
                val wrongHeader = row.copy(id = 179L)
                Assert.assertTrue(runCatching { cachedNativeMedia(context, token, wrongHeader, api) }.isFailure)
                Assert.assertFalse(nativeMediaFile(context, token, wrongHeader).exists())
                val sent = row.copy(id = 180L)
                seedNativeMedia(context, token, sent, full)
                Assert.assertEquals(nativeMediaFile(context, token, sent), cachedNativePreview(context, token, sent, api))
                val document = row.copy(id = 181L, attachmentMime = "application/octet-stream")
                Assert.assertFalse(nativeHasPhotoPreview(document))
                Assert.assertTrue(runCatching { cachedNativePreview(context, token, document, api) }.isFailure)
                Assert.assertEquals(listOf("177&preview=1", "177", "178&preview=1", "179").map { path + it }, requests.toList())
                evictNativeMedia(context, token, row.chatId)
                Assert.assertFalse(preview.exists() || full.exists() || fallback.exists())
            }
        }
    } finally { server.close() }
 }

 @Test fun viewOpenAndReturnToPhoto() {
    val context=RuntimeEnvironment.getApplication()
    NativeCredentials.initialize(context)
    val bytes=ByteArrayOutputStream().also{Bitmap.createBitmap(1200,800,Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG,100,it)}.toByteArray()
    val requests=CopyOnWriteArrayList<String>()
    val server=ServerSocket(0)
    val host="http://127.0.0.1:"+server.localPort
    thread(isDaemon=true){
        try {
            while(!server.isClosed) server.accept().use { socket ->
              val input=socket.getInputStream().bufferedReader()
              val path=input.readLine() ?:return@use
              while(!input.readLine().isNullOrEmpty()) {}
              requests.add(path)
              socket.getOutputStream().apply {
                  write("HTTP/1.1 200 OK\r\nCache-Control: private, no-store\r\nContent-Type: image/png\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray())
                  write(bytes);flush()
              }
            }
        } catch (_:java.net.SocketException) {}
    }
    val id="a".repeat(48)
    val row=VolnaMessage(42L,1L,"Test","","",false,"image.png",id,"image/png",attachmentSize=bytes.size.toLong(),chatId=8L)
    val api=NativeApi(host)
    val loader=ImageLoader.Builder(context).okHttpClient(api.mediaHttp).memoryCache(null).build()
    try {
      val work = CoroutineScope(Dispatchers.IO).async {
         suspend fun history(){
            val local=cachedNativePreview(context,"test",row,api)
            val req=nativeHistoryImageRequest(context,"test",row,local).newBuilder().allowHardware(false).build()
            val result=loader.execute(req)
            if(result is coil.request.ErrorResult)throw result.throwable
            check(result is SuccessResult)
         }
         history()
         check(cachedNativeMedia(context,"test",row,api).readBytes().contentEquals(bytes))
         history()
         Assert.assertEquals(listOf("GET /api/files/$id?message_id=42 HTTP/1.1"), requests.toList())
         val first=nativeMediaFile(context,"test",row)
         val sent=row.copy(id=43L)
         seedNativeMedia(context,"test",sent,first)
         check(cachedNativeMedia(context,"test",sent,api).readBytes().contentEquals(bytes))
         check(first!=nativeMediaFile(context,"second",row))
         check(requests.size == 1)
         evictNativeMedia(context,"test",row.chatId,row.id)
         check(!first.exists())
         check(nativeMediaFile(context,"test",sent).exists())
         history()
         check(requests.size == 2)
         evictNativeMedia(context,"test",row.chatId)
         check(!first.exists() && !nativeMediaFile(context,"test",sent).exists())
      }
      // Coil dispatches image events to Main. Pump Robolectric's main looper
      // while OkHttp and decoding are running on worker threads.
      val end = System.nanoTime() + 15_000_000_000L
      while (!work.isCompleted && System.nanoTime() < end) {
          shadowOf(Looper.getMainLooper()).idle()
          Thread.sleep(10)
      }
      if (!work.isCompleted) { work.cancel(); error("Timed out waiting for image loading") }
      runBlocking { work.await() }
    }finally{server.close();loader.shutdown()}
 }
}
