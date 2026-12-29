import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {mediaCache,mediaKey} from './media-repository.mjs';
import {loadWindowsMedia} from './windows-media-loader';

// The filmstrip reuses these URLs for instant back/forward navigation. The
// underlying bytes live in the token- and message-scoped shared media cache.
function frameKey(file){return mediaKey(file)+'|'+file.id;}
function release(entry){URL.revokeObjectURL(entry.url);}
function mayPrefetch(){
 const connection=navigator.connection;
 return !document.hidden&&navigator.onLine!==false&&!connection?.saveData&&
  !['slow-2g','2g','3g'].includes(connection?.effectiveType);
}
export default function useWindowsGallery(enabled,repository,token,attempt){
 const {items,index,current}=repository;
 const pool=useRef(new Map()),[frames,setFrames]=useState(new Map());
 const [failure,setFailure]=useState(null),direction=useRef(1),last=useRef('');
 const key=current?frameKey(current):'';
 const entry=file=>frames.get(frameKey(file));
 const visible=enabled&&current?entry(current):null;
 const error=failure?.key===key?failure.message:'';
 function retain(file,blob){
  const id=frameKey(file);
  if(pool.current.has(id))return;
  pool.current.set(id,{blob,url:URL.createObjectURL(blob)});
 }
 useLayoutEffect(()=>()=>{
  for(const frame of pool.current.values())release(frame);
  pool.current.clear();
 },[token]);
 useLayoutEffect(()=>{
  if(!enabled)return;
  const previous=items.findIndex(file=>frameKey(file)===last.current);
  if(previous>=0&&previous!==index)direction.current=index>previous?1:-1;
  last.current=key;
  const keep=new Set();
  if(current)for(const item of items.slice(Math.max(0,index-2),index+3)){
   if(item!==current&&(!item.mime?.startsWith('image/')||item.size>8*1024*1024))continue;
   keep.add(frameKey(item));
   if(!pool.current.has(frameKey(item))){
    const cached=mediaCache.get(item,token);
    if(cached)retain(item,cached);
   }
  }
  for(const [id,frame] of pool.current)if(!keep.has(id)){
   release(frame);pool.current.delete(id);
  }
  setFrames(new Map(pool.current));
 },[enabled,items,index,key,token]);
 useEffect(()=>{
  if(!enabled||!current)return;
  setFailure(null);
  if(pool.current.has(key))return;
  const controller=new AbortController();
  loadWindowsMedia(current,token,controller.signal,0).then(blob=>{
   if(controller.signal.aborted)return;
   retain(current,blob);setFrames(new Map(pool.current));
  }).catch(e=>{
   if(controller.signal.aborted)return;
   if([401,403,404].includes(e.status)){
    mediaCache.clear(token);
    repository.remove(current.message?.id||current.messageId);
   }
   setFailure({key,message:e.name==='AbortError'?'Загрузка прервана':e.message||'Не удалось загрузить файл'});
  });
  return()=>controller.abort();
 },[enabled,key,token,attempt]);
 useEffect(()=>{
  if(!enabled||!visible||!mayPrefetch()||!current.mime?.startsWith('image/'))return;
  const controller=new AbortController();
  // Wait for navigation to settle before starting any speculative transfer.
  const timer=setTimeout(()=>{
   if(!mayPrefetch())return;
   for(const step of [direction.current,-direction.current]){
    const item=items[index+step];
    if(!item?.mime?.startsWith('image/')||pool.current.has(frameKey(item)))continue;
    // Small adjacent thumbnails are cheap. Larger originals are loaded only
    // in the direction of travel. Never speculate about videos or unknown sizes.
    const small=item.size>0&&item.size<=512*1024;
    if(!small&&(step!==direction.current||!(item.size>0&&item.size<=4*1024*1024)))continue;
    loadWindowsMedia(item,token,controller.signal,small?2:3).then(blob=>{
     if(controller.signal.aborted)return;
     retain(item,blob);setFrames(new Map(pool.current));
    }).catch(()=>{}); // A foreground request can retry and report the error.
   }
  },180);
  const hide=()=>{if(document.hidden)controller.abort();};
  document.addEventListener('visibilitychange',hide);
  return()=>{document.removeEventListener('visibilitychange',hide);clearTimeout(timer);controller.abort();};
 },[enabled,items,index,visible,token]);
 function decodeFailed(){
  const frame=pool.current.get(key);
  if(frame){release(frame);pool.current.delete(key);setFrames(new Map(pool.current));}
  mediaCache.remove(current,token);
  setFailure({key,message:'Не удалось открыть изображение'});
 }
 return {entry,visible,error,decodeFailed};
}
