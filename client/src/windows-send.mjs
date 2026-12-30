import {maxFileBytes,maxFileMiB} from './file-limits.mjs';
import {asChatFile} from './chat-attachment-mode.mjs';

export const windowsMediaFile=file=>/^(image\/(png|jpeg|webp)|video\/(mp4|webm))$/.test(file.type);

// Keep the actual source File in the draft. Changing the delivery mode or
// rotating a preview must never destroy the original, including after reload.
export function windowsSelection(incoming,previous=[],media=true){
 const files=Array.from(incoming);
 if(previous.length+files.length>10)throw Error('Можно отправить до 10 вложений');
 for(const file of files){
  if(!file.size)throw Error('Файл «'+file.name+'» пуст');
  if(file.size>maxFileBytes)throw Error('Слишком большой файл «'+file.name+'». Максимум '+maxFileMiB+' МБ');
 }
 const mode=media&&files.every(windowsMediaFile)?'media':'file';
 const next=files.map(raw=>({id:'local-'+crypto.randomUUID(),raw,name:raw.name,
  mime:raw.type||'application/octet-stream',size:raw.size,rotation:0,windowsMode:mode}));
 return [...previous.map(item=>({...item,windowsMode:mode})),...next];
}

export function zipSelection(items,onProgress,signal){
 signal.throwIfAborted();
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./windows-zip-worker.mjs',import.meta.url),{type:'module'});
  function finish(file,error){
   worker.terminate();signal.removeEventListener('abort',cancel);
   if(error)reject(error);else resolve(file);
  }
  function cancel(){finish(null,signal.reason);}
  signal.addEventListener('abort',cancel,{once:true});
  worker.onerror=()=>finish(null,Error('Не удалось создать архив'));
  worker.onmessage=({data})=>{
   if(data.index)onProgress(data.index,items.length);
   else finish(data.file,data.error?Error(data.error):null);
  };
  worker.postMessage(items.map(item=>item.raw));
 });
}

export async function materializeSelection(items,prepare,progress,signal){
 const ready=[];
 for(const item of items){
  signal.throwIfAborted();
  const {id,windowsMode,rotation}=item;
  let raw=item.raw;
  if(windowsMode==='file'){
   // Neither photos nor videos chosen as documents should start autoplay
   // or trigger the image gallery on the recipient's device.
   raw=raw.type.startsWith('video/')?new File([raw],raw.name,{type:'application/octet-stream',lastModified:raw.lastModified}):asChatFile(raw);
  }else if(raw.type.startsWith('image/')){
   progress(ready.length+1,items.length);
   raw=await prepare(raw,rotation||0);
   signal.throwIfAborted();
  }
  if(raw.size>maxFileBytes)throw Error('Максимальный размер файла после обработки — '+maxFileMiB+' МБ');
  ready.push({id,raw,name:raw.name,size:raw.size,mime:raw.type||'application/octet-stream'});
 }
 return {file:ready[0],files:ready.slice(1)};
}

export function desktopSize(bytes,total=bytes){
 const unit=total>=1048576?1048576:total>=1024?1024:1;
 return (bytes/unit).toFixed(unit===1?0:1).replace('.',',')+(unit===1?' Б':unit===1024?' КБ':' МБ');
}
