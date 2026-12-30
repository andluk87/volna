import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp,fixtureFetch as fetch} from './phone-fixture.mjs';
import {expireStories} from '../server/profile-posts.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6WTsAAAAASUVORK5CYII=','base64');
async function fixture(t){
 const uploads=mkdtempSync(join(tmpdir(),'volna-stories-'));
 const app=createApp({database:':memory:',uploads});
 await new Promise(r=>app.server.listen(0,'127.0.0.1',r));
 t.after(async()=>{await app.close();rmSync(uploads,{recursive:true,force:true});});
 const base='http://127.0.0.1:'+app.server.address().port+'/api';
 const auth=account=>({Authorization:'Bearer '+(account?.token||'')});
 async function api(account,path,data){
  const response=await fetch(base+path,{method:data===undefined?'GET':'POST',
   headers:{...auth(account),'Content-Type':'application/json'},body:JSON.stringify(data)});
  return {status:response.status,data:await response.json(),cache:response.headers.get('Cache-Control')};
 }
 const users=[];
 for(const username of ['storyalice','storyboris','storycarol']){
  users.push((await api(null,'/register',{username})).data);
 }
 const [a,b,c]=users;
 const chat=(await api(a,'/chats',{user_id:b.user.id})).data.id;
 async function upload(owner=a,bytes=png){
  const response=await fetch(base+'/uploads',{method:'POST',
   headers:{...auth(owner),'Content-Type':'image/png','X-File-Name':'private.png'},body:bytes});
  assert.equal(response.status,201);
  return (await response.json()).id;
 }
 async function file(account,id,suffix=''){
  const response=await fetch(base+'/files/'+id+suffix,{headers:auth(account)});
  await response.arrayBuffer();
  return response.status;
 }
 const payload=patch=>({client_id:randomUUID(),text:'Встреча',recipients:[b.user.id],...patch});
 return {a,b,c,db:app.db,api,upload,file,payload,chat,uploads};
}

test('Stories isolate lists, file access, client IDs, authorized deletes and posting routes',async t=>{
 const {a,b,c,db,api,upload,file,payload,chat}=await fixture(t);
 const id=await upload(),data=payload({attachment_id:id});
 const result=await api(a,'/stories',data);
 assert.equal(result.status,201,JSON.stringify(result.data));
 const story=result.data;
 assert.equal(story.user_id,a.user.id);
 assert.equal(story.expires-story.created,86400000);
 assert.deepEqual(story.attachment,{id,name:'private.png',mime:'image/png',size:png.length});
 const received=await api(b,'/stories');
 assert.match(received.cache,/no-store/);
 assert.equal(received.data[0].id,story.id);
 const receipt='/stories/'+story.id+'/seen';
 assert.equal(received.data[0].seen,false);
 assert.equal((await api(a,'/stories')).data[0].seen,true);
 assert.equal((await api(null,receipt,{})).status,401);
 assert.equal((await api(c,receipt,{})).status,404);
 assert.equal((await api(b,receipt,{})).status,200);
 const stamp=()=>db.prepare('SELECT seen_at FROM story_recipients WHERE story_id=? AND user_id=?').get(story.id,b.user.id)?.seen_at;
 const first=stamp();
 assert.ok(first>0);
 assert.equal((await api(b,receipt,{})).status,200);
 assert.equal(stamp(),first);
 assert.equal((await api(b,'/stories')).data[0].seen,true);
 assert.ok(!('seen_at' in (await api(a,'/stories')).data[0]));
 for(const key of ['recipients','client_id','phone','attachment_id'])assert.ok(!(key in received.data[0]));
 assert.equal((await api(a,'/stories',data)).status,200);
 assert.equal((await api(a,'/stories',{...data,text:'Изменено'})).status,409);
 assert.equal((await api(a,'/stories',{...data,recipients:[c.user.id]})).status,409);
 assert.deepEqual((await api(c,'/stories')).data,[]);
 assert.equal((await api(null,'/stories')).status,401);
 assert.equal(await file(a,id),200);
 assert.equal(await file(b,id),200);
 assert.equal(await file(c,id),404);
 assert.equal(await file(c,id,'?preview=1'),404);
 assert.deepEqual((await api(c,'/users/'+a.user.id+'/posts')).data,[]);
 assert.deepEqual((await api(a,'/users/'+a.user.id+'/posts?archive=1')).data,[]);
 assert.equal((await api(a,'/posts',data)).status,409);
 assert.equal((await api(a,'/posts',payload({attachment_id:id}))).status,409);
 assert.equal((await api(a,'/posts/'+story.id+'/archive',{archived:false})).status,404);
 assert.equal((await api(a,'/posts/'+story.id+'/delete',{})).status,404);
 assert.equal((await api(a,'/uploads/'+id+'/discard',{})).status,409);
 assert.equal((await api(a,'/profile',{name:'Alice',bio:'',avatar_id:id})).status,400);
 assert.equal((await api(a,'/chats/'+chat+'/messages',payload({attachment_id:id}))).status,403);
 assert.equal((await api(a,'/chats/'+chat+'/scheduled',payload({attachment_id:id,schedule_at:Date.now()+60000}))).status,403);
 assert.equal((await api(a,'/expressions/packs',{title:'pack',kind:'sticker',public:true,items:[{attachment_id:id}]})).status,400);
 assert.equal((await api(b,'/stories/'+story.id+'/delete',{})).status,404);
 assert.equal((await api(a,'/stories/'+story.id+'/delete',{})).status,200);
 assert.equal((await api(b,receipt,{})).status,404);
 assert.equal(await file(b,id),404);assert.equal(await file(a,id),404);
 assert.equal((await api(a,'/stories',data)).status,409);
 assert.equal((await api(a,'/stories',payload({attachment_id:id}))).status,409);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM story_recipients').get().n,0);
});

