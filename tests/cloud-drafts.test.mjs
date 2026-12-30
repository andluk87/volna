import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

const empty={version:0,text:'',emoji_entities:[]};
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'volna-cloud-draft-'));
  let app,base;
  const start=async()=>{
    app=createApp({database:join(dir,'test.db'),uploads:join(dir,'uploads')});
    await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
    base='http://127.0.0.1:'+app.server.address().port+'/api';
  };
  t.after(async()=>{try{if(app)await app.close();}finally{await rm(dir,{recursive:true,force:true});}});
  await start();
  const login=async(username,action='register')=>(await fixtureFetch(base+'/'+action,{
    method:'POST',body:JSON.stringify({username})})).json();
  const a=await login('draft_alice'),b=await login('draft_boris'),c=await login('draft_carol');
  const headers=account=>({'Content-Type':'application/json',Authorization:'Bearer '+(account?.token||'')});
  async function send(account,path,data,status=200){
    const res=await fetch(base+path,{method:data===undefined?'GET':'POST',headers:headers(account),body:JSON.stringify(data)});
    const row=await res.json();
    assert.equal(res.status,status,path+' '+(row.error||''));
    if(path.endsWith('/draft')&&res.ok)assert.match(res.headers.get('cache-control'),/no-store/);
    return row;
  }
  const chat=(await send(a,'/chats',{user_id:b.user.id})).id;
  const path='/chats/'+chat;
  const draft=(user,data,status)=>send(user,path+'/draft',data,status);
  async function events(account){
    const response=await fetch(base+'/events',{headers:headers(account),signal:AbortSignal.timeout(8000)});
    assert.equal(response.status,200);
    const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer='';
    async function read(type){
      for(;;){
        while(!buffer.includes('\n\n')){
          const {value,done}=await reader.read();
          assert.equal(done,false);buffer+=value;
        }
        const at=buffer.indexOf('\n\n'),line=buffer.slice(0,at);buffer=buffer.slice(at+2);
        if(!line.startsWith('data: '))continue;
        const event=JSON.parse(line.slice(6));
        if(event.type===type)return event;
      }
    }
    await read('ready');
    return {read:()=>read('draft'),close:()=>reader.cancel()};
  }
  return {a,b,c,chat,path,draft,send,events,login,db:app.db,restart:async()=>{await app.close();app=null;await start();}};
}

test('draft sync is per account and chat, atomic across sessions, and survives a restart',async t=>{
  const {a,b,c,draft,send,login,restart}=await fixture(t);
  const desktop=await login('draft_alice','login');
  await draft(null,undefined,401);
  await draft(c,undefined,404);
  await draft(c,{...empty,text:'foreign'},404);
  assert.deepEqual(await draft(desktop),empty);
  const pending={...empty,text:'  Привет\n🌊  '};
  const first=await draft(a,pending);
  assert.deepEqual(first,{...pending,version:1});
  assert.deepEqual(await draft(desktop,pending),first);
  assert.deepEqual(await draft(desktop),first);
  assert.deepEqual(await draft(b),empty);
  const other=(await send(a,'/chats',{user_id:c.user.id})).id;
  assert.deepEqual(await send(a,'/chats/'+other+'/draft'),empty);
  const conflict=await draft(desktop,{...empty,text:'устарел'},409);
  assert.ok(!JSON.stringify(conflict).includes('Привет'));
  await restart();
  assert.deepEqual(await draft(a),first);
  const cleared=await draft(desktop,{...empty,version:1});
  assert.deepEqual(cleared,{...empty,version:2});
  await draft(a,{...pending,version:1},409);
  assert.deepEqual(await draft(a),cleared);
});

test('draft events invalidate only owner sessions and never carry draft text',async t=>{
  const {a,b,chat,draft,events}=await fixture(t);
  const alice=await events(a),bob=await events(b);
  try{
    await draft(a,{...empty,text:'секрет'});
    await draft(b,{...empty,text:'личное'});
    for(const [reader,user] of [[alice,a],[bob,b]]){
      assert.deepEqual(await reader.read(),{type:'draft',user_id:user.user.id,chat_id:chat});
    }
  }finally{await Promise.all([alice.close(),bob.close()]);}
});

test('draft permissions, member cleanup, TTL and explicit history deletion',async t=>{
  const {a,b,chat,path,draft,db,send}=await fixture(t);
  const pending={...empty,text:'резерв'};
  await draft(a,pending);
  await draft(b,pending);
  db.prepare('UPDATE chats SET admin_locked=1 WHERE id=?').run(chat);
  await draft(a,undefined,403);
  await draft(b,{...empty,version:1},403);
  db.prepare('UPDATE chats SET admin_locked=0 WHERE id=?').run(chat);
  await send(a,path+'/clear-history',{});
  assert.deepEqual(await draft(a),{...empty,version:2});
  assert.equal((await draft(b)).text,pending.text);
  await draft(a,{...pending,version:2});
  await send(a,path+'/delete-chat',{});
  assert.deepEqual(await draft(a),{...empty,version:4});
  db.prepare('UPDATE cloud_drafts SET updated_at=1 WHERE user_id=?').run(b.user.id);
  assert.deepEqual(await draft(b),{...empty,version:2});
  await draft(b,{...pending,version:1},409);
  db.prepare('DELETE FROM members WHERE user_id=? AND chat_id=?').run(b.user.id,chat);
  await draft(b,undefined,404);
  assert.equal(db.prepare('SELECT 1 FROM cloud_drafts WHERE user_id=? AND chat_id=?').get(b.user.id,chat),undefined);
});

test('draft text and custom emoji use message permissions and canonical offsets',async t=>{
  const {a,b,draft,db}=await fixture(t);
  const file='c'.repeat(48),pack='b'.repeat(32),id='a'.repeat(32);
  db.prepare('INSERT INTO attachments(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)')
    .run(file,a.user.id,'icon.png','image/png',50,Date.now());
  db.prepare('INSERT INTO expression_packs(id,owner_id,title,kind,public,created) VALUES(?,?,?,?,?,?)')
    .run(pack,a.user.id,'Private','emoji',0,Date.now());
  db.prepare('INSERT INTO expression_items(id,pack_id,attachment_id,label,keywords,fallback,position) VALUES(?,?,?,?,?,?,?)')
    .run(id,pack,file,'wave','','🌊',0);
  const entity={id,start:1,length:2};
  const pending={...empty,text:' 🌊',emoji_entities:[entity]};
  for(const bad of [{version:-1},{version:0.1},{version:'0'},{text:null},{text:'я'.repeat(4001)},
    {text:'bad\u0000text'},{text:'\ud83d'},{user_id:b.user.id},{attachment_id:file},{reply_to:1},
    {emoji_entities:'bad'},{emoji_entities:[{...entity,start:2}]},{emoji_entities:[{...entity,length:1}]},
    {emoji_entities:[entity,entity]},{emoji_entities:[{...entity,attachment_id:file}]}]){
    await draft(a,{...pending,...bad},400);
  }
  await draft(b,pending,400);
  const created=await draft(a,pending);
  assert.deepEqual(created,{...pending,version:1,emoji_entities:[{...entity,attachment_id:file,mime:'image/png'}]});
  assert.deepEqual(await draft(a),created);
  db.prepare("UPDATE expression_packs SET status='blocked' WHERE id=?").run(pack);
  assert.deepEqual(await draft(a),{...empty,version:1,text:pending.text});
  assert.equal((await draft(a,{version:1,text:'я'.repeat(4000)})).text.length,4000);
});
