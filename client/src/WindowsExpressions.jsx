import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon} from './ui';
import {request} from './api';
import {loadWindowsMedia} from './windows-media-loader';

const sections=[['catalog','Все','smile'],['recent','Недавние','clock'],['favorite','Избранные','star'],['installed','Мои наборы','folder']];
const gifShortcuts=[['❤️','сердце'],['🌊','море'],['🎉','праздник'],['✨','искры'],['🙂','улыбка'],['😴','сон']];

function View({item,url}){
 if(!url)return null;
 return item.mime.startsWith('video/')?<video src={url} muted playsInline autoPlay loop/>:<img src={url} alt={item.label} draggable="false" decoding="async"/>;
}

function Tile({item,token,onPick,onFavorite,preview}){
 const ref=useRef(null),timer=useRef(null),held=useRef(false);
 const [visible,setVisible]=useState(false),[url,setUrl]=useState(''),[loadError,setLoadError]=useState(false);
 const [attempt,setAttempt]=useState(0);
 useEffect(()=>{
  const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting),{
   root:ref.current.closest('.win-pick-scroll'),rootMargin:'64px 0px'
  });
  observer.observe(ref.current);
  return()=>{observer.disconnect();clearTimeout(timer.current);};
 },[]);
 useEffect(()=>{
  if(!visible){setUrl('');return;}
  const c=new AbortController();
  let src;
  setLoadError(false);
  // Same bounded, account-scoped cache and four transfers as the chat history.
  loadWindowsMedia({id:item.attachment_id,mime:item.mime,size:item.size},token,c.signal,2).then(blob=>{
   if(!c.signal.aborted){src=URL.createObjectURL(blob);setUrl(src);}
  }).catch(()=>{if(!c.signal.aborted)setLoadError(true);});
  return()=>{c.abort();if(src)URL.revokeObjectURL(src);};
 },[item.attachment_id,item.mime,item.size,token,visible,attempt]);
 function stop(){
  clearTimeout(timer.current);
  if(held.current)preview(null);
 }
 function hold(e){
  if(e.button!==0)return;
  held.current=false;
  if(!url)return;
  e.currentTarget.setPointerCapture(e.pointerId);
  timer.current=setTimeout(()=>{held.current=true;preview({item,url});},320);
 }
 const label=(item.favorite?'Убрать из избранных ':'В избранные ')+item.label;
 return <div ref={ref} className="win-pick-tile">
  <button type="button" className="expression-tile" aria-label={(loadError?'Повторить загрузку ':'Отправить ')+item.label}
   title={item.label+' · '+item.pack_title} onPointerDown={hold} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
   onContextMenu={e=>{e.preventDefault();onFavorite(item);}}
   onClick={e=>{
    if(held.current&&e.detail){held.current=false;return;}
    if(loadError){setAttempt(v=>v+1);return;}
    onPick(item);
   }}>
   {loadError?<span>↻</span>:url?<View item={item} url={url}/>:<span aria-hidden="true">{item.fallback}</span>}
  </button>
  <button type="button" className="win-star" aria-label={label} title={label} aria-pressed={!!item.favorite} disabled={item.saving}
   onClick={()=>onFavorite(item)}>{item.favorite?'★':'☆'}</button>
 </div>;
}

