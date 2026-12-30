import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Icon} from './ui';
import EmojiCatalog from './EmojiCatalog';
import WindowsExpressions from './WindowsExpressions';
import './windows-emoji.css';

const tabs=[['emoji','Эмодзи'],['sticker','Стикеры'],['gif','GIF']];
const popular='😂 😘 ❤️ 😍 😊 😁 👍 😉 😔 😄 😭 💋 😒 😳 😜 🙈 😏 😃 😢 😝 😱 😡 😌 😞 😅 😚 🙊 😎 😀 😋 😆 👌 😐 😕'.split(' ');
const moods=[['❤️','сердце'],['👍','класс'],['👎','нет'],['🎉','праздник'],['😁','улыбка'],['😢','грусть'],['😮','удивление'],['😡','злость'],['😴','сон']];
const shortcuts={emoji:moods,sticker:[moods[0],['👍','круто'],moods[3],moods[4],['😢','грустно'],moods[6],moods[8]],gif:[moods[0],['👍','хорошо'],moods[3],moods[4],moods[8],['✨','искры']]};
const tones=[['','По умолчанию'],['🏻','Светлый'],['🏼','Умеренно светлый'],['🏽','Средний'],['🏾','Умеренно тёмный'],['🏿','Тёмный']];
const fold=s=>s.toLocaleLowerCase('ru').replaceAll('ё','е');
const rowHeight=35,headHeight=30,searchHeight=53;

// Scroll across categories as a single document. Only mount rows around the viewport.
// The catalog has thousands of sequences, including every single skin-tone permutation.
function layoutRows(catalog,recent,favorites,query,columns){
 const rows=[],offsets=new Map();
 let top=searchHeight,index=0;
 function group(name,list,heading){
  if(!list.length)return;
  offsets.set(name,name==='Недавние'?0:top);
  if(heading){rows.push({top,heading,name});top+=headHeight;}
  for(let i=0;i<list.length;i+=columns){
   const entries=list.slice(i,i+columns);
   rows.push({entries,top,index,name});index+=entries.length;top+=rowHeight;
  }
 }
 if(query){
  const words=fold(query).split(/\s+/);
  const matches=Object.values(catalog).flat().filter(([emoji,name,keywords=''])=>{
   const full=fold(emoji+' '+name+' '+keywords);
   return words.every(w=>full.includes(w));
  });
  const exact=matches.findIndex(([emoji,name])=>emoji===query||fold(name)===fold(query));
  if(exact>0)matches.unshift(...matches.splice(exact,1));
  group('Поиск',matches,null);
 }else{
  const first=[...new Set([...recent,...popular])].slice(0,36).map(e=>[e,e]);
  group('Недавние',first);
  group('Избранные',favorites.map(e=>[e,e]),'Избранные');
  for(const [name,items] of Object.entries(catalog)){
   const plain=items.filter(([emoji])=>!(/\p{Emoji_Modifier}/u.test(emoji)));
   group(name,plain,name==='Лица'?'Смайлы и люди':name==='Люди'?null:name);
  }
 }
 return {rows,offsets,index,height:top};
}

function MoodIcon({index}){
 const path=[
  'M12 20 4 12C-2 4 8 1 12 7c4-6 14-3 8 5z',
  'M3 10h4v11H3z M7 11c4-3 4-9 6-9 3 0 2 4 1 7h5q3 0 2 4l-2 6q0 2-3 2H7',
  'M3 14h4V3H3z M7 13c4 3 4 9 6 9 3 0 2-4 1-7h5q3 0 2-4l-2-6q0-2-3-2H7',
  'm3 21 5-14 9 9z M6 13l5 5 M13 9q0-5 4-7 M17 12q2-4 5-3 M18 4l2 2 M20 15h1 M10 3V2',
  'M3 12a9 9 0 1 1 18 0 9 9 0 1 1-18 0M9 10v.5M15 10v.5M8 14q4 6 8 0Z',
  'M3 12a9 9 0 1 1 18 0 9 9 0 1 1-18 0M9 10v.5M15 10v.5M9 17q3-5 6 0 M17 12v3'
 ][index];
 return path?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>:<span>{moods[index][0]}</span>;
}

