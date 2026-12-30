import {presenceLabel} from './presence.mjs';
import React,{useState,useEffect,useRef,useMemo} from 'react';
import {request} from './api';
import {Avatar,Icon} from './ui';
import Attachment from './Attachment';
import MessageText from './MessageText';
import {mediaKind} from './chat-layout.mjs';
import WindowsInfoSummary from './WindowsInfoSummary';
import './windows-media.css';
import './windows-info.css';

const emptyLabels={photo_video:'фото и видео',photo:'фото',video:'видео',files:'файлов',links:'ссылок',voice:'голосовых сообщений'};
const month=new Intl.DateTimeFormat('ru-RU',{month:'long',year:'numeric'});

function matches(message,type){
 if(message.deleted_at)return false;
 if(type==='links')return /https?:\/\//.test(message.text);
 const kind=mediaKind(message);
 if(kind!=='media')return kind===type;
 return !message.expression&&(type==='photo_video'||type==='photo'&&message.attachment.mime.startsWith('image/')||type==='video'&&message.attachment.mime.startsWith('video/'));
}

function attachmentPage(result,media){
 const invalid='Не удалось загрузить список вложений';
 const items=media?result?.items:result;
 if(!Array.isArray(items)||media&&result.hasMoreBefore&&!result.beforeCursor)throw Error(invalid);
 const rows=media?items.map(item=>item?.message):items;
 if(rows.some(m=>!m?.id||!Number.isFinite(Date.parse(m.created_at))))throw Error(invalid);
 const next=media?(result.hasMoreBefore?result.beforeCursor:null):(rows.length===50?rows.at(-1).id:null);
 return {rows,next};
}

function ChatAttachments({chatId,token,media,type,density,onJump,desktop}){
 const [rows,setRows]=useState([]),[query,setQuery]=useState({cursor:null}),[next,setNext]=useState(null);
 const [busy,setBusy]=useState(true),[error,setError]=useState(null);
 useEffect(()=>{
  const controller=new AbortController(),params=new URLSearchParams({type});
  if(query.cursor)params.set(media?'cursor':'before',query.cursor);
  setBusy(true);setError(null);
  // Keep changes received while a page is in flight, including deletions in the viewer.
  let pending=new Map();
  function merge(previous,messages){
   const byId=new Map(previous.map(m=>[m.id,m]));
   for(const m of messages){
    if(matches(m,type))byId.set(m.id,m);
    else byId.delete(m.id);
   }
   return [...byId.values()].sort((a,b)=>b.id-a.id);
  }
  function changed({detail}){
   if(detail.chat_id===chatId&&['removed','history-cleared'].includes(detail.type)){
    controller.abort();setRows([]);setNext(null);setBusy(false);setError(null);return;
   }
   const m=detail.message;
   if(m?.chat_id!==chatId)return;
   pending?.set(m.id,m);
   setRows(previous=>matches(m,type)||previous.some(row=>row.id===m.id)?merge(previous,[m]):previous);
  }
  window.addEventListener('volna-media-event',changed);
  request(`/chats/${chatId}/media?${params}`,token,undefined,controller.signal).then(result=>{
   if(controller.signal.aborted)return;
   const page=attachmentPage(result,media);
   if(page.next&&page.next===query.cursor)throw Error('Не удалось загрузить следующую страницу');
   const batch=[...page.rows,...pending.values()];
   setRows(previous=>merge(query.cursor?previous:[],batch));
   setNext(page.next);
  }).catch(e=>{
   if(controller.signal.aborted)return;
   const expired=media&&query.cursor&&e.status===400;
   const denied=[401,403,404].includes(e.status);
   if(denied){setRows([]);setNext(null);}
   setError({text:expired?'Список медиа устарел. Загрузите его заново.':e.message||'Не удалось загрузить вложения',reload:expired||denied});
  }).finally(()=>{pending=null;if(!controller.signal.aborted)setBusy(false);});
  return()=>{controller.abort();window.removeEventListener('volna-media-event',changed);};
 },[chatId,type,media,token,query]);

 const gallery=useMemo(()=>media?rows.map(message=>({...message.attachment,message})):[],[media,rows]);
 return <>
  <div style={{'--gallery-columns':density}} className={'info-content '+(media?'info-media-grid':'')} aria-busy={busy}>
   {rows.map((m,index)=><React.Fragment key={m.id}>
    {media&&(index===0||month.format(new Date(rows[index-1].created_at))!==month.format(new Date(m.created_at)))&&<h3 className="info-media-month">{month.format(new Date(m.created_at))}</h3>}
    <div className={'info-item info-'+type}>
     {type==='links'?<MessageText text={m.text} entities={m.emoji_entities||[]} token={token}/>:<Attachment spoiler={m.media_spoiler} file={{...m.attachment,viewerHistory:true}} token={token} messageId={m.id} transcript={m.transcript||''} gallery={gallery}/>}
     <button title={'Перейти к сообщению · '+new Date(m.created_at).toLocaleString('ru-RU')} className="info-jump" onClick={()=>onJump(m)} aria-label="Перейти к сообщению">{new Date(m.created_at).toLocaleDateString('ru-RU')} <Icon name="reply"/></button>
    </div>
   </React.Fragment>)}
  </div>
  {busy&&<p className="history-note" role="status">Загрузка…</p>}
  {error&&<div className="error" role="alert">{error.text}<button onClick={()=>setQuery({cursor:error.reload?null:query.cursor})}>{error.reload?'Обновить':'Повторить'}</button></div>}
  {!busy&&!error&&!rows.length&&<p className="history-note" role="status">{desktop&&<Icon name={media?'photo':type==='voice'?'mic':type==='links'?'forward':'clip'}/>}Пока нет {emptyLabels[type]}</p>}
  {next&&!error&&<button className="load-more" disabled={busy} onClick={()=>setQuery({cursor:next})}>Показать ещё</button>}
 </>;
}

