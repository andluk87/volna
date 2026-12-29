import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {request} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

async function fixture(t) {
  const uploads=mkdtempSync(join(tmpdir(),'volna-delivery-'));
  const pushes=[];
  const app=createApp({database:':memory:',uploads,pushSender:async(_,payload)=>pushes.push(JSON.parse(payload))});
  await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{await app.close();rmSync(uploads,{recursive:true,force:true});});
  const base=`http://127.0.0.1:${app.server.address().port}/api`;
  const headers=token=>({Authorization:'Bearer '+token,'Content-Type':'application/json'});
  async function api(token,path,data,status=200,method=data===undefined?'GET':'POST') {
    const response=await fixtureFetch(base+path,{method,headers:headers(token),body:JSON.stringify(data)});
    const result=await response.json();
    assert.equal(response.status,status,`${path}: ${JSON.stringify(result)}`);
    return result;
  }
  const a=await api('','/register',{username:'sender_one'});
  const b=await api('','/register',{username:'receiver_two'});
  const {id:chat}=await api(a.token,'/chats',{user_id:b.user.id});
  const send=(text,extra={})=>api(a.token,`/chats/${chat}/messages`,{client_id:randomUUID(),text,...extra},201);
  const schedule=extra=>api(a.token,`/chats/${chat}/scheduled`,{client_id:randomUUID(),schedule_at:Date.now()+60000,...extra},201);
  async function upload(name) {
    const response=await fetch(base+'/uploads',{method:'POST',headers:{...headers(a.token),'Content-Type':'image/png','X-File-Name':encodeURIComponent(name)},body:name});
    assert.equal(response.status,201);
    return response.json();
  }
  return {app,uploads,api,base,headers,a:a.token,b:b.token,receiver:b.user.id,chat,send,schedule,upload,pushes};
}

test('deleting one occurrence keeps its file for future deliveries and releases it on cancellation',async t=>{
  const {a,b,base,headers,chat,schedule,upload,api,uploads}=await fixture(t);
  const file=await upload('картинка.png');
  const job=await schedule({attachment_id:file.id,repeat:'daily',time_zone:'UTC'});
  const fileUrl=base+'/files/'+file.id;
  for(let i=0;i<2;i++){
    await api(a,`/scheduled/${job.id}/send`,{});
    const message=(await api(b,`/chats/${chat}/messages`)).at(-1);
    assert.equal(message.attachment.id,file.id);
    assert.equal(await (await fetch(fileUrl,{headers:headers(b)})).text(),file.name);
    await api(a,`/messages/${message.id}/delete`,{});
    assert.equal((await fetch(fileUrl,{headers:headers(b)})).status,404);
    assert.equal((await fetch(fileUrl+'?message_id='+message.id,{headers:headers(a)})).status,404);
    assert.equal(await (await fetch(fileUrl,{headers:headers(a)})).text(),file.name);
  }
  await api(a,`/scheduled/${job.id}`,undefined,200,'DELETE');
  assert.equal(existsSync(join(uploads,file.id)),false);
  assert.equal((await fetch(fileUrl,{headers:headers(a)})).status,404);
});

test('only missing uploads signal expiry for text, album and scheduled sends',async t=>{
  const {app,a,b,chat,upload,api}=await fixture(t);
  const expired=await upload('expired.png');
  app.db.prepare('UPDATE attachments SET created_at=? WHERE id=?').run(Date.now()-2*86400000,expired.id);
  const fresh=await upload('active.png'); // runs the 24-hour collector
  const other=await upload('other.png'),blocked=await upload('blocked.png');
  app.db.prepare('UPDATE attachments SET admin_blocked=1 WHERE id=?').run(blocked.id);
  const check=async (target,token,file,status,isExpired)=>{
    const data={client_id:randomUUID(),text:'Повтор',schedule_at:Date.now()+60000};
    if(target==='album')data.attachment_ids=[fresh.id,file.id];
    else data.attachment_id=file.id;
    const result=await api(token,`/chats/${chat}/${target}`,data,status);
    assert.equal(result.code,isExpired?'UPLOAD_EXPIRED':undefined);
  };
  for(const [target,missing,denied] of [['messages',404,404],['album',400,404],['scheduled',403,403]]){
    await check(target,a,expired,missing,true);
    await check(target,a,blocked,denied,false);
    await check(target,b,other,403,false);
  }
  assert.deepEqual(await api(a,`/chats/${chat}/messages`),[]);
  assert.deepEqual(await api(a,`/chats/${chat}/scheduled`),[]);
});

