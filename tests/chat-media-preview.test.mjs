import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

test('chat previews expose only visible attachment labels and count visible album items',async t=>{
 const app=createApp({database:':memory:'}),db=app.db;
 t.after(()=>app.close());
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 const api='http://127.0.0.1:'+app.server.address().port+'/api';
 const account=async username=>(await fixtureFetch(api+'/register',{method:'POST',body:JSON.stringify({username,name:username})})).json();
 const alice=await account('preview_alice'),bob=await account('preview_bob'),other=await account('preview_outsider');
 const request=async(session,path,data)=>{
  const response=await fetch(api+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal(response.status,200);
  return response.json();
 };
 const chat=await request(alice,'/chats',{user_id:bob.user.id});
 const row=async session=>(await request(session,'/chats')).find(c=>c.id===chat.id);
 function insert(name,mime,album=null,text=''){
  const file=randomBytes(24).toString('hex');
  db.prepare('INSERT INTO attachments(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)').run(file,alice.user.id,name,mime,32,Date.now());
  const message=db.prepare('INSERT INTO messages(chat_id,sender_id,text,client_id,created_at,attachment_id,album_id) VALUES(?,?,?,?,?,?,?)').run(
    chat.id,alice.user.id,text,randomUUID(),new Date().toISOString(),file,album);
  return {file,message:message.lastInsertRowid};
 }
 const doc=insert('Оригинал.jpg','application/octet-stream');
 assert.deepEqual((await row(bob)).last_media,{kind:'file',name:'Оригинал.jpg'});
 assert.equal((await row(bob)).last_text,'Вложение');
 assert.equal(JSON.stringify(await row(bob)).includes(doc.file),false);
 assert.equal(await row(other),undefined);
 db.prepare('UPDATE attachments SET admin_blocked=1 WHERE id=?').run(doc.file);
 assert.equal(JSON.stringify(await row(bob)).includes('Оригинал.jpg'),false);
 insert('Голосовое-123.ogg','audio/ogg');
 assert.deepEqual((await row(bob)).last_media,{kind:'voice'});
 insert('Город.jpg','image/jpeg',null,'Город вечером');
 assert.deepEqual((await row(bob)).last_media,{kind:'photo',caption:true});
 assert.equal((await row(bob)).last_text,'Город вечером');

 const album=randomUUID();
 insert('1.jpg','image/jpeg',album);
 await request(bob,'/chats/'+chat.id+'/clear-history',{});
 assert.equal((await row(bob)).last_media,undefined);
 insert('2.jpg','image/jpeg',album);
 assert.deepEqual((await row(bob)).last_media,{kind:'photo'});
 assert.deepEqual((await row(alice)).last_media,{kind:'photo',count:2});
 const movie=insert('3.mp4','video/mp4',album);
 assert.deepEqual((await row(bob)).last_media,{kind:'album',count:2});
 db.prepare('UPDATE messages SET deleted_at=? WHERE id=?').run(new Date().toISOString(),movie.message);
 assert.equal((await row(bob)).last_media,undefined);
 assert.equal((await row(bob)).last_text,'Сообщение удалено');
 insert('4.jpg','image/jpeg',album);
 assert.deepEqual((await row(bob)).last_media,{kind:'photo',count:2});
});
