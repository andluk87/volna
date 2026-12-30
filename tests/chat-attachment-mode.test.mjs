import {test} from 'node:test';
import assert from 'node:assert/strict';
import {asChatFile,postChatAttachments} from '../client/src/chat-attachment-mode.mjs';

const doc={id:'a',mime:'application/octet-stream'},photo={id:'b',mime:'image/jpeg'};
const payload={client_id:'batch-0123456789abcdef',attachment_ids:['a','b'],text:'Подпись',effect:'heart',emoji_entities:[{id:1}],reply_to:3,silent:true};

test('File mode preserves original image name, timestamp and bytes without changing the source',async()=>{
 const original=new File([new Uint8Array([0xff,0xd8,0xff,0,9])],'Снимок.JPG',{type:'image/jpeg',lastModified:12345});
 const file=asChatFile(original);
 assert.equal(file.name,original.name);
 assert.equal(file.lastModified,12345);
 assert.equal(file.type,doc.mime);
 assert.equal(original.type,'image/jpeg');
 assert.deepEqual(new Uint8Array(await file.arrayBuffer()),new Uint8Array(await original.arrayBuffer()));
 for(const type of ['audio/ogg','video/mp4','application/pdf']){
  const other=new File(['bytes'],'test',{type});assert.equal(asChatFile(other),other);
 }
});

test('Single files stay ordinary messages, visual media keep the album route',async()=>{
 const post=(route,item)=>({route,item});
 const single={client_id:payload.client_id,attachment_id:doc.id};
 assert.deepEqual(await postChatAttachments([doc],single,false,post),{route:'messages',item:single});
 assert.deepEqual(await postChatAttachments([doc],single,true,post),{route:'scheduled',item:single});
 const visual=[{...photo,id:'a'},photo];
 assert.deepEqual(await postChatAttachments(visual,payload,false,post),{route:'album',item:payload});
 assert.deepEqual(await postChatAttachments(visual,payload,true,post),{route:'scheduled',item:payload});
});

test('Documents use stable individual client IDs and one caption, including on partial retries',async()=>{
 const attempts=[],seen=new Set();
 const post=async(route,item)=>{
  attempts.push([route,item.client_id]);
  if(attempts.length===2)throw Object.assign(Error('expired'),{code:'UPLOAD_EXPIRED'});
  seen.add(item.client_id);
  return item;
 };
 const batch=[doc,{...doc,id:'b'}];
 await assert.rejects(postChatAttachments(batch,payload,false,post),{code:'UPLOAD_EXPIRED',expiredFileIndex:1});
 const rows=await postChatAttachments(batch,payload,false,post);
 assert.equal(seen.size,2);
 assert.deepEqual(attempts.slice(0,2),attempts.slice(2));
 assert.deepEqual(rows.map(row=>row.attachment_id),payload.attachment_ids);
 assert.equal(rows[0].text,payload.text);assert.equal(rows[1].text,'');
 assert.deepEqual(rows[1].emoji_entities,[]);assert.equal(rows[1].effect,undefined);
 assert.ok(rows.every(row=>!('attachment_ids' in row)&&row.silent&&row.reply_to===3));
 const scheduled=await postChatAttachments([doc,photo],payload,true,(route,item)=>route);
 assert.deepEqual(scheduled,['scheduled','scheduled']);
});
