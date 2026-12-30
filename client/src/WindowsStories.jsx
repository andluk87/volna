import React,{useEffect,useRef,useState} from 'react';
import {fileBlob,messageId,request,uploadFile} from './api';
import {isAnimatedPhoto,preparePhoto} from './prepare-photo.mjs';
import Dialog from './Dialog';
import {Avatar,Icon} from './ui';
import './windows-stories.css';

const MAX_MEDIA=20*1024*1024;
const refresh=()=>window.dispatchEvent(new Event('volna-stories-updated'));
const isVideo=file=>file?.type?.startsWith('video/')||file?.mime?.startsWith('video/');

function useLocalUrl(file){
 const [url,setUrl]=useState('');
 useEffect(()=>{
  if(!file){setUrl('');return;}
  const src=URL.createObjectURL(file);
  setUrl(src);
  return()=>URL.revokeObjectURL(src);
 },[file]);
 return url;
}

export function WindowsStoryDialog({token,me,chats,onClose}){
 const [text,setText]=useState(''),[file,setFile]=useState(null),[query,setQuery]=useState('');
 const [selected,setSelected]=useState([]),[status,setStatus]=useState(''),[error,setError]=useState('');
 const locking=useRef(false),[committing,setCommitting]=useState(false);
 const task=useRef(null),client=useRef(''),uploaded=useRef(null);
 const url=useLocalUrl(file);
 const peers=chats.filter(c=>c.kind==='direct'&&!c.is_bot&&!c.parent_id&&c.peer_id&&c.peer_id!==me.id);
 const chosen=peers.filter(c=>selected.includes(c.peer_id)).map(c=>c.peer_id);
 const visible=peers.filter(c=>(c.name+' @'+(c.username||'')).toLocaleLowerCase('ru').includes(query.trim().toLocaleLowerCase('ru')));
 const canSend=!status&&(text.trim()||file)&&chosen.length>0;
 function discard(){
  const item=uploaded.current;uploaded.current=null;
  if(item)request('/uploads/'+item.id+'/discard',token,{}).catch(()=>{});
 }
 useEffect(()=>()=>{task.current?.abort();if(!locking.current)discard();},[token]);
 function cancel(){
  if(locking.current)return;
  task.current?.abort();
  onClose();
 }
 function changeFile(next){
  discard();client.current='';setFile(next);
 }
 async function pick(raw){
  if(task.current||!raw)return;
  const controller=task.current=new AbortController();
  setError('');setStatus('Подготовка…');
  try{
   if(!['image/jpeg','image/webp','image/png','video/mp4','video/webm'].includes(raw.type))
    throw Error('Выберите JPEG, PNG, WebP, MP4 или WebM');
   if(!isVideo(raw)&&await isAnimatedPhoto(raw))throw Error('Для истории выберите обычное фото или видео');
   const ready=isVideo(raw)?raw:await preparePhoto(raw);
   if(ready.size>MAX_MEDIA)throw Error('Размер файла после обработки не должен превышать 20 МБ');
   const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm'}[ready.type];
   if(!ext)throw Error('Формат файла не поддерживается');
   if(!controller.signal.aborted)changeFile(new File([ready],'История.'+ext,{type:ready.type}));
  }catch(e){if(!controller.signal.aborted)setError(e.message);}
  finally{task.current=null;if(!controller.signal.aborted)setStatus('');}
 }
 async function publish(){
  if(!canSend||task.current)return;
  const controller=task.current=new AbortController(),{signal}=controller;
  setError('');setStatus(file&&!uploaded.current?'Загрузка…':'Публикация…');
  client.current||=messageId();
  try{
   if(file&&!uploaded.current){
    uploaded.current=await uploadFile(file,token,signal);
    if(signal.aborted){discard();return;}
   }
   // After this point closing the dialog cannot cancel a server commit.
   locking.current=true;setCommitting(true);setStatus('Публикация…');
   await request('/stories',token,{client_id:client.current,text:text.trim(),
    attachment_id:uploaded.current?.id,recipients:chosen},signal);
   uploaded.current=null;
   if(!signal.aborted){refresh();onClose();}
  }catch(e){if(!signal.aborted)setError(e.message);}
  finally{
   task.current=null;locking.current=false;
   if(!signal.aborted){setCommitting(false);setStatus('');}
  }
 }
 function toggle(id){
  client.current='';
  setSelected(ids=>ids.includes(id)?ids.filter(value=>value!==id):[...ids,id]);
 }
 return <Dialog title="Опубликовать историю" className="story-compose" closeDisabled={committing} onClose={cancel}>
  <div className="story-fields">
   <div className="story-sample">
    {!file?<div className="story-text">{text.trim()||'Ваша история'}</div>:
     url&&(isVideo(file)?<video src={url} controls muted playsInline/>:<img src={url} alt="Предпросмотр истории"/>)}
    {file&&<button disabled={!!status} aria-label="Убрать вложение истории" onClick={()=>changeFile(null)}><Icon name="close"/></button>}
   </div>
   <label className="story-pick"><Icon name="photo"/>{file?'Заменить вложение':'Добавить фото или видео'}
    <input type="file" aria-label="Фото или видео для истории" accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" disabled={!!status}
     onChange={e=>{pick(e.target.files?.[0]);e.target.value='';}}/>
   </label>
   <textarea aria-label="Текст истории" rows={2} placeholder={file?'Подпись…':'Напишите что-нибудь…'}
    value={text} maxLength={1000} disabled={!!status} onChange={e=>{client.current='';setText(e.target.value);}}/>
   {isVideo(file)&&<p>Видео отправляется без обработки. В нём могут сохраниться метаданные, включая место съёмки.</p>}
   <strong>Кто увидит историю{chosen.length?' · '+chosen.length:''}</strong>
   <p>История доступна 24 часа только выбранным людям. Они могут сохранить её содержимое.</p>
   {peers.length>5&&<input type="search" placeholder="Поиск по имени" aria-label="Поиск получателей" value={query} onChange={e=>setQuery(e.target.value)}/>}
   <div className="story-recipients">
    {visible.map(c=><label key={c.peer_id}>
     <input type="checkbox" checked={chosen.includes(c.peer_id)} disabled={!!status||chosen.length>=100&&!chosen.includes(c.peer_id)} onChange={()=>toggle(c.peer_id)}/>
     <Avatar name={c.name} id={c.peer_id} src={c.avatar_url} token={token}/>
     <span><bdi>{c.name}</bdi>{c.username&&<small>@{c.username}</small>}</span>
    </label>)}
    {!visible.length&&<p>{peers.length?'Никого не найдено':'Сначала начните личный чат'}</p>}
   </div>
   {error&&<p role="alert" className="error">{error}</p>}
  </div>
  <footer>
   <button disabled={committing} onClick={cancel}>Отмена</button>
   <button className="story-primary" disabled={!canSend} onClick={publish}>{status||'Опубликовать'}</button>
  </footer>
 </Dialog>;
}