function wheelRail(e){
 if(!e.deltaY||e.ctrlKey)return;
 e.currentTarget.scrollLeft+=e.deltaY;
}
function EmojiList({scroll,query,search,catalog,recent,favorites,editing,pick,favorite,toned,setEditing,categoryIcons,controls,onCustomPick,custom}){
 const [view,setView]=useState({top:0,height:350,columns:9});
 const {top,height,columns}=view;
 const layout=useMemo(()=>layoutRows(catalog,recent,favorites,query,columns),[catalog,recent,favorites,query,columns]);
 const pending=useRef(null),rail=useRef(null);
 useLayoutEffect(()=>{
  const el=scroll.current;
  const observer=new ResizeObserver(()=>setView(v=>({...v,height:el.clientHeight,columns:Math.min(9,Math.max(4,Math.floor((el.clientWidth-14)/34)))})));
  observer.observe(el);return()=>observer.disconnect();
 },[scroll]);
 useLayoutEffect(()=>{
  if(pending.current===null)return;
  const btn=scroll.current?.querySelector('[data-index="'+pending.current+'"]');
  if(btn){pending.current=null;btn.focus({preventScroll:true});}
 });
 useLayoutEffect(()=>{
  const name=scroll.current.dataset.goto||'Недавние';
  delete scroll.current.dataset.goto;
  scroll.current.scrollTop=layout.offsets.get(name)||0;
 },[query,scroll]);
 const active=[...layout.offsets].reverse().find(([,offset])=>offset<=top+6)?.[0];
 useEffect(()=>{
  const b=rail.current?.querySelector('[aria-pressed=true]');
  if(b)b.scrollIntoView({block:'nearest',inline:'nearest'});
 },[active]);
 function jump(name){
  if(name==='Избранные'&&!favorites.length){setEditing(true);return;}
  if(query){scroll.current.dataset.goto=name;search('');}
  else scroll.current.scrollTop=layout.offsets.get(name)||0;
 }
 function arrow(e){
  const button=e.target.closest('[data-index]');
  if(!button)return;
  const n=Number(button.dataset.index);
  if(e.code==='KeyF'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();favorite(button.textContent);return;}
  const step={ArrowLeft:-1,ArrowRight:1,ArrowUp:-columns,ArrowDown:columns,Home:-n,End:layout.index-1-n}[e.key];
  if(step===undefined)return;
  e.preventDefault();e.stopPropagation();
  const next=Math.min(layout.index-1,Math.max(0,n+step)),el=scroll.current;
  const row=layout.rows.find(r=>r.entries&&r.index<=next&&r.index+r.entries.length>next);
  if(!row)return;
  pending.current=next;
  el.scrollTop=Math.max(row.top+rowHeight-el.clientHeight,Math.min(el.scrollTop,row.top));
  setView(v=>({...v,top:el.scrollTop}));
 }
 return <>
  <div ref={scroll} className="win-pick-scroll" onKeyDown={arrow} onScroll={e=>{const y=e.currentTarget.scrollTop;setView(v=>({...v,top:y}));}}>
   {controls}
   <div className="win-pick-rows" style={{height:layout.height-searchHeight,'--pick-columns':columns}}>
    {layout.rows.filter(r=>r.top>=top-rowHeight*4&&r.top<=top+height+rowHeight*3).map(r=>r.heading?
     <div key={r.top} className="win-pick-heading" style={{top:r.top-searchHeight}}>{r.heading}
      {r.name==='Лица'&&<button type="button" aria-label="Выбрать тон кожи" onClick={()=>setEditing(v=>!v)}><Icon name="settings"/></button>}
     </div>:
     <div key={r.top} className="win-pick-row" style={{top:r.top-searchHeight}}>
      {r.entries.map(([emoji,name],i)=>{
       const value=toned(emoji),liked=favorites.includes(value),label=liked?'Убрать из избранных':'В избранные';
       return <div key={i} className="win-emoji-cell">
        <button type="button" data-index={r.index+i} tabIndex={r.index===0?0:-1} className="unicode-choice"
         aria-label={name+' '+value} title={name+' · '+label+' (F)'} onMouseDown={e=>e.preventDefault()}
         onClick={()=>pick(emoji)} onContextMenu={e=>{e.preventDefault();favorite(value);}}>{value}</button>
        {editing&&<button type="button" className="win-star" aria-label={label+' '+value} aria-pressed={liked} onClick={()=>favorite(value)}>{liked?'★':'☆'}</button>}
       </div>;
      })}
     </div>)}
    {!layout.index&&<p role="status">Ничего не найдено</p>}
   </div>
  </div>
  <nav className="win-pick-rail" aria-label="Категории эмодзи" ref={rail} onWheel={wheelRail}>
   <button type="button" aria-label="Настроить эмодзи" title="Настроить эмодзи" aria-pressed={editing} onClick={()=>setEditing(v=>!v)}><Icon name="settings"/></button>
   {Object.keys(categoryIcons).map(name=><button type="button" key={name} title={name} aria-label={name} aria-pressed={active===name} onClick={()=>jump(name)}><Icon name={categoryIcons[name]}/></button>)}
   {onCustomPick&&<button type="button" aria-label="Пользовательские эмодзи VLN" title="Пользовательские эмодзи VLN" onClick={custom}>А</button>}
  </nav>
 </>;
}

