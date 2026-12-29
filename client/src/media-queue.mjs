import {mediaKey} from './media-repository.mjs';

const aborted=()=>new DOMException('Загрузка отменена','AbortError');

// 0: explicit action, 1: visible, 2: near the viewport, 3: speculative.
export function mediaQueue(read,cache){
 const jobs=new Map(),waiting=new Set();
 let running=0,background=0,scheduled=false;
 function schedule(){
  if(scheduled)return;
  scheduled=true;
  queueMicrotask(()=>{scheduled=false;pump();});
 }
 function dispose(job){
  waiting.delete(job);
  if(jobs.get(job.key)===job)jobs.delete(job.key);
 }
 function finish(job,error,blob){
  dispose(job);
  if(!job.controller.signal.aborted&&!error)cache.put(job.file,job.token,blob);
  for(const client of job.clients){
   client.detach();
   if(error)client.reject(error);else client.resolve(blob);
  }
  job.clients.clear();
 }
 function cancel(job){
  job.controller.abort();
  finish(job,aborted());
 }
 async function start(job){
  waiting.delete(job);running++;
  const speculative=job.priority>=2;
  if(speculative)background++;
  try{
   const blob=await read(job.file,job.token,job.controller.signal);
   if(!job.controller.signal.aborted)finish(job,null,blob);
  }catch(error){finish(job,error);}
  finally{running--;if(speculative)background--;schedule();}
 }
 function pump(){
  while(running<4){
   let best;
   for(const job of waiting){
    if(!job.clients.size||job.priority>=2&&background>=2)continue;
    if(!best||job.priority<best.priority)best=job;
   }
   if(!best)break;
   start(best);
  }
 }
 function load(file,token,signal,priority=1){
  if(signal?.aborted)return Promise.reject(aborted());
  const cached=cache.get(file,token);
  if(cached)return Promise.resolve(cached);
  const key=cache.key(file,token);
  let job=jobs.get(key);
  if(!job){
   job={key,file,token,clients:new Set(),controller:new AbortController(),priority};
   jobs.set(key,job);waiting.add(job);
  }
  job.priority=Math.min(priority,job.priority);
  return new Promise((resolve,reject)=>{
   const detach=()=>signal?.removeEventListener('abort',abort);
   const client={resolve,reject,detach,priority};
   const abort=()=>{
    detach();job.clients.delete(client);reject(aborted());
    if(job.clients.size)job.priority=Math.min(...Array.from(job.clients,c=>c.priority));
    else queueMicrotask(()=>{
     // React can transfer a request from a prefetch effect to the viewer in one commit.
     if(!job.clients.size&&jobs.get(key)===job)cancel(job);
    });
   };
   job.clients.add(client);
   signal?.addEventListener('abort',abort,{once:true});
   schedule();
  });
 }
 function clear(token,messageId){
  for(const job of jobs.values()){
   if(job.token===token&&(!messageId||mediaKey(job.file)==='m'+messageId))cancel(job);
  }
  if(messageId)cache.removeMessage(token,messageId);else cache.clear(token);
 }
 return {load,clear};
}
