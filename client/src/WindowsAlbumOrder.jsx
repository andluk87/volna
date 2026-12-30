import React,{useEffect,useRef,useState} from 'react';
import {request} from './api';
import {loadWindowsHistory} from './windows-media-loader';
import Dialog from './Dialog';
import {Icon} from './ui';
import './windows-album-order.css';

function Thumbnail({message,token}){
 const file=message.attachment;
 const [src,setSrc]=useState('');
 const image=file?.mime?.startsWith('image/');
 useEffect(()=>{
  setSrc('');
  if(!image)return;
  const controller=new AbortController();
  let url;
  loadWindowsHistory({...file,messageId:message.id},token,controller.signal,1).then(blob=>{
   if(controller.signal.aborted)return;
   url=URL.createObjectURL(blob);setSrc(url);
  }).catch(()=>{});
  return ()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
 },[message.id,file?.id,image,token]);
 if(src)return <img draggable={false} src={src} alt={file.name} onError={()=>setSrc('')}/>;
 return <span className="windows-order-fallback"><Icon name={image?'photo':'play'}/>{file.name}</span>;
}

function OrderDialog({message,token,onClose,onSaved}){
 const [items,setItems]=useState([]),[attempt,setAttempt]=useState(0);
 const [saving,setSaving]=useState(false),[error,setError]=useState(''),[status,setStatus]=useState('');
 const [target,setTarget]=useState(null);
 const dragging=useRef(null),initial=useRef([]),transfer=useRef(null);
 const cells=useRef(new Map());
 useEffect(()=>{
  // The first and last album can be split by a history page boundary.
  const controller=new AbortController();
  setError('');setItems([]);
  request('/chats/'+message.chat_id+'/media?album_id='+encodeURIComponent(message.album_id),token,undefined,controller.signal)
   .then(rows=>{
    if(controller.signal.aborted)return;
    const album=rows.filter(m=>m.album_id===message.album_id&&m.attachment&&!m.deleted_at);
    if(album.length<2||!album.some(m=>m.id===message.id))throw Error('Альбом изменился. Откройте его заново.');
    initial.current=album.map(m=>m.id);
    setItems(album);
   }).catch(e=>{if(!controller.signal.aborted)setError(e.message||'Не удалось открыть альбом');});
  return ()=>{controller.abort();transfer.current?.abort();};
 },[message.chat_id,message.album_id,message.id,token,attempt]);
 function move(id,to){
  const from=items.findIndex(m=>m.id===id);
  if(saving||from<0||to<0||to>=items.length||from===to)return;
  const next=items.slice(),[item]=next.splice(from,1);
  next.splice(to,0,item);
  setError('');setItems(next);
  setStatus(item.attachment.name+' · '+(to+1)+' из '+next.length);
  requestAnimationFrame(()=>cells.current.get(id)?.focus());
 }
 function keyboard(event,id,index){
  const positions={ArrowLeft:index-1,ArrowRight:index+1,ArrowUp:index-2,ArrowDown:index+2,Home:0,End:items.length-1};
  if(!Object.hasOwn(positions,event.key))return;
  event.preventDefault();event.stopPropagation();
  move(id,positions[event.key]);
 }
 const changed=items.some((m,index)=>m.id!==initial.current[index]);
 async function save(){
  if(!changed||transfer.current)return;
  const task=new AbortController();
  transfer.current=task;setSaving(true);setError('');
  try{
   const rows=await request('/messages/'+message.id+'/album-order',token,{message_ids:items.map(m=>m.id)},task.signal);
   if(!task.signal.aborted){onSaved(rows);onClose();}
  }catch(e){
   if(!task.signal.aborted)setError(e.message||'Не удалось изменить порядок');
  }finally{
   if(!task.signal.aborted){transfer.current=null;setSaving(false);}
  }
 }
 function finishDrag(){dragging.current=null;setTarget(null);}
 return <Dialog title="Изменить порядок" className="windows-order" onClose={()=>{if(!saving)onClose();}}>
  {items.length>0?<div className="windows-order-grid" role="group" aria-label="Вложения альбома"
   onDragOver={e=>{e.preventDefault();e.stopPropagation();}}
   onDrop={e=>{e.preventDefault();e.stopPropagation();finishDrag();}}>
   {items.map((item,index)=><button type="button" className="windows-order-cell" key={item.id}
    ref={node=>{if(node)cells.current.set(item.id,node);else cells.current.delete(item.id);}}
    aria-label={item.attachment.name+', '+(index+1)+' из '+items.length}
    aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home End"
    data-target={target===item.id||undefined} title={item.attachment.name}
    disabled={saving} draggable={!saving}
    onKeyDown={e=>keyboard(e,item.id,index)}
    onDragStart={e=>{
     e.stopPropagation();
     dragging.current=item.id;e.dataTransfer.effectAllowed='move';
     e.dataTransfer.setData('application/x-volna-album-item',String(item.id));
    }}
    onDragOver={e=>{
     if(!dragging.current)return;
     e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';
     if(target!==item.id)setTarget(item.id);
    }}
    onDrop={e=>{e.preventDefault();e.stopPropagation();move(dragging.current,index);finishDrag();}}
    onDragEnd={finishDrag}>
    <Thumbnail message={item} token={token}/>
    <span aria-hidden="true">{index+1}</span>
   </button>)}
  </div>:!error&&<p role="status">Загрузка альбома…</p>}
  {error&&<p role="alert">{error}</p>}
  {items.length>0&&<p aria-live="polite">{status||'Перетащите вложения или измените порядок клавишами со стрелками.'}</p>}
  <footer>
   <button type="button" disabled={saving} onClick={onClose}>Отмена</button>
   {error&&!items.length?<button type="button" onClick={()=>setAttempt(n=>n+1)}>Повторить</button>:
    <button type="button" disabled={!changed||saving} onClick={save}>{saving?'Сохранение…':'Сохранить'}</button>}
  </footer>
 </Dialog>;
}

