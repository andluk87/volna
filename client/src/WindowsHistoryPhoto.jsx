import React,{useEffect,useRef,useState} from 'react';
import {Icon} from './ui';
import {paintMiniature} from './inbox-miniatures';
import {rememberPreview} from './windows-photo-preview';
import {mediaCache,mediaPreviews} from './media-repository.mjs';
import {loadWindowsHistory} from './windows-media-loader';
import {uploadSize} from './upload-transport.mjs';
import './windows-history-photo.css';

// One observer pair per scroll area, even when the history contains thousands of pictures.
// The inner clipping scrollport, rather than the window, determines the preload margin.
const observers=new WeakMap();
function observe(node,update){
 const root=node.closest('.messages,.info-scroll');
 if(!root||typeof IntersectionObserver!=='function'){update(1);return;}
 let group=observers.get(root);
 if(!group){
  const items=new Map();
  function observer(field,margin){
   return new IntersectionObserver(entries=>{
    for(const entry of entries){
     const item=items.get(entry.target);if(!item)continue;
     item[field]=entry.isIntersecting;
     item.update(item.visible?1:item.near?2:0);
    }
   },{root,rootMargin:margin+'px 0px'});
  }
  group={items,near:observer('near',480),visible:observer('visible',0)};
  observers.set(root,group);
 }
 group.items.set(node,{update});
 group.near.observe(node);group.visible.observe(node);
 return ()=>{
  group.items.delete(node);group.near.unobserve(node);group.visible.unobserve(node);
  if(!group.items.size){group.near.disconnect();group.visible.disconnect();observers.delete(root);}
 };
}

const sizes=new WeakMap();
function applySize(node,width,height){
 if(!width||!height||node.closest('.info-media-grid,.media-album'))return;
 const ratio=width/height;
 // Match the maximum album width while keeping portraits in one square.
 const edge=430;
 const target=Math.max(138,Math.min(edge,width,Math.round(edge*ratio)));
 const el=node.closest('.messages');
 const pinned=el&&el.scrollHeight-el.scrollTop-el.clientHeight<2;
 const above=el&&!pinned&&node.getBoundingClientRect().bottom<=el.getBoundingClientRect().top+1;
 const old=above?node.getBoundingClientRect().height:0;
 node.style.setProperty('--history-width',target+'px');
 node.style.setProperty('--history-ratio',Math.max(target/edge,Math.min(ratio,target/94)));
 // .messages opts out of browser anchoring for pagination. Keep the same line
 // under the pointer if a portrait replaces a shorter placeholder above it.
 if(pinned)el.scrollTop=el.scrollHeight;
 else if(above)el.scrollTop+=node.getBoundingClientRect().height-old;
}

export default function WindowsHistoryPhoto({file,messageId,token,open}){
 const ref=useRef(null),[priority,setPriority]=useState(0),[attempt,setAttempt]=useState(0);
 const [view,setView]=useState(null),[error,setError]=useState('');
 const large=file.size>5*1024*1024;
 const limited=navigator.connection?.saveData;
 const allowAuto=!limited&&(!large||priority===1&&!file.viewerHistory);
 const permitted=!!attempt||allowAuto||!!(priority&&(mediaPreviews.get({...file,messageId},token)||mediaCache.get({...file,messageId},token)));
 const active=!!priority&&permitted;
 const priorityRef=useRef(priority);priorityRef.current=priority;
 const promote=useRef(null);
 const mounted=useRef(null);
 const inFlight=useRef(false);
 useEffect(()=>{
  let release;
  const stop=observe(ref.current,next=>{
   clearTimeout(release);
   // A neighboring portrait can push an already requested tile just past
   // the prefetch margin while its row settles. Do not restart the same
   // transfer on a bounce. Pending timers and unmounts still cancel at once.
   if(!next&&inFlight.current)release=setTimeout(()=>setPriority(0),250);
   else setPriority(next);
  });
  return ()=>{clearTimeout(release);stop();};
 },[]);
 useEffect(()=>{
  if(!active)return;
  const controller=new AbortController(),context={...file,messageId};
  let url,timer;
  setError('');
  const start=async()=>{
   try{
    promote.current=null;inFlight.current=true;
    const blob=mediaPreviews.get(context,token)||await loadWindowsHistory(context,token,controller.signal,attempt?0:priorityRef.current,attempt>0);
    if(controller.signal.aborted)return;
    url=URL.createObjectURL(blob);
    const cached=sizes.get(blob);
    if(cached)applySize(ref.current,...cached);
    mounted.current={url,blob,context,signal:controller.signal};setView({url,id:file.id,token});
   }catch(e){if(!controller.signal.aborted)setError(e.message||'Ошибка загрузки');}
   finally{if(!controller.signal.aborted)inFlight.current=false;}
  };
  if(priorityRef.current===2&&!attempt&&!mediaPreviews.get(context,token)&&!mediaCache.get(context,token)){
   timer=setTimeout(start,170);
   promote.current=()=>{clearTimeout(timer);start();};
  }
  else start();
  return ()=>{
   promote.current=null;inFlight.current=false;clearTimeout(timer);controller.abort();
   if(url){URL.revokeObjectURL(url);mounted.current=null;setView(null);}
  };
 },[active,file.id,messageId,token,attempt]);
 useEffect(()=>{if(priority===1)promote.current?.();},[priority]);
 const url=active&&view?.id===file.id&&view.token===token?view.url:'';
 function loaded(e){
  const img=e.currentTarget;
  if(!mounted.current||mounted.current.url!==img.src)return;
  const size=[img.naturalWidth,img.naturalHeight];
  sizes.set(mounted.current.blob,size);applySize(ref.current,...size);
  img.classList.add('ready');
  const {blob,context,signal}=mounted.current;
  paintMiniature(token,messageId,img,signal);
  rememberPreview(context,token,blob,img,signal);
 }
 function retry(){
  if(error)mediaCache.remove({...file,messageId},token);
  setError('');setAttempt(v=>v+1);
 }
 const ready=!!url&&!error;
 const label=error?'Повторить загрузку':ready?'Открыть изображение':active?'Загружаем фото':'Загрузить фото';
 return <button ref={ref} type="button" className={'windows-history-photo '+(ready?'image-open':'photo-placeholder')+(error?' media-error':'')}
  aria-label={label+' '+file.name} title={error||file.name} aria-busy={active&&!ready&&!error}
  onClick={()=>ready?open(url):retry()} disabled={!error&&active&&!ready}>
  {ready?<img src={url} alt={file.name} decoding="async" draggable={false} onLoad={loaded}
    onError={()=>setError('Не удалось показать фото')}/>:
   <span className="windows-photo-standin">
    {error?<><Icon name="photo"/><span>Повторить</span></>:active?<span className="windows-photo-loader"/>:
     <><Icon name="photo"/><span>{uploadSize(file.size)}</span></>}
   </span>}
 </button>;
}
