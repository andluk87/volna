import {maxFileBytes,maxFileMiB} from './file-limits.mjs';
import {retryAfterMs} from '../../shared/retry-after.mjs';
import {DEMO_TOKEN,demoRequest,demoEvents,demoBlob,demoUpload} from './demo-api.mjs';
import {uploadTransport} from './upload-transport.mjs';
import {sessionFetch} from './session.mjs';
export const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/,'');
export async function request(path, token, data, signal, method, extraHeaders) {
  if(token===DEMO_TOKEN)return demoRequest(path,data,method||(data===undefined?'GET':'POST'),signal);
  const res = await sessionFetch(API + '/api' + path, { method: method || (data === undefined ? 'GET' : 'POST'), headers: { ...extraHeaders, ...(token ? {Authorization:'Bearer '+token}:{}), ...(data === undefined ? {} : {'Content-Type':'application/json'}) }, ...(data === undefined ? {} : {body:JSON.stringify(data)}), signal });
  const value = await res.json(); if (!res.ok) throw Object.assign(new Error(value.error || 'Ошибка запроса'), {status:res.status,code:value.code,suggestions:value.suggestions,...(res.status===429?{retryAfterMs:retryAfterMs({...value,header:res.headers.get("Retry-After")})}:{})}); return value;
}
export async function events(token, signal, onEvent, onStatus, onUnauthorized) {
  if(token===DEMO_TOKEN)return demoEvents(signal,onEvent,onStatus);
  while (!signal.aborted) {
    try {
      const res = await sessionFetch(API+'/api/events',{headers:{Authorization:'Bearer '+token},signal});
      if (res.status === 401) { onUnauthorized(); return; }
      if (!res.ok) throw Error('Соединение недоступно');
      onStatus(true); const reader = res.body.getReader(); const decoder = new TextDecoder(); let buffer = '';
      if(token===DEMO_TOKEN)return demoEvents(signal,onEvent,onStatus);
  while (!signal.aborted) {
        const {done,value} = await reader.read(); if (done) break; buffer += decoder.decode(value,{stream:true});
        let end; while ((end=buffer.indexOf('\n\n')) !== -1) { const frame=buffer.slice(0,end); buffer=buffer.slice(end+2); if(frame.startsWith('data: ')) onEvent(JSON.parse(frame.slice(6))); }
      }
    } catch(e) { if (signal.aborted) return; }
    onStatus(false);
    await new Promise(resolve => { const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};const timer=setTimeout(done,2000);signal.addEventListener('abort',done,{once:true}); });
  }
}
export function messageId(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
}
export async function uploadFile(file,token,signal,onProgress){
  if(token===DEMO_TOKEN)return demoUpload(file);
  if(file.size>maxFileBytes)throw Error('Максимальный размер файла — '+maxFileMiB+' МБ');
  const res=await sessionFetch(API+'/api/uploads',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':file.type||'application/octet-stream','X-File-Name':encodeURIComponent(file.name)},body:file,signal},onProgress?uploadTransport(onProgress):undefined);
  const value=await res.json();if(!res.ok)throw Object.assign(new Error(value.error||'Ошибка загрузки'),{status:res.status});return value;
}
const localVoiceBlobs=new Map();
export function seedVoiceBlob(id,token,blob){const key=token+'/'+id;localVoiceBlobs.set(key,blob);while(localVoiceBlobs.size>8)localVoiceBlobs.delete(localVoiceBlobs.keys().next().value);}
export async function fileBlob(id,token,signal,messageId=null){
 return (await fileTransfer(id,token,signal,messageId)).blob;
}
// A legacy server may ignore preview=1 and return the original. Never put
// a thumbnail in the save/share path, nor request an old server's file twice.
export async function fileTransfer(id,token,signal,messageId=null,preview=false,onProgress){
 const local=localVoiceBlobs.get(token+'/'+id);
 if(local)return {blob:local,preview:false};
 if(token===DEMO_TOKEN)return {blob:await demoBlob(id,signal),preview:false};
 const query=messageId?'?message_id='+messageId+(preview?'&preview=1':''):'';
 const res=await sessionFetch(API+'/api/files/'+id+query,{headers:{Authorization:'Bearer '+token},signal});
 if(!res.ok){
  const value=await res.json().catch(()=>({}));
  throw Object.assign(new Error(value.error||'Файл недоступен'),{status:res.status});
 }
 // Keep streaming to Chromium's blob store. Progress must not require holding
 // a second copy of every chunk in the renderer for large downloads.
 if(onProgress&&res.body&&typeof TransformStream==='function'){
  let bytes=0,last=-Infinity;
  const stream=res.body.pipeThrough(new TransformStream({
   transform(chunk,controller){
    bytes+=chunk.byteLength;
    const now=performance.now();
    if(now-last>=60){last=now;onProgress(bytes);}
    controller.enqueue(chunk);
   },
   flush(){onProgress(bytes);}
  }));
  const blob=await new Response(stream,{headers:{'Content-Type':res.headers.get('Content-Type')||'application/octet-stream'}}).blob();
  return {blob,preview:res.headers.get('X-Volna-Preview')==='1'};
 }
 return {blob:await res.blob(),preview:res.headers.get('X-Volna-Preview')==='1'};
}
