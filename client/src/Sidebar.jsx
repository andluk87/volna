import {chatCount} from './count-labels.mjs';
import DesktopRailIcon from './DesktopRailIcon';
import useDesktopNotificationSettings from './useDesktopNotificationSettings';
import {notificationUnreadCount} from './desktop-notifications.mjs';
import ContactBook from './ContactBook';
import Profile from './Profile';
import CallHistory from './CallHistory';
import Notifications from './Notifications';
import CallSettings from './CallSettings';
import DataSettings from './DataSettings';
import {DesktopUpdate,DesktopUpdateSettings} from './Desktop';
import React,{useState,useEffect,useLayoutEffect,useRef} from 'react';
import {createPortal} from 'react-dom';
import Dialog from './Dialog';
import {Avatar,Icon} from './ui';
import {filterChats,dateLabel} from './chat-layout.mjs';
import {CHAT_ROW_HEIGHT,chatsInFolder} from './sidebar-state.mjs';
import InstallApp from './InstallApp';
import Appearance,{appearancePages} from './Appearance.jsx';
import {formatTime} from './appearance.mjs';
import FolderSettings from './FolderSettings';
import useAccountFolders from './useAccountFolders';
import {WindowsStoryStrip} from './WindowsStories';
import {observeMiniature} from './inbox-miniatures';
import {ArchiveRow,EmojiStatusDialog,UnreadShortcuts,useFolderDisplay} from './WindowsInbox';
import {folderMatches,folderNavigation} from '../../shared/folders.mjs';
import WindowsPreferences from './WindowsPreferences';
import './windows-dialogs.css';
import './windows-inbox.css';
const time=formatTime;
const searchTabs=[['all','Все'],['chats','Чаты'],['messages','Сообщения'],['people','Люди']];

function dialogTime(value,format){
 const date=new Date(value),now=new Date();
 if(!value||isNaN(date.getTime()))return '';
 if(date.toDateString()===now.toDateString())return time(value,format);
 const week=new Date(now.getFullYear(),now.getMonth(),now.getDate()-6);
 if(date>=week&&date<now)return date.toLocaleDateString('ru-RU',{weekday:'short'});
 return date.toLocaleDateString('ru-RU',{day:'2-digit',month:'2-digit',...(date.getFullYear()===now.getFullYear()?{}:{year:'2-digit'})});
}

function DialogReceipt({chat}){
 const read=chat.peer_read>=chat.last_id,delivered=read||chat.peer_delivered>=chat.last_id;
 const label=read?'Прочитано':delivered?'Доставлено':'Отправлено';
 return <span className={'dialog-receipt'+(read?' read':'')} role="img" aria-label={label} title={label}>
  <Icon name="check"/>{delivered&&<Icon name="check"/>}
 </span>;
}

function Match({text,query,excerpt=false}){
 const value=text||'',needle=query.trim().toLocaleLowerCase('ru');
 if(!needle)return value;
 const index=value.toLocaleLowerCase('ru').indexOf(needle);
 if(index<0)return value;
 const start=excerpt?Math.max(0,index-18):0;
 return <>{start>0?'…':''}{value.slice(start,index)}<mark>{value.slice(index,index+needle.length)}</mark>{value.slice(index+needle.length)}</>;
}

function DrawerPerson({profile=false}){
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
  {profile&&<circle cx="12" cy="12" r="10.5"/>}
  <circle cx="12" cy="8" r="3.5"/>
  <path d="M5 19a7 5 0 0 1 14 0v1H5z"/>
 </svg>;
}

function navigateTabs(event){
 const current=event.target.closest('[role=tab]');
 if(!current||event.ctrlKey||event.metaKey||event.altKey)return;
 const items=Array.from(event.currentTarget.querySelectorAll('[role=tab]')),i=items.indexOf(current);
 const vertical=event.currentTarget.getAttribute('aria-orientation')==='vertical';
 const next=event.key==='Home'?0:event.key==='End'?items.length-1:
  event.key===(vertical?'ArrowUp':'ArrowLeft')?(i+items.length-1)%items.length:
  event.key===(vertical?'ArrowDown':'ArrowRight')?(i+1)%items.length:-1;
 if(next<0)return;
 event.preventDefault();
 items[next].focus();
 items[next].click();
}

