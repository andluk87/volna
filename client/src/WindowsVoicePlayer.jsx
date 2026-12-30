import React,{useEffect,useRef,useState} from 'react';
import {Icon} from './ui';
import {uploadSize} from './upload-transport.mjs';
import {pendingWave,rates,readVolume,savedVoiceRate,voiceTimeline,voiceWave} from './windows-voice.mjs';
import './windows-voice.css';

function playNext(audio){
 const list=audio.closest('.messages');
 if(!list)return;
 const voices=[...list.querySelectorAll('.voice-player[data-voice="true"] audio,.voice-placeholder')];
 const index=voices.indexOf(audio);
 const next=voices[index+1];
 if(index>=0&&next instanceof HTMLAudioElement){next.volume=readVolume();next.play().catch(()=>{});}
}

export default function WindowsVoicePlayer({url,sourceBlob,name='Голосовое сообщение',messageId,size=0,autoPlay=false,onAutoPlayHandled,children}){
 const audio=useRef(null),slider=useRef(null),clock=useRef(null),preview=useRef(null);
 const [wave,setWave]=useState(pendingWave),[speed,setSpeed]=useState(savedVoiceRate);
 const [playing,setPlaying]=useState(false),[waiting,setWaiting]=useState(false),[error,setError]=useState('');
 const advance=useRef(false),attempted=useRef(false);
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller,element=audio.current;
  const decoded=voiceTimeline(element,slider.current,clock.current,preview.current,signal);
  voiceWave(url,size,signal,sourceBlob).then(data=>{
   if(!data||signal.aborted)return;
   setWave(data.bars);decoded(data.duration);
  }).catch(()=>{}); // Metadata and seeking remain available without a decoded preview.
  function stop(){
   advance.current=false;
   if(!element.paused)element.pause();
  }
  function rate(value){
   if(!rates.includes(value))return;
   element.defaultPlaybackRate=value;
   element.playbackRate=value;
   setSpeed(value);
  }
  element.volume=readVolume();
  rate(savedVoiceRate());
  window.addEventListener('volna-audio-play',e=>{if(e instanceof CustomEvent&&e.detail!==element)stop();},{signal});
  window.addEventListener('volna-call-state',e=>{if(e instanceof CustomEvent&&e.detail?.active)stop();},{signal});
  window.addEventListener('volna-voice-speed',e=>{if(e instanceof CustomEvent)rate(e.detail);},{signal});
  window.addEventListener('storage',e=>{if(e.key==='volna.voiceSpeed')rate(savedVoiceRate());},{signal});
  return()=>{controller.abort();stop();element.dispatchEvent(new Event('volna-voice-detach'));};
 },[url,size]);

 // The attachment decides whether the user explicitly requested playback.
 // Defer one microtask so a StrictMode setup/cleanup cycle cannot consume it.
 useEffect(()=>{
  if(!autoPlay||attempted.current)return;
  let active=true;
  queueMicrotask(()=>{
   if(!active||!audio.current)return;
   attempted.current=true;
   if(audio.current.paused)toggle();
   onAutoPlayHandled?.();
  });
  return()=>{active=false;};
 },[autoPlay,onAutoPlayHandled]);

 async function toggle(){
  const element=audio.current;
  if(!element.paused&&!element.error){element.pause();return;}
  setError('');
  if(element.error)element.load();
  element.volume=readVolume();
  try{await element.play();}
  catch(e){
   if(e.name!=='AbortError'&&element===audio.current){
    setWaiting(false);
    setError('Не удалось воспроизвести. Попробуйте ещё раз или сохраните аудио.');
   }
  }
 }
 function changeRate(){
  const next=rates[(rates.indexOf(speed)+1)%rates.length];
  try{localStorage.setItem('volna.voiceSpeed',String(next));}catch{}
  window.dispatchEvent(new CustomEvent('volna-voice-speed',{detail:next}));
 }
 const label=playing?'Приостановить аудио':'Воспроизвести аудио';
 return <div className="voice-player windows-voice" data-voice="true" data-transcribable={!!messageId}>
  <audio data-voice-id={messageId} ref={audio} src={url} preload="metadata"
   onPlay={e=>{
    if(e.currentTarget.paused)return;
    advance.current=true;setPlaying(true);setError('');
    window.dispatchEvent(new CustomEvent('volna-audio-play',{detail:e.currentTarget}));
   }}
   onWaiting={e=>setWaiting(!e.currentTarget.paused)} onPlaying={()=>setWaiting(false)}
   onPause={e=>{if(!e.currentTarget.ended)advance.current=false;setPlaying(false);setWaiting(false);}}
   onEnded={e=>{if(advance.current)playNext(e.currentTarget);advance.current=false;}}
   onError={()=>{advance.current=false;setPlaying(false);setWaiting(false);setError('Аудио недоступно. Попробуйте ещё раз или сохраните файл.');}}/>
  <button type="button" className="voice-play" aria-label={label} title={label} aria-busy={waiting} onClick={toggle}>
   <Icon name={playing?'pause':'play'}/>
  </button>
  <div className="voice-body">
   <div className="wave-seek">
    <div className="voice-wave" aria-hidden="true">
     {wave.map((n,i)=><i key={i} style={{height:(n*100)+'%'}}/>)}
    </div>
    <span className="voice-preview" ref={preview} aria-hidden="true"/>
    <input ref={slider} type="range" min="0" step="0.01" aria-label={'Перемотка '+name}/>
   </div>
   <small className="voice-duration"><span ref={clock}/>{size>0&&<span className="voice-size"> · {uploadSize(size)}</span>}</small>
  </div>
  <button type="button" className="voice-speed" aria-label="Скорость воспроизведения" title={'Скорость воспроизведения · '+speed+'×'} onClick={changeRate}>{speed}×</button>
  {children}
  {error&&<small role="alert">{error}</small>}
 </div>;
}
