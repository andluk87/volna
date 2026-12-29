import {mediaCache,mediaPreviews} from './media-repository.mjs';
import {inspectWindowsPhoto} from './windows-photo.mjs';

// Create compact copies from an already decoded photo, one at a time. The
// gallery, save and forward paths always take bytes from the original cache.
const pending=new WeakSet();
let work=Promise.resolve();
export function rememberPreview(context,token,blob,img,signal){
 if(!globalThis.OffscreenCanvas||!globalThis.createImageBitmap||document.hidden||signal.aborted)return;
 const w=img.naturalWidth,h=img.naturalHeight,edge=Math.max(w,h);
 if(edge<=1024||pending.has(blob)||mediaPreviews.get(context,token))return;
 pending.add(blob);
 const idle=globalThis.requestIdleCallback||((fn)=>setTimeout(fn,80));
 idle(()=>{
  work=work.then(async()=>{
   if(signal.aborted||document.hidden||!img.isConnected||mediaCache.get(context,token)!==blob)return;
   const {animated,format}=await inspectWindowsPhoto(blob);
   if(signal.aborted||animated||format==='other')return;
   const width=Math.max(1,Math.round(w*1024/edge)),height=Math.max(1,Math.round(h*1024/edge));
   const bitmap=await createImageBitmap(img,{resizeWidth:width,resizeHeight:height,resizeQuality:'high'});
   try{
    if(signal.aborted)return;
    const canvas=new OffscreenCanvas(width,height);
    canvas.getContext('bitmaprenderer').transferFromImageBitmap(bitmap);
    const small=await canvas.convertToBlob({type:'image/webp',quality:.92});
    if(!signal.aborted&&small.size&&small.size<blob.size&&mediaCache.get(context,token)===blob)
     mediaPreviews.put(context,token,small);
   }finally{bitmap.close();}
  }).catch(()=>{}).finally(()=>pending.delete(blob)); // Optional. Keep the original on any decoder failure.
 });
}
