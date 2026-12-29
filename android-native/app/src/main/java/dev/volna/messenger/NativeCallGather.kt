package dev.volna.messenger

internal fun nativeRelayGatherDecision(complete:Boolean,relays:Int,quietMs:Long,elapsedMs:Long,restartPending:Boolean=false):String? = when {
    // Previous ICE generation may still report COMPLETE just after setLocalDescription.
    complete && (!restartPending || relays > 0 || elapsedMs >= 200L) -> "complete"
    relays>0&&quietMs>=200L -> "relay_ready"
    elapsedMs>=10000L -> "timeout"
    else -> null
}
