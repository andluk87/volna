import React,{createContext,useContext,useEffect,useRef,useState} from 'react';
import {request,uploadFile} from './api';
import Dialog from './Dialog';
import CallPrivacy from './CallPrivacy';
import {preparePhoto} from './prepare-photo.mjs';
import {Avatar,Icon} from './ui';
import './profile.css';

export const ProfileContext=createContext(null);
function AccountCard({user,token,busy,onPhoto,onEdit,online}){
 const [phoneVisible,setPhoneVisible]=useState(false),[copied,setCopied]=useState('');
 const timer=useRef();
 useEffect(()=>()=>clearTimeout(timer.current),[]);
 async function copy(value,success){
  try{await navigator.clipboard.writeText(value);setCopied(success);}
  catch{setCopied('Не удалось скопировать. Проверьте доступ к буферу обмена.');}
  clearTimeout(timer.current);
  timer.current=setTimeout(()=>setCopied(''),2300);
 }
 return <div className="wp-account">
  <div className="wp-account-head">
   <Avatar name={user.name} id={user.id} src={user.avatar_url} token={token}/>
   <strong>{user.name}{user.emoji_status?' '+user.emoji_status:''}</strong><small>{online?'в сети':'Переподключение…'}</small>
   <div className="wp-account-actions">
    <label><Icon name="photo"/>Установить фото<input type="file" aria-label="Фото профиля" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={event=>{
     const file=event.target.files?.[0];event.target.value='';if(file)onPhoto(file);
    }}/></label>
    {user.profile_url&&<button type="button" onClick={()=>copy(user.profile_url,'Ссылка на профиль скопирована')} title="Скопировать ссылку на профиль"><Icon name="copy"/>Поделиться</button>}
    <button type="button" onClick={onEdit} disabled={busy}><Icon name="edit"/>Изменить</button>
   </div>
  </div>
  <div className="wp-account-details">
   {user.phone&&<button type="button" aria-expanded={phoneVisible} onClick={()=>setPhoneVisible(!phoneVisible)}>
    {phoneVisible?user.phone:'Показать номер'}<small>Телефон</small>
   </button>}
   {user.username&&<button type="button" onClick={()=>copy('@'+user.username,'Имя пользователя скопировано')} title="Скопировать имя пользователя">
    <span>@{user.username}</span><small>Имя пользователя</small><Icon name="copy"/>
   </button>}
   {user.bio&&<div>{user.bio}<small>О себе</small></div>}
  </div>
  {copied&&<p role="status">{copied}</p>}
 </div>;
}

