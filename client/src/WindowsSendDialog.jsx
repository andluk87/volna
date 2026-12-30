import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from './ui';
import Dialog from './Dialog';
import ScheduleDialog from './ScheduleDialog';
import {isAnimatedPhoto,preparePhoto} from './prepare-photo.mjs';
import {desktopSize,materializeSelection,windowsSelection,windowsMediaFile} from './windows-send.mjs';

function Preview({item,onRotate,disabled}){
 const [url,setUrl]=useState(''),[rotate,setRotate]=useState(false);
 const video=item.mime.startsWith('video/');
 useEffect(()=>{
  let live=true;
  const src=URL.createObjectURL(item.raw);
  setUrl(src);
  if(!video)isAnimatedPhoto(item.raw).then(animated=>{if(live)setRotate(!animated);}).catch(()=>{});
  return()=>{live=false;URL.revokeObjectURL(src);};
 },[item.raw,video]);
 return <>
  {url&&(video?<video src={url} controls preload="metadata"/>:
   <img alt={item.name} decoding="async" src={url} className={item.rotation%180?'turned':''} style={{transform:'rotate('+item.rotation+'deg)'}}/>)}
  {rotate&&<button type="button" className="windows-rotate" disabled={disabled} aria-label={'Повернуть '+item.name} title="Повернуть на 90°" onClick={onRotate}>↻</button>}
 </>;
}

function FileIcon(){
 return <span className="windows-file-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7 3h7l7 7v7a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm6 2v4a2 2 0 0 0 2 2h4Z"/></svg></span>;
}

