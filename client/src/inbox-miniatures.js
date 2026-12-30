// Tiny canvases live only in visible list rows. The history supplies decoded
// pixels, never a URL, blob or request, and the last subscriber drops its key.
const views=new Map();
const mountedPhotos=new Map();
function clear(canvas){
 delete canvas.dataset.ready;
 canvas.width=32;
}
function invalidate({detail:event}){
 if(!event)return;
 const all=['history-cleared','removed','emoji_asset.unavailable'].includes(event.type);
 const id=event.message?.id;
 if(!all&&!(id&&(event.message.deleted_at||event.message.media_spoiler)))return;
 for(const [key,targets] of views){
  if(all||key.endsWith('|'+id))for(const canvas of targets)clear(canvas);
 }
}

export function observeMiniature(token,id,canvas){
 const key=token+'|'+id;
 if(!views.size)window.addEventListener('volna-media-event',invalidate);
 let targets=views.get(key);
 if(!targets){targets=new Set();views.set(key,targets);}
 targets.add(canvas);
 const current=mountedPhotos.get(key);
 if(current?.isConnected)paint(canvas,current);
 return ()=>{
  clear(canvas);
  targets.delete(canvas);
  if(!targets.size)views.delete(key);
  if(!views.size)window.removeEventListener('volna-media-event',invalidate);
 };
}

function paint(canvas,img){
 const w=img.naturalWidth,h=img.naturalHeight,edge=Math.min(w,h);
 if(!edge)return;
 const ctx=canvas.getContext('2d');
 if(!ctx)return;
 ctx.clearRect(0,0,32,32);
 ctx.drawImage(img,(w-edge)/2,(h-edge)/2,edge,edge,0,0,32,32);
 canvas.dataset.ready='true';
}

export function paintMiniature(token,id,img,signal){
 if(!id||signal.aborted)return;
 const key=token+'|'+id;
 // A local upload can appear in history before /chats refreshes. Allow
 // late subscribers to read that mounted tile until it leaves the viewport.
 mountedPhotos.set(key,img);
 signal.addEventListener('abort',()=>{
  if(mountedPhotos.get(key)===img)mountedPhotos.delete(key);
 },{once:true});
 const targets=views.get(key);
 if(targets)for(const canvas of targets)paint(canvas,img);
}
