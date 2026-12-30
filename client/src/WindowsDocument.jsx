import React,{useEffect,useId,useRef,useState,useSyncExternalStore} from 'react';
import {documentDownloads} from './windows-downloads.mjs';
import {fileTransfer} from './api';
import {uploadSize} from './upload-transport.mjs';
import {Icon} from './ui';

const history=documentDownloads(globalThis.window?.volnaDesktop);
export const clearDownloadHistory=history.clear,hasDownloaded=history.has,revealDownloaded=history.reveal;
if(import.meta.hot)import.meta.hot.dispose(history.dispose);

function transferred(bytes,total){
 const size=uploadSize(total);
 const unit=total>=1048576?1048576:total>=1024?1024:1;
 return ((bytes/unit).toFixed(unit===1?0:1)+' / '+size).replaceAll('.',',');
}

export default function WindowsDocument({file,token,messageId}){
 const button=useRef(null),request=useRef(null),description=useId();
 const [loaded,setLoaded]=useState(null),[failed,setFailed]=useState(false);
 const status=useSyncExternalStore(history.subscribe,()=>history.status(file.id));
 const active=loaded!==null,saving=status==='saving',saved=status==='completed';
 const retry=failed||status==='interrupted';
 useEffect(()=>{
  setLoaded(null);setFailed(false);
  return ()=>{request.current?.abort();request.current=null;};
 },[file.id,token,messageId]);
 // Use this row's transfer, cancellation and native save dialog even when
 // invoked from the context menu. A normal click on a saved file reveals it.
 useEffect(()=>{
  const el=button.current;
  const save=()=>{if(!request.current)download(true);};
  el.addEventListener('volna-save-document',save);
  return()=>el.removeEventListener('volna-save-document',save);
 });
 async function download(saveAs=false){
  if(saving)return;
  if(request.current){
   request.current.abort();request.current=null;setLoaded(null);
   return;
  }
  const task=new AbortController();
  request.current=task;setFailed(false);
  try{
   if(!saveAs&&saved&&await revealDownloaded(file.id))return;
   if(task.signal.aborted)return;
   setLoaded(0);
   const {blob}=await fileTransfer(file.id,token,task.signal,messageId,false,bytes=>{
    if(!task.signal.aborted)setLoaded(bytes);
   });
   if(task.signal.aborted)return;
   if(file.size>0&&blob.size!==file.size)throw Error('Неполный файл');
   const url=URL.createObjectURL(blob);
   const link=document.createElement('a');
   link.href=url;link.download=file.name;
   try{
    await history.watch(file.id,url,task.signal);
    if(!task.signal.aborted)link.click();
   }finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }catch{
   if(!task.signal.aborted)setFailed(true);
  }finally{
   if(request.current===task){request.current=null;setLoaded(null);}
  }
 }
 const label=active?'Отменить загрузку':saving?'Сохранение…':saved?'Показать в папке':retry?'Повторить загрузку':'Загрузить';
 const percent=file.size?Math.min(100,loaded*100/file.size):0;
 return <div className="attachment document-attachment">
  <button type="button" className="file-label telegram-file windows-document" ref={button} onClick={()=>download()} disabled={saving}
    title={label+' · '+file.name} aria-label={label} aria-describedby={description}>
   <span className="file-circle" aria-hidden="true">
    {active?<><svg className="file-progress" viewBox="0 0 44 44">
      <circle cx="22" cy="22" r="19" pathLength="100" strokeDasharray={percent+' 100'}/>
     </svg><Icon name="close"/></>:saved?<Icon name="folder"/>:saving?<Icon name="clock"/>:<svg className="file-sheet" viewBox="0 0 24 24">
      <path d="M7 2a4 4 0 0 0-4 4v12a4 4 0 0 0 4 4h10a4 4 0 0 0 4-4v-8l-8-8Zm5 2 7 7h-5a2 2 0 0 1-2-2Z" fillRule="evenodd"/>
     </svg>}
   </span>
   <span className="file-copy" id={description}>
    <strong dir="auto">{file.name}</strong>
    <small>{active?transferred(loaded,file.size):saving?label:uploadSize(file.size).replace('.',',')+(saved?' · В папке':'')}</small>
   </span>
  </button>
  {retry&&!active&&!saved&&!saving&&<div className="file-error" role="alert">Не удалось загрузить. Нажмите, чтобы повторить.</div>}
 </div>;
}
