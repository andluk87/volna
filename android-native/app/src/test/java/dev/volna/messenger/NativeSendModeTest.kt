package dev.volna.messenger

import android.app.Application
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], application = Application::class)
class NativeSendModeTest {
    @Test fun queuedMessageKeepsQuoteEmojiEffectAndSilentFlagAfterRestart() {
        val quote = NativeReplyQuote("вариант", 12)
        val original = NativePendingMessage(12, 31, "Хорошо", 5L, silent = true, effect = "🔥", quote = quote)
        val retry = NativePendingMessage.read(JSONObject(original.json().toString()))
        assertEquals(original, retry)
        val legacy = original.json().also { it.remove("silent"); it.remove("quote"); it.remove("effect") }
        val fallback = NativePendingMessage.read(legacy)
        assertFalse(fallback.silent)
        assertNull(fallback.effect)
        assertNull(fallback.quote)
    }

    @Test fun quoteOffsetsUseUtf16AndCannotCutAnEmoji() {
        val source = "👍🏽 да!"
        assertNull(nativeReplySelection(source, 0, 1))
        assertNull(nativeReplySelection(source, 0, 2))
        assertEquals(NativeReplyQuote("да", 5), nativeReplySelection(source, 7, 5))
        assertNull(nativeReplySelection(source, 4, 5))
        assertNull(nativeReplySelection("я".repeat(1025), 0, 1025))
    }

    @Test fun savedSearchSeparatesTagsAndTextAndPreservesEscaping() {
        assertEquals("q=a%26b&tag=%F0%9F%94%A5&before=11", nativeSearchParams("ТЕГ:🔥  a&b", 11, true))
        assertEquals("q=&tag=%F0%9F%94%A5", nativeSearchParams("тег:🔥", null, true))
        assertFalse(nativeSearchParams("тег:🔥", null, false).contains("&tag="))
        assertFalse(nativeSearchParams("тег:работа", null, true).contains("&tag="))
        assertEquals("q=x", nativeSearchParams("x", null, false))
    }

    @Test fun serverRevisionAndEffectArePreservedInHistory() {
        val api = NativeApi("http://127.0.0.1")
        val parsed = api.parseMessage(JSONObject().put("id",25).put("chat_id",314)
            .put("effect","🎉").put("silent",1).put("sync_revision",19))
        assertEquals(19L, parsed.revision)
        assertEquals("🎉", parsed.effect)
        assertTrue(parsed.silent)
        assertEquals(parsed, NativeCodec.message(NativeCodec.message(parsed)))
    }
}
