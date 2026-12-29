import React,{useEffect,useRef,useState} from 'react';
import {Icon} from './ui';
import {request} from './api';
import {uploadSize} from './upload-transport.mjs';
import './voice-transcript.css';
import WindowsVoicePlayer from './WindowsVoicePlayer';
const stamp=n=>Number.isFinite(n)?`${Math.floor(n/60)}:${String(Math.floor(n%60)).padStart(2,'0')}`:'0:00';
export default function AudioPlayer(props){
 const {voice,messageId,token}=props;
 /** @type {Window & {volnaDesktop?:{platform?:string}}} */
 const host=typeof window!=='undefined'?window:null;
 const {action,panel}=useVoiceTranscript(messageId,token);
 const controls=voice&&messageId?action:null;
 return <div className="audio-player-wrap">
  {voice&&host?.volnaDesktop?.platform==='win32'
   ?<WindowsVoicePlayer key={props.url} {...props}>{controls}</WindowsVoicePlayer>
   :<BrowserAudioPlayer {...props}>{controls}</BrowserAudioPlayer>}
  {panel}
 </div>;
}

function useVoiceTranscript(messageId,token){
 const [transcript,setTranscript]=useState(''),[transcribing,setTranscribing]=useState(false);
 const [showTranscript,setShowTranscript]=useState(false),[transcriptError,setTranscriptError]=useState('');
 const recognition=useRef(null),generation=useRef(0);

 function clear(){
  setTranscript('');setShowTranscript(false);setTranscribing(false);setTranscriptError('');
 }
 function cancel(){
  generation.current++;
  recognition.current?.abort();
  recognition.current=null;
 }
 useEffect(()=>{clear();return cancel;},[messageId,token]);

 async function transcribe(){
  if(!messageId)return;
  if(showTranscript||transcribing){cancel();clear();return;}
  const id=++generation.current,controller=new AbortController();
  recognition.current=controller;
  setTranscribing(true);setTranscriptError('');
  try{
   const result=await request(`/messages/${messageId}/transcribe`,token,{},controller.signal);
   if(id!==generation.current)return;
   setTranscript(result.transcript||'');setShowTranscript(true);
  }catch(e){
   if(e.name!=='AbortError'&&id===generation.current)setTranscriptError(e.message||'Не удалось распознать аудио.');
  }finally{
   if(id===generation.current){recognition.current=null;setTranscribing(false);}
  }
 }
 const label=transcribing?'Отменить распознавание':showTranscript?'Скрыть расшифровку':'Распознать голосовое';
 return {
  action:<button type="button" className={'transcribe-button '+(transcribing?'is-loading':'')}
    aria-label={label} aria-expanded={showTranscript} onClick={transcribe}>
   {transcribing?<i aria-hidden="true"/>:showTranscript?<Icon name="up"/>:'А'}
  </button>,
  panel:<>
   {showTranscript&&transcript&&<div className="transcript-panel"><p className="transcript-text" aria-live="polite">{transcript}</p></div>}
   {transcriptError&&<small className="transcript-error" role="alert">{transcriptError}</small>}
  </>
 };
}

function BrowserAudioPlayer({url,name='Голосовое сообщение',voice=false,messageId=null,size=0,children}){
 const audio=useRef(null),[playing,setPlaying]=useState(false),[time,setTime]=useState(0),[duration,setDuration]=useState(0),[speed,setSpeed]=useState(()=>{try{const n=Number(localStorage.getItem('volna.voiceSpeed'));return [1,1.5,2].includes(n)?n:1;}catch{return 1;}}),[wave,setWave]=useState([]),[error,setError]=useState('');
 useEffect(()=>{let dead=false,context;const element=audio.current;const stop=e=>{if(e.detail!==element)element?.pause();};const rate=e=>{if([1,1.5,2].includes(e.detail)){setSpeed(e.detail);element.playbackRate=e.detail;}};window.addEventListener('volna-audio-play',stop);window.addEventListener('volna-voice-speed',rate);element.playbackRate=speed;
 (async()=>{try{const blob=await(await fetch(url)).blob();if(blob.size>8*1024*1024)return;context=new AudioContext();const decoded=await context.decodeAudioData(await blob.arrayBuffer());if(dead)return;setDuration(decoded.duration);const data=decoded.getChannelData(0),bars=Array.from({length:48},(_,i)=>{let peak=0;const start=Math.floor(i*data.length/48),end=Math.floor((i+1)*data.length/48);for(let j=start;j<end;j+=Math.max(1,Math.floor((end-start)/100)))peak=Math.max(peak,Math.abs(data[j]));return peak;});const max=Math.max(...bars,.001);setWave(bars.map(x=>Math.max(.07,x/max)));}catch{}finally{context?.close().catch(()=>{});}})();
 return()=>{dead=true;element?.pause();window.removeEventListener('volna-audio-play',stop);window.removeEventListener('volna-voice-speed',rate);};},[url]);
 async function toggle(){try{if(audio.current.paused)await audio.current.play();else audio.current.pause();setError('');}catch{setError('Браузер не воспроизводит этот формат. Скачайте аудио.');}}
 function ended(){setPlaying(false);if(!voice)return;const voices=[...document.querySelectorAll('.messages .voice-player[data-voice="true"] audio')];const index=voices.indexOf(audio.current);const next=voices[index+1];if(index>=0&&next instanceof HTMLAudioElement)next.play().catch(()=>{});}
 return <div className="voice-player" data-voice={voice} data-transcribable={!!(voice&&messageId)}><audio ref={audio} src={url} preload="metadata" onLoadedMetadata={e=>{if(Number.isFinite(e.target.duration))setDuration(e.target.duration);}} onDurationChange={e=>{if(Number.isFinite(e.target.duration))setDuration(e.target.duration);}} onTimeUpdate={e=>setTime(e.target.currentTime)} onPlay={()=>{window.dispatchEvent(new CustomEvent('volna-audio-play',{detail:audio.current}));setPlaying(true);}} onPause={()=>setPlaying(false)} onEnded={ended} onError={()=>setError('Аудио недоступно в этом браузере')}/><button type="button" className="voice-play" aria-label={playing?'Приостановить аудио':'Воспроизвести аудио'} onClick={toggle}><Icon name={playing?'pause':'play'}/></button><div className="voice-body">{!voice&&<strong className="audio-title">{name}</strong>}<div className="wave-seek"><div className={'voice-wave '+(!wave.length?'wave-pending':'')} aria-hidden="true">{(wave.length?wave:Array(48).fill(.12)).map((n,i)=><i key={i} className={i/48<=time/(duration||1)?'played':''} style={{height:`${n*30}px`}}/> )}</div><input aria-label={'Перемотка '+name} type="range" min="0" max={duration||1} step="0.1" value={Math.min(time,duration||1)} disabled={!duration} onChange={e=>{audio.current.currentTime=Number(e.target.value);setTime(Number(e.target.value));}}/></div><small className="voice-duration">{time>0?stamp(time)+' / ':''}{duration?stamp(duration):'0:00'}{size?', '+uploadSize(size):''}</small></div><button type="button" className="voice-speed" aria-label="Скорость воспроизведения" onClick={()=>{const next=({1:1.5,1.5:2,2:1})[speed];setSpeed(next);audio.current.playbackRate=next;window.dispatchEvent(new CustomEvent('volna-voice-speed',{detail:next}));try{localStorage.setItem('volna.voiceSpeed',String(next));}catch{}}}>{speed}×</button>{children}{error&&<small role="alert">{error}</small>}</div>;
}
