import React,{useEffect,useRef,useState} from 'react';
import {hasDownloaded,revealDownloaded} from './WindowsDocument';
import {loadWindowsMedia} from './windows-media-loader';

// A shared stroke weight keeps the small desktop actions legible at 100–150% scaling.
const paths={
 reply:'M9 5 2 12l7 7v-4c6.5 0 10 1.5 13 5-1-8-5.5-11-13-11Z',
 quote:'M10 6H5a2 2 0 0 0-2 2v5h5q0 3-4 5m6-12v7q0 4-6 5 M21 6h-5a2 2 0 0 0-2 2v5h5q0 3-4 5m6-12v7q0 4-6 5',
 edit:'m4 15 11.6-11.6a2 2 0 0 1 2.8 0l2.2 2.2a2 2 0 0 1 0 2.8L9 20l-6 1z M14 5l5 5',
 copy:'M10 8h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2ZM16 5V4a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h.5',
 pin:'m10 5 2.5-2.5 9 9L19 14l-2-1.2-4 4 .3 3.2-9.4-9.4 3.3.3 4-4z M8.5 15.5 3 21',
 unpin:'M2 2l20 20M8.5 15.5 3 21M10 5l2.5-2.5 9 9L19 14l-2-1.2-1.3 1.3M13 16.8l.3 3.2-9.4-9.4 3.3.3 1.4-1.4',
 forward:'m15 5 7 7-7 7v-4c-6.5 0-10 1.5-13 5C3 12 7.5 9 15 9Z',
 export:'M12 2v13m-5-5 5 5 5-5M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5',
 save:'M5 5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16l-7-5-7 5Z',
 select:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6',
 delete:'M3 6h18M9 6V3h6v3m-10 0 1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7',
 folder:'M2.5 7V5a1 1 0 0 1 1-1H9l2 3h9a1.5 1.5 0 0 1 1.5 1.5V18a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2z M3 9.5h18',
 more:'m6 9 6 6 6-6'
};
function MenuIcon({name}){
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>;
}

async function savePhoto(file,blob,signal){
 if(window.volnaDesktop?.savePhoto){
  const bytes=await blob.arrayBuffer();
  signal.throwIfAborted();
  await window.volnaDesktop.savePhoto({name:file.name,mime:blob.type||file.mime,bytes});
 }else{
  const link=document.createElement('a'),url=URL.createObjectURL(blob);
  link.href=url;link.download=file.name;
  try{link.click();}finally{setTimeout(()=>URL.revokeObjectURL(url),60000);}
 }
}

async function clipboardImage(blob,signal){
 // Chromium's native image clipboard accepts PNG, even if the original was a JPEG.
 if(blob.type==='image/png')return blob;
 const image=await createImageBitmap(blob);
 try{
  signal.throwIfAborted();
  const canvas=new OffscreenCanvas(image.width,image.height);
  canvas.getContext('2d').drawImage(image,0,0);
  return await canvas.convertToBlob({type:'image/png'});
 }finally{image.close();}
}

