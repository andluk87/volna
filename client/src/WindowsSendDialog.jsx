import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from './ui';
import Dialog from './Dialog';
import ScheduleDialog from './ScheduleDialog';
import {isAnimatedPhoto,preparePhoto} from './prepare-photo.mjs';
import {safeFileName} from './windows-zip.mjs';
import {zipSelection,desktopSize,materializeSelection,windowsSelection,windowsMediaFile} from './windows-send.mjs';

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
   <img draggable={false} alt={item.name} decoding="async" src={url} className={item.rotation%180?'turned':''} style={{transform:'rotate('+item.rotation+'deg)'}}/>)}
  {rotate&&<button type="button" className="windows-rotate" disabled={disabled} aria-label={'Повернуть '+item.name} title="Повернуть на 90°" onClick={onRotate}>↻</button>}
 </>;
}

function FileIcon(){
 return <span className="windows-file-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d="M7 3h7l7 7v7a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm6 2v4a2 2 0 0 0 2 2h4Z"/></svg></span>;
}

export default function WindowsSendDialog({draft,onChange,onSend,scheduled,direct,saved,ctrlEnter,disabled,storageFailed}){
 const items=[draft.file,...(draft.files||[])],media=items[0].windowsMode==='media';
 const caption=useRef(null),input=useRef(null),task=useRef(null);
 const [popup,setPopup]=useState(''),[error,setError]=useState(''),[progress,setProgress]=useState('');
 const [schedule,setSchedule]=useState(false);
 const busy=disabled||!!progress;
 const drag=useRef(null),replacement=useRef(null),replaceAt=useRef(null);
 const [target,setTarget]=useState(null),[rename,setRename]=useState(null);
 const archived=!media&&!!items[0].archive,covered=media&&!!items[0].spoiler;
 const effect=direct?items[0].effect:null;
 const choice=items.find(f=>f.id===popup);
 function finishDrag(){drag.current=null;setTarget(null);}
 function more(item,e){
  if(busy)return;
  e.preventDefault();e.stopPropagation();
  setPopup(popup===item.id?'':item.id);
 }
 function replace(file){
  if(!file||busy)return;
  try{
   const [item]=windowsSelection([file],[],media);
   const next=items.map(f=>f.id===replaceAt.current?item:f);
   const mode=media&&next.every(f=>windowsMediaFile(f.raw))?'media':'file';
   change(next.map(f=>({...f,windowsMode:mode})));
  }catch(e){setError(e.message);}
 }
 function saveName(){
  if(!rename?.name.trim())return;
  const item=items.find(f=>f.id===rename.id);
  if(!item)return;
  const name=safeFileName(rename.name);
  const raw=new File([item.raw],name,{type:item.raw.type,lastModified:item.raw.lastModified});
  change(items.map(f=>f===item?{...f,name,raw}:f));
  setRename(null);
 }
 const title=media?(items.length>1?'Отправить альбом':items[0].mime.startsWith('video/')?'Отправить видео':'Отправить фото'):
  items.length>1?'Отправить файлы':'Отправить как файл';
 useEffect(()=>()=>{task.current?.abort();},[]);
 useLayoutEffect(()=>{const el=caption.current;el.focus();el.setSelectionRange(el.value.length,el.value.length);},[]);
 useLayoutEffect(()=>{const el=caption.current;el.style.height='auto';el.style.height=el.scrollHeight+'px';},[draft.text]);
 function change(next,flags={}){
  setPopup('');setError('');
  const updated=next.map(item=>({...item,archive:archived,spoiler:covered,effect,...flags}));
  onChange({file:updated[0]||null,files:updated.slice(1)});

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
   let selection=items;
   if(archived){
    setProgress('Подготовка ZIP…');
    const archive=await zipSelection(items,(i,count)=>setProgress('Создание ZIP · '+i+' из '+count),controller.signal);
    selection=windowsSelection([archive],[],false);
   }
   const prepared=await materializeSelection(selection,preparePhoto,(i,count)=>setProgress('Подготовка фото · '+i+' из '+count),controller.signal);
   controller.signal.throwIfAborted();
   onSend({...draft,...prepared},{...options,...(covered?{media_spoiler:true}:{}),...(effect?{effect}:{})});
  }catch(e){if(!controller.signal.aborted)setError(e.message||'Не удалось подготовить файл');}
  finally{if(task.current===controller){task.current=null;setProgress('');}}
 }
 return <Dialog title={title} className="windows-send" onClose={close}>
  <div className="windows-send-body" onPointerDown={e=>{if(!e.target.closest('.windows-popup,.windows-options,.windows-emoji,.windows-file-more'))setPopup('');}}
   onDragOver={e=>{e.preventDefault();e.stopPropagation();}} onDrop={e=>{e.preventDefault();e.stopPropagation();add(e.dataTransfer.files);}}>
   <button type="button" className="windows-options" aria-label="Варианты отправки" aria-expanded={popup==='options'} disabled={busy}
    onClick={()=>setPopup(popup==='options'?'':'options')}><Icon name="more"/></button>
   {popup==='options'&&<div className="windows-popup" role="menu">
    {direct&&<div className="send-effects">
     <small>Добавить анимированный эффект</small>
     {['👍','❤️','🔥','🎉','🥰'].map(value=><button type="button" key={value} aria-label={'Эффект '+value}
      aria-pressed={value===effect} onClick={()=>change(items,{effect:effect===value?null:value})}>{value}</button>)}
    </div>}
    {!media&&<button type="button" role="menuitem" onClick={()=>change(items,{archive:!archived})}><Icon name={archived?'check':'clip'}/>{archived?'Отправить без архива':'Поместить в ZIP-архив'}</button>}
    {media&&<button type="button" role="menuitem" onClick={()=>change(items,{spoiler:!covered})}><Icon name={covered?'check':'photo'}/>{covered?'Снять спойлер':'Скрыть под спойлер'}</button>}
    {!scheduled&&<button type="button" role="menuitem" onClick={()=>submit({silent:true})}><Icon name="bellOff"/>Отправить без звука</button>}
    <button type="button" role="menuitem" onClick={()=>{setPopup('');setSchedule(true);}}><Icon name="calendar"/>{saved?'Задать напоминание':'Отправить позже'}</button>
    {direct&&!scheduled&&<button type="button" role="menuitem" onClick={()=>submit({when_online:true})}><Icon name="clock"/>Когда будет в сети</button>}
   </div>}
   {choice&&<div className="windows-popup file-choice" role="menu">
    <strong>{choice.name}</strong>
    <button type="button" role="menuitem" onClick={()=>{replaceAt.current=choice.id;setPopup('');replacement.current.click();}}><Icon name="clip"/>Заменить</button>
    <button type="button" role="menuitem" onClick={()=>{setPopup('');setRename({id:choice.id,name:choice.name});}}><Icon name="edit"/>Переименовать</button>
    <button type="button" role="menuitem" onClick={()=>change(items.filter(f=>f!==choice))}><Icon name="close"/>Убрать вложение</button>
   </div>}
   <input type="file" hidden ref={replacement} aria-label="Замена вложения" onChange={e=>{replace(e.target.files[0]);e.target.value='';}}/>
   <div className={'windows-send-list '+(media?'as-media':'as-files')}>
    {items.map((item,i)=><div key={item.id} className={'windows-send-item '+(media?'':'draft-file')}
     data-target={target===item.id||undefined} draggable={!busy&&items.length>1}
     onContextMenu={e=>more(item,e)}
     onDragStart={e=>{
      if(busy||items.length<2){e.preventDefault();return;}
      e.stopPropagation();drag.current=item.id;e.dataTransfer.effectAllowed='move';
      e.dataTransfer.setData('application/x-volna-draft-file',item.id);
     }}
     onDragOver={e=>{
      if(!drag.current)return;
      e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';
      if(target!==item.id)setTarget(item.id);
     }}
     onDrop={e=>{
      if(!drag.current)return;
      e.preventDefault();e.stopPropagation();
      const from=items.findIndex(f=>f.id===drag.current);
      if(!busy&&from>=0&&from!==i)move(from,i-from);
      finishDrag();
     }} onDragEnd={finishDrag}>
     {media?<Preview item={item} disabled={busy} onRotate={()=>change(items.map(f=>f===item?{...f,rotation:(f.rotation+90)%360}:f))}/>:
      <><FileIcon/><div className="windows-send-name"><strong title={item.name}>{item.name}</strong><small>{desktopSize(item.size)}</small></div></>}
     <div className="windows-item-actions">
      {i>0&&<button type="button" disabled={busy} aria-label={'Переместить выше '+item.name} onClick={()=>move(i,-1)}>↑</button>}
      {i<items.length-1&&<button type="button" disabled={busy} aria-label={'Переместить ниже '+item.name} onClick={()=>move(i,1)}>↓</button>}
      {!media&&<button type="button" className="windows-file-more" aria-label={'Действия с файлом '+item.name} disabled={busy} aria-expanded={popup===item.id} onClick={e=>more(item,e)}><Icon name="more"/></button>}
      <button type="button" disabled={busy} aria-label={'Убрать вложение '+item.name} onClick={()=>change(items.filter(f=>f!==item))}><Icon name="close"/></button>
     </div>
    </div>)}
   </div>
   {items.every(f=>windowsMediaFile(f.raw))&&<label className="windows-compress">
    <input type="checkbox" checked={media} disabled={busy} onChange={e=>change(items.map(f=>({...f,windowsMode:e.target.checked?'media':'file'})))}/>
    {items.some(f=>f.mime.startsWith('video/'))?'Отправить как медиа':'Сжать изображения'}
   </label>}
   {archived&&<button className="send-mode" type="button" disabled={busy} onClick={()=>change(items,{archive:false})}>Один ZIP-архив · отменить</button>}
   {covered&&<><button className="send-mode" type="button" disabled={busy} onClick={()=>change(items,{spoiler:false})}>Спойлер · снять</button>
    <small>В версиях без поддержки спойлеров медиа может быть видно сразу.</small></>}
   {effect&&<button className="send-mode" type="button" disabled={busy} onClick={()=>change(items,{effect:null})}>{effect} Убрать эффект</button>}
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
  {rename&&<Dialog title="Переименовать файл" className="rename-attachment" onClose={()=>setRename(null)}>
   <input autoFocus aria-label="Имя файла" maxLength={150} value={rename.name} onChange={e=>setRename({...rename,name:e.target.value})}
    onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();saveName();}}}/>
   <div className="windows-send-footer">
    <button type="button" onClick={()=>setRename(null)}>Отмена</button>
    <button type="button" disabled={!rename.name.trim()} onClick={saveName}>Сохранить</button>
   </div>
  </Dialog>}
  {schedule&&<ScheduleDialog onClose={()=>setSchedule(false)} onConfirm={submit}/>}
 </Dialog>;
}
