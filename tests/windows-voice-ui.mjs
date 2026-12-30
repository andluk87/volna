import assert from 'node:assert/strict';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const dir=await mkdtemp(tmpdir()+'/volna-voice-');
const entry='/src/qa-win-voice.jsx';
const fixture=`
import React,{Profiler,useState} from 'react';
import {createRoot} from 'react-dom/client';
import './style.css';
import './web-layout.css';
import './web-k.css';
import './windows-workspace.css';
import WindowsVoiceBar from './WindowsVoiceBar';
import AudioPlayer from './AudioPlayer';

document.documentElement.dataset.desktop='true';
document.documentElement.dataset.theme='light';
window.volnaDesktop={platform:'win32'};
window.commits=0;
window.autoAttempts=0;

// A silent 12-second PCM recording. No microphone, speech service or user data.
const frames=8000*12,bytes=new ArrayBuffer(44+frames*2),view=new DataView(bytes);
const tag=(offset,s)=>[...s].forEach((ch,i)=>view.setUint8(offset+i,ch.charCodeAt(0)));
tag(0,'RIFF');view.setUint32(4,bytes.byteLength-8,true);tag(8,'WAVEfmt ');
view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);
view.setUint32(24,8000,true);view.setUint32(28,16000,true);
view.setUint16(32,2,true);view.setUint16(34,16,true);tag(36,'data');
view.setUint32(40,frames*2,true);
const url=URL.createObjectURL(new Blob([bytes],{type:'audio/wav'}));
window.audioURL=url;
function Row({id,autoPlay=false}){
 return <article className={'message media-voice '+(id===2?'outgoing':'incoming')}>
  <div className="attachment audio-attachment">
   <AudioPlayer url={url} voice name={'Голосовое-'+id+'.wav'} messageId={id}
     autoPlay={autoPlay} onAutoPlayHandled={()=>window.autoAttempts++} size={bytes.byteLength}/>
  </div>
 </article>;
}
function App(){
 const [loaded,setLoaded]=useState(false),[shown,setShown]=useState(true);
 return <section style={{width:'100%',maxWidth:500}}>
  <WindowsVoiceBar messages={[{id:1,sender_name:'Первый автор'},{id:2,sender_name:'Второй автор'}]}/>
  {shown&&<div className="messages" style={{padding:8}}>
   <Row id={1}/><Row id={2}/>
  </div>}
  {loaded?<Row id={3} autoPlay/>:<button onClick={()=>setLoaded(true)}>Загрузить голосовое</button>}
  <button onClick={()=>setShown(false)}>Закрыть чат</button>
 </section>;
}
createRoot(document.getElementById('root')).render(<React.StrictMode>
 <Profiler id="voice" onRender={()=>window.commits++}><App/></Profiler>
</React.StrictMode>);`;