const tabs=[['media','Медиа'],['files','Файлы'],['links','Ссылки'],['voice','Голос']];
export default function InfoPanel({docked=false,chat,token,revision,onClose,onProfile,onManage,onPreference,onJump,onSearch,onCall}){
 const desktop=typeof window!=='undefined'&&!!window.volnaDesktop;
 const tabId=React.useId();
 const [profile,setProfile]=useState(null),[tab,setTab]=useState('media'),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 const [mediaFilter,setMediaFilter]=useState('photo_video'),[density,setDensity]=useState(3);
 const root=useRef(null),type=tab==='media'?mediaFilter:tab;
 const community=['group','channel'].includes(chat.kind),parent=chat.parent_id||chat.id;
 useEffect(()=>{const before=document.activeElement;root.current?.querySelector('button')?.focus();return()=>{if(before instanceof HTMLElement&&before.isConnected)before.focus({preventScroll:true});};},[]);
 const profilePath=community?'/communities/'+parent:chat.saved?'/me':'/users/'+chat.peer_id;
 useEffect(()=>{
  const c=new AbortController();setError('');
  request(profilePath,token,undefined,c.signal).then(value=>{if(!c.signal.aborted)setProfile(value);})
   .catch(e=>{if(!c.signal.aborted){if([401,403,404].includes(e.status))setProfile(null);setError(e.message||'Не удалось загрузить сведения');}});
  return()=>c.abort();
 },[profilePath,token,revision,attempt]);
 function keys(e){
  // The media viewer and avatar dialog are rendered via React portals.
  if(e.defaultPrevented||!root.current?.contains(e.target))return;
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}
  if(e.key==='Tab'&&!docked){
   const items=[...root.current.querySelectorAll('button:not(:disabled),a[href],input:not(:disabled),video[controls],summary')]
    .filter(el=>el.tabIndex>=0&&el.getClientRects().length);
   const first=items[0],last=items.at(-1);
   if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}
  }
 }
 function selectTab(key){
  if(desktop&&key!==tab){
   const area=root.current.querySelector('.info-scroll'),bar=root.current.querySelector('.info-tabs');
   // A pinned tab strip may be hundreds of items below the top.
   const start=bar.nextElementSibling.offsetTop-bar.offsetHeight;
   if(area.scrollTop>start)area.scrollTop=start;
  }
  setTab(key);
 }
 function tabKeys(e){
  const buttons=[...e.currentTarget.querySelectorAll('[role=tab]')],index=buttons.indexOf(e.target);
  const target={ArrowRight:(index+1)%tabs.length,ArrowLeft:(index+tabs.length-1)%tabs.length,Home:0,End:tabs.length-1}[e.key];
  if(index<0||typeof target!=='number')return;
  e.preventDefault();buttons[target].focus();selectTab(tabs[target][0]);
 }
 const close=<button className="icon-button" aria-label="Закрыть информацию" onClick={onClose}><Icon name="close"/></button>;
 return <>{desktop&&!docked&&<div className="win-info-backdrop" aria-hidden="true" onClick={onClose}/>}
 <aside className="info-panel" ref={root} role="dialog" aria-label="Информация о чате" aria-modal={!docked||undefined} onKeyDown={keys}>
 <header>{!desktop&&close}<h2>{desktop?(chat.kind==='channel'?'О канале':community?'О группе':'Информация'):community?'Информация о сообществе':'Информация'}</h2>{desktop&&close}</header>
 <div className="info-scroll">
 {desktop?<WindowsInfoSummary chat={chat} token={token} community={community} profile={profile} error={error} retry={()=>setAttempt(v=>v+1)}
   onPreference={onPreference} onSearch={onSearch} onCall={onCall} onClose={onClose} onProfile={onProfile} onManage={onManage}/>
  :<><section className="info-person"><Avatar name={chat.name} id={chat.peer_id||chat.id} src={profile?.avatar_url||chat.avatar_url} token={token}/><h2>{chat.name}</h2><p>{community?`${chat.member_count} участников`:chat.saved?'Сохранённые сообщения':presenceLabel(profile?.online,profile?.last_seen)}</p></section>
 {error&&<div className="error" role="alert">{error}<button onClick={()=>setAttempt(v=>v+1)}>Повторить</button></div>}
 <div className="info-facts">{profile?.username&&<a href={profile.profile_url||'/'+profile.username} target="_blank" rel="noreferrer"><strong>@{profile.username}</strong><small>Имя пользователя</small></a>}{profile?.phone&&<div><strong>{profile.phone}</strong><small>Телефон</small></div>}{(profile?.bio||profile?.description)&&<div><p>{profile.bio||profile.description}</p><small>О себе</small></div>}
 <label className="info-notifications"><span><Icon name="bell"/>Уведомления</span><input type="checkbox" checked={!chat.muted} onChange={()=>onPreference(chat,{muted:!chat.muted})}/></label>
 {community?<button className="info-action" onClick={onManage}><Icon name="group"/>Участники и управление</button>:<button className="info-action" onClick={()=>onProfile(profile?.id||chat.peer_id)}><Icon name="edit"/>Открыть профиль</button>}
 </div></>}
 {community&&profile?.members?.length>0&&<details className="info-members"><summary>Участники · {profile.members.length}</summary>{profile.members.map(p=><button key={p.id} onClick={()=>onProfile(p.id)}><Avatar name={p.name} id={p.id}/><span>{p.name}<small>{p.role==='owner'?'Владелец':p.role==='admin'?'Администратор':p.username?'@'+p.username:'Участник'}</small></span></button>)}</details>}
 <div className="info-tabs" role="tablist" aria-label="Вложения чата" onKeyDown={tabKeys}>
  {tabs.map(([k,label])=><button role="tab" id={tabId+k} aria-controls={tabId+'content'} aria-selected={tab===k}
   tabIndex={tab===k?0:-1} key={k} onClick={()=>selectTab(k)}>{label}</button>)}
 </div>
 <div role="tabpanel" id={tabId+'content'} aria-labelledby={tabId+tab}>
 {tab==='media'&&<div className="gallery-filters" role="group" aria-label="Фильтры медиа">{[['photo_video','Все'],['photo','Фото'],['video','Видео']].map(([value,label])=><button key={value} aria-pressed={mediaFilter===value} onClick={()=>setMediaFilter(value)}>{label}</button>)}<button aria-label="Изменить плотность галереи" onClick={()=>setDensity(v=>v===3?4:3)}>{density} в ряд</button></div>}
 <ChatAttachments desktop={desktop} key={chat.id+'|'+type+'|'+token} chatId={chat.id} token={token} media={tab==='media'} type={type} density={density} onJump={onJump}/>
 </div></div></aside></>;
}
