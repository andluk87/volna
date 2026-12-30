export const rates=[1,1.5,2];
export function readVolume(){
 try{const volume=Number(localStorage.getItem('volna.voiceVolume')??1);if(volume>=0&&volume<=1)return volume;}catch{}
 return 1;
}
export function savedVoiceRate(){
 try{
  const rate=Number(localStorage.getItem('volna.voiceSpeed'));
  if(rates.includes(rate))return rate;
 }catch{}
 return 1;
}

export const pendingWave=Array(48).fill(.12);
const limit=8*1024*1024;
let decoding=Promise.resolve();
const renderedWaves=new WeakMap();

// Decode one recording at a time at speech resolution. This doesn't open an
// output device or require a running AudioContext per message in the chat.
export function voiceWave(url,size,signal,source){
 if(size>limit||typeof OfflineAudioContext==='undefined')return Promise.resolve(null);
 const task=decoding.then(async()=>{
  signal.throwIfAborted();
  let blob=source;
  if(blob&&renderedWaves.has(blob))return renderedWaves.get(blob);
  if(!blob){
   const response=await fetch(url,{signal});
   if(!response.ok)return null;
   blob=await response.blob();
  }
  if(blob.size>limit)return null;
  const bytes=await blob.arrayBuffer();
  signal.throwIfAborted();
  const decoded=await new OfflineAudioContext(1,1,16000).decodeAudioData(bytes);
  signal.throwIfAborted();
  const samples=decoded.getChannelData(0);
  const bars=pendingWave.map((_,i)=>{
   const from=Math.floor(i*samples.length/pendingWave.length);
   const to=Math.floor((i+1)*samples.length/pendingWave.length);
   const step=Math.max(1,Math.floor((to-from)/256));
   let peak=0;
   for(let j=from;j<to;j+=step)peak=Math.max(peak,Math.abs(samples[j]));
   return peak;
  });
  const max=Math.max(.001,...bars);
  const result={duration:decoded.duration,bars:bars.map(value=>Math.max(.09,value/max))};
  renderedWaves.set(blob,result);
  return result;
 });
 decoding=task.then(()=>{},()=>{});
 return task;
}

const stamp=seconds=>Math.floor(seconds/60)+':'+String(Math.floor(seconds%60)).padStart(2,'0');
const finite=n=>Number.isFinite(n)&&n>0?n:0;

// Only the active audio clock paints the mask and range. React owns the player
// controls, not each frame of playback. The range stays native for accessibility.
export function voiceTimeline(audio,slider,clock,preview,signal){
 const track=slider.parentElement;
 let decodedLength=0,duration=0,frame=0,dragging=false,previous='';
 function paint(value=audio.currentTime){
  const time=duration?Math.min(finite(value),duration):finite(value);
  const position=duration?time/duration:0;
  track.style.setProperty('--voice-progress',(position*100).toFixed(3)+'%');
  if(!dragging&&duration)slider.value=String(time);
  const total=duration?stamp(Math.max(1,duration)):'–:––';
  const display=time>0||dragging?stamp(time)+' / '+total:total;
  if(display!==previous){
   previous=display;
   clock.textContent=display;
   slider.setAttribute('aria-valuetext',stamp(time)+' из '+total);
  }
 }
 function update(){
  duration=finite(audio.duration)||decodedLength;
  slider.disabled=!duration;
  slider.max=String(duration||1);
  if(!dragging)paint();
 }
 function tick(){
  frame=0;
  if(signal.aborted||dragging||audio.paused||audio.ended||document.hidden)return;
  paint();frame=requestAnimationFrame(tick);
 }
 function resume(){if(!frame)tick();}
 function stop(){
  cancelAnimationFrame(frame);frame=0;
  if(!dragging)paint();
 }
 function seek(value){
  if(!duration)return;
  const time=Math.max(0,Math.min(value,duration));
  audio.currentTime=time;
  paint(time);
 }
 function move(e){
  if(!duration)return;
  const rect=slider.getBoundingClientRect();
  const position=Math.min(1,Math.max(0,(e.clientX-rect.left)/rect.width));
  preview.textContent=stamp(position*duration);
  track.style.setProperty('--voice-preview',position*100+'%');
 }
 function release(){
  if(!dragging)return;
  dragging=false;
  delete track.dataset.dragging;
  seek(slider.valueAsNumber);resume();
 }
 function cancel(){
  dragging=false;
  delete track.dataset.dragging;
  paint();resume();
 }
 function keys(e){
  const increment=e.shiftKey?5:1;
  const targets={Home:0,End:duration,ArrowLeft:audio.currentTime-increment,ArrowRight:audio.currentTime+increment,
   ArrowDown:audio.currentTime-increment,ArrowUp:audio.currentTime+increment,PageDown:audio.currentTime-10,PageUp:audio.currentTime+10};
  if(typeof targets[e.key]!=='number')return;
  e.preventDefault();e.stopPropagation();seek(targets[e.key]);
 }
 const listen=(target,type,fn)=>target.addEventListener(type,fn,{signal});
 listen(slider,'keydown',keys);
 listen(slider,'pointerdown',e=>{
  if(e.button!==0||!duration)return;
  slider.setPointerCapture(e.pointerId);
  dragging=true;track.dataset.dragging='true';move(e);stop();
 });
 listen(slider,'pointermove',move);
 listen(slider,'pointerenter',move);
 listen(slider,'input',()=>{if(dragging)paint(slider.valueAsNumber);else seek(slider.valueAsNumber);});
 listen(slider,'pointerup',release);
 listen(slider,'lostpointercapture',release);
 listen(slider,'pointercancel',cancel);
 listen(slider,'blur',release);
 for(const type of ['loadedmetadata','durationchange','emptied'])listen(audio,type,update);
 for(const type of ['timeupdate','seeked'])listen(audio,type,()=>{if(!dragging&&!frame)paint();});
 for(const type of ['ended','pause','error','waiting'])listen(audio,type,stop);
 listen(audio,'playing',resume);
 listen(document,'visibilitychange',()=>document.hidden?stop():resume());
 signal.addEventListener('abort',()=>cancelAnimationFrame(frame),{once:true});
 update();resume();
 return length=>{decodedLength=finite(length);update();};
}
