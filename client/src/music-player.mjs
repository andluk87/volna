import {fileBlob} from './api';
let state={track:null,playing:false,loading:false,time:0,duration:0,volume:1,speed:1,repeat:'off',shuffle:false,error:''},audio=null,queue=[],catalog=[],listeners=new Set(),epoch=0,transfer=null,objectUrl=null,recording=false;
const emit=patch=>{state={...state,...patch};for(const fn of listeners)fn();};
const key=t=>t?.id;
const activeCalls=new Set();
/** @type {MediaSessionAction[]} */
const mediaActions=['play','pause','previoustrack','nexttrack','seekto'];
if(typeof window!=='undefined'&&window.addEventListener)window.addEventListener('volna-call-state',
 /** @param {CustomEvent<{active:boolean,accountId:number}>} e */
 e=>{if(e.detail?.active)activeCalls.add(e.detail.accountId);else activeCalls.delete(e.detail?.accountId);if(activeCalls.size||recording)music.pause();});
function element(){if(audio)return audio;audio=new Audio();audio.preload='metadata';
 audio.addEventListener('loadedmetadata',()=>emit({duration:Number.isFinite(audio.duration)?audio.duration:0}));audio.addEventListener('timeupdate',()=>emit({time:audio.currentTime||0}));audio.addEventListener('play',()=>{window.dispatchEvent(new CustomEvent('volna-audio-play',{detail:audio}));emit({playing:true,loading:false});});audio.addEventListener('pause',()=>emit({playing:false}));audio.addEventListener('ended',()=>{if(activeCalls.size||recording){music.pause();return;}if(state.repeat==='one'){audio.currentTime=0;audio.play().catch(error);}else music.next(1,true);});audio.addEventListener('error',()=>error());
 window.addEventListener('volna-audio-play',
  /** @param {CustomEvent<HTMLMediaElement|null>} e */
  e=>{if(e.detail!==audio)music.pause();});return audio;}
function error(){emit({error:'Не удалось воспроизвести трек. Попробуйте ещё раз.',loading:false,playing:false});}
async function open(track){if(activeCalls.size||recording)return;const version=++epoch;transfer?.abort();transfer=new AbortController();const player=element();player.pause();player.removeAttribute('src');if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;emit({track,time:0,duration:0,loading:true,playing:false,error:''});
 try{const blob=await fileBlob(track.file.id,track.token,transfer.signal,track.messageId);if(version!==epoch)return;objectUrl=URL.createObjectURL(blob);player.src=objectUrl;player.playbackRate=state.speed;player.volume=state.volume;await player.play();if(version!==epoch)return;
 try{if(navigator.mediaSession){navigator.mediaSession.metadata=new MediaMetadata({title:track.name});navigator.mediaSession.setActionHandler('play',()=>music.toggle());navigator.mediaSession.setActionHandler('pause',()=>music.pause());navigator.mediaSession.setActionHandler('previoustrack',()=>music.next(-1));navigator.mediaSession.setActionHandler('nexttrack',()=>music.next(1));navigator.mediaSession.setActionHandler('seekto',value=>music.seek(value.seekTime));}}catch{/* Optional system media controls. */}
 }catch(e){if(version===epoch&&e.name!=='AbortError')error();}
}
export const music={subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},snapshot:()=>state,
 setRecording(value){recording=!!value;if(recording)music.pause();},
 setQueue(tracks){if(!tracks.length)return;catalog=[...catalog.filter(items=>!items.some(t=>tracks.some(n=>key(n)===key(t)))),tracks.slice()].slice(-20);if(!state.track||tracks.some(t=>key(t)===key(state.track)))queue=tracks.slice();},
 async toggle(track){if(activeCalls.size||recording){emit({error:recording?'Музыка доступна после завершения записи':'Музыка доступна после завершения звонка'});return;}if(track&&key(track)!==key(state.track)){queue=catalog.find(items=>items.some(t=>key(t)===key(track)))||[track];return open(track);}if(!state.track&&track)return open(track);if(!state.track)return;if(state.loading){music.close();return;}if(!audio?.getAttribute('src'))return open(state.track);if(audio?.paused){try{await audio.play();emit({error:''});}catch{error();}}else music.pause();},
 async download(track){const version=epoch;try{let url=state.track?.id===track.id?objectUrl:null,owned=false;if(!url){const blob=await fileBlob(track.file.id,track.token,undefined,track.messageId);if(version!==epoch)return;url=URL.createObjectURL(blob);owned=true;}const link=document.createElement('a');link.href=url;link.download=track.file.name;link.click();if(owned)setTimeout(()=>URL.revokeObjectURL(url),1000);}catch{emit({error:'Не удалось сохранить аудио.'});}},
 pause(){if(state.loading){++epoch;transfer?.abort();emit({loading:false,playing:false});}if(audio&&!audio.paused)audio.pause();},
 seek(seconds){if(audio&&state.duration>0){audio.currentTime=Math.max(0,Math.min(state.duration,Number(seconds)||0));emit({time:audio.currentTime});}},
 volume(value){const volume=Math.max(0,Math.min(1,Number(value)||0));if(audio)audio.volume=volume;emit({volume});},
 speed(){const speed=state.speed===1?1.5:state.speed===1.5?2:1;if(audio)audio.playbackRate=speed;emit({speed});},
 repeat(){emit({repeat:state.repeat==='off'?'all':state.repeat==='all'?'one':'off'});},shuffle(){emit({shuffle:!state.shuffle});},
 next(direction=1,ended=false){if(activeCalls.size||recording)return;if(!state.track)return;if(direction<0&&state.time>3){music.seek(0);return;}let index=queue.findIndex(t=>key(t)===key(state.track));let next=index+direction;if(state.shuffle&&direction>0&&queue.length>1){const choices=queue.filter(t=>key(t)!==key(state.track));return open(choices[Math.floor(Math.random()*choices.length)]);}if(next<0||next>=queue.length){if(state.repeat==='all')next=(next+queue.length)%queue.length;else{if(ended)emit({playing:false,time:state.duration});return;}}if(queue[next])return open(queue[next]);},
 close(){++epoch;transfer?.abort();transfer=null;audio?.pause();if(audio){audio.removeAttribute('src');audio.load();}if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;queue=[];catalog=[];recording=false;try{if(navigator.mediaSession){navigator.mediaSession.metadata=null;for(const action of mediaActions)navigator.mediaSession.setActionHandler(action,null);}}catch{}emit({track:null,playing:false,loading:false,time:0,duration:0,error:''});}
};