export default function WindowsEmojiPanel(props){
 const {root,tab,setTab,docked,onDock,onClose,onBackspace,token,onExpression,onCustomPick,initialPack,userId,editing,setEditing,tone,changeTone,clearRecent}=props;
 const [query,search]=useState(''),scroll=useRef(null),input=useRef(null);
 function go(next){setTab(next);search('');setEditing(false);}
 function key(e){
  if(e.nativeEvent.isComposing)return;
  const area=e.target.closest('[role="tablist"],.win-pick-rail');
  if(e.key==='Escape'){
   e.preventDefault();e.stopPropagation();
   if(query){search('');return;}
   if(editing){setEditing(false);return;}
   const trigger=root.current.closest('.composer')?.querySelector('.composer-emoji');
   onClose();trigger?.focus({preventScroll:true});return;
  }
  if(e.ctrlKey&&e.code==='KeyF'){e.stopPropagation();e.preventDefault();input.current?.focus();input.current?.select();return;}
  if(area&&['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
   const buttons=[...area.querySelectorAll('button')],n=buttons.indexOf(e.target);
   const next=e.key==='Home'?buttons[0]:e.key==='End'?buttons.at(-1):buttons[(n+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length];
   e.preventDefault();e.stopPropagation();next.focus();if(next.role==='tab')next.click();return;
  }
  if(e.target!==input.current)return;
  const button=root.current.querySelector('.unicode-choice,.expression-tile,.emoji-choice');
  if(e.key==='Enter'||e.key==='ArrowDown'){
   e.preventDefault();e.stopPropagation();
   if(e.key==='ArrowDown')button?.focus();
   else if(tab==='emoji'&&query.trim())button?.click();
  }
 }
 const field=<div className="win-pick-search">
  <Icon name="search"/><input ref={input} aria-label={tab==='emoji'?'Найти эмодзи':tab==='gif'?'Поиск GIF':tab==='sticker'?'Поиск стикеров':'Название или ключевые слова'}
   value={query} onChange={e=>search(e.target.value)} placeholder="Поиск" maxLength={100}/>
  {query?<button type="button" aria-label="Очистить поиск" onClick={()=>{search('');input.current.focus();}}><Icon name="close"/></button>:
   tab!=='custom'&&<div className="win-pick-moods" onWheel={wheelRail}>
    {shortcuts[tab].map(([emoji,name],i)=><button type="button" key={name} aria-label={'Искать '+name} title={name} onMouseDown={e=>e.preventDefault()} onClick={()=>search(tab==='emoji'&&i<3?emoji:name)}>{moods.some(([m])=>m===emoji)?<MoodIcon index={moods.findIndex(([m])=>m===emoji)}/>:emoji}</button>)}
   </div>}
 </div>;
 return <section ref={root} aria-label="Выбор эмодзи" className={'emoji-panel windows-expression-panel'+(docked?' emoji-docked':'')} onKeyDown={key}>
  <div className="win-pick-tabs" role="tablist" aria-label="Эмодзи и анимации">
   {tabs.map(([id,label])=><button type="button" role="tab" key={id} aria-selected={tab===id||tab==='custom'&&id==='emoji'} onClick={()=>go(id)}><span>{label}</span></button>)}
  </div>
  {editing&&<div className="win-pick-options">
   <label>Тон кожи <select value={tone} aria-label="Тон кожи эмодзи" onChange={e=>changeTone(e.target.value)}>{tones.map(([v,label])=><option key={v} value={v}>{'👍'+v} {label}</option>)}</select></label>
   <button type="button" onClick={clearRecent}>Очистить недавние</button>
   <small>Звезда или правая кнопка мыши добавляет эмодзи в избранные.</small>
  </div>}
  {tab==='emoji'?<EmojiList {...props} scroll={scroll} query={query.trim()} search={search} controls={field} custom={()=>go('custom')}/>:
   tab==='custom'?<>{field}<EmojiCatalog userId={userId} initialPack={initialPack} token={token} query={query} onPick={onCustomPick}/></>:
   <WindowsExpressions key={tab} kind={tab} token={token} query={query.trim()} search={search} field={field} onPick={onExpression}/>}
  <div className="win-pick-buttons">
   {tab==='emoji'&&onBackspace&&<button type="button" aria-label="Удалить предыдущий символ" title="Стереть" onMouseDown={e=>e.preventDefault()} onClick={onBackspace}><Icon name="backspace"/></button>}
   {onDock&&<button type="button" title={docked?'Открепить панель эмодзи':'Закрепить панель эмодзи'} aria-label={docked?'Открепить панель эмодзи':'Закрепить панель эмодзи'} aria-pressed={docked} onClick={onDock}><Icon name="screen"/></button>}
   <button type="button" aria-label="Закрыть эмодзи" title="Закрыть эмодзи" onClick={onClose}><Icon name="close"/></button>
  </div>
 </section>;
}
