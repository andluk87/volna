import {createElement as h,useLayoutEffect,useRef,useState} from 'react';
import {API,request} from './api';
import {revision} from './outgoing.mjs';
import {emptyDraft} from './drafts.mjs';
import {checkedRemote,draftDecision,draftKey,hasOverlay} from './cloud-draft.mjs';

const markerKey=(owner,chat)=>JSON.stringify(['volna.draft.sync.v1',API,owner,chat]);
function markerFor(key){
 try {
  const marker=JSON.parse(localStorage.getItem(key));
  if(Number.isSafeInteger(marker?.version)&&marker.version>=0)return marker;
 } catch {}
 return null;
}
function saveMarker(key,value){
 try {localStorage.setItem(key,JSON.stringify(value));}catch{}
}

function session({owner,token,chat,setDrafts,notify}) {
 const path='/chats/'+chat+'/draft', markerId=markerKey(owner,chat);
 let state=null, applying=null, paused=false, closed=false, running=false;
 let refresh=true, due=0, timer, error=false, retry=0, incoming=null, lastMarker, posting=false;
 const controller=new AbortController();
 function show(){
  if(!closed)notify(paused?null:incoming?{remote:incoming}:error && state?.dirty?{offline:true}:null);
 }
 function remember(){
  if(!state || !state.base || state.dirty || state.local!==draftKey(state.base))return;
  if(lastMarker && lastMarker.version===state.base.version && lastMarker.revision===state.revision)return;
  lastMarker={version:state.base.version,revision:state.revision};
  saveMarker(markerId,lastMarker);
 }
 function adopt(remote){
  const before=state.local, next=draftKey(remote);
  incoming=null;
  applying={remote,before,next};
  // The functional guard also sees keystrokes queued by React but not yet
  // committed when a GET finishes. Never replace an active reply or file.
  setDrafts(all=>{
   const live=all[chat];
   if(closed || hasOverlay(live) || draftKey(live)!==before)return all;
   return {...all,[chat]:{...(live||emptyDraft()),text:remote.text,entities:remote.emoji_entities}};
  });
 }
 function merge(remote) {
  switch(draftDecision(state,remote)){
   case 'matched':
    state.dirty=false;state.base=remote;state.marker=null;incoming=null;remember();break;
   case 'adopt':adopt(remote);break;
   case 'conflict':incoming=remote;break;
   case 'write':
   case 'held':state.base=remote;incoming=null;break;
  }
 }
 function wake(delay=0){
  clearTimeout(timer);
  if(!closed && !paused && !running && !applying && state)timer=setTimeout(sync,delay);
 }
 async function sync(){
  if(closed || paused || running || !state || applying)return;
  running=true;
  let delay=0;
  try {
   if(refresh || !state.base){
    refresh=false;
    const remote=checkedRemote(await request(path,token,undefined,controller.signal));
    if(closed)return;
    if(paused){refresh=true;return;}
    merge(remote);
   }
   if(!applying && !incoming && !refresh && state.dirty && state.base){
    delay=Math.max(0,due-Date.now());
    if(!delay){
     const key=state.local;
     const data={...JSON.parse(key),version:state.base.version};
     // A POST can be accepted before a chat change. Let it finish even
     // after unmount, but never update another session's composer.
     posting=true;
     const remote=checkedRemote(await request(path,token,data));
     posting=false;
     if(closed){
      if(state.local!==key && draftKey(remote)===key && !paused && !incoming)finish(remote.version);
      return;
     }
     if(draftKey(remote)===key){
      state.base=remote;
      state.dirty=state.local!==key;
      incoming=null;
      remember();
     }else refresh=true;
    }
   }
   retry=0;error=false;
  }catch(e){
   if(closed)return;
   refresh=true;
   if(e.status!==409 || retry>0){
    error=true;
    delay=Math.max(e.retryAfterMs||0,Math.min(60000,2000*2**Math.min(5,retry)));
   }
   retry++;
  }finally{
   running=false;posting=false;
   show();
   if(refresh || (state?.dirty && !incoming))wake(delay);
  }
 }
 function observe(draft){
  if(closed)return;
  if(hasOverlay(draft)){
   if(!paused){paused=true;applying=null;refresh=true;clearTimeout(timer);show();}
   return;
  }
  const returning=paused;
  paused=false;
  const local=draftKey(draft), id=draft?.text?revision(draft):null;
  if(!state){
   const marker=markerFor(markerId);
   state={initial:local,local,revision:id,base:null,marker,dirty:false};
   // A previous send cleared IndexedDB before its network acknowledgement.
   if(!draft?.text && marker?.clearing){
    state.base={version:marker.version,text:'',emoji_entities:[]};
    state.dirty=true;
   }
   wake();
   return;
  }
  if(applying && local!==applying.before){
   const {remote,next}=applying;
   applying=null;
   if(local===next){
    state.base=remote;
    state.local=local;
    state.dirty=false;
    incoming=null;
    if(refresh)wake();
   }else incoming=remote;
  }
  const changed=local!==state.local;
  state.revision=id;
  if(changed){
   state.local=local;
   state.dirty=true;
   due=draft.text?Date.now()+650:0;
   lastMarker=null;
   if(!draft.text && state.base && !incoming)saveMarker(markerId,{version:state.base.version,clearing:true});
   if(incoming && draftKey(incoming)===local)merge(incoming);
  }else if(!state.dirty)remember();
  if(returning){refresh=true;show();}
  if(returning || changed){
   show();
   wake(refresh || !state.base ? 0 : Math.max(0,due-Date.now()));
  }
 }
 function reload(){
  refresh=true;
  wake();
 }
 function resolve(remote,choice){
  if(closed || paused || incoming!==remote)return;
  if(choice==='cloud')adopt(remote);
  else {
   state.base=remote;
   state.dirty=true;
   incoming=null;
   due=0;
   wake();
  }
  show();
 }
 function event({detail}){
  if(detail?.type==='ready' || ((detail?.type==='draft'||detail?.type==='history-cleared') && detail.chat_id===chat))reload();
 }
 function flush(){
  if(closed || paused || !state?.dirty || incoming)return;
  due=0;
  clearTimeout(timer);
  sync();
 }
 function visibility(){if(document.hidden)flush();else reload();}
 window.addEventListener('volna-media-event',event);
 window.addEventListener('online',reload);
 window.addEventListener('pagehide',flush);
 document.addEventListener('visibilitychange',visibility);
 // Navigation can precede both the debounce and a pending POST response.
 // Finish through a version-checked write without touching a new editor.
 function finish(version){
  const key=state.local, id=state.revision;
  if(!JSON.parse(key).text)saveMarker(markerId,{version,clearing:true});
  request(path,token,{version,...JSON.parse(key)}).then(checkedRemote).then(row=>{
   if(draftKey(row)===key && !(markerFor(markerId)?.version>row.version))
    saveMarker(markerId,{version:row.version,revision:id});
  }).catch(()=>{});
 }
 return {observe,resolve,reload,close(){
  if(!posting && !paused && !applying && !incoming && state?.dirty && state.base)
   finish(state.base.version);
  closed=true;
  clearTimeout(timer);
  controller.abort();
  window.removeEventListener('volna-media-event',event);
  window.removeEventListener('online',reload);
  window.removeEventListener('pagehide',flush);
  document.removeEventListener('visibilitychange',visibility);
 }};
}