export default function Profile({id,me,token,revision=0,onClose,onSaved,inline=false}){
 const own=id===me.id,[user,setUser]=useState(null),[name,setName]=useState(''),[bio,setBio]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[saved,setSaved]=useState(false);
 const [username,setUsername]=useState(''),[usernameStatus,setUsernameStatus]=useState(null);
 const [phoneChange,setPhoneChange]=useState(false),[newPhone,setNewPhone]=useState(''),[smsCode,setSmsCode]=useState(''),[phoneChallenge,setPhoneChallenge]=useState('');
 const [contact,setContact]=useState(null),[alias,setAlias]=useState('');
 const desktopCard=useContext(ProfileContext);
 const [editing,setEditing]=useState(desktopCard?.editing===true);
 const overview=own&&inline&&desktopCard&&!editing;
 const dirty=useRef(false),usernameDirty=useRef(false);
 useEffect(()=>{const controller=new AbortController();request('/users/'+id,token,undefined,controller.signal).then(u=>{setUser(u);if(!usernameDirty.current)setUsername(u.username);if(!dirty.current){setName(u.name);setBio(u.bio);}}).catch(e=>{if(e.name!=='AbortError')setError(e.message);});return()=>controller.abort();},[id,token,revision]);
 useEffect(()=>{if(!own||!username||overview)return;const controller=new AbortController();setUsernameStatus(null);const timer=setTimeout(()=>request('/users/username/check?username='+encodeURIComponent(username),token,undefined,controller.signal).then(setUsernameStatus).catch(e=>{if(e.name!=='AbortError')setUsernameStatus({reason:e.message});}),300);return()=>{clearTimeout(timer);controller.abort();};},[own,username,token,overview]);
 async function changeUsername(){setBusy(true);setError('');try{const result=await request('/users/me/username',token,{username},undefined,'PATCH');setUser(result.user);usernameDirty.current=false;setUsername(result.username);onSaved(result.user);}catch(e){setError(e.message);if(e.suggestions)setUsernameStatus({available:false,suggestions:e.suggestions});}finally{setBusy(false);}}
 async function save(e){e.preventDefault();setBusy(true);setError('');setSaved(false);try{const u=await request('/profile',token,{name,bio});setUser(u);setName(u.name);setBio(u.bio);dirty.current=false;setSaved(true);onSaved(u);}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function photo(file,hide=false){
  if(busy||!user)return;setBusy(true);setError('');setSaved(false);let uploaded;
  try{
   if(file){if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>30*1024*1024)throw Error('Фото профиля: PNG, JPEG или WebP, до 30 МБ');uploaded=await uploadFile(await preparePhoto(file),token);}
   const updated=await request('/profile',token,{name:user.name,bio:user.bio,avatar_id:uploaded?.id||null,avatar_hidden:hide});setUser(updated);onSaved(updated);
  }catch(e){if(uploaded)request('/uploads/'+uploaded.id+'/discard',token,{}).catch(()=>{});setError(e.message);}finally{setBusy(false);}
 }
 async function changePhone(){setBusy(true);setError('');try{if(!phoneChallenge){const result=await request('/auth/phone/change/request',token,{phone:newPhone});setPhoneChallenge(result.sms_session_id);}else{const result=await request('/auth/phone/change/verify',token,{sms_session_id:phoneChallenge,code:smsCode});setUser(result.user);onSaved(result.user);setPhoneChange(false);}}catch(e){setError(e.message);}finally{setBusy(false);}}
 async function editContact(){try{const row=await request('/contacts/link',token,{user_id:id});setContact(row);setAlias(row.custom_name||'');}catch(e){setError(e.message);}}
 async function saveContact(){setBusy(true);try{await request(`/contacts/${contact.contact_id}/name`,token,{version:contact.version,custom_name:alias});setContact(null);setUser(await request('/users/'+id,token));window.dispatchEvent(new Event('volna-contacts-updated'));}catch(e){setError(e.message);}finally{setBusy(false);}}
 return <Dialog inline={inline} title={own?'Мой профиль':'Профиль'} closeLabel="Закрыть профиль" className={overview?'user-profile wp-account-card':'user-profile'} onClose={()=>{if(!busy)onClose();}}>{error&&<p className="error" role="alert">{error}</p>}
  {user&&overview?<AccountCard key={id} user={user} token={token} busy={busy} onPhoto={photo} online={desktopCard.online} onEdit={()=>setEditing(true)}/>:user?<>
   <Avatar name={user.name} id={user.id} src={user.avatar_url} token={token}/><h3>{user.name}{window.volnaDesktop&&user.emoji_status?' '+user.emoji_status:''}</h3><p><a href={user.profile_url} target="_blank" rel="noreferrer">@{user.username}</a></p>
   {own&&<div className="profile-photo-actions"><label className="secondary">Выбрать фото<input type="file" aria-label="Фото профиля" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={e=>{const file=e.target.files[0];e.target.value='';if(file)photo(file);}}/></label>{user.avatar_url&&<button className="secondary" disabled={busy} onClick={()=>photo(null,true)}>Убрать фото</button>}</div>}
   {own&&<section className="username-editor"><label>Изменить username<input aria-label="Username" value={username} maxLength={33} disabled={busy} onChange={e=>{usernameDirty.current=true;setUsername(e.target.value);}}/></label><small>4–32 символа: латиница, цифры и _. Не используется для входа.</small><p className="muted-note">Ник виден в публичной ссылке на профиль. Не указывайте в нём номер телефона.</p><p role="status">{usernameStatus?.reason|| (usernameStatus?`@${usernameStatus.username||username} ${usernameStatus.available?'доступен':'уже занят'}`:'Проверяем…')}</p>{usernameStatus?.suggestions?.length>0&&<div className="username-suggestions">{usernameStatus.suggestions.map(n=><button key={n} className="secondary" onClick={()=>{usernameDirty.current=true;setUsername(n);}}>@{n}</button>)}</div>}<button className="secondary" disabled={busy||!usernameStatus?.available||usernameStatus.username===user.username} onClick={changeUsername}>Сохранить username</button><p><a href={user.profile_url} target="_blank" rel="noreferrer">{user.profile_url}</a></p></section>}
   {own?<form onSubmit={save}>
    <label>Имя<input aria-label="Имя профиля" value={name} required maxLength={64} disabled={busy} onChange={e=>{dirty.current=true;setName(e.target.value);setSaved(false);}}/></label>
    <label>О себе<textarea aria-label="О себе" value={bio} maxLength={280} rows={4} disabled={busy} onChange={e=>{dirty.current=true;setBio(e.target.value);setSaved(false);}}/></label>
    <small>{bio.length}/280 · Имя, фото и описание видны другим пользователям. Поиск по номеру зависит от настроек приватности.</small>
    <button className="primary" disabled={busy}>{busy?'Сохраняем…':'Сохранить профиль'}</button>{saved&&<p role="status">Профиль сохранён</p>}
   </form>:<p className="profile-bio">{user.bio||'Пользователь пока не добавил описание.'}</p>}
   {!own&&<CallPrivacy token={token} peerId={id}/>}
   {!own&&<button className="secondary" onClick={editContact}>Изменить имя контакта</button>}
   {contact&&<Dialog title="Изменить имя" onClose={()=>setContact(null)}><p>Имя видите только вы на своих устройствах.</p><input aria-label="Личное имя" value={alias} maxLength={100} onChange={e=>setAlias(e.target.value)}/><button onClick={()=>setAlias('')}>Вернуть исходное имя</button><button className="primary" disabled={busy} onClick={saveContact}>Сохранить</button></Dialog>}
   {own&&<button className="secondary" onClick={()=>{setPhoneChange(true);setPhoneChallenge('');setNewPhone('');setSmsCode('');}}>Изменить номер телефона</button>}
   {phoneChange&&<Dialog title="Изменить номер телефона" onClose={()=>!busy&&setPhoneChange(false)}><p>История и контакты сохранятся в этом аккаунте. Аккаунты разных номеров не объединяются.</p>{error&&<p role="alert" className="error">{error}</p>}{!phoneChallenge?<input aria-label="Новый номер телефона" placeholder="+7 999 123-45-67" value={newPhone} onChange={e=>setNewPhone(e.target.value)}/>:<input aria-label="Код SMS нового номера" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={smsCode} onChange={e=>setSmsCode(e.target.value.replace(/\D/g,''))}/>}<button className="primary" disabled={busy} onClick={changePhone}>{phoneChallenge?'Подтвердить':'Отправить SMS'}</button></Dialog>}
   {own&&user.phone&&<p>Телефон: {user.phone} · подтверждён</p>}
  </>:!error&&<p>Загрузка…</p>}
 </Dialog>;
}
