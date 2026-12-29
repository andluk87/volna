import {callCandidateSummary} from './call-stats.mjs';
/** Full gathering may wait for an unreachable alternate TURN route despite a ready relay. */
export function relayGatherDecision({complete,relays,quietMs,elapsedMs,timeoutMs=10000,settleMs=200}){
 if(complete)return 'complete';
 if(relays>0&&quietMs>=settleMs)return 'relay_ready';
 if(elapsedMs>=timeoutMs)return 'timeout';
 return null;
}
export async function gatherRelayCandidates(pc,{now=()=>performance.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms)),timeoutMs=10000,settleMs=200,pollMs=40,restart=false}={}){
 const started=now();let lastCount=0,changed=started,awaitingRestart=restart;
 for(;;){
  const current=now(),summary=callCandidateSummary(pc.localDescription?.sdp);
  if(summary.relay_count!==lastCount){lastCount=summary.relay_count;changed=current;}
  // After setLocalDescription for an ICE restart, Chromium may still report
  // the previous generation's complete state while the new SDP is empty.
  const complete=pc.iceGatheringState==='complete';
  if(!complete||lastCount>0||current-started>=settleMs)awaitingRestart=false;
  const reason=pc.signalingState==='closed'?'peer_closed':relayGatherDecision({complete:complete&&!awaitingRestart,relays:lastCount,quietMs:current-changed,elapsedMs:current-started,timeoutMs,settleMs});
  if(reason)return {...summary,elapsed_ms:Math.round(current-started),gather_exit:reason};
  await sleep(pollMs);
 }
}