test('Stories check the clock and moderation on every read before any cleanup runs',async t=>{
 const {a,b,api,db,chat,file,upload,uploads,payload}=await fixture(t);
 const id=await upload();
 const story=(await api(a,'/stories',payload({attachment_id:id}))).data;
 assert.ok(story.id);
 for(const [table,column,key] of [['users','admin_blocked',a.user.id],['attachments','admin_blocked',id],['chats','admin_deleted',chat]]){
  db.prepare('UPDATE '+table+' SET '+column+'=1 WHERE id=?').run(key);
  assert.deepEqual((await api(b,'/stories')).data,[]);
  assert.equal((await api(b,'/stories/'+story.id+'/seen',{})).status,404);
  assert.equal(await file(b,id),404);
  db.prepare('UPDATE '+table+' SET '+column+'=0 WHERE id=?').run(key);
  assert.equal(await file(b,id),200);
 }
 db.prepare('UPDATE profile_posts SET story_expires=? WHERE id=?').run(Date.now(),story.id);
 for(const viewer of [a,b]){
  assert.equal(await file(viewer,id),404);
  assert.deepEqual((await api(viewer,'/stories')).data,[]);
  assert.equal((await api(viewer,'/stories/'+story.id+'/seen',{})).status,404);
 }
 assert.equal(expireStories(db),1);
 assert.equal(expireStories(db),0);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM story_recipients').get().n,0);
 const old=db.prepare('SELECT * FROM profile_posts WHERE id=?').get(story.id);
 assert.equal(old.text,'');assert.equal(old.attachment_id,null);
 assert.equal(await file(a,id),404);
 db.prepare('UPDATE attachments SET created_at=0 WHERE id=?').run(id);
 await upload();
 assert.ok(!existsSync(join(uploads,id)));
 assert.equal(db.prepare('SELECT COUNT(*) n FROM story_files').get().n,0);
});

test('Story audiences are atomic, unique direct peers with bounded size, media, text and hourly rate',async t=>{
 const {a,b,c,api,db,payload,upload}=await fixture(t);
 for(const recipients of [[],[a.user.id],[b.user.id,b.user.id],[0],['1'],Array.from({length:101},(_,i)=>i+1)]){
  assert.equal((await api(a,'/stories',payload({recipients}))).status,400);
 }
 assert.equal((await api(a,'/stories',payload({text:' '}))).status,400);
 assert.equal((await api(a,'/stories',payload({text:'я'.repeat(1001)}))).status,400);
 assert.equal((await api(a,'/stories',payload({attachment_id:await upload(b)}))).status,400);
 assert.equal((await api(a,'/stories',payload({attachment_id:await upload(a,Buffer.from('This is not a PNG'))}))).status,400);
 const data=payload({recipients:[b.user.id,c.user.id]});
 assert.equal((await api(a,'/stories',data)).status,403);
 assert.equal(db.prepare('SELECT COUNT(*) n FROM profile_posts').get().n,0);
 await api(a,'/chats',{user_id:c.user.id});
 const row=await api(a,'/stories',data);
 assert.equal(row.status,201);
 assert.equal((await api(a,'/stories',{...data,recipients:[...data.recipients].reverse()})).data.id,row.data.id);
 for(const viewer of [a,b,c])assert.equal((await api(viewer,'/stories')).data.length,1);
 for(let i=1;i<20;i++)assert.equal((await api(a,'/stories',payload())).status,201);
 assert.equal((await api(a,'/stories',payload())).status,429);
 assert.equal((await api(a,'/stories',data)).status,200);
});
