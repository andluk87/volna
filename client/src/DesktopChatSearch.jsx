import React,{useEffect,useRef,useState} from 'react';
import {Avatar,Icon} from './ui';
import {dateLabel} from './chat-layout.mjs';
import {request} from './api';
import {savedQuery} from './useMessageSearch';
import {formatTime} from './appearance.mjs';

function Excerpt({message,query}){
 const term=query.trim().toLocaleLowerCase('ru');
 const source=[message.text,message.attachment?.name].filter(Boolean);
 const text=(source.find(s=>s.toLocaleLowerCase('ru').includes(term))||source[0]||'Вложение').replace(/\s+/gu,' ');
 const index=text.toLocaleLowerCase('ru').indexOf(term);
 if(index<0||!term)return text;
 const start=Math.max(0,index-23);
 return <>{start>0?'…':''}{text.slice(start,index)}<mark>{text.slice(index,index+term.length)}</mark>{text.slice(index+term.length,index+term.length+120)}</>;
}

export default function DesktopChatSearch({chat,token,query,onQuery,results,more,onMore,busy,error,onJump,onClose,onCalendar,timeFormat,me}){
 const input=useRef(null),list=useRef(null),[cursor,setCursor]=useState(0),[chosen,setChosen]=useState(null);
 const [tags,setTags]=useState([]),filter=savedQuery(query,chat.saved);
 useEffect(()=>{
  if(!chat.saved)return;
  const c=new AbortController();
  request('/chats/'+chat.id+'/search?tags=1',token,undefined,c.signal)
   .then(data=>{if(!c.signal.aborted&&Array.isArray(data.tags))setTags(data.tags);})
   .catch(()=>{}); // Older servers only support text search.
  return()=>c.abort();
 },[chat.id,chat.saved,token]);
 const index=Math.max(0,Math.min(cursor,results.length-1));
 useEffect(()=>{list.current?.children[index]?.scrollIntoView({block:'nearest'});},[index,results]);
 function change(text){
  onQuery(text);setCursor(0);setChosen(null);
  if(list.current)list.current.scrollTop=0;
 }
 function choose(i){
  if(!results[i])return;
  setCursor(i);setChosen(results[i].id);onJump(results[i]);
 }
 function move(step,jump){
  if(!results.length)return;
  const i=(index+step+results.length)%results.length;
  if(jump)choose(i);else setCursor(i);
 }
 function keyDown(e){
  if(e.nativeEvent.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){
   e.preventDefault();move(e.key==='ArrowDown'?1:-1,false);
  }else if(e.key==='Enter'){
   e.preventDefault();
   if(chosen&&chosen===results[index]?.id)move(e.shiftKey?-1:1,true);else choose(index);
  }
 }
 return <aside className="desktop-chat-search" aria-label="Поиск сообщений в чате">
  <header>
   <button type="button" className="icon-button" aria-label="Закрыть панель" title="Вернуться к чатам (Esc)" onClick={onClose}><Icon name="back"/></button>
   <label><Icon name="search"/><input ref={input} autoFocus aria-label="Текст поиска" placeholder="Поиск в переписке" value={query} onChange={e=>change(e.target.value)} onKeyDown={keyDown} maxLength={256} aria-controls="desktop-chat-results"/>
    {query&&<button type="button" aria-label="Очистить запрос" onClick={()=>{change('');input.current.focus();}}><Icon name="close"/></button>}
   </label>
   <button className="icon-button" type="button" onClick={onCalendar} title="Перейти к дате" aria-label="Открыть календарь"><Icon name="calendar"/></button>
  </header>
  <div className="desktop-search-peer">
   <Avatar name={chat.saved?'☆':chat.name} id={chat.peer_id||chat.id} src={chat.avatar_url} token={token}/>
   <div><small>Поиск в чате</small><strong>{chat.name}</strong></div>
  </div>
  {chat.saved&&tags.length>0&&<div className="win-saved-tags" role="group" aria-label="Теги в избранном" onWheel={e=>{if(!e.ctrlKey)e.currentTarget.scrollLeft+=e.deltaY;}}>
   {tags.map(({emoji,total})=><button type="button" key={emoji} aria-label={'Тег '+emoji} title={'Тег '+emoji} aria-pressed={filter.tag===emoji}
    onClick={()=>{change((filter.tag===emoji?'':'тег:'+emoji+' ')+filter.query);input.current.focus();}}>{emoji} <span>{total}</span></button>)}
  </div>}
  <div className="desktop-search-summary">
   <span role="status">{busy&&!results.length?'Поиск…':results.length?(index+1)+' из '+results.length+(more?'+':''):query.trim()?'Нет результатов':'Сообщения'}</span>
   {results.length>0&&<>
    <button type="button" aria-label="Предыдущий результат" title="Предыдущий результат" onClick={()=>move(-1,true)}><Icon name="down"/></button>
    <button type="button" aria-label="Следующий результат" title="Следующий результат" onClick={()=>move(1,true)}><Icon name="down"/></button>
   </>}
  </div>
  <div className="result-list" ref={list} id="desktop-chat-results" aria-busy={busy}>
   {results.map((m,i)=>{
    const mine=me?.id===m.sender_id,name=mine?'Вы':chat.kind==='direct'?chat.name:m.sender_name||chat.name;
    return <button key={m.id} type="button" className="desktop-search-hit" aria-current={index===i?'true':undefined} onClick={()=>choose(i)}>
     <Avatar id={m.sender_id} name={mine?me.name:name}/>
     <span><strong>{name}</strong><time>{dateLabel(m.created_at)} · {formatTime(m.created_at,timeFormat)}</time>
     <span className="desktop-search-snippet"><Excerpt message={m} query={filter.query}/></span></span>
    </button>;
   })}
   {!!error&&<p role="alert">{error}</p>}
   {!error&&!results.length&&!busy&&<div className="desktop-search-empty"><Icon name="search"/><p>{query.trim()?'Ничего не найдено':'Введите текст или имя файла'}</p><button onClick={onCalendar}>Перейти к дате</button></div>}
   {more&&<button className="desktop-more-hits" disabled={busy} onClick={onMore}>{busy?'Поиск…':'Ещё результаты'}</button>}
  </div>
 </aside>;
}
