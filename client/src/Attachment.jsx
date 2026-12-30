import WindowsDocument from './WindowsDocument';
import WindowsHistoryPhoto from './WindowsHistoryPhoto';
import {loadWindowsHistory,loadWindowsMedia} from './windows-media-loader';
import {MusicBubble} from './MusicPlayer';
import {uploadSize} from './upload-transport.mjs';
import './uploads.css';
import {mediaCache} from './media-repository.mjs';
import {PhotoActionsContext} from './photo-actions';
import React,{useEffect,useState,useRef,useContext} from 'react';
import {Capacitor} from '@capacitor/core';
import {Icon} from './ui';
import {fileBlob} from './api';
import AudioPlayer from './AudioPlayer';

import {shareMedia} from './media';
import deferredPanel from './deferredPanel';
const PhotoViewer=deferredPanel(()=>import('./PhotoViewer'));
import './media-spoiler.css';
export default function Attachment({spoiler,...props}){
 if(spoiler)return <Concealed key={props.file.id+'-'+props.messageId} {...props}/>;
 return <VisibleAttachment {...props}/>;
}

function Concealed(props){
 const [revealed,reveal]=useState(false);
 if(revealed)return <VisibleAttachment {...props}/>;
 // Leave both the original and the preview out of the media queue until reveal.
 return <div className="attachment photo-attachment concealed-media">
  <button type="button" className="spoiler-cover" aria-label="Показать скрытое вложение" onClick={e=>{e.stopPropagation();reveal(true);}}>
   <span><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
    <path d="M2 12Q12 -3 22 12Q12 27 2 12ZM2 2l20 20"/><circle cx="12" cy="12" r="3"/>
   </svg>Спойлер</span>
  </button>
 </div>;
}

