// File mode is chosen by the chat composer, never inferred during upload.
// Preserve the name, modification time and all original bytes in IndexedDB.
export function asChatFile(file){
 if(!file.type.startsWith('image/'))return file;
 return new File([file],file.name,{type:'application/octet-stream',lastModified:file.lastModified});
}

// An album is strictly visual. A selection containing documents must use
// individual messages. Retrying a partial batch uses the same IDs in order.
export async function postChatAttachments(attachments,payload,scheduled,post){
 const multiple=attachments.length>1;
 const path=scheduled?'scheduled':'messages';
 if(!multiple)return post(path,payload);
 if(attachments.every(file=>/^(image|video)\//.test(file.mime)))return post(scheduled?path:'album',payload);
 const {attachment_ids,...base}=payload;
 const results=[];
 for(let i=0;i<attachments.length;i++){
  const item={...base,client_id:base.client_id+'-'+i,attachment_id:attachment_ids[i]};
  if(i){item.text='';item.emoji_entities=[];delete item.effect;}
  try{results.push(await post(path,item));}
  catch(error){
   // Earlier uploads have already been consumed. Replacing their IDs on
   // expiry of a subsequent file would break message idempotency.
   if(error?.code==='UPLOAD_EXPIRED')error.expiredFileIndex=i;
   throw error;
  }
 }
 return results;
}