test('send now reports a deleted reply target and keeps a failed job, without a false success',async t=>{
  const {a,chat,api,send,schedule}=await fixture(t);
  const original=await send('Исходное');
  const job=await schedule({text:'Отложенный ответ',reply_to:original.id});
  await api(a,`/messages/${original.id}/delete`,{});
  const failure=await api(a,`/scheduled/${job.id}/send`,{},400);
  const [retained]=await api(a,`/chats/${chat}/scheduled`);
  assert.equal(retained.status,'failed');
  assert.equal(retained.error,failure.error);
  assert.equal(retained.due,job.due);
  assert.equal((await api(a,`/chats/${chat}/messages`)).length,1);
});

test('scheduled album keeps the original order in the queue and applies its effect only to the caption',async t=>{
  const {a,b,chat,api,upload,schedule}=await fixture(t);
  const files=[await upload('1.png'),await upload('2.png')].sort((a,b)=>a.id>b.id?-1:1);
  const ids=files.map(f=>f.id);
  const job=await schedule({text:'Альбом',effect:'🔥',attachment_ids:ids});
  const [queued]=await api(a,`/chats/${chat}/scheduled`);
  assert.deepEqual(queued.attachments.map(f=>f.id),ids);
  await api(a,`/scheduled/${job.id}/send`,{});
  const album=await api(b,`/chats/${chat}/messages`);
  assert.deepEqual(album.map(m=>m.attachment.id),ids);
  assert.deepEqual(album.map(m=>m.effect),['🔥',null]);
});

test('retrying an album after clearing history does not restore old messages',async t=>{
  const {a,b,chat,api,upload}=await fixture(t);
  const files=[await upload('1.png'),await upload('2.png')];
  const payload={text:'Старый альбом',client_id:randomUUID(),attachment_ids:files.map(f=>f.id)};
  const path=`/chats/${chat}/album`;
  const sent=await api(a,path,payload,201);
  assert.deepEqual(await api(a,path,payload),sent);
  await api(a,`/chats/${chat}/clear-history`,{});
  assert.equal((await api(a,path,payload,409)).code,'HISTORY_CLEARED');
  assert.deepEqual(await api(a,`/chats/${chat}/messages`),[]);
  assert.equal((await api(b,`/chats/${chat}/messages`)).length,2);
});

test('global search matches attachment names, respects history and ignores deleted chats',async t=>{
  const {a,b,chat,app,api,upload,send}=await fixture(t);
  const text=await send('Календарь');
  const file=await upload('Отчёт за май.png');
  const image=await send('',{attachment_id:file.id});
  assert.deepEqual((await api(a,'/search/messages?q=ОТЧЁТ')).map(m=>m.id),[image.id]);
  assert.deepEqual(await api(a,'/search/messages?q=отчёт&before='+image.id),[]);
  await api(b,`/chats/${chat}/clear-history`,{});
  assert.deepEqual(await api(b,'/search/messages?q=отчёт'),[]);
  app.db.prepare('UPDATE chats SET admin_deleted=1 WHERE id=?').run(chat);
  assert.deepEqual(await api(a,'/search/messages?q=Календарь'),[]);
  assert.deepEqual(await api(a,'/search/messages?q=отчёт'),[]);
  app.db.prepare('UPDATE chats SET admin_deleted=0 WHERE id=?').run(chat);
  assert.deepEqual((await api(a,'/search/messages?q=календарь')).map(m=>m.id),[text.id]);
});

test('forum and per-topic search match only available attachment names',async t=>{
  const {a,api,app,upload}=await fixture(t);
  const {id:group}=await api(a,'/communities',{kind:'group',title:'Проекты',client_id:randomUUID()},201);
  const {id:topic}=await api(a,`/groups/${group}/topics`,{name:'Договоры'},201);
  const file=await upload('Документ.png');
  const msg=await api(a,`/chats/${topic}/messages`,{text:'Просмотр',client_id:randomUUID(),attachment_id:file.id},201);
  const paths=[`/chats/${group}/messages?forum=1&q=документ`,`/chats/${topic}/search?q=документ`,'/search/messages?q=документ'];
  for(const path of paths)assert.deepEqual((await api(a,path)).map(m=>m.id),[msg.id]);
  app.db.prepare('UPDATE attachments SET admin_blocked=1 WHERE id=?').run(file.id);
  for(const path of paths)assert.deepEqual(await api(a,path),[]);
});

