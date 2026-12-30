export const mediaKey=file=>file.mediaId||('m'+(file.message?.id||file.messageId||file.id));
export const isChatMedia=file=>/^(image|video)\//.test(file?.mime||'')&&!file.message?.expression&&!file.message?.deleted_at;
export function mergeMedia(...groups){
 const rows=new Map();
 for(const item of groups.flat())if(isChatMedia(item))rows.set(mediaKey(item),item);
 const id=item=>item.message?.id||item.messageId||0;
 const ordered=[...rows.values()].sort((a,b)=>id(a)-id(b));
 // The chat timeline and cursors stay chronological. Reorder only within each
 // contiguous album, including when a paginated gallery loads the other half.
 for(let start=0;start<ordered.length;){
  const first=ordered[start].message;
  let end=start+1;
  if(first?.album_id){
   while(end<ordered.length&&ordered[end].message?.album_id===first.album_id&&ordered[end].message.chat_id===first.chat_id)end++;
   if(end-start>1){
    const members=ordered.slice(start,end);
    if(members.every(item=>Number.isInteger(item.message.album_order))){
     members.sort((a,b)=>a.message.album_order-b.message.album_order||id(a)-id(b));
     ordered.splice(start,members.length,...members);
    }
   }
  }
  start=end;
 }
 return ordered;
}
/** Bounded session LRU. Auth token scopes cached bytes; nothing is stored in a shared HTTP cache. */
export class MediaCache{
 constructor(maxBytes=80*1024*1024,previews=null){this.previews=previews;this.maxBytes=maxBytes;this.entries=new Map();this.bytes=0;}
 key(file,token){return token+'|'+mediaKey(file)+'|'+file.id;}
 get(file,token){const key=this.key(file,token),value=this.entries.get(key);if(value){this.entries.delete(key);this.entries.set(key,value);}return value;}
 put(file,token,blob){this.remove(file,token);if(blob.size>this.maxBytes)return;this.entries.set(this.key(file,token),blob);this.bytes+=blob.size;while(this.bytes>this.maxBytes||this.entries.size>512){const [key,old]=this.entries.entries().next().value;this.entries.delete(key);this.bytes-=old.size;}}
 remove(file,token){this.previews?.remove(file,token);const key=this.key(file,token),old=this.entries.get(key);if(old){this.bytes-=old.size;this.entries.delete(key);}}
 removeMessage(token,messageId){
  this.previews?.removeMessage(token,messageId);
  const prefix=token+'|m'+messageId+'|';
  for(const [key,blob] of this.entries)if(key.startsWith(prefix)){this.bytes-=blob.size;this.entries.delete(key);}
 }
 clear(token){this.previews?.clear(token);for(const [key,blob] of this.entries)if(!token||key.startsWith(token+'|')){this.bytes-=blob.size;this.entries.delete(key);}}
}
export const mediaPreviews=new MediaCache(20*1024*1024);
export const mediaCache=new MediaCache(80*1024*1024,mediaPreviews);
