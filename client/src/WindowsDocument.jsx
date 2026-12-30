import React,{useEffect,useId,useRef,useState} from 'react';
import {fileTransfer} from './api';
import {uploadSize} from './upload-transport.mjs';
import {Icon} from './ui';

function transferred(bytes,total){
 const size=uploadSize(total);
 const unit=total>=1048576?1048576:total>=1024?1024:1;
 return ((bytes/unit).toFixed(unit===1?0:1)+' / '+size).replaceAll('.',',');
}

export default function WindowsDocument({file,token,messageId}){
 const request=useRef(null),description=useId();
 const [loaded,setLoaded]=useState(null),[failed,setFailed]=useState(false);
 const active=loaded!==null;
 useEffect(()=>{
  setLoaded(null);setFailed(false);
  return ()=>{request.current?.abort();request.current=null;};
 },[file.id,token,messageId]);
 async function download(){
  if(request.current){
   request.current.abort();request.current=null;setLoaded(null);
   return;
  }
  const task=new AbortController();
  request.current=task;setFailed(false);setLoaded(0);
  try{
   const {blob}=await fileTransfer(file.id,token,task.signal,messageId,false,bytes=>{
    if(!task.signal.aborted)setLoaded(bytes);
   });
   if(task.signal.aborted)return;
   if(file.size>0&&blob.size!==file.size)throw Error('Неполный файл');
   const url=URL.createObjectURL(blob);
   const link=document.createElement('a');
   link.href=url;link.download=file.name;
   try{link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
  }catch{
   if(!task.signal.aborted)setFailed(true);
  }finally{
   if(request.current===task){request.current=null;setLoaded(null);}
  }
 }
 const label=active?'Отменить загрузку':failed?'Повторить загрузку':'Загрузить';
 const percent=file.size?Math.min(100,loaded*100/file.size):0;
 return <div className="attachment document-attachment">
  <button type="button" className="file-label telegram-file windows-document" onClick={download}
    title={label+' · '+file.name} aria-label={label} aria-describedby={description}>
   <span className="file-circle" aria-hidden="true">
    {active?<><svg className="file-progress" viewBox="0 0 44 44">
      <circle cx="22" cy="22" r="19" pathLength="100" strokeDasharray={percent+' 100'}/>
     </svg><Icon name="close"/></>:<svg className="file-sheet" viewBox="0 0 24 24">
      <path d="M7 2a4 4 0 0 0-4 4v12a4 4 0 0 0 4 4h10a4 4 0 0 0 4-4v-8l-8-8Zm5 2 7 7h-5a2 2 0 0 1-2-2Z" fillRule="evenodd"/>
     </svg>}
   </span>
   <span className="file-copy" id={description}>
    <strong dir="auto">{file.name}</strong>
    <small>{active?transferred(loaded,file.size):uploadSize(file.size).replace('.',',')}</small>
   </span>
  </button>
  {failed&&<div className="file-error" role="alert">Не удалось загрузить. Нажмите, чтобы повторить.</div>}
 </div>;
}
