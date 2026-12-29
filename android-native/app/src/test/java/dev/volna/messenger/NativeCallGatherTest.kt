package dev.volna.messenger
import org.junit.Test
import org.junit.Assert.*
class NativeCallGatherTest {
 @Test fun readyRelayDoesNotWaitForAnUnreachableAlternate(){
  assertNull(nativeRelayGatherDecision(false,2,199,500))
  assertEquals("relay_ready",nativeRelayGatherDecision(false,2,200,501))
 }
 @Test fun noRelayKeepsTheOriginalBoundAndCompleteReturnsImmediately(){
  assertNull(nativeRelayGatherDecision(false,0,5000,5000))
  assertEquals("timeout",nativeRelayGatherDecision(false,0,10000,10000))
  assertEquals("complete",nativeRelayGatherDecision(true,0,0,1))
 }

 @Test fun previousCompleteIsIgnoredOnlyDuringTheFirstRestartPolls() {
  assertNull(nativeRelayGatherDecision(true, 0, 0, 0, restartPending = true))
  assertNull(nativeRelayGatherDecision(true, 0, 160, 160, restartPending = true))
  assertEquals("complete", nativeRelayGatherDecision(true, 0, 200, 200, restartPending = true))
  assertEquals("complete", nativeRelayGatherDecision(true, 1, 0, 80, restartPending = true))
  assertEquals("complete", nativeRelayGatherDecision(true, 0, 80, 80, restartPending = false))
 }
}