test('queued push notifications recheck silent mode and removed chats before delivery',async t=>{
  const {a,b,api,app,receiver,pushes}=await fixture(t);
  const {id:group}=await api(a,'/communities',{kind:'group',title:'Собрания',client_id:randomUUID()},201);
  await api(a,`/communities/${group}/add`,{user_id:receiver});
  const {id:topic}=await api(a,`/groups/${group}/topics`,{name:'График'},201);
  app.db.prepare(`INSERT INTO push_subscriptions(id,user_id,session_token,subscription,preview,created_at)
    SELECT 'mock',user_id,token,'{}',1,? FROM sessions WHERE user_id=? LIMIT 1`).run(Date.now(),receiver);
  const drain=async()=>{
    assert.equal(app.db.prepare('UPDATE push_jobs SET next_at=0').run().changes,1);
    await app.push.drain();
  };
  await api(a,`/chats/${topic}/messages`,{client_id:randomUUID(),text:'Встреча в пятницу'},201);
  await api(b,`/groups/${group}/topics/${group}/notifications`,{mode:'silent'});
  await drain();
  assert.equal(pushes.length,1);
  assert.equal(pushes[0].silent,true);
  await api(a,`/chats/${topic}/messages`,{client_id:randomUUID(),text:'Встреча перенесена'},201);
  app.db.prepare('UPDATE chats SET admin_deleted=1 WHERE id=?').run(topic);
  await drain();
  assert.equal(pushes.length,1);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS count FROM push_jobs').get().count,0);
});

test('clearing history hides quoted text in events and reaction responses as well as messages',async t=>{
  const {b,base,headers,chat,api,send}=await fixture(t);
  const original=await send('Старая цитата');
  await api(b,`/chats/${chat}/clear-history`,{});
  const stream=await fetch(base+'/events',{headers:headers(b),signal:AbortSignal.timeout(5000)});
  const reader=stream.body.pipeThrough(new TextDecoderStream()).getReader();
  try {
    const reply=await send('Новый ответ',{reply_to:original.id,reply_quote:{text:original.text,offset:0}});
    let buffer='',event;
    do{
      const {value,done}=await reader.read();
      assert.equal(done,false);
      buffer+=value;
      const parts=buffer.split('\n\n');
      buffer=parts.pop();
      event=parts.filter(s=>s.startsWith('data: ')).map(s=>JSON.parse(s.slice(6))).find(e=>e.message?.id===reply.id);
    }while(!event);
    const reacted=await api(b,`/messages/${reply.id}/react`,{emoji:'👍',active:true});
    for(const result of [event.message,reacted,await api(b,`/messages/${reply.id}`)]){
      assert.equal(result.reply,null);
      assert.equal(result.reply_to,null);
      assert.equal(result.reply_quote,null);
    }
  }finally{await reader.cancel();}
});

test('a message keeps UTF-8 characters split across HTTP chunks',async t=>{
  const {a,base,headers,chat,app}=await fixture(t);
  const text='Привет 👋, мир!';
  const body=Buffer.from(JSON.stringify({text,client_id:randomUUID()}));
  const split=body.indexOf('👋')+2;
  const result=await new Promise((resolve,reject)=>{
    const req=request(base+`/chats/${chat}/messages`,{method:'POST',headers:headers(a)},async response=>{
      try{
        const chunks=[];
        for await(const chunk of response)chunks.push(chunk);
        resolve(JSON.parse(Buffer.concat(chunks).toString()));
      }catch(error){reject(error);}
    });
    req.on('error',reject);
    // Send the rest only after the server has seen the first portion of the emoji.
    app.server.prependOnceListener('request',incoming=>incoming.once('readable',()=>setImmediate(()=>req.end(body.subarray(split)))));
    req.write(body.subarray(0,split));
  });
  assert.equal(result.text,text);
});
