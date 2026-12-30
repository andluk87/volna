import {quoteFromSelection} from './reply-selection.mjs';
import React,{useCallback,useId,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Icon} from './ui';

import {fitMessagePopup} from './message-popup.mjs';
import './message-popup.css';
import WindowsMessageActions,{windowsMenuKeys} from './WindowsMessageActions';
import './windows-message-menu.css';
import deferredPanel from './deferredPanel';
const EmojiPicker=deferredPanel(()=>import('./EmojiPicker'));

export default function MessageMenu(props){
 const windows=typeof window!=='undefined'&&window.volnaDesktop?.platform==='win32';
 const {message,quickReactions,allowedReactions=null,meId,canSend,canManage,canDelete,onReact,onSelect,onCopy,onReply,onQuote,onForward,onSave,onPin,onEdit,onDelete}=props;
 const [selectedQuote,setSelectedQuote]=useState(null),capturedQuote=useRef(null);
 const owner=useRef(null),popup=useRef(null),[point,setPoint]=useState({x:0,y:0}),id=useId(),[open,setOpen]=useState(false),[expanded,setExpanded]=useState(false),previousExpanded=useRef(false);
 const close=useCallback(()=>{if(owner.current)owner.current.open=false;setOpen(false);setExpanded(false);previousExpanded.current=false;capturedQuote.current=null;},[]);
 const collapse=useCallback(()=>setExpanded(false),[]);
 const react=emoji=>{if(allowedReactions!==null&&!allowedReactions.includes(emoji))return;close();onReact(emoji);};
 const captureSelection=()=>{
  const fragment=quoteFromSelection(owner.current?.closest('[data-message-id]')?.querySelector('.message-text'),message.text||'',window.getSelection());
  capturedQuote.current=fragment;
 };
 const show=useCallback(details=>{
  for(const other of document.querySelectorAll('.message-actions[open]'))if(other!==details)other.removeAttribute('open');
  const fragment=quoteFromSelection(details.closest('[data-message-id]')?.querySelector('.message-text'),message.text||'',window.getSelection());
  if(fragment)capturedQuote.current=fragment;setSelectedQuote(capturedQuote.current);
  const anchor=details.getBoundingClientRect(),x=Number(details.dataset.menuX),y=Number(details.dataset.menuY);
  setPoint(details.dataset.menuX&&details.dataset.menuY?{x,y}:{x:anchor.right,y:anchor.bottom});
  previousExpanded.current=false;setExpanded(false);setOpen(true);
 },[message.text]);
 const toggle=event=>{
  const details=event.currentTarget;
  if(details.open)show(details);else{capturedQuote.current=null;setOpen(false);setExpanded(false);previousExpanded.current=false;}
  delete details.dataset.menuX;delete details.dataset.menuY;
 };
 useLayoutEffect(()=>{
  const details=owner.current,requested=()=>show(details);
  const article=windows?details.closest('[data-message-id]'):null;
  const keyboard=event=>{
   if(event.target!==article&&event.target!==details.querySelector('summary'))return;
   if(event.key!=='ContextMenu'&&!(event.key==='F10'&&event.shiftKey))return;
   event.preventDefault();event.stopPropagation();
   delete details.dataset.menuX;delete details.dataset.menuY;details.open=true;show(details);
  };
  details.addEventListener('volna-message-menu-open',requested);
  article?.addEventListener('keydown',keyboard);
  return()=>{details.removeEventListener('volna-message-menu-open',requested);article?.removeEventListener('keydown',keyboard);};
 },[show,windows]);
 useLayoutEffect(()=>{
  if(!open||!popup.current)return;
  const root=popup.current,details=owner.current,conversation=details.closest('.conversation');
  const position=()=>{
   const viewport=window.visualViewport;
   const size={viewportTop:document.querySelector('.desktop-titlebar')?.getBoundingClientRect().bottom||0,x:point.x,y:point.y,width:expanded?320:windows?(props.saved?302:276):268,height:0,viewportWidth:viewport?.width||innerWidth,viewportHeight:viewport?.height||innerHeight,bounds:conversation?.getBoundingClientRect()};
   const initial=fitMessagePopup(size);root.style.width=initial.width+'px';root.style.maxHeight=initial.maxHeight+'px';
   const fitted=fitMessagePopup({...size,height:root.getBoundingClientRect().height});
   root.style.left=fitted.left+'px';root.style.top=fitted.top+'px';root.dataset.positioned='true';
  };
  position();const observer=new ResizeObserver(position);observer.observe(root);if(windows&&conversation)observer.observe(conversation);window.addEventListener('resize',position);window.visualViewport?.addEventListener('resize',position);
  const focus=expanded?root.querySelector('input'):previousExpanded.current?root.querySelector('.reaction-expand'):root.querySelector('.message-menu>button');
  let mounted;
  if(windows&&expanded&&!focus){
   if(allowedReactions!==null)root.querySelector('.message-quick-reactions button:nth-child(7)')?.focus({preventScroll:true});
   else{
    // The full picker is loaded on demand, so its search box may not exist yet.
    root.focus({preventScroll:true});
    mounted=new MutationObserver(()=>{
     const input=root.querySelector('input,[role=alert] button');
     if(input){mounted.disconnect();if(document.activeElement===root)input.focus({preventScroll:true});}
    });
    mounted.observe(root,{childList:true,subtree:true});
   }
  }else focus?.focus({preventScroll:true});
  previousExpanded.current=expanded;
  const escape=event=>{if(event.key!=='Escape')return;event.preventDefault();event.stopPropagation();if(expanded)setExpanded(false);else{close();details.querySelector('summary')?.focus({preventScroll:true});}};
  window.addEventListener('keydown',escape,true);
  return()=>{mounted?.disconnect();observer.disconnect();window.removeEventListener('resize',position);window.visualViewport?.removeEventListener('resize',position);window.removeEventListener('keydown',escape,true);};
 },[open,expanded,close,point,windows,props.saved,allowedReactions===null]);
 const action=(callback)=>()=>{close();callback();};
 const own=message.sender_id===meId;
 const quick=windows&&!message.album_id&&(allowedReactions??(props.saved?['💡']:quickReactions))?.[0];
 const picked=quick&&message.reactions?.some(r=>r.user_id===meId&&r.emoji===quick);
 return <><details ref={owner} className="message-actions" data-menu-owner={id} onToggle={toggle}>
  <summary onPointerDown={captureSelection} aria-label={'Действия сообщения '+message.id} aria-haspopup={windows?'menu':undefined} aria-controls={windows&&open?id:undefined} aria-expanded={open}><Icon name="more"/></summary>
 </details>
 {quick&&<button type="button" className="windows-quick-reaction" tabIndex={-1}
  aria-label={'Быстрая реакция '+quick} aria-pressed={!!picked}
  title={(picked?'Снять реакцию ':'Поставить реакцию ')+quick}
  onMouseDown={e=>e.preventDefault()} onClick={()=>react(quick)}>{quick}</button>}
 {open&&createPortal(<div ref={popup} className={'message-popup'+(expanded?' message-popup-expanded':'')} data-message-menu-owner={id} id={windows?id:undefined}
   data-windows-menu={windows||undefined} onKeyDown={windows?windowsMenuKeys:undefined} tabIndex={windows?-1:undefined}
   onContextMenu={windows?event=>{event.stopPropagation();if(!event.target.closest('input'))event.preventDefault();}:undefined}>
  {expanded&&allowedReactions===null?<EmojiPicker reaction onPick={react} onClose={collapse}/>:windows?
   <WindowsMessageActions {...props} documentButton={owner.current?.closest('article')?.querySelector('button.windows-document')} selectedQuote={selectedQuote} close={close} react={react} expanded={expanded} setExpanded={setExpanded}/>:<>
   <div className="reaction-picker message-quick-reactions" role="toolbar" aria-label="Быстрые реакции">
    {(allowedReactions===null?quickReactions:allowedReactions).slice(0,expanded?24:6).map(emoji=><button type="button" key={emoji} aria-label={'Реакция '+emoji} aria-pressed={message.reactions?.some(r=>r.emoji===emoji&&r.user_id===meId)||false} onClick={()=>react(emoji)}>{emoji}</button>)}
    {(allowedReactions===null||allowedReactions.length>6)&&<button type="button" className="reaction-expand" aria-label="Другие реакции" title="Другие реакции" aria-expanded={expanded} onClick={()=>setExpanded(true)}><Icon name="down"/></button>}
   </div>
   <div className="message-menu" role="menu" aria-label="Действия сообщения">
    {canSend&&<button type="button" role="menuitem" onClick={action(()=>onReply(selectedQuote))}><Icon name="reply"/>{selectedQuote?'Ответить с цитатой':'Ответить'}</button>}
    {canSend&&onQuote&&!selectedQuote&&message.text?.trim()&&<button type="button" role="menuitem" onClick={action(onQuote)}><Icon name="reply"/>Выбрать фрагмент для цитаты</button>}
    {canManage&&<button type="button" role="menuitem" onClick={action(onPin)}><Icon name="pin"/>{message.pinned?'Открепить':'Закрепить'}</button>}
    <button type="button" role="menuitem" onClick={action(()=>selectedQuote?navigator.clipboard.writeText(selectedQuote.text).catch(()=>{}):onCopy())}><Icon name="copy"/>{selectedQuote?'Копировать выделенное':'Копировать'}</button>
    <button type="button" role="menuitem" onClick={action(onForward)}><Icon name="forward"/>Переслать</button>
    <button type="button" role="menuitem" onClick={action(onSave)}><Icon name="bookmark"/>В избранное</button>
    {own&&canSend&&!message.poll&&!message.checklist&&<button type="button" role="menuitem" onClick={action(onEdit)}><Icon name="edit"/>Редактировать</button>}
    {canDelete&&<button type="button" role="menuitem" className="danger" onClick={action(onDelete)}><Icon name="trash"/>Удалить у всех</button>}
    <button type="button" role="menuitem" onClick={action(onSelect)}><Icon name="check"/>Выбрать</button>
   </div>
  </>}
 </div>,document.body)}</>;
}