export default function useCloudDraft({owner,token,chat,ready,draft,setDrafts}){
 const ref=useRef(null);
 const [notice,setNotice]=useState(null);
 useLayoutEffect(()=>{
  setNotice(null);
  if(!ready || !token || !(owner>0 && chat>0))return;
  const next=session({owner,token,chat,setDrafts,notify:value=>{
   if(ref.current===next)setNotice(value && {...value,session:next,owner,chat});
  }});
  ref.current=next;
  return ()=>{ref.current=null;next.close();};
 },[owner,token,chat,ready,setDrafts]);
 useLayoutEffect(()=>{ref.current?.observe(draft);});
 if(!ready || !notice || notice.owner!==owner || notice.chat!==chat || notice.session!==ref.current || hasOverlay(draft))return null;
 const {session:source,remote}=notice;
 const action=(label,fn)=>h('button',{type:'button',onClick:fn,style:{padding:'5px 8px',color:'var(--accent, #239bd8)',fontWeight:600}},label);
 const preview=remote?.text?('«'+remote.text.slice(0,100).replace(/\s+/g,' ')+(remote.text.length>100?'…':'')+'»'):'Черновик удалён на другом устройстве';
 return h('div',{role:'status',className:'cloud-draft-notice',style:{display:'flex',flexWrap:'wrap',alignItems:'center',gap:4,padding:'6px 12px',fontSize:13,overflowWrap:'anywhere'}},
  h('span',{style:{flex:'1 1 190px',whiteSpace:'pre-wrap'}},remote?'Другая версия черновика · '+preview:'Черновик остался на устройстве. Синхронизация не завершена.'),
  remote?action('Оставить мой',()=>source.resolve(remote,'local')):action('Повторить',source.reload),
  remote?action(remote.text?'Взять с сервера':'Очистить здесь',()=>source.resolve(remote,'cloud')):null);
}
