import React,{useEffect,useRef,useState} from 'react';
import {request} from './api';
import {originalDraft} from './drafts.mjs';
import Dialog from './Dialog';
import {WindowsStoryDialog} from './WindowsStories';
import WindowsWallpaper from './WindowsWallpaper';
import {Icon} from './ui';

function asText(row){
 if(row.deleted_at)return '';
 const content=[row.text,row.attachment?.name&&'['+row.attachment.name+']',row.poll?.question,row.checklist?.title].filter(Boolean).join(' ');
 if(!content)return '';
 const time=new Date(row.created_at).toLocaleString('ru-RU');
 return time+'  '+(row.sender_name||'')+'\r\n'+content+'\r\n\r\n';
}

function ExportHistory({chat,token,onClose}){
 const task=useRef(null);
 const [count,setCount]=useState(null),[error,setError]=useState('');
 function close(){task.current?.abort();onClose();}
 useEffect(()=>()=>task.current?.abort(),[]);
 async function save(){
  if(task.current)return;
  const controller=task.current=new AbortController();
  setError('');setCount(0);
  try{
   const pages=[];
   let before=null;
   for(;;){
    const path='/chats/'+chat.id+'/messages'+(before?'?before='+before:'');
    const page=await request(path,token,undefined,controller.signal);
    controller.signal.throwIfAborted();
    if(!page.length)break;
    if(before&&page[0].id>=before)throw Error('Не удалось получить предыдущую страницу истории.');
    before=page[0].id;
    const blocks=page.map(asText).filter(Boolean);
    pages.push(new Blob(blocks));setCount(value=>value+blocks.length);
    if(page.length<50)break;
   }
   const blob=new Blob(['\ufeff',chat.name,'\r\n\r\n',...pages.reverse()],{type:'text/plain;charset=utf-8'});
   const link=document.createElement('a');
   link.href=URL.createObjectURL(blob);
   link.download='Волна-'+chat.name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').slice(0,100)+'.txt';
   try{link.click();}finally{setTimeout(()=>URL.revokeObjectURL(link.href),60000);}
   onClose();
  }catch(e){if(!controller.signal.aborted){setError(e.message);setCount(null);}}
  finally{task.current=null;}
 }
 return <Dialog title="Экспорт истории чата" className="windows-chat-dialog" onClose={close}>
  <strong>{chat.name}</strong>
  <p>В текстовый файл попадут доступные сообщения и названия вложений из этого чата. Медиафайлы скачиваться не будут.</p>
  {count!==null&&<p role="status">Подготовлено сообщений · {count}</p>}
  {error&&<p role="alert">{error}</p>}
  <footer><button onClick={close}>Отмена</button><button onClick={save} disabled={count!==null}>Сохранить TXT</button></footer>
 </Dialog>;
}

export default function WindowsChatActions({me,wallpaper,chat,token,drafts,chats,onSelect,onPoll,onList,onHistory,canPost}){
 const [view,setView]=useState('');
 function run(action){return e=>{e.currentTarget.closest('details').open=false;action();};}
 const close=()=>setView('');
 const rows=view==='drafts'?chats.map(c=>[c,originalDraft(drafts[c.id])]).filter(([,d])=>d.text.trim()||d.file):[];
 return <>
  {me&&<button onClick={run(()=>setView('story'))}>
   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
    <path d="M12 2a10 10 0 0 0 0 20M16 3l2 1m3 4 1 3m0 4-2 3m-3 3-1 .4M8 12h8m-4-4v8"/>
   </svg>Опубликовать историю</button>}
  {view==='story'&&<WindowsStoryDialog token={token} me={me} chats={chats} onClose={close}/>}
  <button onClick={run(()=>setView('drafts'))}><Icon name="edit"/>Черновики</button>
  {canPost&&<>
   <button onClick={run(onPoll)}><Icon name="poll"/>Создать опрос</button>
   <button onClick={run(onList)}><Icon name="check"/>Создать список</button>
  </>}
  <button onClick={run(()=>setView('wallpaper'))}><Icon name="photo"/>Установить обои</button>
  {view==='wallpaper'&&<WindowsWallpaper wallpaper={wallpaper} onClose={close}/>}
  <button onClick={run(()=>setView('export'))}><Icon name="history"/>Экспорт истории чата</button>
  <button onClick={run(()=>onHistory({chat,action:'clear-history'}))}><Icon name="archive"/>Очистить историю</button>
  <button className="danger" onClick={run(()=>onHistory({chat,action:'delete-chat'}))}><Icon name="trash"/>Удалить чат</button>
  {view==='export'&&<ExportHistory chat={chat} token={token} onClose={close}/>}
  {view==='drafts'&&<Dialog title="Черновики" className="windows-chat-dialog" onClose={close}>
   {!rows.length&&<p>Здесь появятся чаты с неотправленными сообщениями.</p>}
   {rows.map(([c,d])=><button key={c.id} className="windows-draft-row" onClick={()=>{close();onSelect(c.id);}}>
    <strong>{c.name}</strong><span>{d.text.trim()||d.file.name}</span>
   </button>)}
  </Dialog>}
 </>;
}
