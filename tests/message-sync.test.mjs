import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp,fixtureFetch} from './phone-fixture.mjs';
import {changedHistory,applyHistoryChanges,merge} from '../client/src/message-sync.mjs';

test('Windows and Android reconcile old polls, tasks, replies, pins, reactions, edits and cleared rows',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'volna-delta-'));
 let app,url;
 async function boot(){
  app=createApp({database:join(dir,'server.db'),uploads:dir});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  url='http://127.0.0.1:'+app.server.address().port+'/api';
 }
 t.after(async()=>{await app?.close();await rm(dir,{recursive:true,force:true});});
 await boot();
 async function post(user,path,body,status=200){
  const res=await fixtureFetch(url+path,{method:'POST',headers:{Authorization:'Bearer '+(user?.token||''),'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await res.json();
  if(user)assert.equal(res.status,status,path+' '+JSON.stringify(data).slice(0,120));
  return data;
 }
 const login=username=>post(null,'/register',{username});
 const [author,reader,other]=await Promise.all(['alice_delta','boris_delta','carol_delta'].map(login));
 const chat=(await post(author,'/chats',{user_id:reader.user.id})).id;
 const prefix='/chats/'+chat;
 const send=data=>post(author,prefix+'/messages',{client_id:randomUUID(),...data},201);
 const text=await send({text:'первая версия'});
 const quoted=await send({text:'ответ',reply_to:text.id,reply_quote:{text:'версия',offset:7}});
 const poll=await send({poll:{question:'Голосование',options:[{text:'А'},{text:'Б'}]}});
 const tasks=await send({checklist:{title:'Купить',items:[{text:'Хлеб'}]}});
 const rows=[text,quoted,poll,tasks];
 const load=(id,versions)=>post(reader,'/chats/'+id+'/changes',{versions});
 const snapshot=()=>changedHistory(rows,load,()=>false);
 assert.equal((await snapshot()).updates.size,0);
 const mutate=(user,row,action,data)=>post(user,'/messages/'+row.id+'/'+action,data);
 await mutate(reader,poll,'vote',{option:1});
 await mutate(reader,tasks,'check',{item:0,done:true});
 await mutate(author,text,'edit',{text:'обновлено'});
 await mutate(reader,text,'react',{emoji:'🔥',active:true});
 await mutate(author,tasks,'pin',{pinned:true});
 await app.close();app=null;await boot();
 const delta=await snapshot();
 assert.equal(delta.updates.size,4);
 const current=applyHistoryChanges(rows,delta);
 assert.equal(current[0].text,'обновлено');
 assert.equal(current[0].reactions[0].emoji,'🔥');
 assert.equal(current[1].reply.text,'версия');
 assert.deepEqual(current[2].poll.options[1].voters,[reader.user.id]);
 assert.equal(current[3].checklist.items[0].done,true);
 assert.equal(current[3].pinned,true);
 assert.equal((await changedHistory(current,load,()=>false)).updates.size,0);
 const pinned=current[3];
 const unpinned=await mutate(author,tasks,'pin',{pinned:false});
 assert.equal(merge([unpinned],[pinned])[0].pinned,false);
 assert.equal(applyHistoryChanges([unpinned],delta)[0].pinned,false);
 await mutate(author,text,'delete',{});
 const after=await changedHistory(current,load,()=>false);
 assert.ok(after.updates.get(text.id).deleted_at);
 assert.equal(after.updates.get(quoted.id).reply.deleted,true);
 assert.equal(after.updates.get(quoted.id).reply.quote,null);
 assert.equal(applyHistoryChanges([pinned],after,true).length,0);
 await post(other,prefix+'/changes',{versions:[[text.id,0]]},404);
 for(const versions of [null,[],[[1]],[[1,0],[1,1]],[[1,-2]],[['1',1]],Array(1001).fill([1,1])]){
  await post(reader,prefix+'/changes',{versions},400);
 }
 app.db.prepare('INSERT OR REPLACE INTO chat_visibility(user_id,chat_id,hidden_before) VALUES(?,?,?)').run(reader.user.id,chat,poll.id);
 const limited=await snapshot();
 assert.deepEqual([...limited.removed],[text.id,quoted.id,poll.id]);
 assert.deepEqual(applyHistoryChanges(rows,limited).map(m=>m.id),[tasks.id]);
});

test('Reconnect cursors cover large chat windows once and discard late results from previous accounts',async()=>{
 const rows=Array.from({length:1053},(_,i)=>({id:i+1,chat_id:i<1010?1:2,sync_revision:0}));
 const seen=new Set();
 const read=async(chat,versions)=>{
  assert.ok(versions.length<=1000);
  const updates=versions.slice(0,50).map(([id])=>{
   assert.ok(!seen.has(id));seen.add(id);
   return {id,chat_id:chat,sync_revision:2};
  });
  return {updates,more:versions.length>50,removed:[]};
 };
 const delta=await changedHistory([...rows,rows[0]],read,()=>false);
 assert.equal(delta.updates.size,rows.length);
 assert.ok(applyHistoryChanges(rows,delta).every(row=>row.sync_revision===2));
 let stale=false;
 assert.equal(await changedHistory(rows,async()=>{stale=true;return {updates:[],removed:[]};},()=>stale),null);
});
