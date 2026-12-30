import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {readVolume} from './windows-voice.mjs';
import {Icon} from './ui';
import './windows-voice-bar.css';

const stamp=seconds=>[Math.floor(seconds/60),Math.floor(seconds%60)].map(n=>String(n).padStart(2,'0')).join(':');
function description(row){
 if(!row?.created_at)return '';
 const date=new Date(row.created_at);
 return isNaN(date)?'':date.toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
}
function siblings(audio){
 const voices=[...audio.closest('.messages')?.querySelectorAll('.windows-voice audio,.voice-placeholder')||[]];
 const i=voices.indexOf(audio);
 return i<0?[]:[voices[i-1],voices[i+1]];
}
const voiceButton=audio=>audio?.closest('.windows-voice')?.querySelector('.voice-play');
function step(el){
 if(el instanceof HTMLAudioElement){if(el.paused)voiceButton(el)?.click();}
 else el?.click();
}

// Mirror the playing element. The message owns playback, decoding, call
// interruptions and the queue. Seeking never starts a second audio stream.
export default function WindowsVoiceBar({messages=[]}){
 const [audio,setAudio]=useState(null);
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller;
  window.addEventListener('volna-audio-play',event=>{
   const el=event.detail;
   setAudio(el instanceof HTMLAudioElement&&el.closest('.windows-voice')?el:null);
  },{signal});
  window.addEventListener('volna-call-state',event=>{if(event.detail?.active)setAudio(null);},{signal});
  return ()=>controller.abort();
 },[]);
 if(!audio)return null;
 const row=messages.find(m=>String(m.id)===audio.dataset.voiceId);
 return <Playback key={audio.dataset.voiceId} audio={audio} row={row} dismiss={setAudio}/>;
}
function Playback({audio,row,dismiss}){
 const [playing,setPlaying]=useState(!audio.paused),[rate,setRate]=useState(audio.playbackRate);
 const [volume,setVolume]=useState(readVolume),[level,setLevel]=useState(false);
 const volumeBox=useRef(null),clock=useRef(null),position=useRef(null);
 const [prev,next]=siblings(audio);
 useLayoutEffect(()=>{
  const controller=new AbortController(),{signal}=controller;
  const listen=(type,fn)=>audio.addEventListener(type,fn,{signal});
  function paint(){
   const seconds=audio.currentTime||0;
   const length=Number.isFinite(audio.duration)?audio.duration:Number(audio.closest('.windows-voice')?.querySelector('.wave-seek input')?.max)||0;
   const seek=position.current;
   if(!seek)return;
   clock.current.textContent=stamp(seconds);
   seek.max=String(length||1);seek.disabled=!length;
   seek.value=String(seconds);
   seek.style.setProperty('--pos',(length?Math.min(seconds/length,1)*100:0)+'%');
  }
  function forget(){dismiss(current=>current===audio?null:current);}
  if(!audio.isConnected){forget();return;}
  audio.volume=readVolume();
  for(const name of ['timeupdate','durationchange','seeked','loadedmetadata'])listen(name,paint);
  for(const name of ['volna-voice-detach','ended','error'])listen(name,forget);
  listen('play',()=>setPlaying(true));listen('pause',()=>setPlaying(false));
  listen('ratechange',()=>setRate(audio.playbackRate));
  paint();
  return ()=>controller.abort();
 },[audio,dismiss]);
 useEffect(()=>{
  if(!level)return;
  const controller=new AbortController(),{signal}=controller;
  document.addEventListener('pointerdown',e=>{if(!volumeBox.current?.contains(e.target))setLevel(false);},{signal});
  return ()=>controller.abort();
 },[level]);
 return <section className="windows-voice-bar" aria-label="Плеер голосовых сообщений">
  <button type="button" aria-label="Предыдущее голосовое" disabled={!prev} onClick={()=>step(prev)}><Skip back/></button>
  <button type="button" aria-label={playing?'Пауза':'Продолжить воспроизведение'} onClick={()=>voiceButton(audio)?.click()}><Icon name={playing?'pause':'play'}/></button>
  <button type="button" aria-label="Следующее голосовое" disabled={!next} onClick={()=>step(next)}><Skip/></button>
  <button type="button" className="voice-origin" title="Перейти к сообщению" onClick={()=>audio.closest('.windows-voice')?.scrollIntoView({block:'center',behavior:document.documentElement.dataset.animations==='true'?'smooth':'instant'})}>
   <b>{row?.sender_name||'Голосовое сообщение'}</b> {description(row)}
  </button>
  <time ref={clock}/>
  <div ref={volumeBox} onKeyDown={e=>{if(e.key==='Escape'){e.stopPropagation();setLevel(false);volumeBox.current.querySelector('button').focus();}}}>
   <button type="button" aria-expanded={level} aria-label="Громкость голосовых" onClick={()=>setLevel(!level)}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
     <path d="M3 9h4l5-5v16l-5-5H3Z"/><path d={volume?'M15 9q3 3 0 6M18 5q7 7 0 14':'M16 9l6 6m0-6-6 6'}/>
    </svg>
   </button>
   {level&&<input autoFocus aria-label="Уровень громкости" type="range" min="0" max="1" step=".01" value={volume}
    onChange={e=>{const n=e.target.valueAsNumber;audio.volume=n;setVolume(n);try{localStorage.setItem('volna.voiceVolume',String(n));}catch{}}}/>}
  </div>
  <button type="button" aria-label="Скорость голосовых" className="bar-rate" onClick={()=>audio.closest('.windows-voice')?.querySelector('.voice-speed')?.click()}>{rate}×</button>
  <button type="button" aria-label="Закрыть плеер" onClick={()=>{audio.pause();audio.currentTime=0;dismiss(null);}}><Icon name="close"/></button>
  <input type="range" aria-label="Перемотка голосового" ref={position} step=".1" min="0" onChange={e=>{audio.currentTime=e.target.valueAsNumber;}}/>
 </section>;
}
function Skip({back=false}){
 return <svg viewBox="0 0 20 20" fill="currentColor"><path transform={back?'translate(20 0) scale(-1 1)':undefined} d="M2 5Q2 3 4 4L10 9V5Q10 3 12 4L18 9Q19 10 18 11L12 16Q10 17 10 15V11L4 16Q2 17 2 15Z"/></svg>;
}
