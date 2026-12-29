import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {build} from '../client/node_modules/esbuild/lib/main.js';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';

// Bundle the real component in memory, without a running API, TURN server or microphone.
const {outputFiles}=await build({
  bundle:true,write:false,format:'esm',loader:{'.css':'empty'},define:{'import.meta.env.VITE_API_URL':'""'},
  stdin:{resolveDir:fileURLToPath(new URL('../client/src/',import.meta.url)),loader:'jsx',contents:`
    import React,{createRef} from 'react';
    import {createRoot} from 'react-dom/client';
    import Calls from './Calls';
    window.engine=createRef();
    createRoot(document.querySelector('main')).render(<Calls ref={engine} token="test" accountId={1} onError={e=>errors.push(e)}/>);
  `}
});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
try {
  for(const desktop of [false,true]){
    const page=await browser.newPage(),uncaught=[];
    page.setDefaultTimeout(4000);
    page.on('pageerror',e=>uncaught.push(e.message));
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:'<main></main>'}));
    await page.goto('http://127.0.0.1/');
    await page.evaluate(desktop=>{
      if(desktop)window.volnaDesktop={platform:'win32',callState:async()=>{},onShowCall:()=>()=>{}};
      window.errors=[];window.ends=[];window.prompts=[];window.serverCall=null;window.starts=[];
      window.start=id=>{starts.push(engine.current.start({id}));};
      window.signal=type=>dispatchEvent(new CustomEvent('volna-media-event',{detail:{type}}));
      navigator.mediaDevices.getUserMedia=()=>new Promise((resolve,reject)=>prompts.push({resolve,reject}));
      window.fetch=async(path,{body})=>{
        const data=body&&JSON.parse(body);
        if(path.endsWith('/diagnostics'))return Response.json({ok:true});
        if(path.includes('/config?'))return Response.json({relayConfigured:true,iceServers:[{urls:'turn:127.0.0.1'}]});
        if(path.endsWith('/start'))serverCall={id:String(data.chat_id).repeat(32),status:'preparing',incoming:false,peer:{name:'Caller'}};
        if(path.endsWith('/accept'))serverCall={...serverCall,status:'connecting'};
        if(path.endsWith('/end')){ends.push([path.split('/').at(-2),data.end_reason]);serverCall=null;return Response.json({ok:true});}
        return Response.json(serverCall);
      };
    },desktop);
    await page.addScriptTag({type:'module',content:outputFiles[0].text});
    await page.waitForFunction(()=>window.engine?.current);

    await page.evaluate(()=>start(1));
    await page.waitForFunction(()=>prompts.length===1);
    await page.getByRole('button',{name:'Завершить звонок',exact:true}).click();
    await page.evaluate(()=>start(2));
    await page.waitForFunction(()=>prompts.length===2);
    await page.evaluate(async()=>{prompts[0].reject(new DOMException('late denial','NotAllowedError'));await starts[0];});
    assert.deepEqual(await page.evaluate(()=>ends),[['1'.repeat(32),'user_hangup']],'late microphone rejection ended a newer call');
    assert.deepEqual(await page.evaluate(()=>errors),[]);
    assert.ok(await page.evaluate(()=>engine.current.isBusy()));

    // AbortError may also come from the browser while this call is still current.
    await page.evaluate(async()=>{prompts[1].reject(new DOMException('device error','AbortError'));await starts[1];});
    assert.deepEqual(await page.evaluate(()=>ends.at(-1)),['2'.repeat(32),'start_error']);
    assert.equal(await page.evaluate(()=>engine.current.isBusy()),false);
    assert.equal(await page.evaluate(()=>errors.length),1);

    // Answer and then receive a remote hangup before the permission prompt resolves.
    await page.evaluate(()=>{
      errors.length=0;
      serverCall={id:'3'.repeat(32),incoming:true,status:'ringing',ring_received:true,peer:{name:'Callee'}};
      signal('call.invited');
    });
    await page.getByRole('button',{name:'Принять звонок',exact:true}).click();
    await page.waitForFunction(()=>prompts.length===3);
    await page.evaluate(()=>{serverCall=null;signal('call.ended');});
    await page.getByRole('dialog').waitFor({state:'hidden'});
    await page.evaluate(()=>{
      window.stopped=0;
      prompts[2].resolve({getTracks:()=>[{stop(){stopped++;}}]});
    });
    await page.waitForFunction(()=>stopped===1);
    assert.deepEqual(await page.evaluate(()=>errors),[]);
    assert.equal(await page.evaluate(()=>ends.length),2,'no second hangup after remote cancellation');
    // A second screen picker can leave the first stream capturing after hangup.
    await page.evaluate(()=>{
      window.pickers=[];
      navigator.mediaDevices.getDisplayMedia=()=>new Promise(resolve=>pickers.push(resolve));
      window.RTCPeerConnection=class {
        constructor(){window.pc=this;}
        connectionState='new';
        iceGatheringState='complete';
        sender={track:null,async replaceTrack(track){this.track=track;}};
        getTransceivers(){return [{receiver:{track:{kind:'video'}},sender:this.sender,currentDirection:'sendrecv'}];}
        getSenders(){return [this.sender];}
        addTransceiver(){}
        async createOffer(){return {type:'offer',sdp:'v=0'};}
        async setLocalDescription(description){this.localDescription={...description,toJSON:()=>description};}
        close(){this.connectionState='closed';}
      };
      start(4);
    });
    await page.waitForFunction(()=>prompts.length===4);
    await page.evaluate(async()=>{
      prompts[3].resolve(new MediaStream());
      await starts[2];
      pc.connectionState='connected';
      pc.onconnectionstatechange();
    });
    await page.getByRole('button',{name:'Включить камеру',exact:true}).click();
    await page.waitForFunction(()=>prompts.length===5);
    await page.evaluate(()=>{
      window.cameraStream=document.createElement('canvas').captureStream();
      prompts[4].resolve(cameraStream);
    });
    await page.getByRole('button',{name:'Выключить камеру',exact:true}).waitFor();
    const share=page.getByRole('button',{name:'Показать экран',exact:true});
    await share.click();
    await share.click();
    assert.equal(await page.evaluate(()=>pickers.length),1);
    await page.evaluate(()=>{
      window.capture=document.createElement('canvas').captureStream();
      pickers[0](capture);
    });
    await page.getByRole('button',{name:'Остановить демонстрацию экрана'}).waitFor();
    await page.waitForFunction(()=>pc.sender.track===capture.getVideoTracks()[0]);
    assert.equal(await page.evaluate(()=>cameraStream.getVideoTracks()[0].readyState),'ended');
    await page.getByRole('button',{name:'Завершить звонок',exact:true}).click();
    assert.equal(await page.evaluate(()=>capture.getVideoTracks()[0].readyState),'ended');
    assert.deepEqual(uncaught,[]);
    await page.close();
  }
  console.log('PASS Web and Windows renderer: cancellation, late microphone permission, browser abort, remote hangup during setup, camera and screen capture cleanup');
}finally{await browser.close();}
