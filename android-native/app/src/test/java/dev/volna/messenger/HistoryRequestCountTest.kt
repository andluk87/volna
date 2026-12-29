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
            val local=cachedNativeMedia(context,"test",row,api)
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
