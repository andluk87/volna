import React,{useEffect,useState} from 'react';
import {Icon} from './ui';
import MessageText from './MessageText';
import {uploadSize} from './upload-transport.mjs';
import './uploads.css';
import {desktopSize} from './windows-send.mjs';
export function LocalAttachment({file}){const [url,setUrl]=useState('');useEffect(()=>{if(!file.raw)return;const value=URL.createObjectURL(file.raw);setUrl(value);return()=>URL.revokeObjectURL(value);},[file.raw]);return <span className="local-attachment">{file.mime.startsWith('image/')&&url?<img src={url} alt={file.name} decoding="async"/>:<Icon name="clip"/>}</span>;}
export default function UploadCards({pending,busy,onCancel,onRetry}){
 const windows=window.volnaDesktop?.platform==='win32';
 const files=[pending.snapshot.file,...(pending.snapshot.files||[])].filter(Boolean),p=pending.progress||{},failed=pending.state==='error';
 return <div className="upload-cards">{files.map((file,index)=>{
 const part=p.parts?.[index];
 const done=p.committing||(part?part.done:index<(p.index||0));
 const waiting=part?!part.started:index>(p.index||0);
 const total=part?.total||(index===p.index?p.total||file.size:file.size);
 const sent=done?total:part?part.sent:index===p.index?p.sent||0:0;
 const ratio=total?Math.min(1,sent/total):0;
 return <article key={file.id} className="message outgoing upload-card" aria-label={'Загрузка '+file.name}>
 <div className="upload-file-row">
 {windows&&file.raw&&file.mime.startsWith('image/')&&<LocalAttachment file={file}/>}
 <button className={'upload-control '+(!total?'indeterminate':'')} disabled={failed?busy:!!p.committing} onClick={failed?onRetry:onCancel} aria-label={failed?'Повторить отправку '+file.name:'Отменить загрузку '+file.name}><svg viewBox="0 0 48 48" aria-hidden="true"><circle className="upload-track" cx="24" cy="24" r="21"/><circle className="upload-ring" cx="24" cy="24" r="21" pathLength="100" strokeDasharray={`${ratio*100} 100`}/></svg>{failed?<span aria-hidden="true">↻</span>:<Icon name={p.committing?'clip':'close'}/>}</button>
 <div className="upload-file-copy"><strong>{file.name}</strong><span role="status">{failed?'Не отправлено':p.committing?'Отправляем…':done?'Загружено · ждёт отправки':waiting?'В очереди':windows?`${desktopSize(sent,total).split(" ")[0]} / ${desktopSize(total)}`:`${uploadSize(sent)} / ${uploadSize(total)}`}</span></div></div>
 {index===0&&pending.snapshot.text&&<p className="upload-caption">{pending.snapshot.text}</p>}<div className="message-meta">{windows&&!failed&&<time>{new Date(pending.created).toLocaleTimeString("ru-RU",{hour:"2-digit",minute:"2-digit"})}</time>}{failed&&<button onClick={onCancel}>Убрать</button>}<span>{failed?'Ошибка':'◷'}</span></div></article>;})}{failed&&<p className="upload-error" role="alert">{pending.error||'Не удалось отправить. Нажмите на значок, чтобы повторить.'}</p>}</div>;
}

export function PendingMessage({pending,token,busy,onCancel,onRetry}){
 const {snapshot,options,state,error}=pending,failed=state==='error';
 if(snapshot.file?.raw)return <UploadCards pending={pending} busy={busy} onCancel={onCancel} onRetry={onRetry}/>;
 const scheduled=options.schedule_at||options.when_online;
 return <article className={'message outgoing pending-message'+(failed?' send-failed':'')}>
  <MessageText text={snapshot.text||(options.expression_id?'Стикер или GIF':'')} entities={snapshot.entities||[]} token={token}/>
  {snapshot.file&&<small>{snapshot.file.name}</small>}
  <span className="message-meta" role="status">{failed?(scheduled?'Не запланировано':'Не отправлено'):scheduled?'Планируем отправку…':'Отправляется…'}</span>
  {failed&&<>
   <small className="send-error">{error}</small>
   <div className="send-actions">
    <button className="retry-send" disabled={busy} onClick={onRetry}>Повторить отправку</button>
    <button onClick={onCancel}>Убрать</button>
   </div>
  </>}
 </article>;
}