export default function WindowsAlbumOrder({message,messages,token,onCancel}){
 const current=messages.find(m=>m.id===message.id)||message;
 const file=current.attachment;
 const preview=file&&/^(image|video)\//.test(file.mime);
 const hint=preview?(file.mime.startsWith('image/')?'Фотография':'Видео'):file?.name||'Сообщение';
 return <div className="windows-edit-context">
  <Icon name="edit"/>
  {preview&&!current.media_spoiler&&<span className="windows-edit-picture"><Thumbnail message={current} token={token}/></span>}
  <div className="windows-edit-copy"><strong>Редактирование</strong><span>{current.text||hint}</span></div>
  <button type="button" className="windows-edit-cancel" aria-label="Отменить редактирование" onClick={onCancel}><Icon name="close"/></button>
 </div>;
}

export function WindowsMediaEditMenu({message,token,onError,onSaved,disabled}){
 const [open,setOpen]=useState(false),[saving,setSaving]=useState(false);
 const menu=useRef(null),task=useRef(null);
 const covered=!!message.media_spoiler;
 useEffect(()=>()=>task.current?.abort(),[]);
 function close(){if(menu.current)menu.current.open=false;}
 async function spoiler(){
  if(task.current)return;
  close();
  const controller=task.current=new AbortController();
  setSaving(true);
  try{
   const rows=await request('/messages/'+message.id+'/media-spoiler',token,{hidden:!covered},controller.signal);
   if(!controller.signal.aborted)onSaved(rows,covered?'Спойлер снят':'Медиа скрыто под спойлером');
  }catch(e){if(!controller.signal.aborted)onError(e.message||'Не удалось изменить видимость');}
  finally{if(!controller.signal.aborted){task.current=null;setSaving(false);}}
 }
 return <>
  <details ref={menu} className="app-menu attach-menu edit-media-menu" onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();menu.current.querySelector('summary').focus();}
   }}>
   <summary aria-label="Действия с медиа" title="Действия с медиа">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
     <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>
     <path d="M14 4h3q3 0 3 3v3m-3-3 3 3 3-3M10 20H7q-3 0-3-3v-3m-3 3 3-3 3 3"/>
    </svg>
   </summary>
   <div className="app-menu-content">
    {message.album_id&&<button type="button" disabled={saving||disabled} onClick={()=>{close();setOpen(true);}}><svg viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
     <rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>
     <path d="M14 4h3q3 0 3 3v3m-3-3 3 3 3-3M10 20H7q-3 0-3-3v-3m-3 3 3-3 3 3"/>
    </svg>Изменить порядок</button>}
    <button type="button" disabled={saving||disabled} onClick={spoiler}><Icon name={covered?'check':'photo'}/>{covered?'Снять спойлер':'Скрыть под спойлер'}</button>
    <small>В версиях без поддержки спойлеров медиа может быть видно сразу.</small>
   </div>
  </details>
  {open&&<OrderDialog message={message} token={token} onClose={()=>setOpen(false)} onSaved={onSaved}/>}
 </>;
}