function VisibleAttachment({file,token,gallery=[],messageId=null,expressionKind=null}){
 if(window.volnaDesktop?.platform==='win32'&&messageId&&!expressionKind&&!/^(image|audio|video)\//.test(file.mime)){
  return <WindowsDocument key={file.id} file={file} token={token} messageId={messageId}/>;
 }
 return <MediaAttachment {...{file,token,gallery,messageId,expressionKind}}/>;
}
function MediaAttachment({file,token,gallery,messageId,expressionKind}){
 const photoActions=useContext(PhotoActionsContext);
 const windows=window.volnaDesktop?.platform==='win32';
 const historyPhoto=windows&&!!messageId&&!expressionKind&&file.mime.startsWith('image/');
 const [playRequested,setPlayRequested]=useState(false);
 useEffect(()=>{
  if(!playRequested)return;
  const controller=new AbortController(),{signal}=controller;
  const stop=()=>setPlayRequested(false);
  window.addEventListener('volna-audio-play',stop,{signal});
  window.addEventListener('volna-call-state',e=>{if(e.detail?.active)stop();},{signal});
  return()=>controller.abort();
 },[playRequested]);
 const voiceBytes=useRef(null);
 const root=useRef(null),[visible,setVisible]=useState(()=>typeof IntersectionObserver!=='function');
 useEffect(()=>{if(historyPhoto||visible||typeof IntersectionObserver!=='function')return;const observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){setVisible(true);observer.disconnect();}},{rootMargin:'200px'});if(root.current)observer.observe(root.current);return()=>observer.disconnect();},[visible,historyPhoto]);
 const [url,setUrl]=useState(''),[error,setError]=useState(''),[attempt,setAttempt]=useState(0),[loading,setLoading]=useState(false),[preview,setPreview]=useState(false),[sharing,setSharing]=useState(false);
 const photo=file.mime.startsWith('image/'),audio=file.mime.startsWith('audio/'),voice=audio&&file.name.startsWith('Голосовое-');
 const expression=expressionKind==='sticker'||expressionKind==='gif';
 // Use the same message-scoped preview queue as desktop. Documents (including
 // .jpg sent as a file) must stay idle until the user asks for their bytes.
 const chatPhoto=photo&&!!messageId&&!expression;
 const auto=(photo||voice||expression)&&file.size<=(expression?10:5)*1024*1024;
 useEffect(()=>{
  if(historyPhoto||!(auto&&visible||attempt))return;
  let object;
  const controller=new AbortController(),signal=controller.signal;
  setLoading(true);setError('');setUrl('');
  const request=chatPhoto
   ? loadWindowsHistory({...file,messageId},token,signal,attempt?0:1,attempt>0)
   : windows&&voice ? loadWindowsMedia({...file,messageId},token,signal,attempt?0:1)
   : fileBlob(file.id,token,signal,expression?null:messageId);
  request.then(blob=>{
   if(signal.aborted)return;
   if(messageId&&!expression&&file.mime.startsWith('video/'))mediaCache.put({...file,messageId},token,blob);
   if(windows&&voice)voiceBytes.current=blob;
   object=URL.createObjectURL(blob);setUrl(object);
  }).catch(e=>{if(!signal.aborted)setError(e.message);}).finally(()=>{if(!signal.aborted)setLoading(false);});
  return()=>{controller.abort();voiceBytes.current=null;if(object)URL.revokeObjectURL(object);};
 },[file.id,token,attempt,auto,!!(visible||attempt),messageId,historyPhoto,windows,voice,chatPhoto,expression]);
 function openMedia(previewUrl=url){const fileContext={...file,messageId:expression?null:messageId,viewerStandalone:expression};if(photoActions?.open)photoActions.open(fileContext,expression?[]:gallery,typeof previewUrl==='string'?previewUrl:url,root.current?.getBoundingClientRect().toJSON());else setPreview(true);}
 async function share(){setSharing(true);try{await shareMedia(url,file);}catch(e){setError(e.message||'Не удалось открыть файл');}finally{setSharing(false);}}
 const download=url&&(Capacitor.isNativePlatform()?<button disabled={sharing} onClick={share}>{sharing?'Подготовка…':'Сохранить'}</button>:<a href={url} download={file.name}>Скачать</a>);
 return <div ref={root} className={'attachment '+(photo?'photo-attachment':audio?'audio-attachment':'document-attachment')+(expression?' expression-attachment':'')}>
 {error&&<button className="media-error" onClick={()=>setAttempt(v=>v+1)}>Повторить: {error}</button>}
 {historyPhoto&&<WindowsHistoryPhoto key={file.id} file={file} messageId={messageId} token={token} open={openMedia}/>}
 {photo&&!historyPhoto&&(url?<button className="image-open" aria-label={'Открыть изображение '+file.name} onClick={openMedia}><img src={url} alt={file.name} loading="lazy" onError={()=>setError('Изображение не поддерживается')}/></button>:<button className="photo-placeholder" disabled={loading} onClick={()=>setAttempt(v=>v+1)}><Icon name="photo"/>{loading?'Загружаем фото…':'Загрузить фото'}</button>)}
 {audio&&(voice?(url?<AudioPlayer sourceBlob={voiceBytes.current} autoPlay={windows&&playRequested} onAutoPlayHandled={()=>setPlayRequested(false)} size={file.size} url={url} name={file.name} voice={voice} messageId={voice?messageId:null} token={token}/>:<button className="voice-placeholder" disabled={loading} onClick={()=>{if(windows)setPlayRequested(true);setAttempt(v=>v+1);}}><Icon name="play"/>{loading?'Загрузка аудио…':voice?'Загрузить голосовое':'Загрузить аудио'}</button>):<MusicBubble file={file} token={token} messageId={messageId}/>)}
 {!url&&file.mime.startsWith('video/')&&!expression&&<button className="video-placeholder" aria-label={'Открыть видео '+file.name} disabled={loading} onClick={openMedia}><Icon name="play"/><span>Открыть видео</span></button>}
 {url&&file.mime.startsWith('video/')&&!expression&&<button onClick={openMedia}>Открыть видео</button>}
 {url&&file.mime.startsWith('video/')&&<video src={url} controls={!expression} autoPlay={expression} loop={expression} muted={expression} playsInline preload="metadata"/>}
 {!photo&&!audio&&!expression&&<div className="file-label telegram-file"><span className="file-circle"><Icon name="clip"/></span><span className="file-copy"><strong>{file.name}</strong><small>{uploadSize(file.size)}{file.name.includes('.')?' · '+file.name.split('.').at(-1).toUpperCase():''}</small></span>{download||<button disabled={loading} onClick={()=>setAttempt(v=>v+1)}>{loading?'Загрузка…':'Загрузить'}</button>}</div>}
 {expression&&!url&&!photo&&<button disabled={loading} onClick={()=>setAttempt(v=>v+1)}>{loading?'Загрузка…':'Загрузить анимацию'}</button>}
 {audio&&url&&<details className="media-save"><summary aria-label="Сохранить аудио">Сохранить</summary>{download}</details>}
 {preview&&<PhotoViewer file={{...file,messageId}} gallery={gallery} previewUrl={url} token={token} onClose={()=>setPreview(false)}/>}
 </div>;
}
