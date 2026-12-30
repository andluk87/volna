import {mediaQueue} from './media-queue.mjs';

// One scheduler for thumbnails, originals and voice clips. Requests for the
// same message and variant share a transfer and the same cancellation rules.
export function windowsMediaQueue(read,originals,previews){
 const queue=mediaQueue((file,token,signal)=>read(file.id,token,signal,
  file.message?.id||file.messageId,!!file.requestPreview),{
  key:(file,token)=>originals.key(file,token)+(file.requestPreview?'|preview':''),
  get(file,token){
   const small=file.requestPreview&&previews.get(file,token);
   if(small)return {blob:small,preview:true};
   const blob=originals.get(file,token);
   if(blob)return {blob,preview:false};
  },
  put(file,token,{blob,preview}){
   (preview?previews:originals).put(file,token,blob);
  },
  removeMessage:(token,id)=>originals.removeMessage(token,id),
  clear:token=>originals.clear(token)
 });
 async function load(file,token,signal,priority){
  const {blob,preview}=await queue.load(file,token,signal,priority);
  if(preview&&!file.requestPreview)throw Error('Не удалось получить оригинал');
  return blob;
 }
 function history(file,token,signal,priority,forceOriginal=false){
  const canRequest=!forceOriginal&&(file.messageId||file.message?.id)&&
   file.size>=192*1024&&/^image\/(jpeg|png|webp)$/.test(file.mime);
  return load(canRequest?{...file,requestPreview:true}:file,token,signal,priority);
 }
 return {load,history,clear:queue.clear};
}
