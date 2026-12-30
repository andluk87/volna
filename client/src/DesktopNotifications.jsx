import React,{useEffect,useState} from 'react';
import {callDevices,saveCallDevices} from './call-devices.mjs';
import Dialog from './Dialog';
import {Icon} from './ui';
import {desktopNotificationSettings,saveDesktopNotificationSettings} from './desktop-notifications.mjs';
import './desktop-notification-settings.css';
function Toggle({label,checked,onChange,icon,disabled=false}){return <label className="desktop-setting-row">{icon&&<Icon name={icon}/>}<span>{label}</span><input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={e=>onChange(e.target.checked)}/></label>;}
const categories=[['direct','Личные чаты','group'],['groups','Группы','group'],['channels','Каналы','channel'],['reactions','Реакции','heart']];
const corners=[['top-left','Сверху слева'],['top-right','Сверху справа'],['bottom-left','Снизу слева'],['bottom-right','Снизу справа']];
function CallSwitch(){
 const [enabled,setEnabled]=useState(()=>callDevices().incoming);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const sync=()=>setEnabled(callDevices().incoming);
  window.addEventListener('storage',sync);
  return()=>window.removeEventListener('storage',sync);
 },[]);
 function change(incoming){
  try{saveCallDevices({...callDevices(),incoming});setEnabled(incoming);setFailed(false);}
  catch{setFailed(true);}
 }
 return <section><h3>Звонки</h3>
  <Toggle label="Приём звонков на этом устройстве" icon="callIncoming" checked={enabled} onChange={change}/>
  {failed&&<p role="alert">Не удалось сохранить настройку приёма звонков.</p>}
 </section>;
}
function WindowsNotificationSettings({native}){
 const bridge=window.volnaDesktop;
 const [status,setStatus]=useState(null),[failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!native||!bridge?.notificationStatus)return;
  let live=true;
  const refresh=()=>bridge.notificationStatus().then(value=>{if(live)setStatus(value);}).catch(()=>{});
  refresh();
  window.addEventListener('focus',refresh);
  return()=>{live=false;window.removeEventListener('focus',refresh);};
 },[bridge,native]);
 return <>
  {native&&(status?.systemEnabled===false||status?.supported===false)&&<p role="status">Windows ограничивает показ системных уведомлений.</p>}
  {bridge?.notificationSettings&&<button className="wp-link" onClick={()=>bridge.notificationSettings().catch(()=>setFailed(true))}>Настроить уведомления в Windows</button>}
  {failed&&<p role="alert">Не удалось открыть параметры Windows.</p>}
 </>;
}
function Exceptions({chats,category,onPreference,onClose}){
 const [query,setQuery]=useState(''),[onlyMuted,setOnlyMuted]=useState(false);
 const [pending,setPending]=useState(null),[error,setError]=useState('');
 const needle=query.trim().toLocaleLowerCase('ru');
 const results=chats.filter(chat=>(!onlyMuted||chat.muted)&&chat.name?.toLocaleLowerCase('ru').includes(needle));
 async function change(chat,enabled){
  setPending(chat.id);
  try{await onPreference(chat,{muted:!enabled});setError('');}
  catch{setError('Не удалось изменить настройки чата');}
  finally{setPending(null);}
 }
 return <Dialog title={'Исключения: '+category} onClose={onClose} className="notification-exceptions">
  <input type="search" autoFocus aria-label="Поиск по исключениям" placeholder="Поиск" value={query} onChange={event=>setQuery(event.target.value)}/>
  <Toggle label="Только чаты без звука" checked={onlyMuted} onChange={setOnlyMuted}/>
  {error&&<p role="alert">{error}</p>}
  <div className="wp-exceptions-list">
   {results.map(chat=><Toggle key={chat.id} label={chat.name} checked={!chat.muted} disabled={pending!==null} onChange={enabled=>change(chat,enabled)}/>)}
   {!results.length&&<p>{chats.length?'Ничего не найдено':'В этой категории пока нет чатов.'}</p>}
  </div>
 </Dialog>;
}
const plural=new Intl.PluralRules('ru');
function exceptionCount(count){
 const suffix={one:'исключение',few:'исключения',many:'исключений'};
 return count+' '+suffix[plural.select(count)];
}
export default function DesktopNotifications({onClose,inline=false,chats=[],onPreference}){
 const [settings,setSettings]=useState(desktopNotificationSettings),[error,setError]=useState(''),[exceptions,setExceptions]=useState(null);
 async function change(patch){const previous=settings,next={...settings,...patch};setSettings(next);try{await saveDesktopNotificationSettings(next);setError('');}catch{setSettings(previous);setError('Не удалось сохранить настройки уведомлений');}}
 const toggle=key=>value=>change({[key]:value});
 const inCategory=(chat,key)=>!chat.saved&&!chat.parent_id&&(key==='direct'?chat.kind==='direct':key==='groups'?chat.kind==='group':chat.kind==='channel');
 return <Dialog inline={inline} title="Уведомления и звуки" className="desktop-notification-settings" onClose={onClose}>
  <section><h3>Общие настройки</h3><Toggle icon="bell" label="Уведомления на рабочем столе" checked={settings.enabled} onChange={toggle('enabled')}/><Toggle icon="chat" label="Анимация иконки на панели задач" checked={settings.trayFlash} onChange={toggle('trayFlash')}/><Toggle icon="speaker" label="Звук" checked={settings.sound} onChange={toggle('sound')}/><h3>Громкость</h3><div className="notification-volume"><input aria-label="Громкость уведомлений" type="range" min="0" max="100" value={settings.volume} onChange={e=>change({volume:Number(e.target.value)})}/><output>{settings.volume}%</output></div><button className="notification-sound-test" onClick={()=>window.volnaDesktop?.testNotificationSound?.(settings.volume).catch(()=>setError('Не удалось воспроизвести звук'))}>Проверить звук</button></section>
  <section className="notification-preview-section"><div className="notification-preview" aria-label="Предпросмотр уведомления"><img src="/icons/icon-192.png" alt=""/><div><strong>{settings.showName?'Иван':'VLN'}</strong><p>{settings.showText?'В Токио утро 😎':'Новое сообщение'}</p></div></div><div className="notification-preview-options">{[['showName','Имя'],['showText','Текст']].map(([key,label])=><button key={key} role="checkbox" aria-label={label} aria-checked={settings[key]} onClick={()=>change({[key]:!settings[key]})}><span className={settings[key]?'checked':''}>{settings[key]?'✓':''}</span>{label}</button>)}</div></section>
  <section><h3>Уведомления из чатов</h3>{categories.map(([key,label,icon])=><div className="notification-category" key={key}><button className="notification-category-open" disabled={key==='reactions'||!onPreference} onClick={()=>setExceptions(key)} aria-label={'Исключения: '+label}><Icon name={icon}/><span>{label}<small>{key==='reactions'?'Реакции на ваши сообщения':`${settings[key]?'Включены':'Выключены'}, ${exceptionCount(chats.filter(c=>inCategory(c,key)&&c.muted).length)}`}</small></span></button><input type="checkbox" role="switch" aria-label={label} checked={settings[key]} onChange={e=>change({[key]:e.target.checked})}/></div>)}</section>
  <CallSwitch/>
  <section><h3>Счётчик непрочитанных сообщений</h3><Toggle label="Учитывать чаты без звука" checked={settings.mutedBadge} onChange={toggle('mutedBadge')}/><Toggle label="Учитывать чаты без звука в папках" checked={settings.mutedFolderBadge} onChange={toggle('mutedFolderBadge')}/><Toggle label="Считать сообщения вместо чатов" checked={settings.countMessages} onChange={toggle('countMessages')}/></section>
  <section><h3>Взаимодействие с системой</h3><Toggle label="Использовать уведомления Windows" checked={settings.useNative} onChange={toggle('useNative')}/><Toggle label="Соблюдать режим фокусирования" checked={settings.respectFocus} onChange={toggle('respectFocus')}/><WindowsNotificationSettings native={settings.useNative}/></section>
  <section><h3>Расположение на экране</h3>{settings.useNative?<p className="notification-native-help">Расположение и количество системных уведомлений задаёт Windows.</p>:<><div className="notification-monitor"><div className="notification-monitor-screen" role="radiogroup" aria-label="Расположение уведомлений">{corners.map(([key,label])=><button key={key} type="button" role="radio" aria-label={label} aria-checked={settings.corner===key} className={'notification-corner '+key} onClick={()=>change({corner:key})}>{Array.from({length:settings.corner===key?settings.stackLimit:1},(_,i)=><span key={i}><i/><b/></span>)}</button>)}</div><div className="notification-monitor-stand"/></div><h3>Количество уведомлений</h3><div className="notification-count" role="radiogroup" aria-label="Количество уведомлений">{[1,2,3,4,5].map(n=><button key={n} role="radio" aria-checked={settings.stackLimit===n} onClick={()=>change({stackLimit:n})}>{n}</button>)}</div></>}</section>
  <section><h3>Показывать уведомления</h3><Toggle label="Всех аккаунтов" checked={settings.allAccounts} onChange={toggle('allAccounts')}/></section>
  <p className="desktop-settings-help">Отключите, если хотите получать только уведомления активного аккаунта.</p>
  {error&&<p role="alert" className="error">{error}</p>}
  {exceptions&&<Exceptions category={categories.find(c=>c[0]===exceptions)[1]} chats={chats.filter(c=>inCategory(c,exceptions))} onPreference={onPreference} onClose={()=>setExceptions(null)}/>}
 </Dialog>;
}
