// Keep only opaque handles, never filenames or paths. Mounted rows subscribe
// independently so scrolling a document out of view doesn't lose its state.
export function documentDownloads(bridge,limit=256){
 const entries=new Map(),listeners=new Set();
 const supported=!!(bridge?.watchDownload&&bridge?.onDownloadFinished&&bridge?.revealDownload);
 const emit=()=>{for(const listener of listeners)listener();};
 function update(id,next){
  entries.delete(id);
  if(next)entries.set(id,next);
  if(entries.size>limit)entries.delete(entries.keys().next().value);
  emit();
 }
 const unsubscribe=supported&&bridge.onDownloadFinished(({handle,state})=>{
  for(const [id,current] of entries){
   if(current.handle!==handle||current.state!=='saving')continue;
   update(id,state==='completed'?{handle,state}:state==='interrupted'?{state}:null);
   break;
  }
 });
 async function watch(id,url,signal){
  if(!supported||signal.aborted)return;
  // Failure here should not prevent a standard browser download.
  try{
   const handle=await bridge.watchDownload(url);
   if(handle&&!signal.aborted)update(id,{handle,state:'saving'});
  }catch{}
 }
 const status=id=>entries.get(id)?.state||'';
 const has=id=>status(id)==='completed';
 async function reveal(id){
  const current=entries.get(id);
  if(current?.state!=='completed')return false;
  try{if(await bridge.revealDownload(current.handle))return true;}catch{}
  if(entries.get(id)===current)update(id,null);
  return false;
 }
 function subscribe(listener){listeners.add(listener);return()=>listeners.delete(listener);}
 function clear(){entries.clear();emit();}
 function dispose(){if(unsubscribe)unsubscribe();entries.clear();listeners.clear();}
 return {status,watch,has,reveal,subscribe,clear,dispose};
}
