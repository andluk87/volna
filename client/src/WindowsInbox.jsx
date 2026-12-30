import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {request} from './api';
import {Avatar,Icon} from './ui';
import Dialog from './Dialog';
import DesktopRailIcon from './DesktopRailIcon';
import {notificationUnreadCount} from './desktop-notifications.mjs';
import {chatCount} from './count-labels.mjs';
import {isEmoji} from '../../shared/emoji-text.mjs';

const choices='😊 🥳 🥰 😎 🤩 😴 🥹 😇 😌 🧐 😅 🤝 🌊 💙 ❤️ 🔥 ⚡ ⭐ 🌈 ☀️ 🌙 ☕ 💻 💼 🎧 📚 🎮 🎨 🎸 🏃 🚗 🚴 ✈️ 🏖️ 🏡 🌲'.split(' ');

export function EmojiStatusDialog({me,token,onSaved,onClose}){
 const [emoji,setEmoji]=useState(me.emoji_status||''),[saving,setSaving]=useState(false),[error,setError]=useState('');
 const pending=useRef(null);
 useEffect(()=>()=>pending.current?.abort(),[]);
 async function save(next){
  if(pending.current||next!==''&&!isEmoji(next))return;
  const controller=pending.current=new AbortController();
  setSaving(true);setError('');
  try{
   const updated=await request('/profile/emoji-status',token,{emoji:next},controller.signal);
   if(controller.signal.aborted||updated.id!==me.id)return;
   onSaved(updated);onClose();
  }catch(e){if(!controller.signal.aborted)setError(e.message);}
  finally{pending.current=null;if(!controller.signal.aborted)setSaving(false);}
 }
 return <Dialog title="Эмодзи-статус" className="windows-status" onClose={onClose}>
  <p>Другие пользователи увидят эмодзи рядом с вашим именем в профиле и в списке чатов.</p>
  <div className="status-choices">{choices.map(item=><button type="button" key={item} aria-pressed={emoji===item} onClick={()=>setEmoji(item)} disabled={saving}>{item}</button>)}</div>
  <label>Свой эмодзи<input aria-label="Свой эмодзи" maxLength={32} placeholder="Win + ." value={emoji} disabled={saving}
   onChange={e=>setEmoji(e.target.value.trim())} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&isEmoji(emoji))save(emoji);}}/></label>
  {emoji&&!isEmoji(emoji)&&<small>Выберите один эмодзи</small>}
  {error&&<p role="alert" className="error">{error}</p>}
  <footer>
   {me.emoji_status&&<button type="button" disabled={saving} onClick={()=>save('')}>Убрать статус</button>}
   <button type="button" disabled={saving} onClick={onClose}>Отмена</button>
   <button type="button" disabled={saving||!isEmoji(emoji)} onClick={()=>save(emoji)}>Сохранить</button>
  </footer>
 </Dialog>;
}

export function ArchiveRow({chats,settings,onClick}){
 const unread=notificationUnreadCount(chats,settings,true);
 const names=chats.slice(0,4).map(chat=>chat.name).join(', ');
 return <button className="archive-entry" onClick={onClick} title={chatCount(chats.length)}>
  <span className="archive-avatar"><DesktopRailIcon kind="archive"/></span>
  <span className="archive-copy"><strong>Архив</strong><small>{names||chatCount(chats.length)}</small></span>
  {unread>0?<span className="badge" title={String(unread)}>{unread>99999?'99999+':unread}</span>:
   chats.some(c=>c.manual_unread)&&<span className="badge unread-dot" aria-label="Непрочитанные"/>}
 </button>;
}

// Avatar shortcuts represent actual unread conversations. The list is already
// filtered to the current folder and sorted by pin and message date.
export function UnreadShortcuts({chats,onSelect,token}){
 const items=chats.filter(c=>c.unread>0&&!c.muted&&!c.archived&&!c.saved).slice(0,3);
 if(!items.length)return null;
 return <div className="dialog-shortcuts">
  {items.map(chat=><button type="button" key={chat.id} aria-label={'Открыть непрочитанные в чате '+chat.name}
   title={chat.name+' · '+chat.unread} onClick={()=>onSelect(chat.id)}>
   <Avatar name={chat.name} id={chat.peer_id||chat.id} src={chat.avatar_url} token={token}/>
  </button>)}
 </div>;
}

export function useFolderDisplay(barKey){
 const [display,setDisplay]=useState({style:'auto',tags:false});
 const key=barKey&&barKey+'.display';
 useLayoutEffect(()=>{
  let value;
  try{if(key)value=JSON.parse(localStorage.getItem(key));}catch{}
  setDisplay({style:['labels','icons','both'].includes(value?.style)?value.style:'auto',tags:value?.tags===true});
 },[key]);
 function save(changes){
  const next={...display,...changes};
  try{if(key)localStorage.setItem(key,JSON.stringify(next));}catch{}
  setDisplay(next);
 }
 return [display,save];
}
