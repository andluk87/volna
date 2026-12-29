import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {build} from '../client/node_modules/esbuild/lib/main.js';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';

// For a mandatory relay test use a disposable loopback coturn with --use-auth-secret.
// Set VOLNA_TEST_TURN_PORT and VOLNA_TEST_TURN_SECRET for that test instance only.
// Never reuse deployment credentials. The browser receives a short-lived password.
const {VOLNA_TEST_TURN_PORT:port,VOLNA_TEST_TURN_SECRET:secret,...browserEnv}=process.env;
let iceServers=null;
if(port!==undefined||secret!==undefined){
  if(!secret||!/^\d+$/.test(port)||Number(port)<1||Number(port)>65535){
    throw Error('Set both VOLNA_TEST_TURN_PORT and VOLNA_TEST_TURN_SECRET for the local TURN test.');
  }
  const username=`${Math.floor(Date.now()/1000)+300}:volna-qa-${process.pid}`;
  const credential=createHmac('sha1',secret).update(username).digest('base64');
  iceServers=[{urls:['udp','tcp'].map(protocol=>`turn:127.0.0.1:${port}?transport=${protocol}`),username,credential}];
}

// Serve the test modules in memory. Do not start the app, contact its API or use real accounts.
const {outputFiles}=await build({
  bundle:true,write:false,format:'esm',
  stdin:{resolveDir:fileURLToPath(new URL('../client/src/',import.meta.url)),contents:`
    export {CallRecovery} from './call-recovery.mjs';
    export {callRtcConfig} from './call-rtc-config.mjs';
    export {gatherRelayCandidates} from './call-gather.mjs';
    export {callSafetyCode} from '../../shared/call-safety.mjs';
  `}
});
const browser=await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,env:browserEnv,
  args:['--no-sandbox','--autoplay-policy=no-user-gesture-required','--disable-features=WebRtcHideLocalIpsWithMdns','--allow-loopback-in-peer-connection']
});
try{
  const page=await browser.newPage();
  await page.route('**/*',route=>route.fulfill(route.request().url()==='http://127.0.0.1/call-test.js'
    ?{contentType:'text/javascript',body:outputFiles[0].text}
    :{contentType:'text/html',body:'<main></main>'}));
  await page.goto('http://127.0.0.1/');
  const result=await page.evaluate(async iceServers=>{
    const {CallRecovery,callRtcConfig,gatherRelayCandidates,callSafetyCode}=await import('/call-test.js');
    const config=iceServers?callRtcConfig({iceServers}):{};
    const a=new RTCPeerConnection(config),b=new RTCPeerConnection(config);
    const ctx=new AudioContext(),dst=ctx.createMediaStreamDestination(),tone=ctx.createOscillator();
    tone.connect(dst);tone.start();await ctx.resume();
    const track=dst.stream.getAudioTracks()[0];a.addTrack(track,dst.stream);b.addTrack(track,dst.stream);
    const gather=async (pc,options)=>{
      const summary=await gatherRelayCandidates(pc,options);
      if(iceServers&&(!summary.relay_count||summary.host_count||summary.srflx_count||summary.prflx_count)){
        throw Error('Expected only relay candidates from local TURN during negotiation');
      }
    };
    let left,right,epoch=0,requested=false,reconnecting=false,offer,answer,failure;
    const reported=new Set(),id='a'.repeat(32);
    const snapshot=incoming=>({id,incoming,status:'active',media_reporting:true,restart_generation:epoch,restart_requested:requested,reconnecting,offer:incoming?offer:undefined,answer:incoming?undefined:answer});
    // Only signaling is simulated. Both peer connections, ICE, audio and RTP stats are real.
    const make=(pc,incoming)=>new CallRecovery({
      pc,getCall:()=>incoming?right:left,
      request:async(path,data)=>{
        if(path.endsWith('/ice-restart')){
          reconnecting=true;
          if(data.description){offer=data.description;epoch++;answer=null;requested=false;reported.clear();}
          else requested=true;
        }
        if(path.endsWith('/answer'))answer=data.description;
        if(path.endsWith('/media-state')){reported.add(incoming);if(reported.size===2)reconnecting=false;}
        left=snapshot(false);right=snapshot(true);return incoming?right:left;
      },
      onCall:c=>{if(incoming)right=c;else left=c;},
      onPhase:()=>{},onFailure:e=>{failure=e;},onSafety:()=>{},isCurrent:()=>true,device:id,gather
    });
    const ra=make(a,false),rb=make(b,true);
    const wait=async (fn,stage)=>{
      const start=Date.now();
      while(!await fn()){
        if(failure)throw Error(failure);
        if(Date.now()-start>12000)throw Error('Timeout waiting for '+stage);
        await new Promise(r=>setTimeout(r,50));
      }
    };
    const connected=()=>a.connectionState==='connected'&&b.connectionState==='connected';
    const stats=async pc=>{
      const report=await pc.getStats(),rows=[...report.values()];
      const transport=rows.find(x=>x.type==='transport'&&x.selectedCandidatePairId);
      const pair=report.get(transport?.selectedCandidatePairId);
      const local=report.get(pair?.localCandidateId);
      const packets=rows.filter(x=>x.type==='inbound-rtp'&&x.kind==='audio').reduce((n,x)=>n+(x.packetsReceived||0),0);
      return {packets,relay:local?.candidateType==='relay'};
    };
    async function verifyAudio(){
      const before=await Promise.all([stats(a),stats(b)]);
      await wait(async()=>{
        const now=await Promise.all([stats(a),stats(b)]);
        return connected()&&now.every((value,i)=>value.packets>before[i].packets&&(!iceServers||value.relay));
      },'two-way audio'+(iceServers?' on the relay pair':''));
    }
    const ufrag=pc=>pc.localDescription.sdp.match(/^a=ice-ufrag:(.+)/m)[1];
    try{
      await a.setLocalDescription(await a.createOffer());await gather(a);
      await b.setRemoteDescription(a.localDescription);await b.setLocalDescription(await b.createAnswer());await gather(b);
      await a.setRemoteDescription(b.localDescription);
      if(!iceServers&&![a,b].some(pc=>pc.localDescription.sdp.includes('a=candidate:')))return {unavailable:true};
      await wait(connected,'initial connection');await verifyAudio();
      offer=a.localDescription.toJSON();answer=b.localDescription.toJSON();left=snapshot(false);right=snapshot(true);
      const before=[ufrag(a),ufrag(b)];
      await rb.disconnected();await ra.sync(left);await rb.sync(right);await ra.sync(left);
      await wait(connected,'reconnection');
      await rb.sync(right);await ra.sync(left);await rb.sync(right);
      await verifyAudio();
      const codeA=await callSafetyCode(id,a.localDescription.sdp,a.remoteDescription.sdp);
      const codeB=await callSafetyCode(id,b.localDescription.sdp,b.remoteDescription.sdp);
      return {epoch,changed:before[0]!==ufrag(a)&&before[1]!==ufrag(b),matching:!!codeA&&codeA===codeB,reconnecting,failure};
    }finally{ra.dispose();rb.dispose();a.close();b.close();track.stop();tone.stop();await ctx.close();}
  },iceServers);
  if(result.unavailable)console.log('SKIP real ICE restart: Chromium exposes no ICE candidates. Configure local TURN to require a relay test.');
  else{
    assert.equal(result.epoch,1);
    assert.ok(result.changed,'ICE credentials did not change on both peers');
    assert.ok(result.matching,'DTLS safety codes must match');
    assert.equal(result.reconnecting,false);
    assert.equal(result.failure,undefined);
    console.log(`PASS real two-peer ICE restart${iceServers?' via local TURN (relay only)':''}: new ICE credentials, matching safety code, two-way audio before and after restart`);
  }
}finally{await browser.close();}