let browser,vite;
try{
 vite=await createServer({root,configFile:false,envFile:false,cacheDir:dir+'/vite',plugins:[{
  name:'windows-voice-fixture',enforce:'pre',
  resolveId(id){if(id===entry)return root+entry.slice(1);},
  load(id){if(id===root+entry.slice(1))return fixture;},
  configureServer(server){server.middlewares.use('/voice.html',(_,res)=>{
   res.setHeader('Content-Type','text/html');
   res.end('<html lang="ru"><meta charset="utf-8"><div id="root"></div><script type="module" src="'+entry+'"></script></html>');
  });}
 }],server:{host:'127.0.0.1',port:0,watch:null,hmr:false,fs:{allow:[root+'..',dir]}},logLevel:'error'});
 await vite.listen();
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:550,height:520}});
 page.setDefaultTimeout(15000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/voice.html');
 const player=i=>page.locator('.windows-voice').nth(i);
 const ready=async()=>page.waitForFunction(()=>document.querySelectorAll('.windows-voice').length===2&&
  [...document.querySelectorAll('.windows-voice')].every(el=>el.querySelector('input').max==='12'&&el.querySelector('.voice-wave i')?.style.height==='9%'));
 const slider=player(0).getByRole('slider'),speed=player(0).getByRole('button',{name:'Скорость воспроизведения'});
 const play=i=>player(i).getByRole('button',{name:'Воспроизвести аудио'}).click();
 const paused=i=>player(i).locator('audio').evaluate(audio=>audio.paused);
 const position=()=>player(0).locator('audio').evaluate(audio=>audio.currentTime);
 await ready();
 assert.equal(await player(0).locator('.voice-wave i').count(),48);
 assert.ok(await speed.isVisible());
 // WebM recordings can report Infinity until playback ends. The decoded
 // recording still provides a finite seek range.
 await player(0).locator('audio').evaluate(audio=>{
  Object.defineProperty(audio,'duration',{get:()=>Infinity,configurable:true});
  audio.dispatchEvent(new Event('durationchange'));
 });
 assert.equal(await slider.getAttribute('max'),'12');
 assert.ok(await slider.isEnabled());
 await player(0).locator('audio').evaluate(audio=>{
  delete audio.duration;
  audio.play=async()=>{delete audio.play;throw new DOMException('Playback denied','NotAllowedError');};
 });
 await play(0);
 await player(0).getByRole('alert').waitFor();
 assert.ok(await paused(0));
 await play(0);
 await page.waitForFunction(()=>document.querySelector('audio').currentTime>.25);
 assert.equal(await player(0).getByRole('alert').count(),0,'retry clears playback error');
 const progress=await page.evaluate(async()=>{
  const el=document.querySelector('.wave-seek'),before=window.commits,values=new Set();
  for(let n=0;n<18;n++){
   await new Promise(resolve=>requestAnimationFrame(resolve));
   values.add(el.style.getPropertyValue('--voice-progress'));
  }
  return {frames:values.size,commits:window.commits-before};
 });
 assert.ok(progress.frames>=5,'the playhead advances between timeupdate events');
 assert.equal(progress.commits,0,'playback progress must not trigger React renders');
 await player(0).getByRole('button',{name:'Приостановить аудио'}).click();
 const bounds=await slider.boundingBox(),y=bounds.y+bounds.height/2;
 await page.mouse.move(bounds.x+bounds.width*.25,y);await page.mouse.down();
 await page.mouse.move(bounds.x+bounds.width*.75,y,{steps:5});
 assert.ok(await player(0).locator('.voice-preview').isVisible());
 await page.mouse.up();
 assert.ok(Math.abs((await position())-9)<.25,'mouse drag seeks to 75%');
 assert.ok(await paused(0));
 await slider.press('Shift+ArrowLeft');
 assert.ok(Math.abs((await position())-4)<.25);
 await slider.press('ArrowRight');
 assert.ok(Math.abs((await position())-5)<.25);
 await slider.press('Home');assert.equal(await position(),0);
 await speed.click();
 assert.deepEqual(await page.locator('audio').evaluateAll(nodes=>nodes.map(a=>a.playbackRate)),[1.5,1.5]);
 await page.reload();await ready();
 assert.equal(await player(0).locator('audio').evaluate(a=>a.playbackRate),1.5);
 await speed.click();assert.equal(await player(0).locator('audio').evaluate(a=>a.playbackRate),2);
 await speed.click();assert.equal(await player(0).locator('audio').evaluate(a=>a.playbackRate),1);
 await play(0);
 const bar=page.getByRole('region',{name:'Плеер голосовых сообщений'});
 await bar.getByText('Первый автор').waitFor();
 await bar.getByLabel('Громкость голосовых').click();
 await bar.getByLabel('Уровень громкости').fill('0.4');
 await bar.getByLabel('Уровень громкости').press('Escape');
 await bar.getByLabel('Скорость голосовых').click();
 await page.waitForFunction(()=>document.querySelector('audio').playbackRate===1.5);
 await bar.getByLabel('Следующее голосовое').click();
 await bar.getByText('Второй автор').waitFor();
 await bar.getByLabel('Предыдущее голосовое').click();
 await bar.getByText('Первый автор').waitFor();
 await bar.getByLabel('Пауза',{exact:true}).click();
 await bar.getByLabel('Перемотка голосового').fill('4');
 assert.ok(Math.abs((await position())-4)<.25);
 await bar.getByLabel('Продолжить воспроизведение').click();
 await bar.getByLabel('Закрыть плеер').click();
 assert.ok(await paused(0));assert.equal(await position(),0);
 await play(0);await play(1);
 await bar.getByText('Второй автор').waitFor();
 assert.equal(await player(1).locator('audio').evaluate(a=>a.volume),.4);
 await page.waitForFunction(()=>document.querySelector('audio').paused);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('volna-call-state',{detail:{accountId:1,active:true}})));
 assert.ok(await paused(1));
 await bar.waitFor({state:'hidden'});
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('volna-call-state',{detail:{accountId:1,active:false}})));
 await player(0).locator('audio').evaluate(a=>{a.currentTime=11.7;});
 await play(0);
 await page.waitForFunction(()=>document.querySelectorAll('audio')[1].currentTime>0&&!document.querySelectorAll('audio')[1].paused);
 await page.getByText('Загрузить голосовое').click();
 await page.waitForFunction(()=>document.querySelectorAll('audio')[2].currentTime>0);
 assert.ok(await paused(1));
 assert.equal(await page.evaluate(()=>window.autoAttempts),1);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('volna-audio-play',{detail:null})));
 assert.ok(await paused(2));
 await page.setViewportSize({width:320,height:540});
 await page.evaluate(()=>document.documentElement.dataset.theme='dark');
 assert.ok(await player(0).evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.querySelector('input').getBoundingClientRect().width>40));
 if(process.env.VOLNA_VOICE_SCREENSHOTS){
  await mkdir('work/windows-voice',{recursive:true});
  await page.screenshot({path:'work/windows-voice/player.png'});
 }
 await play(0);
 await page.evaluate(()=>window.detached=document.querySelector('audio'));
 await page.getByText('Закрыть чат').click();
 await page.waitForFunction(()=>window.detached.paused&&!window.detached.isConnected);
 assert.deepEqual(errors,[]);
 console.log('PASS Windows voice timeline, seeking, speed, interruptions, autoplay and cleanup',progress);
}finally{
 await browser?.close();await vite?.close();await rm(dir,{recursive:true,force:true});
}