export default function WindowsMessageActions({documentButton,saved,message,token,quickReactions,allowedReactions=null,meId,canSend,canManage,canDelete,
 onSelect,onCopy,onReply,onQuote,onForward,onSave,onPin,onEdit,onDelete,selectedQuote,close,react,expanded,setExpanded}){
 const [copyError,setCopyError]=useState(false);
 const image=token&&!message.expression&&message.attachment?.mime?.startsWith('image/');
 const [working,setWorking]=useState(''),[imageError,setImageError]=useState('');
 const current=useRef(null);
 useEffect(()=>()=>{current.current?.abort();current.current=null;},[token,message.id]);
 async function photoAction(kind){
  if(current.current)return;
  const task=new AbortController(),{signal}=task;
  current.current=task;setWorking(kind);setImageError('');
  try{
   const file={...message.attachment,messageId:message.id};
   const blob=await loadWindowsMedia(file,token,signal,0);
   signal.throwIfAborted();
   if(kind==='save')await savePhoto(file,blob,signal);
   else{
    const png=await clipboardImage(blob,signal);
    signal.throwIfAborted();
    await navigator.clipboard.write([new ClipboardItem({'image/png':png})]);
   }
   if(!signal.aborted)close();
  }catch{
   if(!signal.aborted)setImageError(kind==='save'?'Не удалось сохранить фото':'Не удалось скопировать фото');
  }finally{
   if(current.current===task){current.current=null;setWorking('');}
  }
 }
 const fileId=message.attachment?.id;
 const [missing,setMissing]=useState(false);
 async function locate(){
  if(working)return;
  setWorking('locate');
  const found=await revealDownloaded(fileId);
  setWorking('');
  if(found)close();else setMissing(true);
 }
 const choices=allowedReactions??(saved?['💡','⭐','🔥','✍️','📅','⚡','📰','❓']:quickReactions);
 const count=saved?8:6;
 const more=allowedReactions===null||choices.length>count;
 const hasText=!!message.text?.trim();
 const own=message.sender_id===meId;
 const mine=new Set(message.reactions?.filter(r=>r.user_id===meId).map(r=>r.emoji));
 const action=callback=>()=>{close();callback();};
 async function copy(){
  if(!selectedQuote){close();onCopy();return;}
  try{await navigator.clipboard.writeText(selectedQuote.text);close();}
  catch{setCopyError(true);}
 }
 return <>
  {choices.length>0&&<div className="reaction-picker message-quick-reactions" role="toolbar" aria-label={saved?'Теги в избранном':'Быстрые реакции'} data-tags={saved||undefined}>
   {saved&&!expanded&&<small>Добавьте эмодзи-тег для быстрого поиска</small>}
   {choices.slice(0,expanded?choices.length:count).map((emoji,index)=>{
    const selected=mine.has(emoji),key=index<count?String(index+1):undefined;
    return <button type="button" key={emoji} aria-label={'Реакция '+emoji} title={(saved?(selected?'Снять тег ':'Добавить тег '):(selected?'Снять реакцию ':'Поставить реакцию '))+emoji+(key?' · '+key:'')}
     aria-pressed={selected} aria-keyshortcuts={key} onClick={()=>react(emoji)}><span aria-hidden="true">{emoji}</span></button>;
   })}
   {more&&<button type="button" className="reaction-expand" aria-label={expanded?'Свернуть реакции':'Другие реакции'}
    title={expanded?'Свернуть реакции':'Другие реакции'} aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><MenuIcon name="more"/></button>}
  </div>}
  <div className="message-menu" role="menu" aria-label="Действия сообщения">
   {canSend&&<button role="menuitem" type="button" onClick={action(()=>onReply(selectedQuote))}><MenuIcon name="reply"/>{selectedQuote?'Ответить с цитатой':'Ответить'}</button>}
   {canSend&&onQuote&&!selectedQuote&&hasText&&<button role="menuitem" type="button" onClick={action(onQuote)}><MenuIcon name="quote"/>Выбрать фрагмент для цитаты</button>}
   {own&&canSend&&!message.poll&&!message.checklist&&<button role="menuitem" type="button" onClick={action(onEdit)}><MenuIcon name="edit"/>{saved?'Изменить':'Редактировать'}</button>}
   {canManage&&<button role="menuitem" type="button" onClick={action(onPin)}><MenuIcon name={message.pinned?'unpin':'pin'}/>{message.pinned?'Открепить':'Закрепить'}</button>}
   {image&&<>
    <button role="menuitem" type="button" onClick={()=>photoAction('save')} aria-disabled={!!working}><MenuIcon name="export"/>{working==='save'?'Загрузка фото…':'Сохранить как…'}</button>
    <button role="menuitem" type="button" onClick={()=>photoAction('copy')} aria-disabled={!!working} aria-keyshortcuts={!hasText?'Control+c':undefined}><MenuIcon name="copy"/>{working==='copy'?'Копирование…':'Копировать изображение'}</button>
    {imageError&&<div role="alert">{imageError}</div>}
   </>}
   {fileId&&hasDownloaded(fileId)&&<button role="menuitem" type="button" onClick={locate} aria-disabled={!!working}><MenuIcon name="folder"/>Показать в папке</button>}
   {documentButton&&<button role="menuitem" type="button" disabled={documentButton.disabled||!!documentButton.querySelector('.file-progress')}
    onClick={action(()=>documentButton.dispatchEvent(new Event('volna-save-document')))}><MenuIcon name="export"/>Сохранить как…</button>}
   {missing&&<div role="alert">Файл перемещён или удалён. Скачайте его снова.</div>}
   {(hasText||(!image&&message.attachment?.name))&&<button role="menuitem" type="button" aria-keyshortcuts="Control+c" onClick={copy}><MenuIcon name="copy"/>{selectedQuote?'Копировать выделенное':hasText?'Копировать':'Копировать имя файла'}<kbd aria-hidden="true">Ctrl+C</kbd></button>}
   {copyError&&<div role="alert">Нет доступа к буферу обмена</div>}
   <button role="menuitem" type="button" onClick={action(onForward)}><MenuIcon name="forward"/>Переслать</button>
   {!saved&&<button role="menuitem" type="button" onClick={action(onSave)}><MenuIcon name="save"/>В избранное</button>}
   <div role="separator"/>
   <button role="menuitem" type="button" onClick={action(onSelect)}><MenuIcon name="select"/>{saved?'Выделить':'Выбрать'}</button>
   {canDelete&&<button role="menuitem" type="button" className="danger" aria-keyshortcuts="Delete" onClick={action(onDelete)}><MenuIcon name="delete"/>{saved?'Удалить':'Удалить у всех'}<kbd aria-hidden="true">Del</kbd></button>}
  </div>
 </>;
}

