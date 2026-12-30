import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp,fixtureFetch} from './phone-fixture.mjs';
import {mergeMedia} from '../client/src/media-repository.mjs';

test('gallery preserves neighboring items while assembling an album across pages and live updates',()=>{
 const photo=(id,album_id=null,album_order=null)=>({mime:'image/jpeg',message:{id,chat_id:12,album_id,album_order}});
 const ids=items=>items.map(f=>f.message.id);
 const first=[photo(1),photo(2,'a',1)],second=[photo(3,'a',2),photo(4,'a',0),photo(5)];
 const album=mergeMedia(second,first);
 assert.deepEqual(ids(album),[1,4,2,3,5]);
 assert.deepEqual(ids(mergeMedia(album,photo(4,'a',1),photo(2,'a',0))),[1,2,4,3,5]);
 assert.deepEqual(ids(mergeMedia(photo(3,'old'),photo(2,'old'))),[2,3]);
});

test('only the author can atomically reorder a visible album, without replacing any message',async t=>{
 const directory=await mkdtemp(join(tmpdir(),'volna-album-order-'));
 let app,base;
 const start=async()=>{
  app=createApp({database:join(directory,'test.db'),uploads:join(directory,'uploads')});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  base='http://127.0.0.1:'+app.server.address().port+'/api';
 };
 t.after(async()=>{try{if(app)await app.close();}finally{await rm(directory,{force:true,recursive:true});}});
 const restart=async()=>{await app.close();app=null;await start();};
 await start();
 const register=async username=>(await fixtureFetch(base+'/register',{method:'POST',body:JSON.stringify({name:username,username})})).json();
 const alice=await register('album_alice'),bob=await register('album_bob'),other=await register('album_third');
 const request=async(user,path,data,status=200)=>{
  const response=await fetch(base+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+user.token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  const value=await response.json();
  assert.equal(response.status,status,path+' '+JSON.stringify(value).slice(0,200));
  return value;
 };
 const chat=(await request(alice,'/chats',{user_id:bob.user.id})).id;
 const files=['a','b','c'].map(key=>key.repeat(48));
 for(const id of files)app.db.prepare('INSERT INTO attachments(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)')
  .run(id,alice.user.id,id[0]+'.jpg','image/jpeg',42,Date.now());
 const payload={media_spoiler:true,attachment_ids:files,text:'Первая подпись',client_id:randomUUID()};
 const album=await request(alice,'/chats/'+chat+'/album',payload,201);
 const ids=album.map(m=>m.id),[a,b,c]=ids,order=[c,a,b];
 const view='/chats/'+chat+'/media?album_id='+encodeURIComponent(album[0].album_id);
 assert.ok(album.every(m=>m.media_spoiler===1));
 const mediaState='/chats/'+chat+'/media-state';
 const metadata=()=>request(bob,mediaState,{message_ids:ids});
 assert.deepEqual(await metadata(),album.map(({id,media_spoiler,album_order})=>({id,media_spoiler,album_order})));
 for(const message_ids of [[],[0],[1.5],['1'],Array(1001).fill(1)])await request(bob,mediaState,{message_ids},400);
 await request(other,mediaState,{message_ids:ids},404);
 const cover=(user,hidden,status)=>request(user,'/messages/'+a+'/media-spoiler',{hidden},status);
 await cover(bob,false,403);
 await cover(other,false,404);
 await cover(alice,'false',400);
 assert.ok((await request(bob,view)).every(m=>m.media_spoiler===1));
 assert.ok((await cover(alice,false)).every(m=>!m.media_spoiler));
 assert.ok((await metadata()).every(m=>m.media_spoiler===0));
 assert.deepEqual((await request(bob,view)).map(m=>m.attachment.id),files);
 const reorder=(user,message_ids,status=200,anchor=a)=>request(user,'/messages/'+anchor+'/album-order',{message_ids},status);
 await request(alice,'/messages/'+b+'/edit',{text:'Вторая подпись'});
 // Simulate upgrading an existing database with a previously delivered album.
 app.db.exec('ALTER TABLE messages DROP COLUMN album_order');
 await restart();
 assert.deepEqual((await request(bob,view)).map(m=>m.id),ids);
 await reorder(bob,order,403);
 await reorder(other,order,404);
 for(const invalid of [[a,b,b],[a,b,String(c)],[a],[],null])await reorder(alice,invalid,400);
 await reorder(alice,[a,c],409);
 await reorder(alice,[a,b,c+100],409);
 app.db.prepare('UPDATE chats SET admin_locked=1 WHERE id=?').run(chat);
 await reorder(alice,order,403);
 app.db.prepare('UPDATE chats SET admin_locked=0 WHERE id=?').run(chat);
 app.db.prepare('UPDATE attachments SET admin_blocked=1 WHERE id=?').run(files[1]);
 await reorder(alice,order,404);
 await cover(alice,true,404);
 assert.deepEqual((await metadata()).map(m=>m.id),[a,c]);
 app.db.prepare('UPDATE attachments SET admin_blocked=0 WHERE id=?').run(files[1]);
 assert.ok((await request(bob,view)).every(m=>m.album_order===null));

 assert.ok((await cover(alice,true)).every(m=>m.media_spoiler===1));
 assert.ok((await request(bob,view)).every(m=>m.media_spoiler===1));
 const tag='/chats/'+chat+'/search?tag='+encodeURIComponent('🔥');
 await request(alice,'/messages/'+a+'/react',{emoji:'🔥',active:true});
 assert.deepEqual((await request(alice,tag)).map(m=>m.id),[a]);
 assert.deepEqual((await request(alice,tag+'&q=absent')),[]);
 assert.deepEqual((await request(bob,tag)),[]);
 assert.deepEqual((await request(alice,'/chats/'+chat+'/search?tags=1')).tags,[{emoji:'🔥',total:1}]);
 await request(alice,'/messages/'+a+'/react',{emoji:'🔥',active:false});
 const stream=await fetch(base+'/events',{headers:{Authorization:'Bearer '+bob.token},signal:AbortSignal.timeout(10000)});
 assert.equal(stream.status,200);
 const reader=stream.body.getReader(),decoder=new TextDecoder();
 try{
  const result=await reorder(alice,order,200,b);
  assert.deepEqual(result.map(m=>m.id),order);
  assert.deepEqual(result.map(m=>m.album_order),[0,1,2]);
  assert.deepEqual(result.map(m=>m.attachment.id),[files[2],files[0],files[1]]);
  assert.deepEqual(result.map(m=>m.text),['','Первая подпись','Вторая подпись']);
  let buffer='';
  const events=[];
  while(events.length<3){
   const {done,value}=await reader.read();assert.equal(done,false);
   buffer+=decoder.decode(value,{stream:true});
   const blocks=buffer.split('\n\n');buffer=blocks.pop();
   for(const block of blocks){
    if(!block.startsWith('data: '))continue;
    const event=JSON.parse(block.slice(6));
    if(event.type==='message-update')events.push(event);
   }
  }
  assert.deepEqual(events.map(e=>e.message.id),order);
  assert.deepEqual(events.map(e=>e.message.album_order),[0,1,2]);
  assert.ok(events.every(e=>e.notify===false));
 }finally{await reader.cancel();}
 await restart();
 assert.deepEqual((await request(bob,view)).map(m=>m.id),order);
 assert.deepEqual((await metadata()).sort((x,y)=>x.album_order-y.album_order).map(m=>m.id),order);
 assert.deepEqual((await request(bob,'/chats/'+chat+'/messages')).map(m=>m.id),ids);
 const gallery=await request(bob,'/chats/'+chat+'/media?type=photo_video&direction=around');
 assert.deepEqual(gallery.items.map(m=>m.positionInAlbum),[1,2,0]);
 assert.deepEqual((await reorder(alice,order)).map(m=>m.id),order);
 const forwarded=await request(bob,'/messages/'+a+'/forward',{client_id:randomUUID(),chat_id:chat},201);
 assert.equal(forwarded.media_spoiler,1);
 assert.equal(forwarded.attachment.id,files[0]);
 await request(bob,'/messages/'+forwarded.id+'/media-spoiler',{hidden:false});
 assert.ok((await request(bob,view)).every(m=>m.media_spoiler===1),'forward visibility is independent');
 const scheduleFile='d'.repeat(48);
 app.db.prepare('INSERT INTO attachments(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)')
  .run(scheduleFile,alice.user.id,'video.mp4','video/mp4',42,Date.now());
 const job=await request(alice,'/chats/'+chat+'/scheduled',{text:'Видео',client_id:randomUUID(),attachment_id:scheduleFile,
  media_spoiler:true,schedule_at:Date.now()+3600000},201);
 await restart();
 await request(alice,'/scheduled/'+job.id+'/send',{});
 const sent=(await request(bob,'/chats/'+chat+'/messages')).find(m=>m.attachment?.id===scheduleFile);
 assert.equal(sent.media_spoiler,1);
 assert.equal((await request(alice,'/messages/'+sent.id+'/media-spoiler',{hidden:false}))[0].media_spoiler,0);
 await request(alice,'/messages/'+c+'/delete',{});
 assert.deepEqual((await metadata()).map(m=>m.id),[a,b]);
 await reorder(alice,order,410,c);
 await reorder(alice,order,409);
 assert.deepEqual((await reorder(alice,[b,a])).map(m=>m.id),[b,a]);
 app.db.prepare('INSERT OR REPLACE INTO chat_visibility(user_id,chat_id,hidden_before) VALUES(?,?,?)').run(alice.user.id,chat,a);
 assert.deepEqual((await request(alice,mediaState,{message_ids:ids})).map(m=>m.id),[b]);
 await reorder(alice,[a,b],404,b);
 assert.deepEqual((await request(bob,view)).map(m=>m.id),[b,a]);
});
