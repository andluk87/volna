import React,{useEffect,useRef,useState} from 'react';
import {request,fileBlob} from './api';
import {DEMO_TOKEN} from './demo-api.mjs';
import {memberCount} from './count-labels.mjs';
import {presenceLabel} from './presence.mjs';
import {Avatar,Icon} from './ui';
import Dialog from './Dialog';

// Keep avatar access separate from message history and its edit / delete actions.
function ProfilePhoto({src,name,token,onClose}){
 const [url,setUrl]=useState(''),[failed,setFailed]=useState(false),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  let object;
  setUrl('');setFailed(false);
  if(src.startsWith('/api/files/')){
   fileBlob(src.split('/').at(-1),token,controller.signal).then(blob=>{
    if(!controller.signal.aborted){object=URL.createObjectURL(blob);setUrl(object);}
   }).catch(()=>{if(!controller.signal.aborted)setFailed(true);});
  }else setUrl(src);
  return()=>{controller.abort();if(object)URL.revokeObjectURL(object);};
 },[src,token,attempt]);
 return <Dialog title={name} onClose={onClose} closeLabel="Закрыть фото профиля" className="windows-profile-photo">
  {failed?<p role="alert">Фото недоступно <button onClick={()=>setAttempt(n=>n+1)}>Повторить</button></p>
   :url?<img key={attempt} alt={'Фото профиля '+name} src={url} referrerPolicy="no-referrer" onError={()=>setFailed(true)}/>
   :<p role="status">Загрузка фото…</p>}
 </Dialog>;
}

function CopyValue({value,label}){
 const [status,setStatus]=useState('');
 const timer=useRef(null);
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 async function copy(){
  try{await navigator.clipboard.writeText(value);setStatus('Скопировано');}
  catch{setStatus('Не удалось скопировать');}
  clearTimeout(timer.current);timer.current=setTimeout(()=>setStatus(''),2000);
 }
 return <button className="win-info-copy" onClick={copy} aria-label={label} title={label}>
  <Icon name={status==='Скопировано'?'check':'copy'}/>
  {status&&<span role="status">{status}</span>}
 </button>;
}

function ProfileActions({chat,token,profile,onCall,onSearch,onProfile,onManage,onClose,community}){
 // Direct chats can belong to a bot. A display name or username is not evidence.
 const [canCall,setCanCall]=useState(false);
 const direct=!!onCall&&token!==DEMO_TOKEN&&chat.kind==='direct'&&!chat.saved&&!chat.bot&&!chat.is_bot;
 useEffect(()=>{
  setCanCall(false);
  if(!direct)return;
  // Older servers only expose the commands endpoint.
  if(chat.is_bot!=null){setCanCall(true);return;}
  const controller=new AbortController();
  request('/chats/'+chat.id+'/bot-commands',token,undefined,controller.signal)
   .then(result=>{if(!controller.signal.aborted)setCanCall(Array.isArray(result?.commands)&&!result.commands.length);})
   .catch(()=>{}); // Keep calls hidden when bot status is unknown.
  return()=>controller.abort();
 },[chat.id,chat.is_bot,token,direct]);
 function call(video){onClose();onCall(chat,video);}
 const peer=profile?.id||chat.peer_id;
 const manage=['owner','admin'].includes(chat.role)?'Управление':chat.kind==='channel'?'О канале':'Участники';
 return <div className="win-info-actions" role="group" aria-label="Действия с чатом">
  {community?<button onClick={onManage} aria-label="Участники и управление"><Icon name="group"/>{manage}</button>
   :<button disabled={!peer} onClick={()=>onProfile(peer)} aria-label="Открыть профиль"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21v-2a6 6 0 0 1 6-5h4a6 6 0 0 1 6 5v2" strokeLinecap="round"/></svg>Профиль</button>}
  {direct&&canCall&&<>
   <button onClick={()=>call(false)} aria-label="Голосовой звонок"><Icon name="phone"/>Звонок</button>
   <button onClick={()=>call(true)} aria-label="Видеозвонок"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><rect x="2" y="6" width="13.5" height="12" rx="3"/><path d="m15.5 10 6-3.5v11l-6-3.5z"/></svg>Видео</button>
  </>}
  {onSearch&&<button onClick={onSearch} aria-label="Искать в этом чате"><Icon name="search"/>Поиск</button>}
 </div>;
}

export default function WindowsInfoSummary({chat,token,profile,error,retry,onPreference,community,...actions}){
 const [photo,setPhoto]=useState(false),[saving,setSaving]=useState(false),[preferenceError,setPreferenceError]=useState('');
 const saved=chat.saved||chat.kind==='saved';
 const avatar=saved?null:profile&&Object.hasOwn(profile,'avatar_url')?profile.avatar_url:chat.avatar_url;
 const online=!community&&!saved&&(chat.peer_online??profile?.online);
 const count=profile?.member_count??chat.member_count;
 const status=community?[chat.kind==='channel'?'Канал':'Группа',Number.isInteger(count)&&memberCount(count)].filter(Boolean).join(' · ')
  :saved?'Сохранённые сообщения':chat.is_bot?'бот':presenceLabel(online,chat.peer_last_seen??profile?.last_seen);
 async function notifications(){
  if(saving)return;
  setSaving(true);setPreferenceError('');
  try{
   const saved=await onPreference(chat,{muted:!chat.muted});
   if(saved===false)setPreferenceError('Не удалось изменить настройку уведомлений. Попробуйте ещё раз.');
  }
  catch(e){setPreferenceError(e.message||'Не удалось изменить настройку уведомлений');}
  finally{setSaving(false);}
 }
 const portrait=<Avatar name={saved?'☆':chat.name} id={chat.peer_id||chat.id} src={avatar} token={token}/>;
 return <>
  <section className="info-person">
   {avatar?<button className="win-info-avatar" onClick={()=>setPhoto(true)} aria-label="Увеличить фото профиля">{portrait}</button>:portrait}
   <div><h2>{chat.name}</h2><p className={online?'win-info-online':''}>{status}</p></div>
  </section>
  <ProfileActions {...actions} chat={chat} token={token} community={community} profile={profile}/>
  {error?<div className="error" role="alert">{error}<button onClick={retry}>Повторить</button></div>
    :!profile&&<p role="status" className="history-note">Загрузка сведений…</p>}
  <section className="info-facts">
   {profile?.username&&<div className="win-info-field">
    <div><a href={profile.profile_url||'/'+profile.username} target="_blank" rel="noopener noreferrer">@{profile.username}</a><small>Имя пользователя</small></div>
    <CopyValue value={'@'+profile.username} label="Скопировать имя пользователя"/>
   </div>}
   {profile?.phone&&<div className="win-info-field"><div><span>{profile.phone}</span><small>Телефон</small></div><CopyValue value={profile.phone} label="Скопировать номер телефона"/></div>}
   {(profile?.bio||profile?.description)&&<div className="win-info-description"><p>{profile.bio||profile.description}</p><small>{community?'Описание':'О себе'}</small></div>}
   {!saved&&<label className="info-notifications"><span><Icon name={chat.muted?'bellOff':'bell'}/>Уведомления</span><input type="checkbox" role="switch" checked={!chat.muted} disabled={saving} onChange={notifications}/></label>}
   {preferenceError&&<p className="win-info-notification-error" role="alert">{preferenceError}</p>}
  </section>
  {photo&&avatar&&<ProfilePhoto src={avatar} name={chat.name} token={token} onClose={()=>setPhoto(false)}/>}
 </>;
}