function ExpressionGrid({kind,section,token,query,onPick}){
 const [items,setItems]=useState([]),[status,setStatus]=useState('loading'),[favoriteError,setFavoriteError]=useState(false);
 const [peek,preview]=useState(null);
 const grid=useRef(null),more=useRef(null),load=useRef(null),session=useRef(null);
 useEffect(()=>{
  const c=new AbortController(),{signal}=c;
  session.current=c;
  let offset=0,busy=false;
  load.current=async()=>{
   if(busy||signal.aborted)return;
   busy=true;setStatus('loading');
   try{
    const path='/expressions?kind='+kind+'&section='+section+'&q='+encodeURIComponent(query)+'&offset='+offset;
    const data=await request(path,token,undefined,signal);
    if(signal.aborted)return;
    const next=data.next_offset;
    setItems(current=>[...new Map([...current,...data.items].map(i=>[i.id,i])).values()]);
    setStatus(data.more&&next>offset?'more':'done');
    offset=next;
   }catch{if(!signal.aborted)setStatus('error');}
   finally{busy=false;}
  };
  const id=setTimeout(load.current,query?160:0);
  return()=>{clearTimeout(id);c.abort();};
 },[kind,section,query,token]);
 useEffect(()=>{
  if(status!=='more'||!more.current)return;
  const observer=new IntersectionObserver(([entry])=>{
   if(entry.isIntersecting)load.current();
  },{root:grid.current.closest('.win-pick-scroll'),rootMargin:'100px'});
  observer.observe(more.current);
  return()=>observer.disconnect();
 },[status]);
 async function favorite(item){
  if(item.saving)return;
  const signal=session.current.signal;
  const active=!item.favorite;
  setFavoriteError(false);
  const mark=patch=>setItems(rows=>rows.map(i=>i.id===item.id?{...i,...patch}:i));
  mark({saving:true});
  try{
   await request('/expressions/'+item.id+'/favorite',token,{active},signal);
   if(signal.aborted)return;
   if(!active&&section==='favorite')setItems(rows=>rows.filter(i=>i.id!==item.id));
   else mark({favorite:active,saving:false});
  }catch{if(!signal.aborted){mark({saving:false});setFavoriteError(true);}}
 }
 function key(e){
  const button=e.target.closest('.expression-tile');
  if(!button)return;
  const buttons=[...grid.current.querySelectorAll('.expression-tile')],n=buttons.indexOf(button);
  const columns=getComputedStyle(grid.current).gridTemplateColumns.split(' ').length;
  if(e.code==='KeyF'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();favorite(items[n]);return;}
  const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns,Home:-n,End:buttons.length-1-n}[e.key];
  if(step===undefined)return;
  e.preventDefault();e.stopPropagation();
  buttons[Math.max(0,Math.min(buttons.length-1,n+step))]?.focus();
 }
 return <>
  {favoriteError&&<p role="alert">Не удалось обновить избранные</p>}
  <div ref={grid} className={'win-media-grid win-media-'+kind} onKeyDown={key}>
   {items.map(item=><Tile key={item.id} {...{item,token,onPick,preview}} onFavorite={favorite}/>)}
   {status==='loading'&&<p role="status">Загрузка…</p>}
   {status==='error'&&<button type="button" onClick={()=>load.current()}>Повторить загрузку</button>}
   {status==='more'&&<button type="button" ref={more} onClick={()=>load.current()}>Показать ещё</button>}
   {status==='done'&&!items.length&&<p>{query?'Ничего не найдено':section==='favorite'?'Нажмите звезду рядом со стикером или GIF':section==='recent'?'Вы ещё ничего не отправляли':'Пока пусто'}</p>}
  </div>
  {peek&&<div className="win-media-peek"><View {...peek}/><strong>{peek.item.label}</strong></div>}
 </>;
}

export default function WindowsExpressions({kind,token,query,search,field,onPick}){
 const [section,choose]=useState('catalog'),scroll=useRef(null);
 useLayoutEffect(()=>{scroll.current.scrollTop=0;},[section,query]);
 return <>
  <div className="win-pick-scroll" ref={scroll}>
   {field}
   <ExpressionGrid key={JSON.stringify([section,query])} {...{token,kind,query,section,onPick}}/>
  </div>
  <nav className="win-pick-rail" aria-label={kind==='gif'?'Категории GIF':'Категории стикеров'} onWheel={e=>{if(!e.ctrlKey)e.currentTarget.scrollLeft+=e.deltaY;}}>
   {sections.map(([key,label,icon])=><button type="button" key={key} aria-label={label} title={label} aria-pressed={section===key&&!query}
    onClick={()=>{choose(key);search('');}}><Icon name={icon}/></button>)}
   {kind==='gif'&&gifShortcuts.map(([emoji,q])=><button key={q} type="button" title={q} aria-label={'GIF '+q} aria-pressed={query===q} onClick={()=>{choose('catalog');search(query===q?'':q);}}>{emoji}</button>)}
  </nav>
 </>;
}
