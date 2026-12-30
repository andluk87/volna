import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

test('emoji status belongs to the authenticated user and group previews use the latest author',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'volna-status-'));
 const app=createApp({database:join(dir,'db')});
 t.after(async()=>{await app.close();rmSync(dir,{recursive:true,force:true});});
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+app.server.address().port+'/api';
 async function api(path,token,data,expected){
  const res=await fixtureFetch(base+path,{method:data===undefined?'GET':'POST',body:JSON.stringify(data),
   headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}});
  const result=await res.json();
  if(expected)assert.equal(res.status,expected);else assert.ok(res.ok,JSON.stringify(result));
  return result;
 }
 const owner=await api('/register','',{username:'emoji_owner',name:'Аня'});
 const peer=await api('/register','',{username:'emoji_peer',name:'Олег'});
 const direct=await api('/chats',peer.token,{user_id:owner.user.id});
 const path='/profile/emoji-status';
 await api(path,'',{emoji:'💻'},401);
 for(const emoji of ['text','🚗🌊',null,7,{},' '.repeat(64)])await api(path,owner.token,{emoji},400);
 const saved=await api(path,owner.token,{emoji:'👩‍💻',user_id:peer.user.id});
 assert.equal(saved.id,owner.user.id);assert.equal(saved.emoji_status,'👩‍💻');
 assert.equal(saved.name,'Аня');assert.equal((await api('/me',peer.token)).emoji_status,undefined);
 assert.equal((await api('/me',owner.token)).emoji_status,'👩‍💻');
 const visible=await api('/users/'+owner.user.id,peer.token);
 assert.equal(visible.emoji_status,'👩‍💻');assert.equal(visible.phone,undefined);
 const preview=async id=>(await api('/chats',peer.token)).find(c=>c.id===id);
 assert.equal((await preview(direct.id)).peer_emoji_status,'👩‍💻');
 await api(path,owner.token,{emoji:''});
 assert.ok(!(await preview(direct.id)).peer_emoji_status);
 const group=await api('/communities',owner.token,{kind:'group',title:'Проект',client_id:randomUUID()});
 await api('/communities/'+group.id+'/add',owner.token,{user_id:peer.user.id});
 await api('/chats/'+group.id+'/messages',owner.token,{text:'Доброе утро',client_id:randomUUID()});
 assert.equal((await preview(group.id)).last_sender_name,'Аня');
 // Only visible photo message IDs in the current album order may match decoded thumbnails.
 const ids=[];
 for(const n of [2,0,1,3]){
  const file=String(n).repeat(48);
  app.db.prepare('INSERT INTO attachments(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)')
   .run(file,owner.user.id,'фото.jpg','image/jpeg',128,Date.now());
  ids[n]=Number(app.db.prepare("INSERT INTO messages(chat_id,sender_id,text,client_id,created_at,attachment_id,album_id,album_order) VALUES(?,?,'',?,?,?,?,?)")
   .run(group.id,owner.user.id,randomUUID(),new Date().toISOString(),file,'list_album',n).lastInsertRowid);
 }
 const album=await preview(group.id);
 assert.deepEqual(album.last_photo_ids,ids.slice(0,3));
 assert.equal(album.last_media.count,4);
 app.db.prepare('UPDATE messages SET media_spoiler=1 WHERE id=?').run(ids[1]);
 assert.equal((await preview(group.id)).last_photo_ids,undefined);
 app.db.prepare('UPDATE messages SET deleted_at=? WHERE id=?').run(new Date().toISOString(),ids[1]);
 assert.deepEqual((await preview(group.id)).last_photo_ids,[ids[0],ids[2],ids[3]]);
});