function StoryReader({story,index,total,owner,token,seen,onNavigate,onDelete,onClose}){
 const [paused,setPaused]=useState(false),[hidden,setHidden]=useState(document.hidden),[confirm,setConfirm]=useState(false);
 const [ready,setReady]=useState(!story.attachment),[error,setError]=useState(''),[attempt,setAttempt]=useState(0);
 const [source,setSource]=useState(''),[muted,setMuted]=useState(true),[deleting,setDeleting]=useState(false);
 const bar=useRef(null),elapsed=useRef(0),start=useRef(null),video=useRef(null);
 const playing=ready&&!paused&&!hidden&&!confirm&&!error;
 const move=useRef(onNavigate);move.current=onNavigate;
 const movie=isVideo(story.attachment);
 useEffect(()=>{
  const controller=new AbortController();let object;
  if(story.attachment)fileBlob(story.attachment.id,token,controller.signal).then(blob=>{
   if(!controller.signal.aborted){object=URL.createObjectURL(blob);setSource(object);}
  }).catch(e=>{if(!controller.signal.aborted)setError(e.message);});
  return()=>{controller.abort();if(object)URL.revokeObjectURL(object);};
 },[story.attachment?.id,token,attempt]);
 useEffect(()=>{if(ready)seen(story.id);},[story.id,ready]);
 useEffect(()=>{
  const visibility=()=>setHidden(document.hidden);
  function key(e){
   if(confirm||e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented)return;
   if(e.key==='ArrowRight')move.current(1);
   else if(e.key==='ArrowLeft')move.current(-1);
   else if(e.code==='Space')setPaused(p=>!p);
   else return;
   e.preventDefault();
  }
  document.addEventListener('keydown',key);document.addEventListener('visibilitychange',visibility);
  return()=>{document.removeEventListener('keydown',key);document.removeEventListener('visibilitychange',visibility);};
 },[confirm]);
 useEffect(()=>{
  if(movie){
   const el=video.current;
   if(playing)el?.play().catch(e=>{if(e.name!=='AbortError')setPaused(true);});
   else el?.pause();
   return;
  }
  if(!playing)return;
  const duration=Math.max(7000,Math.min(60000,(story.text?.length||0)*60));
  const started=performance.now()-elapsed.current;
  let frame;
  function tick(now){
   elapsed.current=now-started;
   bar.current.style.transform='scaleX('+Math.min(1,elapsed.current/duration)+')';
   if(elapsed.current>=duration)move.current(1);
   else frame=requestAnimationFrame(tick);
  }
  frame=requestAnimationFrame(tick);
  return()=>cancelAnimationFrame(frame);
 },[movie,playing,story.text]);
 async function remove(){
  if(deleting)return;
  setDeleting(true);
  try{await request('/stories/'+story.id+'/delete',token,{});onDelete(story.id);refresh();}
  catch(e){setDeleting(false);setConfirm(false);setError(e.message);}
 }
 function swipe(e){
  if(!start.current)return;
  const dx=e.clientX-start.current.x,dy=e.clientY-start.current.y;
  start.current=null;
  if(Math.abs(dx)>50&&Math.abs(dx)>Math.abs(dy))move.current(dx<0?1:-1);
 }
 const loadFailed=()=>setError('Не удалось открыть вложение');
 return <Dialog title="Истории" className="story-viewer" onClose={onClose}>
  <div className="story-meter"><span ref={bar}/></div>
  <div className="story-top">
   <Avatar name={story.name} src={story.avatar_url} token={token} id={story.user_id}/>
   <span><strong>{story.name}</strong><small>{index+1} из {total} · {new Date(story.created).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'})}</small></span>
   {movie&&<button aria-label={muted?'Включить звук':'Выключить звук'} onClick={()=>setMuted(!muted)}><Icon name={muted?'micOff':'speaker'}/></button>}
   <button aria-label={paused?'Продолжить':'Пауза'} onClick={()=>setPaused(!paused)}><Icon name={paused?'play':'pause'}/></button>
   {owner&&<button aria-label="Удалить историю" onClick={()=>setConfirm(true)}><Icon name="trash"/></button>}
   <button aria-label="Закрыть истории" onClick={onClose}><Icon name="close"/></button>
  </div>
  <div className="story-stage" onPointerDown={e=>{start.current={x:e.clientX,y:e.clientY};}}
   onPointerUp={swipe} onPointerCancel={()=>{start.current=null;}}>
   {!story.attachment?<div className="story-text">{story.text}</div>:source&&(movie?
    <video src={source} ref={video} playsInline muted={muted} onLoadedData={()=>setReady(true)} onError={loadFailed}
     onTimeUpdate={e=>{const el=e.currentTarget;if(el.duration&&bar.current)bar.current.style.transform='scaleX('+el.currentTime/el.duration+')';}}
     onEnded={()=>onNavigate(1)}/>:
    <img draggable={false} src={source} alt="Фото истории" onLoad={()=>setReady(true)} onError={loadFailed}/>)}
   {!ready&&!error&&<small>Загрузка…</small>}
   {error&&<div className="story-error" role="alert"><p>{error}</p><button onClick={()=>{setError('');setSource('');setReady(!story.attachment);setAttempt(n=>n+1);}}>Повторить</button></div>}
   {index>0&&<button className="story-prev" aria-label="Предыдущая история" onClick={()=>onNavigate(-1)}><Icon name="back"/></button>}
   <button className="story-next" aria-label={index===total-1?'Завершить просмотр':'Следующая история'} onClick={()=>onNavigate(1)}><Icon name="back"/></button>
  </div>
  {story.attachment&&story.text&&<p className="story-caption">{story.text}</p>}
  {confirm&&<Dialog title="Удалить историю?" closeDisabled={deleting} className="story-confirm" onClose={()=>setConfirm(false)}>
   <p>История исчезнет у всех получателей.</p>
   <footer><button disabled={deleting} onClick={()=>setConfirm(false)}>Отмена</button>
    <button className="danger" disabled={deleting} onClick={remove}>Удалить</button></footer>
  </Dialog>}
 </Dialog>;
}

function readIds(key){
 try{
  const ids=JSON.parse(localStorage.getItem(key));
  if(Array.isArray(ids))return ids.filter(Number.isSafeInteger).slice(-500);
 }catch{}
 return [];
}

export function WindowsStoryStrip({token,me,hidden,children}){
 const key='volna.desktop.storyViews.'+me.id;
 const [viewed,setViewed]=useState(()=>readIds(key));
 const [feed,setFeed]=useState([]),[current,setCurrent]=useState(null);
 const rememberSeen=id=>{
  if(!Number.isSafeInteger(id)||id<1)return;
  const ids=[...new Set([...readIds(key),id])].slice(-500);
  try{localStorage.setItem(key,JSON.stringify(ids));}catch{}
  setViewed(previous=>previous.includes(id)?previous:[...previous,id].slice(-500));
 };
 const showing=useRef(null);
 showing.current=feed.find(s=>s.id===current);
 useEffect(()=>{
  let controller,timer;
  async function load(){
   if(document.hidden)return;
   controller?.abort();
   const requestController=controller=new AbortController();
   try{
    const rows=await request('/stories',token,undefined,requestController.signal);
    if(!requestController.signal.aborted&&Array.isArray(rows)){
     const active=rows.filter(s=>s.expires>Date.now());
     setFeed(active);
     setCurrent(id=>active.some(s=>s.id===id)?id:null);
    }
   }catch{
    if(!requestController.signal.aborted){setFeed([]);setCurrent(null);}
   }
  }
  function schedule(){clearTimeout(timer);timer=setTimeout(load,80);}
  function event({detail}){
   if(detail?.type==='story-seen'&&detail.user_id===me.id){
    rememberSeen(detail.story_id);
    setFeed(rows=>rows.map(s=>s.id===detail.story_id?{...s,seen:true}:s));
   }else if(detail?.type==='stories'){
    // A GET started before the deletion may finish after it. Invalidate its
    // request and the affected story before any asynchronous refresh.
    controller?.abort();
    const removed=s=>detail.deleted_story_id!=null?s.id===detail.deleted_story_id:s.user_id===detail.user_id;
    setFeed(rows=>rows.filter(s=>!removed(s)&&s.expires>Date.now()));
    if(showing.current&&removed(showing.current))setCurrent(null);
    schedule();
   }else if(detail?.type==='ready')schedule();
  }
  function visibility(){
   // An asleep or minimized window can miss both expiry timers and events.
   // Only reopen a story after the server confirms the viewer's access.
   controller?.abort();setFeed([]);
   if(!document.hidden)schedule();
  }
  function saved(e){if(e.key===key)setViewed(readIds(key));}
  window.addEventListener('volna-media-event',event);window.addEventListener('volna-stories-updated',schedule);
  window.addEventListener('online',schedule);window.addEventListener('storage',saved);
  document.addEventListener('visibilitychange',visibility);
  schedule();
  const interval=setInterval(load,90000);
  return ()=>{
   clearInterval(interval);clearTimeout(timer);controller?.abort();
   window.removeEventListener('volna-media-event',event);window.removeEventListener('volna-stories-updated',schedule);
   window.removeEventListener('online',schedule);window.removeEventListener('storage',saved);
   document.removeEventListener('visibilitychange',visibility);
  };
 },[token,key]);
 useEffect(()=>{
  if(!feed.length)return;
  const next=Math.min(...feed.map(s=>s.expires));
  const timeout=setTimeout(()=>{
   const active=feed.filter(s=>s.expires>Date.now());
   setFeed(active);setCurrent(id=>active.some(s=>s.id===id)?id:null);
  },Math.max(0,next-Date.now()+10));
  return()=>clearTimeout(timeout);
 },[feed]);
 // Also migrate active stories read before server receipts were available.
 // A failed POST stays pending locally and is retried on the next feed refresh.
 useEffect(()=>{
  const controller=new AbortController();
  const pending=feed.filter(s=>s.seen===false&&s.user_id!==me.id&&viewed.includes(s.id)&&s.expires>Date.now());
  const send=async()=>{
   for(const {id} of pending){
    if(controller.signal.aborted)return;
    try{
     await request('/stories/'+id+'/seen',token,{},controller.signal);
     if(!controller.signal.aborted){
      setFeed(rows=>rows.map(s=>s.id===id?{...s,seen:true}:s));
      return;
     }
    }catch{if(!controller.signal.aborted)return;}
   }
  };
  send();
  return()=>controller.abort();
 },[feed,viewed,token,me.id]);
 function markSeen(id){
  if(viewed.includes(id)||feed.some(s=>s.id===id&&(s.seen||s.user_id===me.id)))return;
  rememberSeen(id);
 }
 if(hidden)return null;
 if(!feed.length)return children;
 const authors=new Map();
 for(const story of feed){
  if(!authors.has(story.user_id))authors.set(story.user_id,[]);
  authors.get(story.user_id).push(story);
 }
 const groups=[...authors.values()].map(rows=>rows.reverse());
 const sequence=groups.flat();
 const unread=s=>s.user_id!==me.id&&!s.seen&&!viewed.includes(s.id);
 const total=sequence.filter(unread).length;
 const index=sequence.findIndex(s=>s.id===current);
 const story=sequence[index]?.expires>Date.now()?sequence[index]:null;
 const first=(sequence.find(unread)||sequence[0]).id;
 function navigate(by){
  const next=sequence[index+by];
  if(next)setCurrent(next.id);
  else if(by>0)setCurrent(null);
 }
 return <>
  <button type="button" className="story-strip" aria-label={'Истории · новых '+total}
   title={total?'Новых историй: '+total:'Все истории'} onClick={()=>setCurrent(first)}>
   {groups.slice(0,3).map(rows=>{
    const author=rows[0];
    return <span key={author.user_id} className={'story-ring'+(rows.some(unread)?' story-new':'')}>
     <Avatar name={author.name} id={author.user_id} src={author.avatar_url} token={token}/>
    </span>;
   })}
   {!!total&&<small>{total>99?'99+':total}</small>}
  </button>
  {story&&<StoryReader key={story.id} story={story} index={index} total={sequence.length}
   owner={story.user_id===me.id} token={token} seen={markSeen} onClose={()=>setCurrent(null)}
   onNavigate={navigate} onDelete={id=>{setFeed(rows=>rows.filter(s=>s.id!==id));setCurrent(null);}}/>}
 </>;
}