export default function WindowsSendDialog({draft,onChange,onSend,scheduled,direct,ctrlEnter,disabled,storageFailed}){
 const items=[draft.file,...(draft.files||[])],media=items[0].windowsMode==='media';
 const caption=useRef(null),input=useRef(null),task=useRef(null);
 const [popup,setPopup]=useState(''),[error,setError]=useState(''),[progress,setProgress]=useState('');
 const [schedule,setSchedule]=useState(false);
 const busy=disabled||!!progress;
 const title=media?(items.length>1?'Отправить альбом':items[0].mime.startsWith('video/')?'Отправить видео':'Отправить фото'):
  items.length>1?'Отправить файлы':'Отправить как файл';
 useEffect(()=>()=>{task.current?.abort();},[]);
 useLayoutEffect(()=>{const el=caption.current;el.focus();el.setSelectionRange(el.value.length,el.value.length);},[]);
 useLayoutEffect(()=>{const el=caption.current;el.style.height='auto';el.style.height=el.scrollHeight+'px';},[draft.text]);
 function change(items){
  setPopup('');setError('');
  onChange({file:items[0]||null,files:items.slice(1)});
 }
 function add(files){
  if(busy||!files.length)return;
  try{change(windowsSelection(files,items,media));}catch(e){setError(e.message);}
 }
 function close(){
  if(popup){setPopup('');return;}
  if(task.current){task.current.abort();task.current=null;setProgress('');return;}
  if(!disabled)change([]);
 }
 function move(i,by){
  const next=items.slice();next.splice(i+by,0,...next.splice(i,1));change(next);
 }
 function emoji(value){
  const el=caption.current,start=el.selectionStart;
  if(el.value.length+value.length-(el.selectionEnd-start)>4000)return;
  onChange({text:el.value.slice(0,start)+value+el.value.slice(el.selectionEnd)});setPopup('');
  requestAnimationFrame(()=>{if(el.isConnected){el.focus();el.setSelectionRange(start+value.length,start+value.length);}});
 }
 async function submit(options={}){
  if(busy||task.current)return;
  setPopup('');setError('');setSchedule(false);
  if(scheduled&&!options.schedule_at){setSchedule(true);return;}
  const controller=task.current=new AbortController();
  try{
   const prepared=await materializeSelection(items,preparePhoto,(i,count)=>setProgress('Подготовка фото · '+i+' из '+count),controller.signal);
   controller.signal.throwIfAborted();
   onSend({...draft,...prepared},options);
  }catch(e){if(!controller.signal.aborted)setError(e.message||'Не удалось подготовить файл');}
  finally{if(task.current===controller){task.current=null;setProgress('');}}
 }
 return <Dialog title={title} className="windows-send" onClose={close}>
  <div className="windows-send-body" onPointerDown={e=>{if(!e.target.closest('.windows-popup,.windows-options,.windows-emoji'))setPopup('');}}
   onDragOver={e=>{e.preventDefault();e.stopPropagation();}} onDrop={e=>{e.preventDefault();e.stopPropagation();add(e.dataTransfer.files);}}>
   <button type="button" className="windows-options" aria-label="Варианты отправки" aria-expanded={popup==='options'} disabled={busy}
    onClick={()=>setPopup(popup==='options'?'':'options')}><Icon name="more"/></button>
   {popup==='options'&&<div className="windows-popup" role="menu">
    {!scheduled&&<button type="button" role="menuitem" onClick={()=>submit({silent:true})}><Icon name="bellOff"/>Отправить без звука</button>}
    <button type="button" role="menuitem" onClick={()=>{setPopup('');setSchedule(true);}}><Icon name="calendar"/>Отправить позже</button>
    {direct&&!scheduled&&<button type="button" role="menuitem" onClick={()=>submit({when_online:true})}><Icon name="clock"/>Когда будет в сети</button>}
   </div>}
   <div className={'windows-send-list '+(media?'as-media':'as-files')}>
    {items.map((item,i)=><div key={item.id} className={'windows-send-item '+(media?'':'draft-file')}>
     {media?<Preview item={item} disabled={busy} onRotate={()=>change(items.map(f=>f===item?{...f,rotation:(f.rotation+90)%360}:f))}/>:
      <><FileIcon/><div className="windows-send-name"><strong title={item.name}>{item.name}</strong><small>{desktopSize(item.size)}</small></div></>}
     <div className="windows-item-actions">
      {i>0&&<button type="button" disabled={busy} aria-label={'Переместить выше '+item.name} onClick={()=>move(i,-1)}>↑</button>}
      {i<items.length-1&&<button type="button" disabled={busy} aria-label={'Переместить ниже '+item.name} onClick={()=>move(i,1)}>↓</button>}
      <button type="button" disabled={busy} aria-label={'Убрать вложение '+item.name} onClick={()=>change(items.filter(f=>f!==item))}><Icon name="close"/></button>
     </div>
    </div>)}
   </div>
   {items.every(f=>windowsMediaFile(f.raw))&&<label className="windows-compress">
    <input type="checkbox" checked={media} disabled={busy} onChange={e=>change(items.map(f=>({...f,windowsMode:e.target.checked?'media':'file'})))}/>
    {items.some(f=>f.mime.startsWith('video/'))?'Отправить как медиа':'Сжать изображения'}
   </label>}
   <div className="windows-caption">
    <label htmlFor="windows-caption">Подпись</label>
    <textarea id="windows-caption" rows="1" maxLength={4000} value={draft.text} disabled={busy} ref={caption}
     onChange={e=>onChange({text:e.target.value})}
     onPaste={e=>{if(e.clipboardData.files.length){e.preventDefault();add(e.clipboardData.files);}}}
     onKeyDown={e=>{
      if(e.key==='Enter'&&!e.nativeEvent.isComposing&&!e.shiftKey&&!e.altKey&&(!ctrlEnter||e.ctrlKey||e.metaKey)){
       e.preventDefault();if(!e.repeat)submit();
      }
     }}/>
    <button type="button" className="windows-emoji" aria-label="Эмодзи для подписи" disabled={busy} onClick={()=>setPopup(popup==='emoji'?'':'emoji')}><Icon name="smile"/></button>
    {popup==='emoji'&&<div className="windows-popup">{['😀','😂','😍','👍','❤️','🔥','👏','🎉','😎','🤝','✨','🙏'].map(value=>
     <button type="button" key={value} onClick={()=>emoji(value)}>{value}</button>)}</div>}
   </div>
   {(error||storageFailed)&&<p role="alert">{error||'Не удалось сохранить черновик на устройстве'}</p>}
   {progress&&<small role="status">{progress}</small>}
   <input type="file" multiple hidden ref={input} aria-label="Добавить вложения" onChange={e=>{add(e.target.files);e.target.value='';}}/>
   <div className="windows-send-footer">
    <button type="button" disabled={busy||items.length>=10} onClick={()=>input.current.click()}>Добавить</button>
    <button type="button" onClick={close}>Отмена</button>
    <button type="button" className="windows-submit" disabled={busy} onContextMenu={e=>{e.preventDefault();setPopup('options');}} onClick={()=>submit()}>{scheduled?'Запланировать':'Отправить'}</button>
   </div>
  </div>
  {schedule&&<ScheduleDialog onClose={()=>setSchedule(false)} onConfirm={submit}/>}
 </Dialog>;
}
