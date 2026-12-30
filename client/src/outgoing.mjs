// IndexedDB stores binary attachments as blobs, without base64 or session tokens.
// The Electron origin is shared across installations that use different API hosts.
const server=(import.meta.env?.VITE_API_URL||'local').replace(/\/$/,'');
const stores=['outbox','drafts'];
let opening;

function open(){
 if(!opening){
  opening=new Promise((resolve,reject)=>{
   const request=indexedDB.open('volna.outgoing',1);
   request.onupgradeneeded=()=>{
    for(const name of stores){
     const store=request.result.createObjectStore(name,{keyPath:['server','owner','key']});
     store.createIndex('byOwner',['server','owner']);
    }
   };
   request.onsuccess=()=>{
    const db=request.result;
    db.onversionchange=()=>{db.close();opening=null;};
    db.onclose=()=>{opening=null;};
    resolve(db);
   };
   request.onerror=()=>reject(request.error);
  }).catch(error=>{opening=null;throw error;});
 }
 return opening;
}

// A successful request can still be rolled back, for example on quota exhaustion.
async function transaction(names,mode,run){
 const db=await open();
 return new Promise((resolve,reject)=>{
  const tx=db.transaction(names,mode);
  let result;
  tx.oncomplete=()=>resolve(result?.result);
  tx.onabort=()=>reject(tx.error||Error('Не удалось сохранить сообщение'));
  try{result=run(tx);}catch(e){tx.abort();reject(e);}
 });
}

const validOwner=id=>Number.isSafeInteger(id)&&id>0;
// Revisions stay local to the editor and never enter a message payload.
const revisions=new WeakMap();
export function revision(draft){
 if(!draft)return null;
 if(!revisions.has(draft))revisions.set(draft,crypto.randomUUID());
 return revisions.get(draft);
}
function removeMatchingDraft(store,owner,chat,draft){
 const key=[server,owner,chat];
 const request=store.get(key),expected=revision(draft);
 request.onsuccess=()=>{
  if(request.result&&request.result.revision===expected)store.delete(key);
 };
}
const outboxChannel=typeof window!=='undefined'&&typeof window.BroadcastChannel==='function'
 ?new window.BroadcastChannel('volna.outgoing.removed'):null;

export function onPendingRemoved(listener){
 const receive=e=>{if(e.data?.server===server)listener(e.data);};
 outboxChannel?.addEventListener('message',receive);
 return ()=>outboxChannel?.removeEventListener('message',receive);
}

export async function clearOutgoing(owner){
 if(!validOwner(owner))return;
 await transaction(stores,'readwrite',tx=>{
  for(const name of stores){
   const store=tx.objectStore(name);
   const request=store.index('byOwner').openKeyCursor([server,owner]);
   request.onsuccess=()=>{
    const cursor=request.result;
    if(cursor){store.delete(cursor.primaryKey);cursor.continue();}
   };
  }
 });
 outboxChannel?.postMessage({server,owner});
}

function snapshotOf(draft){
 const {text,entities=[],file=null,files=[],reply,voice=false}=draft;
 // Replies only need the original id and any excerpt explicitly selected by the sender.
 return {text,entities,file,files,voice,edit:null,reply:reply?{id:reply.id,quote:reply.quote||null}:null};
}

export async function savePending(item,clearDraft=false,sourceDraft=item.snapshot){
 const {clientId:key,chat_id:chat,owner,options,snapshot,created}=item;
 if(!validOwner(owner))return;
 const row={server,owner,key,chat,created,snapshot:snapshotOf(snapshot),options};
 await transaction(clearDraft?stores:['outbox'],'readwrite',tx=>{
  tx.objectStore('outbox').put(row);
  if(clearDraft)removeMatchingDraft(tx.objectStore('drafts'),owner,chat,sourceDraft);
 });
}

export async function removeStoredPending(owner,key){
 if(!validOwner(owner))return;
 await transaction(['outbox'],'readwrite',tx=>tx.objectStore('outbox').delete([server,owner,key]));
 outboxChannel?.postMessage({server,owner,key});
}

async function records(name,owner){
 if(!validOwner(owner))return [];
 const rows=await transaction([name],'readonly',tx=>tx.objectStore(name).index('byOwner').getAll([server,owner]));
 return rows.filter(row=>row.server===server&&row.owner===owner&&typeof row.snapshot?.text==='string');
}

export async function restorePending(owner){
 const rows=await records('outbox',owner);
 return rows.filter(row=>validOwner(row.chat)&&/^[\w-]{16,48}$/.test(row.key))
  .sort((a,b)=>a.created-b.created)
  .map(({key,chat,created,snapshot,options})=>({
   clientId:key,owner,chat_id:chat,created,snapshot,options:options||{},state:'error',
   error:'Отправка не подтверждена. Повторите отправку или уберите сообщение.'
  }));
}

export async function storeDraftChanges(owner,changes){
 if(!validOwner(owner)||!changes.length)return;
 await transaction(['drafts'],'readwrite',tx=>{
  const drafts=tx.objectStore('drafts');
  for(const [key,draft,old] of changes){
   if(!validOwner(key))continue;
   if(draft?.text?.trim()||draft?.file)drafts.put({server,owner,key,revision:revision(draft),snapshot:snapshotOf(draft)});
   else removeMatchingDraft(drafts,owner,key,old);
  }
 });
}

export async function restoreComposers(owner,legacy={}){
 if(!validOwner(owner))return {};
 const saved={};
 await transaction(['drafts'],'readwrite',tx=>{
  const drafts=tx.objectStore('drafts');
  const request=drafts.index('byOwner').getAll([server,owner]);
  request.onsuccess=()=>{
   for(const {key,snapshot,revision:id} of request.result){
    if(!validOwner(key)||typeof snapshot?.text!=='string')continue;
    revisions.set(snapshot,id);
    saved[key]=snapshot;
   }
   for(const [id,draft] of Object.entries(legacy)){
    const key=Number(id);
    if(!validOwner(key)||saved[key])continue;
    drafts.put({server,owner,key,revision:revision(draft),snapshot:snapshotOf(draft)});
    saved[key]=draft;
   }
  };
 });
 return saved;
}
