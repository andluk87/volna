package dev.volna.messenger
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Test
class NativeMediaWindowTest {
 private fun message(id: Long, chat: Long = 1, mime: String = "image/png")=VolnaMessage(id,1,"Автор","Подпись $id","2026-10-26T12:00:00Z",false,"$id.png",attachmentId=id.toString().padStart(48,'a'),attachmentMime=mime,chatId=chat)
 @Test fun aroundReplacesSparseSeedsAndCursorPagesKeepCurrentIdAndBothMediaTypes()=runBlocking {
  val calls=mutableListOf<Pair<String,String?>>()
  val repo=NativeMediaWindow(message(85),listOf(message(1),message(85),message(200),message(300,2)),"test",NativeApi("https://example.invalid")){direction,cursor->
   calls.add(direction to cursor)
   when(direction){"around"->NativeMediaPage(listOf(message(84),message(85),message(86,mime="video/mp4")),"left","right",true,true);"before"->NativeMediaPage(listOf(message(82),message(83),message(84)),null,"unused",false,true);else->NativeMediaPage(listOf(message(86,mime="video/mp4"),message(87)),"unused",null,true,false)}
  }
  repo.load();assertEquals(listOf(84L,85L,86L),repo.items.map{it.id});assertEquals(85L,repo.current!!.id)
  repo.load("before");repo.load("after");assertEquals(listOf(82L,83L,84L,85L,86L,87L),repo.items.map{it.id});assertEquals(85L,repo.current!!.id);assertTrue(repo.complete);assertEquals(listOf("around" to null,"before" to "left","after" to "right"),calls)
  repo.remove(85);assertEquals(86L,repo.current!!.id);repo.update(message(86).copy(deleted=true));assertEquals(87L,repo.current!!.id)
 }
 @Test fun lostAccessClearsLoadedMediaAndOfflineKeepsTheSeed()=runBlocking {
  val denied=NativeMediaWindow(message(2),emptyList(),"test",NativeApi("https://example.invalid")){_,_->throw NativeApiException(403,"Denied")};denied.load();assertTrue(denied.denied);assertTrue(denied.items.isEmpty())
  val offline=NativeMediaWindow(message(2),listOf(message(1)),"test",NativeApi("https://example.invalid")){_,_->throw java.io.IOException("Offline")};offline.load();assertFalse(offline.denied);assertEquals(2,offline.items.size);assertEquals(2L,offline.current!!.id)
 }
 @Test fun albumScopeNeverIncludesOtherMessagesOrLiveMedia()=runBlocking {
  val first=message(1).copy(albumId="album");val second=message(2).copy(albumId="album");val other=message(3).copy(albumId="other")
  val repo=NativeMediaWindow(first,listOf(first,second,other),"test",NativeApi("https://example.invalid"),scopeAlbum=true){_,_->NativeMediaPage(listOf(first,second),null,null,false,false)}
  assertEquals(listOf(1L,2L),repo.items.map{it.id});repo.load();repo.update(other);assertEquals(listOf(1L,2L),repo.items.map{it.id});assertTrue(repo.complete)
 }
 @Test fun liveMaskSurvivesOlderPageAndSelectedItemFollowsAlbumReorder() = runBlocking {
  val first = message(7).copy(albumId = "album", albumOrder = 2)
  val second = message(9, mime = "video/mp4").copy(albumId = "album", albumOrder = 1)
  lateinit var window: NativeMediaWindow
  window = NativeMediaWindow(first, listOf(first, message(8), second), "test", NativeApi("https://example.invalid")) { _, _ ->
   window.update(first.copy(mediaSpoiler = true))
   NativeMediaPage(listOf(first, message(8), second), "before", "after", true, true)
  }
  window.load()
  assertTrue(window.current!!.mediaSpoiler)
  assertEquals(listOf(9L, 8L, 7L), window.items.map { it.id })
  assertEquals("before", window.before)
  assertEquals("after", window.after)
  window.update(second.copy(albumOrder = 3))
  assertEquals(7L, window.selected)
  assertEquals(0, window.index)
  assertEquals(listOf(7L, 8L, 9L), window.items.map { it.id })
 }

 @Test fun accessRevokedWhilePageLoadsCannotResurrectMedia() = runBlocking {
  lateinit var window: NativeMediaWindow
  window = NativeMediaWindow(message(1), emptyList(), "test", NativeApi("https://example.invalid")) { _, _ ->
   window.deny()
   NativeMediaPage(listOf(message(1)), null, null, false, false)
  }
  window.load()
  window.update(message(2))
  assertTrue(window.denied)
  assertTrue(window.items.isEmpty())
 }

 @Test fun hiddenPhotosAreNeverSpeculativelyFetchedByViewerOrHistory() {
  val photos = (1L..5L).map { message(it).copy(attachmentSize = 1024, mediaSpoiler = it == 2L || it == 4L) }
  assertTrue(nativeViewerNeighbors(photos, 2).isEmpty())
  val rows = photos.map { NativeChatEvent(listOf(it)) }
  assertEquals(listOf(1L, 5L), nativeUpcomingPhotos(rows, 2, 2).map { it.id })
 }

 @Test fun revealsDoNotCrossAttachmentsOrChatsAndLiveEditsRevokeThem() {
  val mask = NativeSpoilers()
  val original = message(9).copy(mediaSpoiler = true)
  assertTrue(mask.hidden(original))
  mask.reveal(original)
  assertFalse(mask.hidden(original))
  assertTrue(mask.hidden(original.copy(attachmentId = "other")))
  assertTrue(mask.hidden(original.copy(chatId = 2)))
  assertTrue(mask.hidden(original.copy(id = 10)))
  mask.update(original.copy(mediaSpoiler = false))
  assertFalse(mask.hidden(original))
  mask.update(original)
  assertTrue(mask.hidden(original.copy(mediaSpoiler = false)))
  mask.reveal(original)
  mask.update(original.copy(deleted = true, attachmentId = null))
  assertTrue(mask.hidden(original))
  mask.reveal(original)
  mask.reset()
  assertTrue(mask.hidden(original))
 }

 @Test fun panBoundsPreventPortraitImagesFromBeingDraggedIntoBlankSpace() {
  assertEquals(0f,nativePanLimit(400f,800f,.25f,2f).x,.01f);assertEquals(400f,nativePanLimit(400f,800f,.25f,2f).y,.01f)
 }
}