// Keep shortcuts local to the portal. The shared message list also handles arrow keys.
export function windowsMenuKeys(event){
 if(event.defaultPrevented||event.nativeEvent?.isComposing||event.altKey||event.metaKey)return;
 const root=event.currentTarget,target=event.target;
 const handled=()=>{event.preventDefault();event.stopPropagation();};
 const focus=el=>{if(el){handled();el.focus();}};
 const key=event.key;
 if(root.querySelector('.emoji-panel')){
  const search=root.querySelector('input'),first=root.querySelector('.unicode-choice');
  if(target===search&&key==='ArrowDown')focus(first);
  if(target===search&&key==='Enter'&&first&&search.value.trim()){
   const query=search.value.trim().toLocaleLowerCase('ru');
   const exact=[...root.querySelectorAll('.unicode-choice')].find(el=>el.getAttribute('aria-label')?.toLocaleLowerCase('ru')===query+' '+el.textContent);
   handled();(exact||first).click();
  }
  if(target.closest('.emoji-categories')&&(key==='ArrowLeft'||key==='ArrowRight')){
   const tabs=[...root.querySelectorAll('.emoji-categories button')];
   focus(tabs[(tabs.indexOf(target)+(key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length]);
  }
  if(key==='Tab'){
   const stops=[...root.querySelectorAll('input,header button,.emoji-categories button[aria-pressed=true],.emoji-section-heading button,.emoji-edit-tools button,select,.unicode-choice')].filter(el=>el.getClientRects().length&&(!el.matches('.unicode-choice')||el===first));
   const from=stops.indexOf(target.matches('.unicode-choice')?first:target.closest('.emoji-categories')?root.querySelector('.emoji-categories [aria-pressed=true]'):target);
   focus(stops[(from+(event.shiftKey?-1:1)+stops.length)%stops.length]);
  }
  return;
 }
 const reactions=[...root.querySelectorAll('.message-quick-reactions button')],items=[...root.querySelectorAll('[role=menuitem]')];
 const inBar=reactions.includes(target),list=inBar?reactions:items,index=list.indexOf(target);
 if(index<0)return;
 const shortcut=event.ctrlKey&&event.code==='KeyC'?'Control+c':!event.ctrlKey&&(/^[1-8]$/.test(key)||key==='Delete')?key:null;
 if(shortcut){
  const button=root.querySelector('[aria-keyshortcuts="'+shortcut+'"]');
  if(button&&!event.repeat){handled();button.click();}
  return;
 }
 if(event.ctrlKey)return;
 if(key==='Home'||key==='End')focus(key==='Home'?list[0]:list.at(-1));
 if(key==='Tab')focus(inBar?items[0]:reactions[0]||items[0]);
 if(inBar){
  if(key==='ArrowLeft'||key==='ArrowRight')focus(list[(index+(key==='ArrowLeft'?-1:1)+list.length)%list.length]);
  if(key==='ArrowDown'||key==='ArrowUp'){
   const cols=getComputedStyle(target.parentElement).gridTemplateColumns.split(' ').length;
   const move=key==='ArrowDown'?cols:-cols;
   focus(list[index+move]||(move>0?items[0]:items.at(-1)));
  }
 }else{
  if(key==='ArrowDown')focus(items[index+1]||items[0]);
  if(key==='ArrowUp')focus(items[index-1]||reactions[0]||items.at(-1));
  if(key==='ArrowRight'||key==='ArrowLeft')focus(reactions[0]);
 }
}