function drawerKeys(e){
 const drawer=e.currentTarget;
 if(!drawer.open||e.altKey||e.ctrlKey||e.metaKey||e.nativeEvent.isComposing)return;
 if(e.key==='Escape'){
  e.preventDefault();e.stopPropagation();
  drawer.open=false;drawer.querySelector('summary').focus();
  return;
 }
 if(!['Tab','ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
 const actions=[...drawer.querySelectorAll('.app-menu-content button:not(:disabled), .main-menu-more>summary')]
  .filter(node=>node.getClientRects().length);
 const index=actions.indexOf(document.activeElement);
 if(!actions.length)return;
 e.preventDefault();e.stopPropagation();
 const previous=e.key==='ArrowUp'||e.key==='Tab'&&e.shiftKey;
 const next=e.key==='Home'?0:e.key==='End'?actions.length-1:
  previous?(index<=0?actions.length-1:index-1):(index+1)%actions.length;
 actions[next].focus();
}

function Miniature({token,id}){
 const ref=useRef(null);
 useLayoutEffect(()=>observeMiniature(token,id,ref.current),[token,id]);
 return <canvas aria-hidden="true" ref={ref} width="32" height="32"/>;
}

function MediaPreview({media,text,token,photoIds}){
 const {kind,count,name,caption,topic}=media;
 const label=name||({photo:count?count+' фото':'Фото',video:count?count+' видео':'Видео',
  voice:'Голосовое сообщение',album:count+(count<5?' вложения':' вложений')})[kind]||'Вложение';
 return <span className="dialog-media" data-kind={kind}>
  {!caption&&topic&&topic+': '}
  {photoIds?.length>0&&photoIds.map(id=><Miniature key={id} id={id} token={token}/>)}
  {count?<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
   <rect x="4" y="1.5" width="10.5" height="10.5" rx="1.5"/><path d="M1.5 4v9q0 1.5 1.5 1.5h9M4 10l3-3 2 2 2-3 3.5 4"/>
  </svg>:kind==='file'?<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
   <path d="M3 3a2 2 0 0 1 2-2h4l4 4v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Zm5 0v3h3Z" fillRule="evenodd"/>
  </svg>:<Icon name={({voice:'mic',video:'camera',music:'music'})[kind]||'photo'}/>}
  <bdi>{caption?text:label}</bdi>
 </span>;
}

export function ChatListItem({chat:c,active,draft,failed,token,onSelect,onPreference,timeFormat,folders=[],onFolder,onHistory,onOpenWindow,accountId,needle="",cursor="",showTags=true,folder}){
 const menu=useRef(null),anchor=useRef(null);
 function position(e){if(!e.currentTarget.open)return;const content=e.currentTarget.querySelector('.chat-actions-content'),rect=e.currentTarget.getBoundingClientRect(),point=anchor.current||{x:rect.left,y:rect.bottom};anchor.current=null;const width=content.offsetWidth,height=content.offsetHeight;content.style.left=Math.max(8,Math.min(point.x,innerWidth-width-8))+'px';const top=window.volnaDesktop?(document.querySelector('.desktop-titlebar')?.getBoundingClientRect().bottom||0)+8:8;content.style.top=Math.max(top,Math.min(point.y,innerHeight-height-8))+'px';}
 function preference(p){menu.current.open=false;onPreference(c,p);}
 const desktop=!!window.volnaDesktop;
 const hasDraft=!!draft?.text?.trim()&&!draft?.edit;
 const tags=showTags?folders.filter(f=>(desktop?f.rule!=='all':f.color)&&folderMatches(f,c)):[];
 const sender=desktop&&c.kind==='group'&&!hasDraft&&!failed&&!c.last_call&&c.last_sender_name&&
  (c.last_sender_id===accountId?'Вы':c.last_sender_name.split(/\s+/)[0]);
 const pinnedInFolder=folder?.pinned.includes(c.id);
 const hasReceipt=desktop&&c.last_id>0&&c.last_sender_id===accountId&&!c.saved&&c.kind!=='channel'&&!hasDraft&&!failed;
 return <div className={'chat-row-wrap '+(active===c.id?'active':'')+(c.muted?' muted':'')}
  onContextMenu={e=>{e.preventDefault();anchor.current={x:e.clientX,y:e.clientY};menu.current.open=true;}}>
  <button onKeyDown={desktop?e=>{
    if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10'){
     e.preventDefault();e.stopPropagation();
     const rect=e.currentTarget.getBoundingClientRect();
     anchor.current={x:rect.left+52,y:rect.top+rect.height/2};
     menu.current.open=true;
     menu.current.querySelector('.chat-actions-content button')?.focus({preventScroll:true});
    }
   }:undefined} aria-current={active===c.id?'page':undefined} className={'chat-row '+(active===c.id?'active':'')}
   id={desktop?'dialog-chat-'+c.id:undefined} data-cursor={cursor==='dialog-chat-'+c.id||undefined} onClick={()=>onSelect(c.id)}>
   <Avatar name={c.saved?'☆':c.name} id={c.peer_id||c.id} src={c.avatar_url} token={token}/>
   {desktop&&c.peer_online&&c.kind==='direct'&&<span className="dialog-online" role="img" aria-label="В сети"/>}
   <div className="chat-copy">
    <div>
     <strong>{['group','channel'].includes(c.kind)&&<Icon name={c.kind==='group'?'group':'channel'}/>}<Match text={c.name} query={needle}/></strong>
     {desktop&&c.peer_emoji_status&&<span className="dialog-status">{c.peer_emoji_status}</span>}
     {desktop&&!!c.muted&&<span className="dialog-muted" title="Уведомления отключены"><Icon name="bellOff"/></span>}
     <time dateTime={c.last_at||undefined}>{hasReceipt&&<DialogReceipt chat={c}/>}{desktop?dialogTime(c.last_at,timeFormat):time(c.last_at,timeFormat)}</time>
    </div>
    <div>
     <p>{sender&&<span className="dialog-sender">{sender}: </span>}{failed?<span className="draft-label">Не отправлено</span>:hasDraft?<><span className="draft-label">Черновик: </span>{draft.text}</>:
      c.last_call?<span className="chat-call-preview"><Icon name={c.last_call.incoming?'callIncoming':'callOutgoing'}/>{c.last_text}</span>:
      desktop&&c.last_media?<MediaPreview media={c.last_media} text={c.last_text} photoIds={c.last_photo_ids} token={token}/>:c.last_text||'Начните разговор'}</p>
     <span className="chat-indicators">
      {tags.map(f=><span key={f.id} className="chat-folder-tag" title={f.name} style={desktop&&(active===c.id||!f.color)?undefined:{color:f.color,background:f.color+'22'}}>{f.name}</span>)}
      {!!c.manual_unread&&!c.unread&&<span className="badge unread-dot" aria-label="Помечено непрочитанным">•</span>}
      {!desktop&&!!c.muted&&<Icon name="bellOff"/>}
      {c.unread>0?<span className="badge" title={String(c.unread)}>{desktop?Math.min(c.unread,99999)+(c.unread>99999?'+':''):c.unread>999?'999+':c.unread}</span>:(!!c.pinned||pinnedInFolder)&&<Icon name="pin"/>}
     </span>
    </div>
   </div>
  </button>
  <details ref={menu} className="chat-actions" onToggle={position} onKeyDown={e=>{if(e.key==='Escape'&&menu.current.open){e.stopPropagation();menu.current.open=false;menu.current.querySelector('summary')?.focus();}}}><summary aria-label={'Настройки чата '+c.name}><Icon name="more"/></summary><div className="chat-actions-content">{onOpenWindow&&<button onClick={()=>{menu.current.open=false;onOpenWindow(c);}}><Icon name="chat"/>Открыть в отдельном окне</button>}{[[{pinned:!c.pinned},c.pinned?'Открепить чат':'Закрепить сверху','pin'],[{muted:!c.muted},c.muted?'Включить уведомления':'Отключить уведомления',c.muted?'bell':'bellOff'],[{archived:!c.archived},c.archived?'Вернуть из архива':'В архив','archive'],[{manual_unread:!c.manual_unread},c.manual_unread?'Убрать отметку непрочитанного':'Пометить как непрочитанное','check']].map(([p,label,icon])=><button key={label} onClick={()=>preference(p)}><Icon name={icon}/>{label}</button>)}{desktop&&folder&&onFolder&&<>
   <button onClick={()=>{menu.current.open=false;onFolder(c,folder,'pin');}}><Icon name="pin"/>{pinnedInFolder?'Открепить в папке':'Закрепить в папке'}</button>
   <button onClick={()=>{menu.current.open=false;onFolder(c,folder,'remove');}}><Icon name="folder"/>Убрать из папки</button>
  </>}{onHistory&&<><button onClick={()=>{menu.current.open=false;onHistory(c,'clear-history');}}><Icon name="trash"/>Очистить историю</button><button className="danger" onClick={()=>{menu.current.open=false;onHistory(c,'delete-chat');}}><Icon name="trash"/>Удалить чат</button></>}{onFolder&&folders.length>0&&<details className="chat-folder-submenu"><summary><Icon name="folder"/>{desktop?'Папки чата':'Добавить в папку'}</summary><div>{folders.map(f=>{
   const included=desktop&&folderMatches(f,c);
   return <button key={f.id} aria-pressed={desktop?included:undefined} onClick={()=>{menu.current.open=false;onFolder(c,f,included?'remove':'add');}}><Icon name={included?'check':'folder'}/>{f.name}</button>;
  })}</div></details>}</div></details></div>;
}
export default function Sidebar({chats,active,failedChats,query,setQuery,filter,setFilter,people,searchMessages,searchBusy,searchError,searchMore,onSearchMore,onSearchResult,drafts,me,token,online,version,onSelect,onPreference,onHistory,onOpenWindow,onStart,onProfile,onAppearance,onNotifications,onCreate,onJoin,onSaved,onLogout,onResetDemo,onTheme,demo,appearance,onAppearanceChange,appearanceSaveError,onContactCall,onCalls,onRepeatCall,onProfileSaved,onCallSettings,accounts=[],onAddAccount,onSelectAccount,contactsRequest=0,searchRequest=0,onRailChange}){
 const notificationSettings=useDesktopNotificationSettings();
 const desktop=!!window.volnaDesktop,rowHeight=desktop?62:CHAT_ROW_HEIGHT;
 const [scrollTop,setScrollTop]=useState(0),list=useRef(null),searchInput=useRef(null),[screen,setScreen]=useState('chats'),[appearancePage,setAppearancePage]=useState('main'),[searchTab,setSearchTab]=useState('all'),[folderId,setFolderId]=useState(''),[folderEditId,setFolderEditId]=useState(''),[folderContext,setFolderContext]=useState(null);
 const [cursor,setCursor]=useState(''),[recent,setRecent]=useState([]);
 const stalePeople=useRef(null),pendingFocus=useRef(null);
 const [compact,setCompact]=useState(window.innerWidth<=760);
 const [folderBar,setFolderBar]=useState('side'),[accountsExpanded,setAccountsExpanded]=useState(false);
 const horizontal=compact||folderBar==='top';
 useEffect(()=>{
  if(!desktop)return;
  const compactRail=window.matchMedia('(max-width:760px)');
  const changed=e=>setCompact(e.matches);
  compactRail.addEventListener('change',changed);
  return()=>compactRail.removeEventListener('change',changed);
 },[desktop]);
 const viewKey=desktop&&me?.id?'volna.desktop.includeFolderChats.'+(demo?'demo.':'')+me.id:'';
 const barKey=viewKey&&'volna.desktop.folderBar.'+(demo?'demo.':'')+me.id;
 const [display,saveDisplay]=useFolderDisplay(barKey);
 const [statusOwner,setStatusOwner]=useState(null),[about,setAbout]=useState(false);
 const [spaceForWrite,setSpaceForWrite]=useState(false),writeSpace=useRef(null);
 const draggingFolder=useRef(null),[folderDrop,setFolderDrop]=useState(null);
 const [folderInclusion,setIncludeFolderChats]=useState(null);
 function saveFolderBar(position){
  if(!['side','top'].includes(position))return;
  try{if(barKey)localStorage.setItem(barKey,position);}catch{}
  setFolderBar(position);
 }
 useLayoutEffect(()=>{
  let position='side';
  try{if(barKey&&localStorage.getItem(barKey)==='top')position='top';}catch{}
  setFolderBar(position);setAccountsExpanded(false);
 },[barKey]);
 useLayoutEffect(()=>{
  let enabled=null;
  try{if(viewKey&&localStorage.getItem(viewKey)!==null)enabled=localStorage.getItem(viewKey)==='1';}catch{}
  setIncludeFolderChats(enabled);setFolderContext(null);
 },[viewKey]);
 function toggleFolderChats(){
  try{if(viewKey)localStorage.setItem(viewKey,includeFolderChats?'0':'1');}catch{}
  setIncludeFolderChats(!includeFolderChats);setFolderContext(null);
  folderContext.trigger.focus({preventScroll:true});
 }
 function folderDrag(e,id){
  if(!id||folderBusy){e.preventDefault();return;}
  draggingFolder.current=id;
  e.dataTransfer.effectAllowed='move';
  e.dataTransfer.setData('application/x-volna-folder',id);
 }
 function endFolderDrag(){
  draggingFolder.current=null;setFolderDrop(null);
 }
 function dropFolder(e,id){
  const origin=draggingFolder.current;
  if(!origin)return;
  e.preventDefault();e.stopPropagation();
  endFolderDrag();
  const from=folders.findIndex(f=>f.id===origin),to=folders.findIndex(f=>f.id===id);
  if(from<0||to<0||from===to||folderBusy)return;
  const next=folders.slice();
  next.splice(to,0,next.splice(from,1)[0]);
  changeFolders(next);
 }
 function folderMenu(e,folder){
  if(!desktop)return;
  e.preventDefault();
  const trigger=e.currentTarget,rect=trigger.getBoundingClientRect();
  const x=e.clientX||rect.right,y=e.clientY||rect.top;
  setFolderContext({folder,trigger,x:Math.min(x,innerWidth-266),y:Math.min(y,innerHeight-110)});
 }
 useEffect(()=>{setStatusOwner(null);endFolderDrag();setRecent([]);setSearchTab('all');setCursor('');},[me?.id]);
 useEffect(()=>{if(searchRequest){setQuery('');openSearch();}},[searchRequest]);
 useEffect(()=>{if(contactsRequest){setQuery('');setScreen('contacts');}},[contactsRequest]);

 useEffect(()=>{const close=e=>{document.querySelectorAll('.sidebar details[open]').forEach(d=>{if(!d.contains(e.target))d.removeAttribute('open');});};document.addEventListener('pointerdown',close);return()=>document.removeEventListener('pointerdown',close);},[]);
 const [folders,changeFolders,folderBusy,folderError,setFolderEditing]=useAccountFolders(me?.id,token,demo);
 const navigation=folderNavigation(chats,folders);
 const suggested=desktop&&folders.some(f=>['suggested_direct','suggested_unread'].includes(f.id));
 const folderTabs=suggested&&!navigation.tabs.length
  ?[{id:'',name:'Все чаты',rule:'all'},...folders.filter(f=>f.rule!=='all'&&f.id!=='builtin_all')]
  :navigation.tabs;
 const includeFolderChats=folderInclusion??suggested;
 const verticalRail=desktop&&folderTabs.length>0&&!horizontal;
 useLayoutEffect(()=>{onRailChange?.(verticalRail);},[onRailChange,verticalRail]);
 const defaultChats=includeFolderChats?chats:suggested?
  chats.filter(chat=>!folderTabs.some(f=>f.id&&folderMatches(f,chat))):navigation.remaining;
 useEffect(()=>{if(folderId&&!folderTabs.some(f=>f.id===folderId))setFolderId('');},[folders,chats,folderId]);
 useEffect(()=>{if(!folderContext)return;const close=e=>{if(e.type==='keydown'?e.key==='Escape':!e.target.closest('.folder-context-menu'))setFolderContext(null);};document.addEventListener('pointerdown',close);document.addEventListener('keydown',close);return()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close);};},[folderContext]);
 async function addToFolder(chat,folder,action='add'){
  const id=chat.id,without=ids=>ids.filter(value=>value!==id);
  await changeFolders(folders.map(row=>{
   if(row.id!==folder.id)return row;
   if(action==='remove')return {...row,chats:without(row.chats),pinned:without(row.pinned),excluded:[...without(row.excluded),id]};
   if(action==='pin')return {...row,pinned:row.pinned.includes(id)?without(row.pinned):[id,...row.pinned]};
   return {...row,chats:[...without(row.chats),id],excluded:without(row.excluded)};
  }));
 }
 function back(){if(screen==='appearance'&&appearancePage!=='main'){setAppearancePage(appearancePage==='color'?'background':'main');return;}if(['appearance','folders','notifications','sound','data','profile','calls','settings-contacts'].includes(screen))setScreen('settings');else{setQuery('');setScreen('chats');}}
 function closeSearch(){
  searchInput.current?.blur();
  setQuery('');setScreen('chats');setCursor('');
  if(desktop)setSearchTab('all');
 }
 function keys(e){
  if(e.key!=='Escape'||e.nativeEvent.isComposing)return;
  if(folderContext){e.stopPropagation();folderContext.trigger.focus();setFolderContext(null);return;}
  if(screen==='chats')return;
  e.stopPropagation();
  if(screen==='search')closeSearch();else back();
 }
 function changeQuery(value){
  // The people lookup is debounced. Never activate results for the previous text.
  if(desktop&&value!==query)stalePeople.current=people;
  setQuery(value);
 }
 function searchKeys(e){
  if(!desktop||e.nativeEvent.isComposing||e.altKey||e.ctrlKey||e.metaKey||!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
  const options=Array.from(list.current.querySelectorAll('button.chat-row,button.global-search-result,button.load-more:not(:disabled)'));
  if(!options.length)return;
  e.preventDefault();
  const index=options.findIndex(option=>option.id===cursor);
  if(e.key==='Enter'){if(!cursor||index>=0)options[Math.max(0,index)].click();return;}
  const next=e.key==='ArrowDown'?Math.min(options.length-1,index+1):index<0?options.length-1:Math.max(0,index-1);
  setCursor(options[next].id);
  options[next].scrollIntoView({block:'nearest'});
 }
 function remember(id){
  // Keep only chat IDs, and only for the current signed-in session.
  if(desktop&&id)setRecent(ids=>[id,...ids.filter(value=>value!==id)].slice(0,8));
 }
 function chooseChat(id){
  if(searching){remember(id);closeSearch();}
  onSelect(id);
 }
 function chooseFolder(id){
  if(desktop&&searching)closeSearch();
  setFolderId(id);setFilter('all');
 }

 function openSearch(){
  setScreen('search');
  if(searchInput.current?.getClientRects().length)searchInput.current.focus();
 }
 // In single-column mode the chat hides this field until React commits
 // the sidebar transition. A frame callback can run before that commit.
 useLayoutEffect(()=>{if(screen==='search')searchInput.current?.focus();},[screen,active]);
 useEffect(()=>window.volnaDesktop?.onShortcut?.(shortcut=>{if(document.querySelector('[role="dialog"]'))return;if(shortcut==='search'||shortcut==='chat-search'&&!active){setQuery('');openSearch();}if(shortcut==='settings')setScreen('settings');}),[active]);
 const searching=screen==='search'||!!query.trim(),needle=query.trim();
 // The floating pencil appears only in the free space below the last chat.
 useLayoutEffect(()=>{
  if(!desktop||searching||!writeSpace.current)return;
  const observer=new IntersectionObserver(([entry])=>setSpaceForWrite(entry.intersectionRatio>=.96),
   {root:list.current,threshold:[.96]});
  observer.observe(writeSpace.current);
  return()=>observer.disconnect();
 },[desktop,searching]);
 const baseChats=!searching&&!folderId&&folderTabs.length&&filter!=='archived'?defaultChats:chats;
 const match=desktop&&needle.length>1&&needle.startsWith('@')?needle.slice(1):query;
 const shown=chatsInFolder(filterChats(baseChats,searching?'all':filter,match,!!folderId&&!searching),folders,searching?'':folderId);
 const virtual=!searching&&shown.length>80,start=virtual?Math.max(0,Math.floor((scrollTop-58)/rowHeight)-8):0;
 const end=virtual?Math.min(shown.length,start+36):shown.length;
 useLayoutEffect(()=>{
  if(list.current)list.current.scrollTop=0;
  setScrollTop(0);setCursor('');
 },[filter,query,folderId,searchTab,searching,includeFolderChats]);
 function revealChat(index,focus){
  if(!desktop||!shown[index]||!list.current)return;
  const id='dialog-chat-'+shown[index].id,row=document.getElementById(id);
  if(row){
   if(focus)row.focus({preventScroll:true});
   row.scrollIntoView({block:'nearest'});
  }else if(virtual){
   const offset=list.current.querySelector('.archive-entry')?.offsetHeight||0;
   pendingFocus.current=focus?id:null;
   list.current.scrollTop=index*rowHeight+offset;
   setScrollTop(list.current.scrollTop);
  }
 }
 useLayoutEffect(()=>{
  if(pendingFocus.current){
   document.getElementById(pendingFocus.current)?.focus({preventScroll:true});
   pendingFocus.current=null;
  }
 },[scrollTop]);
 function listKeys(e){
  if(!desktop||searching||e.ctrlKey||e.metaKey||e.altKey||!e.target.matches('button.chat-row'))return;
  const index=shown.findIndex(c=>'dialog-chat-'+c.id===e.target.id);
  const next={ArrowDown:index+1,ArrowUp:index-1,Home:0,End:shown.length-1}[e.key];
  if(next===undefined)return;
  e.preventDefault();revealChat(next,true);
 }
 useEffect(()=>{const move=direction=>{if(screen!=='chats'||document.querySelector('[role="dialog"]:not(.info-panel)'))return;const index=shown.findIndex(c=>c.id===active),next=direction==='next-chat'?(index<0?0:index+1):(index<0?shown.length-1:index-1);if(shown[next]){revealChat(next,false);onSelect(shown[next].id);}};const stop=window.volnaDesktop?.onShortcut?.(key=>{if(key==='next-chat'||key==='previous-chat')move(key);});const keys=e=>{if(e.defaultPrevented||document.querySelector('[role="dialog"]:not(.info-panel)'))return;if((e.ctrlKey||e.metaKey)&&e.key===','){e.preventDefault();setScreen('settings');}else if(!desktop&&e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();move(e.key==='ArrowDown'?'next-chat':'previous-chat');}};document.addEventListener('keydown',keys);return()=>{stop?.();document.removeEventListener('keydown',keys);};},[shown,active,screen,desktop,onSelect]);
 const menuAction=fn=>e=>{e.currentTarget.closest('details').open=false;e.currentTarget.closest('.main-menu')?.removeAttribute('open');fn();};
 function row(c){
  return <ChatListItem key={c.id} chat={c} active={active} accountId={me?.id} draft={drafts[c.id]} failed={failedChats?.has(c.id)}
   token={token} timeFormat={appearance?.timeFormat} folders={folders} onFolder={addToFolder} onSelect={chooseChat}
   showTags={!desktop||display.tags} folder={desktop&&!searching?folders.find(f=>f.id===folderId):null}
   onPreference={onPreference} onHistory={onHistory} onOpenWindow={onOpenWindow} needle={desktop&&searching?needle:''} cursor={cursor}/>;
 }
 const rows=shown.slice(start,end).map(row);
 const archived=desktop&&!searching&&!folderId&&filter==='all'?filterChats(chats,'archived'):[];
 const news=desktop&&chats.find(c=>c.official_news&&c.kind==='channel');
 const canSwitch=accounts.length>1||!!onAddAccount;
 const accountButton=<button className="menu-account" onClick={menuAction(()=>onProfile(me?.id))}><Avatar name={me?.name} id={me?.id} src={me?.avatar_url} token={token}/><span><strong>{me?.name}{desktop&&me?.emoji_status?' '+me.emoji_status:''}</strong>{desktop&&!online&&!demo&&<i className="drawer-reconnecting" title="Переподключение…" aria-label="Переподключение…"/>}<small>{demo?'Локальная демонстрация':online?'На связи':'Переподключение…'}</small></span></button>;
 const archiveItem=<button onClick={menuAction(()=>{setQuery('');setFolderId('');setFilter('archived');})}><Icon name="archive"/>Архив</button>;
 const contactsItem=<button onClick={menuAction(()=>{setQuery('');setScreen('contacts');})}>{desktop?<DrawerPerson/>:<Icon name="group"/>}Контакты</button>;
 const callsItem=<button onClick={menuAction(onCalls)}><Icon name="phone"/>Звонки</button>;
 const savedItem=<button onClick={menuAction(onSaved)}><Icon name={desktop?'bookmark':'star'}/>Избранное</button>;
 const createItems=<><button onClick={menuAction(()=>onCreate('group'))}><Icon name="group"/>Создать группу</button>
  <button onClick={menuAction(()=>onCreate('channel'))}><Icon name="channel"/>Создать канал</button></>;
 const showChats=searchTab==='all'||searchTab==='chats',showPeople=searchTab==='all'||searchTab==='people';
 const showMessages=searchTab==='all'||searchTab==='messages';
 const peerMatches=showChats&&searching?new Set(shown.map(c=>c.peer_id).filter(Boolean)):null;
 const users=needle.length>=2&&showPeople&&people!==stalePeople.current?people.filter(person=>!peerMatches?.has(person.id)):[];
 const messages=needle.length>=2&&showMessages?searchMessages:[];
 const recentChats=desktop&&searching&&!needle&&showChats?recent.map(id=>chats.find(c=>c.id===id)).filter(Boolean):[];
 const resultsFound=showChats&&rows.length||users.length||messages.length;
 const waiting=needle.length>=2&&searchBusy&&(showPeople||showMessages);
 const problem=needle.length>=2&&showMessages&&searchError;
 const settingsActions=[['group','Контакты и синхронизация',()=>{setQuery('');setScreen('settings-contacts');}],['edit','Редактировать профиль',()=>setScreen('profile')],['settings','Внешний вид',()=>appearance?setScreen('appearance'):onAppearance()],['chat','Папки чатов',()=>setScreen('folders')],['phone','Звонки',()=>setScreen('calls')],['speaker','Звук и камера',()=>setScreen('sound')],['bell','Уведомления',()=>setScreen('notifications')],['archive','Данные и хранилище',()=>setScreen('data')]];
 const settingsView=['settings','appearance','folders','notifications','sound','data','profile','calls','settings-contacts'].includes(screen)?<aside className="sidebar settings-sidebar" data-screen={screen} onKeyDown={keys}><header className="sidebar-page-head"><button className="icon-button" aria-label={screen==='appearance'&&appearancePage!=='main'?'Назад к '+(appearancePage==='color'?'фонам':'внешнему виду'):screen==='settings'?'Назад к чатам':'Назад к настройкам'} onClick={back}><Icon name={desktop&&screen==='settings'?'close':'back'}/></button><h2>{screen==='settings'?'Настройки':screen==='appearance'?(desktop&&appearancePage==='main'?'Настройки чатов':appearancePages[appearancePage]):({folders:'Папки чатов',notifications:desktop?'Уведомления и звуки':'Уведомления',sound:'Звук и камера',data:'Данные и хранилище',profile:'Мой профиль',calls:'Звонки','settings-contacts':'Контакты и синхронизация'}[screen])}</h2></header><div className="sidebar-page-scroll">{screen==='settings'?<><button className="settings-account" onClick={()=>setScreen('profile')}><Avatar name={me?.name} id={me?.id} src={me?.avatar_url} token={token}/><strong>{me?.name}</strong><small>{me?.username?'@'+me.username:me?.phone}</small></button>{settingsActions.map(([icon,label,fn])=><button key={label} className="settings-row" onClick={fn}><Icon name={icon}/>{label}{desktop&&<Icon className="settings-chevron" name="down"/>}</button>)}<div className="settings-divider"/><button className="settings-row" onClick={onTheme}><Icon name="moon"/>Переключить тему</button>{!desktop&&<InstallApp/>}<DesktopUpdateSettings/><button className="settings-row danger" onClick={onLogout}><Icon name="logout"/>{demo?'Выйти из демо':'Выйти'}</button><p className="settings-version">VLN {version} · {demo?'Демонстрация':online?'На связи':'Переподключение…'}</p></>:screen==='appearance'?<Appearance inline page={appearancePage} onNavigate={setAppearancePage} settings={appearance} onChange={onAppearanceChange} saveError={appearanceSaveError}/>:screen==='notifications'?<Notifications inline token={token} chats={chats} onPreference={onPreference} onClose={back}/>:screen==='sound'?<CallSettings token={token} inline onClose={back}/>:screen==='profile'?<Profile inline id={me.id} me={me} token={token} onClose={back} onSaved={onProfileSaved}/>:screen==='calls'?<CallHistory inline token={token} onClose={back} onSettings={()=>setScreen('sound')} onNewCall={()=>setScreen('settings-contacts')} onCall={record=>{setScreen('chats');onRepeatCall(record);}}/>:screen==='settings-contacts'?<ContactBook settingsInitially token={token} me={me} onClose={back} onStart={person=>{setScreen('chats');onStart(person);}} onProfile={id=>{setScreen('chats');onProfile(id);}} onCall={async(person,video)=>{setScreen('chats');await onContactCall(person,video);}}/>:screen==='data'?<DataSettings inline me={me} demo={demo} onReset={onResetDemo} onClose={back}/>:<><FolderSettings key={me?.id} chats={chats} folders={folders} onChange={changeFolders} busy={folderBusy} onEditing={setFolderEditing} initialFolderId={folderEditId} token={token}/>{folderError&&<p role="alert" className="error">{folderError}</p>}</>}</div></aside>:null;
 const contactView=screen==='contacts'?<ContactBook token={token} me={me} onClose={()=>setScreen('chats')} onStart={person=>{setScreen('chats');onStart(person);}} onProfile={id=>{setScreen('chats');onProfile(id);}} onCall={async(person,video)=>{setScreen('chats');await onContactCall(person,video);}}/>:null;
 if(contactView&&!desktop)return contactView;
 if(settingsView&&!desktop)return settingsView;
 return <><aside className={'sidebar '+(searching?'search-sidebar':'')+(desktop?(verticalRail?' desktop-folder-sidebar':' desktop-no-folders'):'')} onKeyDown={keys}><header className="sidebar-head">{searching?<button className="icon-button sidebar-search-back" aria-label="Закрыть поиск" onClick={closeSearch}><Icon name="back"/></button>:<details className="app-menu main-menu" onKeyDown={desktop?drawerKeys:undefined} onToggle={e=>{if(!desktop||e.target!==e.currentTarget)return;if(e.currentTarget.open)e.currentTarget.querySelector('.app-menu-content').scrollTop=0;else{setAccountsExpanded(false);e.currentTarget.querySelector('.main-menu-more')?.removeAttribute('open');}}}><summary aria-label="Настройки и действия"><Icon name="menu"/></summary>{desktop&&<button type="button" className="desktop-menu-backdrop" aria-label="Закрыть главное меню" onClick={e=>{e.currentTarget.closest('details').open=false;}}/>}<div className="app-menu-content">
  {desktop?<div className="drawer-head">
   {accountButton}
   {!demo&&<button type="button" className="drawer-status" onClick={menuAction(()=>setStatusOwner(me.id))}>
    {me?.emoji_status?'Изменить эмодзи-статус':'Установить эмодзи-статус'}</button>}
   {canSwitch&&<button type="button" className="drawer-switch" aria-label="Аккаунты" aria-expanded={accountsExpanded}
    onClick={()=>setAccountsExpanded(open=>!open)}><Icon name="down"/></button>}
  </div>:accountButton}
  {(!desktop||accountsExpanded)&&<>
   {accounts.length>1&&accounts.map(account=><button className="menu-account-choice" key={account.id} aria-current={account.id===me?.id?'true':undefined} onClick={menuAction(()=>onSelectAccount(account.id))}><Avatar name={account.name} id={account.id} src={account.avatar_url} token={token}/>{account.name}{account.id===me?.id?' ✓':''}{account.unread>0&&<span className="badge">{account.unread}</span>}</button>)}
   {onAddAccount&&<button disabled={accounts.length>=5} onClick={menuAction(onAddAccount)}><Icon name="plus"/>Добавить аккаунт</button>}
   <hr/>
  </>}
  {desktop?<><button onClick={menuAction(()=>setScreen('profile'))}><DrawerPerson profile/>Мой профиль</button><hr/>
   {createItems}{contactsItem}{callsItem}{savedItem}
   {news?<button className="drawer-news" onClick={menuAction(()=>chooseChat(news.id))}>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
     <rect x="2" y="3" width="17" height="18" rx="3"/><path d="M19 8h3v10q0 3-3 3h-5M6 7h9m-9 4h3v5H6zm6 1h3m-3 4h3"/>
    </svg>Новости{news.unread>0&&<small>НОВОЕ</small>}
   </button>:archiveItem}
  </>:<>{savedItem}{archiveItem}{contactsItem}{callsItem}{createItems}<hr/></>}
  <button onClick={menuAction(()=>setScreen('settings'))}><Icon name="settings"/>Настройки</button><button className="menu-theme-toggle" role="switch" aria-checked={(typeof document!=='undefined'?document.documentElement.dataset.theme:appearance?.theme)==='dark'} onClick={menuAction(onTheme)}><Icon name="moon"/>Ночной режим<span className="menu-switch" aria-hidden="true"/></button><details className="main-menu-more"><summary aria-label="Ещё"><Icon name="more"/>Ещё<Icon name="down"/></summary><div>{news&&archiveItem}{appearance&&<button onClick={menuAction(()=>onAppearanceChange({...appearance,animations:!appearance.animations}))}><Icon name="bellOff"/>{appearance.animations?'Без анимации':'Включить анимацию'}</button>}<hr/><button onClick={menuAction(()=>{setQuery('');setFolderId('');setFilter('unread');})}><Icon name="check"/>Непрочитанные</button><button onClick={menuAction(onJoin)}><Icon name="plus"/>Войти по приглашению</button><button onClick={menuAction(()=>appearance?setScreen('appearance'):onAppearance())}><Icon name="settings"/>Внешний вид</button><button onClick={menuAction(onLogout)}><Icon name="logout"/>{demo?'Выйти из демо':'Выйти'}</button></div></details><small className="menu-version">{desktop?<><strong>Волна Desktop</strong><button type="button" onClick={menuAction(()=>setAbout(true))}>Версия {version} · О программе</button></>:'VLN '+version}</small></div></details>}
  <div className="search"><Icon name="search"/>
   <input ref={searchInput} aria-label="Поиск пользователей и чатов" value={query} onFocus={()=>setScreen('search')}
    aria-controls={desktop&&searching?'dialog-results':undefined} aria-activedescendant={cursor||undefined}
    onKeyDown={searchKeys} onChange={e=>changeQuery(e.target.value)} placeholder="Поиск"/>
   {desktop&&!demo&&me?.id?<WindowsStoryStrip key={me.id} me={me} token={token} hidden={searching||filter!=='all'}>
    <UnreadShortcuts chats={shown} onSelect={onSelect} token={token}/>
   </WindowsStoryStrip>:desktop&&!searching&&filter==='all'&&<UnreadShortcuts chats={shown} onSelect={onSelect} token={token}/>}
   {query&&<button type="button" onClick={()=>{changeQuery('');searchInput.current?.focus();}} aria-label="Очистить поиск"><Icon name="close"/></button>}
  </div>
 </header>
 {searching&&<div className="chat-filters search-tabs" role="tablist" aria-label="Результаты поиска" onKeyDown={desktop?navigateTabs:undefined}>
  {searchTabs.map(([key,label])=><button key={key} role="tab" aria-selected={searchTab===key} className={searchTab===key?'selected':''}
   tabIndex={desktop&&searchTab!==key?-1:0} onClick={e=>{setSearchTab(key);if(desktop&&e.detail)searchInput.current?.focus();}}>{label}</button>)}
 </div>}
 {folderTabs.length>0&&(desktop||!searching)&&<div className={desktop?'desktop-folder-rail':'chat-filters'} role="tablist" aria-label="Папки чатов" data-display={desktop?(display.style==='auto'?(horizontal?'labels':'both'):display.style):undefined}
  aria-orientation={desktop&&!horizontal?'vertical':'horizontal'} onKeyDown={desktop?navigateTabs:undefined}>
  {folderTabs.map(f=>{
   const count=desktop?notificationUnreadCount(f.id?chatsInFolder(chats,folders,f.id):defaultChats.filter(c=>!c.archived),notificationSettings,true):0;
   return <button key={f.id} style={!desktop&&f.color?{color:f.color}:undefined} role="tab" aria-label={f.name} aria-selected={folderId===f.id}
    title={desktop?f.name+(count?' · '+count:''):undefined} tabIndex={desktop&&folderId!==f.id?-1:0}
    className={folderId===f.id?'selected':''} onClick={()=>chooseFolder(f.id)}
    draggable={desktop&&!!f.id&&!folderBusy} data-folder-drop={folderDrop===f.id||undefined}
    onDragStart={desktop?e=>folderDrag(e,f.id):undefined} onDragEnd={desktop?endFolderDrag:undefined}
    onDragOver={desktop&&f.id?e=>{if(draggingFolder.current){e.preventDefault();e.stopPropagation();e.dataTransfer.dropEffect='move';setFolderDrop(f.id);}}:undefined}
    onDrop={desktop?e=>dropFolder(e,f.id):undefined}
    aria-haspopup={desktop?'menu':undefined} onContextMenu={e=>folderMenu(e,f)}
    onKeyDown={e=>{if(e.key==='ContextMenu'||e.shiftKey&&e.key==='F10')folderMenu(e,f);}}>
    {desktop?<><span className="folder-rail-icon"><span className="rail-art">{f.icon||<DesktopRailIcon kind={f.rule||(f.types?.length===1?f.types[0]:'folder')}/>}</span>
     <span className="folder-unread">{count>999?'999+':count||''}</span>
    </span><span className="rail-caption">{f.name}</span></>:<>{f.icon}{f.name}</>}
   </button>;
  })}
  {desktop&&<button type="button" className="folder-rail-edit" aria-label="Редактировать папки" title="Редактировать папки"
   onClick={()=>{closeSearch();setFolderEditId('');setScreen('folders');}}><DesktopRailIcon kind="edit"/><span className="rail-caption">{verticalRail?'Ред.':'Изменить'}</span></button>}
 </div>}
 <nav ref={list} className="chat-list" id={desktop?'dialog-results':undefined} onKeyDown={listKeys}
  onPointerMove={cursor?()=>setCursor(''):undefined} aria-label={searching?'Результаты поиска':'Чаты'} onScroll={e=>setScrollTop(e.currentTarget.scrollTop)}>{!searching&&<>{filter==='unread'?<button className="archive-entry filter-return" onClick={()=>setFilter('all')}><Icon name="back"/>Все чаты</button>:filter==='archived'?<button className="archive-entry filter-return" onClick={()=>setFilter('all')}><Icon name="back"/>Архив · Назад</button>:(!folderId||folders.find(f=>f.id===folderId)?.rule==='all')&&(desktop?archived.length>0&&<ArchiveRow chats={archived} settings={notificationSettings} onClick={()=>setFilter('archived')}/>:chats.some(c=>c.archived)&&<button className="archive-entry" onClick={()=>setFilter('archived')}><span className="archive-avatar">{desktop?<DesktopRailIcon kind="archive"/>:<Icon name="archive"/>}</span><span className="archive-copy"><strong>Архив</strong><small>{chatCount(chats.filter(c=>!c.parent_id&&c.archived).length)}</small></span></button>)}{virtual&&start>0&&<div aria-hidden="true" style={{height:start*rowHeight}}/>}{rows}{virtual&&end<shown.length&&<div aria-hidden="true" style={{height:(shown.length-end)*rowHeight}}/>}{!shown.length&&<div className="filter-empty"><Icon name={filter==='archived'?'archive':'chat'}/><strong>{folderId?'В этой папке пока нет чатов':filter==='archived'?'Архив пуст':filter==='unread'?'Всё прочитано':'Здесь пока нет чатов'}</strong><small>Найдите человека по имени, телефону или @username</small></div>}</>}
 {desktop&&searching&&(!needle?
  recentChats.length?<><div className="dialog-section">Недавние<button type="button" onClick={()=>{setRecent([]);setCursor('');searchInput.current?.focus();}} aria-label="Очистить недавние чаты">Очистить</button></div>{recentChats.map(row)}</>:
   <div className="dialog-search-empty"><Icon name="search"/><span>{({all:'Поиск по чатам, людям и сообщениям',chats:'Введите название чата',people:'Введите имя, телефон или @username',messages:'Введите текст сообщения'})[searchTab]}</span></div>:
  <>
   {showChats&&rows.length>0&&<><div className="dialog-section">Чаты</div>{rows}</>}
   {users.length>0&&<><div className="dialog-section">Люди</div>
    {users.map(person=><button key={person.id} id={'dialog-person-'+person.id} className="chat-row" data-cursor={cursor==='dialog-person-'+person.id||undefined}
     onClick={()=>{remember(chats.find(c=>c.peer_id===person.id)?.id);closeSearch();onStart(person);}}>
     <Avatar name={person.name} id={person.id} src={person.avatar_url} token={token}/>
     <div className="chat-copy"><strong><Match text={person.name} query={needle}/></strong><p><Match text={person.username?'@'+person.username:''} query={needle}/></p></div>
    </button>)}
   </>}
   {messages.length>0&&<><div className="dialog-section">Сообщения</div>
    {messages.map(m=>{
     const chat=chats.find(c=>c.id===m.chat_id);
     const name=chat?.name||m.sender_name;
     return <button key={m.id} id={'dialog-message-'+m.id} data-cursor={cursor==='dialog-message-'+m.id||undefined} className="global-search-result chat-row"
      onClick={()=>{remember(chat?.parent_id||m.chat_id);closeSearch();onSearchResult(m);}}>
      <Avatar name={chat?.saved?'☆':name} id={chat?.peer_id||m.chat_id} src={chat?.avatar_url} token={token}/>
      <div className="chat-copy"><div><strong>{name}</strong><time title={dateLabel(m.created_at)}>{dialogTime(m.created_at,appearance?.timeFormat)}</time></div>
       <p><Match text={m.text||m.attachment?.name||'Вложение'} query={needle} excerpt/></p>
      </div>
     </button>;
    })}
    {searchMore&&<button id="dialog-more" className="load-more" data-cursor={cursor==='dialog-more'||undefined} disabled={searchBusy} onClick={onSearchMore}>Ещё результаты</button>}
   </>}
   {problem&&<p className="error" role="alert">{problem}</p>}
   {waiting&&<p className="history-note" role="status">Поиск…</p>}
   {!resultsFound&&!waiting&&!problem&&<div role="status" className="dialog-search-empty"><Icon name="search"/><span>{needle.length<2&&searchTab!=='chats'?'Введите минимум два символа':'Ничего не найдено'}</span></div>}
  </>)}
 {!desktop&&searching&&(query.trim()?<>{['all','chats'].includes(searchTab)&&<><div className="section-label">ЧАТЫ</div>{rows}</>}{query.trim().length>=2&&<>{['all','people'].includes(searchTab)&&<><div className="section-label">ПОЛЬЗОВАТЕЛИ</div>{people.map(p=><button key={p.id} className="chat-row" onClick={()=>{onStart(p);setQuery('');setScreen('chats');}}><Avatar name={p.name} id={p.id} src={p.avatar_url} token={token}/><div className="chat-copy"><strong>{p.name}</strong><p>@{p.username}</p></div></button>)}</>}{['all','messages'].includes(searchTab)&&<><div className="section-label">СООБЩЕНИЯ</div>{searchMessages.map(m=><button key={m.id} className="global-search-result" onClick={()=>{setScreen('chats');setQuery('');onSearchResult(m);}}><strong>{chats.find(c=>c.id===m.chat_id)?.name||m.sender_name}</strong><p>{m.text||m.attachment?.name}</p><small>{dateLabel(m.created_at)} · {time(m.created_at,appearance?.timeFormat)}</small></button>)}{searchMore&&<button className="load-more" disabled={searchBusy} onClick={onSearchMore}>Ещё результаты</button>}</>}{searchError&&<p className="error" role="alert">{searchError}</p>}{searchBusy&&<p className="history-note" role="status">Поиск…</p>}{!searchBusy&&!searchError&&!shown.length&&!people.length&&!searchMessages.length&&<p className="empty-small">Ничего не найдено</p>}</>}</>:<p className="search-instructions">Поиск по чатам, людям и сообщениям</p>)}
 {desktop&&!searching&&<div aria-hidden="true" ref={writeSpace} className="dialog-write-space"/>}
 </nav>
 {desktop&&!searching&&<div className="dialog-write-anchor" data-space={spaceForWrite}>
  <button type="button" className="desktop-write" title="Новое сообщение" aria-label="Новое сообщение" onClick={()=>setScreen('contacts')}>
   <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M3.3 16.3 15 4.6l4.4 4.4L7.7 20.7 3 21l.3-4.7Zm13-13 1.5-1.5a1.7 1.7 0 0 1 2.4 0l2 2a1.7 1.7 0 0 1 0 2.4l-1.5 1.5-4.4-4.4Z"/>
   </svg>
  </button>
 </div>}
 {desktop&&<DesktopUpdate/>}
 {desktop&&folderContext&&<div role="menu" className="folder-context-menu" style={{left:Math.max(8,folderContext.x),top:Math.max(30,folderContext.y)}}>
   {folderContext.folder.id?<><button autoFocus role="menuitem" onClick={()=>{setFolderEditId(folderContext.folder.id);setScreen('folders');setFolderContext(null);}}>
    <Icon name="edit"/>Настроить папку</button>
    <button role="menuitem" className="danger" disabled={folderBusy} onClick={async()=>{if(await changeFolders(folders.filter(f=>f.id!==folderContext.folder.id)))setFolderContext(null);}}>
     <Icon name="trash"/>Удалить папку</button></>:
    <button autoFocus role="menuitem" onClick={toggleFolderChats}><Icon name="folder"/>{includeFolderChats?'Скрывать чаты из папок':'Показывать чаты из папок'}</button>}
 </div>}
 {folderError&&screen==='chats'&&<p role="alert" className="error">{folderError}</p>}</aside>
 {desktop&&about&&<Dialog title="О программе" className="windows-about" onClose={()=>setAbout(false)}>
  <strong>Волна Desktop</strong>
  <p>Версия {version} для Windows</p>
  <DesktopUpdateSettings/>
 </Dialog>}
 {desktop&&statusOwner!=null&&statusOwner===me?.id&&<EmojiStatusDialog key={me.id} me={me} token={token} onSaved={onProfileSaved} onClose={()=>setStatusOwner(null)}/>}
 {desktop&&contactView&&createPortal(<Dialog title="Контакты" className="desktop-contacts-dialog" onClose={()=>setScreen('chats')}>{contactView}</Dialog>,document.body)}{desktop&&settingsView&&createPortal(<WindowsPreferences screen={screen} onClose={()=>setScreen('chats')} onBack={back} onPage={setScreen}
  actions={settingsActions} me={me} token={token} onTheme={onTheme} onLogout={onLogout} demo={demo} online={online}
  folderTags={display.tags} onFolderTagsChange={tags=>saveDisplay({tags})}
  folderStyle={display.style} onFolderStyleChange={style=>saveDisplay({style})}
  version={version} folderBar={folderBar} onFolderBarChange={saveFolderBar} onAppearancePage={setAppearancePage}>
  {settingsView}
 </WindowsPreferences>,document.body)}</>;
}
