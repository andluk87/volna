package dev.volna.messenger

import android.app.Application
import android.net.Uri
import java.io.File
import java.io.RandomAccessFile
import java.net.InetAddress
import java.net.ServerSocket
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import okio.buffer
import okio.source
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeLargeAttachmentTest {
    @Test fun uploadAndDownloadPastTwentyMiBAndReportHtmlProxyErrors() = runBlocking(Dispatchers.IO) {
        val context = RuntimeEnvironment.getApplication()
        NativeCredentials.initialize(context)
        val root = File(context.cacheDir, "large-transfer").apply { mkdirs() }
        val file = File(root, "sample.bin")
        val size = 21L * 1024 * 1024 + 17
        val id = "a".repeat(48)
        RandomAccessFile(file, "rw").use { it.setLength(size) }
        val server = ServerSocket(0, 4, InetAddress.getByName("127.0.0.1"))
        server.soTimeout = 20_000
        val api = NativeApi("http://127.0.0.1:${server.localPort}", 20L)
        val peer = async(Dispatchers.IO) {
            for (step in 0..3) server.accept().use { socket ->
                socket.soTimeout = 20_000
                val input = socket.getInputStream().source().buffer()
                val request = input.readUtf8LineStrict()
                val output = socket.getOutputStream()
                var length = 0L
                while (true) {
                    val header = input.readUtf8LineStrict()
                    if (header.isEmpty()) break
                    if (header.startsWith("Content-Length:", true)) length = header.substringAfter(':').trim().toLong()
                }
                if (step == 0 || step == 3) {
                    assertTrue(request.startsWith("POST /api/uploads "))
                    assertEquals(if (step == 0) size else 1L, length)
                    input.skip(length)
                    val status = if (step == 0) "200 OK" else "413 Payload Too Large"
                    val data = if (step == 0) "{\"id\":\"$id\"}" else "<html>too large</html>"
                    output.write("HTTP/1.1 $status\r\nConnection: close\r\nContent-Length: ${data.length}\r\n\r\n$data".toByteArray())
                } else {
                    assertTrue(request.startsWith("GET /api/files/$id"))
                    output.write("HTTP/1.1 200 OK\r\nConnection: close\r\nContent-Length: $size\r\n\r\n".toByteArray())
                    file.inputStream().use { it.copyTo(output, 65536) }
                }
                output.flush()
            }
        }
        try {
            val selection = NativeSelectedAttachment(Uri.fromFile(file), file.name, "application/octet-stream")
            val payload = nativeUploadPayload(selection)
            assertEquals(id, api.uploadTracked("test", payload) { _, _ -> })
            val download = File(root, "download")
            api.downloadAttachment("test", id, download)
            assertEquals(size, download.length())
            val media = File(root, "media")
            val row = VolnaMessage(42L, 1L, "Test", "", "", false, file.name, id, "video/mp4", attachmentSize = size, chatId = 8L)
            api.downloadMedia("test", row, media)
            assertEquals(size, media.length())
            val failure = runCatching { api.uploadTracked("test", file.name, selection.mime, byteArrayOf(1)) { _, _ -> } }.exceptionOrNull() as NativeApiException
            assertEquals(413, failure.status)
            assertTrue(failure.message.orEmpty().contains("размер"))
            peer.await()
        } finally {
            server.close()
            root.deleteRecursively()
        }
    }
}
