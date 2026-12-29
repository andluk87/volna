import {fileBlob} from './api';
import {mediaCache} from './media-repository.mjs';
import {mediaQueue} from './media-queue.mjs';

const queue=mediaQueue((file,token,signal)=>fileBlob(file.id,token,signal,file.message?.id||file.messageId),mediaCache);
export const loadWindowsMedia=queue.load;

// Only bind locally uploaded bytes after a server confirmation for this message.
// The event stream can deliver it before the album POST response.
const uploads=new Map();
export function stageWindowsPhotos(files,token){
 const local=new Map();
 for(const file of files)if(file.raw&&file.uploaded&&file.mime.startsWith('image/'))local.set(file.uploaded.id,file.raw);
 if(!local.size)return ()=>{};
 uploads.set(token,local);
 return ()=>{if(uploads.get(token)===local)uploads.delete(token);};
}
export function confirmWindowsPhotos(token,messages){
 const local=uploads.get(token);
 if(!local)return;
 for(const m of Array.isArray(messages)?messages:[messages]){
  const blob=local.get(m?.attachment?.id);
  if(blob&&m.id&&!m.deleted_at)mediaCache.put({...m.attachment,messageId:m.id},token,blob);
 }
}
export function watchWindowsMedia(token,owner){
 const update=({detail:event})=>{
  if(event.message?.deleted_at)queue.clear(token,event.message.id);
  else if(['history-cleared','removed','emoji_asset.unavailable'].includes(event.type))queue.clear(token);
  else if(event.type==='message'&&event.message?.sender_id===owner)confirmWindowsPhotos(token,event.message);
 };
 window.addEventListener('volna-media-event',update);
 return ()=>{
  window.removeEventListener('volna-media-event',update);
  uploads.delete(token);queue.clear(token);
 };
}
