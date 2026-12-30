import {maxFileBytes,maxFileMiB} from './file-limits.mjs';
import {inspectWindowsPhoto,renderWindowsPhoto} from './windows-photo.mjs';

export const windowsPhotos=()=>typeof window!=='undefined'&&window.volnaDesktop?.platform==='win32';
export async function isAnimatedPhoto(file){return (await inspectWindowsPhoto(file)).animated;}

async function renderInWorker(file,rotation,format){
 if(typeof Worker!=='function')return null;
 let worker;
 try{worker=new Worker(new URL('./windows-photo-worker.mjs',import.meta.url),{type:'module'});}
 catch{return null;}
 let timeout;
 try{
  return await new Promise((resolve,reject)=>{
   timeout=setTimeout(()=>reject(Error('Не удалось обработать фото вовремя. Попробуйте отправить его файлом.')),45000);
   worker.onmessage=({data})=>{
    if(data.error)reject(Error(data.error));
    else resolve(data.result??null);
   };
   worker.onerror=event=>{event.preventDefault();resolve(null);};
   worker.onmessageerror=()=>resolve(null);
   try{worker.postMessage({file,rotation,format});}catch{resolve(null);}
  });
 }finally{clearTimeout(timeout);worker.terminate();}
}

async function prepareWindowsPhoto(file,rotation){
 const {format,animated}=await inspectWindowsPhoto(file);
 if(animated){
  if(file.size>maxFileBytes)throw Error('Анимация больше '+maxFileMiB+' МБ');
  return file;
 }
 // Only retry on missing worker/canvas support. Do not retry corrupt or
 // oversized images on the UI thread after a decoder error.
 const result=await renderInWorker(file,rotation,format);
 if(result)return result;
 const fallback=await renderWindowsPhoto(file,rotation,format,document.createElement('canvas'));
 if(!fallback)throw Error('Не удалось обработать фото');
 return fallback;
}

// Albums call preparePhoto concurrently. One 50 MP bitmap alone can take
// 200 MB, so finish and release it before decoding the next file.
let queue=Promise.resolve();
export async function preparePhoto(file,rotation=0){
 if(!windowsPhotos())return prepareWebPhoto(file,rotation);
 const current=queue.then(()=>prepareWindowsPhoto(file,rotation));
 queue=current.then(()=>{},()=>{});
 return current;
}

async function prepareWebPhoto(file,rotation){
 const bitmap=await createImageBitmap(file);
 try{
  if(bitmap.width*bitmap.height>50_000_000)throw Error('Фото слишком большое: максимум 50 мегапикселей');
  const factor=Math.min(1,1600/Math.max(bitmap.width,bitmap.height)),w=Math.max(1,Math.round(bitmap.width*factor)),h=Math.max(1,Math.round(bitmap.height*factor));
  const canvas=document.createElement('canvas');canvas.width=rotation%180?h:w;canvas.height=rotation%180?w:h;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Не удалось обработать фото');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(rotation*Math.PI/180);ctx.drawImage(bitmap,-w/2,-h/2,w,h);
  let blob;for(const quality of [.8,.68,.56]){blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));if(!blob)throw Error('Не удалось сжать фото');if(blob.size<=500*1024)break;}
  return new File([blob],file.name.replace(/\.[^.]+$/,'')+'.jpg',{type:'image/jpeg'});
 }finally{bitmap.close();}
}
