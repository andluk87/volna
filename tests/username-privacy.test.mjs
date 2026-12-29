import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createApp} from './phone-fixture.mjs';
import {availableUsername} from '../server/usernames.mjs';

async function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'volna-private-usernames-'));
  let app,api;
  async function restart(){
    if(app)await app.close();
    app=createApp({database:join(dir,'db'),uploads:join(dir,'uploads')});
    await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
    api='http://127.0.0.1:'+app.server.address().port+'/api';
  }
  t.after(async()=>{await app?.close();rmSync(dir,{recursive:true,force:true});});
  await restart();
  async function call(path,token,data,status=200){
    const res=await fetch(api+path,{method:data===undefined?'GET':'POST',body:JSON.stringify(data),
      headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})}});
    const result=await res.json();
    assert.equal(res.status,status,path+' '+JSON.stringify(result));
    return result;
  }
  async function challenge(phone,token){
    app.testAdvance();
    const path=token?'/auth/phone/change':'/auth/sms';
    const {sms_session_id}=await call(path+'/request',token,{phone});
    const code=app.testSent.get(sms_session_id);
    return (status=200)=>call(path+'/verify',token,{sms_session_id,code},status);
  }
  const login=async phone=>(await challenge(phone))();
  return {get db(){return app.db;},call,login,challenge,restart};
}

test('migration replaces phone defaults and custom aliases exposing the entire owner phone, preserving contacts and sessions',async t=>{
  const f=await fixture(t),{call,login}=f;
  const a=await login('+79001300001'),b=await login('+79001300002'),c=await login('+79001300003');
  const first=a.user.phone.slice(1),second=b.user.phone.slice(1)+'_12';
  // Simulate a database whose previous phone migration completed already.
  const rename=f.db.prepare('UPDATE users SET username=? WHERE id=?');
  rename.run(first,a.user.id);
  rename.run(second,b.user.id);
  rename.run('individual_2020',c.user.id);
  const add=f.db.prepare('INSERT INTO users(username,name,phone) VALUES(?,?,?)');
  const custom=add.run('79001300004_work','Мария','+79001300004').lastInsertRowid;
  const formatted=add.run('nick7_900_1300007','Таня','+79001300007').lastInsertRowid;
  add.run('nickname_1300008','Максим','+79001300008');
  add.run('79001300009_1','Игорь','+79001300005');
  add.run('u1234567890abcdef','Ольга','+79001300006');
  add.run('deleted_4444444444','Удалённый пользователь','deleted:4444444444');
  add.run('volna_groups_433','Группы','service:groups');
  f.db.prepare('UPDATE users SET admin_blocked=1 WHERE id=?').run(b.user.id);
  const stable=()=>f.db.prepare('SELECT id,username,phone FROM users WHERE id NOT IN (?,?,?,?) ORDER BY id').all(a.user.id,b.user.id,custom,formatted);
  const snapshot=stable();
  const linked=await call('/contacts/link',c.token,{user_id:a.user.id});
  const oldBook=await call('/contacts/book',c.token);
  const {id:chat}=await call('/chats',c.token,{user_id:a.user.id});
  const message=await call('/chats/'+chat+'/messages',a.token,{text:'До перехода',client_id:crypto.randomUUID()},201);
  await f.restart();
  assert.deepEqual(stable(),snapshot);
  for(const id of [custom,formatted]){
    assert.match(f.db.prepare('SELECT username FROM users WHERE id=?').get(id).username,/^user_[a-z]{12}$/);
  }
  const me=await call('/me',a.token);
  assert.equal(me.id,a.user.id);
  assert.equal(me.phone,a.user.phone);
  assert.match(me.username,/^user_[a-z]{12}$/);
  const blocked=f.db.prepare('SELECT username,username_normalized FROM users WHERE id=?').get(b.user.id);
  assert.match(blocked.username,/^user_[a-z]{12}$/);
  assert.equal(blocked.username,blocked.username_normalized);
  assert.notEqual(blocked.username,me.username);
  const book=await call('/contacts/book?since='+oldBook.version,c.token);
  assert.equal(book.contacts.length,1);
  assert.equal(book.contacts[0].contact_id,linked.contact_id);
  assert.equal(book.contacts[0].user.username,me.username);
  assert.deepEqual(book.contacts[0].phone_numbers,[]);
  const [history]=await call('/chats/'+chat+'/messages',c.token);
  assert.equal(history.id,message.id);
  assert.equal(history.sender_username,me.username);
  const [direct]=await call('/chats',c.token);
  assert.equal(direct.username,me.username);
  for(const old of [first,second,'79001300004_work','nick7_900_1300007','deleted_4444444444']){
    await call('/public/users/'+old,null,undefined,404);
    await call('/public/users/'+old+'/avatar',null,undefined,404);
  }
  for(const profile of [await call('/public/users/'+me.username),await call('/users/'+a.user.id,c.token)]){
    assert.equal(profile.username,me.username);
    assert.equal(profile.phone,undefined);
    assert.ok(!JSON.stringify(profile).includes(first));
  }
  assert.deepEqual(await call('/users?q=@'+first,c.token),[]);
  await f.restart();
  assert.equal((await call('/me',a.token)).username,me.username);
  assert.equal((await call('/contacts/book',c.token)).version,book.version);
  assert.deepEqual(f.db.prepare('PRAGMA foreign_key_check').all(),[]);
});

test('registration retries a case-insensitive alias collision including inactive accounts',async t=>{
  const {db}=await fixture(t);
  db.prepare('INSERT INTO users(username,name,phone,admin_blocked) VALUES(?,?,?,1)').run('USER_AAAAAAAAAAAA','Удалён','deleted:123456');
  let count=0;
  assert.equal(availableUsername(db,()=>count++<12?0:1),'user_bbbbbbbbbbbb');
});

test('phone discovery stays private and changing a number preserves neutral or chosen usernames',async t=>{
  const {call,login,challenge}=await fixture(t);
  const a=await login('+79001112233'),b=await login('+79001112234');
  const changed=await (await challenge('+79001112235',a.token))();
  assert.equal(changed.user.username,a.user.username);
  assert.equal(changed.user.profile_url,a.user.profile_url);
  assert.equal((await login(changed.user.phone)).user.id,a.user.id);
  const lookup=phone=>call('/users/search?q='+encodeURIComponent(phone),b.token);
  assert.deepEqual((await lookup(a.user.phone)).users,[]);
  assert.equal((await lookup(changed.user.phone)).users[0].username,a.user.username);
  await call('/contacts/settings',a.token,{discovery:'nobody'});
  assert.deepEqual((await lookup(changed.user.phone)).users,[]);
  await call('/users/me/username',a.token,{username:'chosen_name'});
  const next=await (await challenge('+79001112236',a.token))();
  assert.equal(next.user.username,'chosen_name');
  assert.deepEqual((await lookup(next.user.phone)).users,[]);
  const [profile]=(await lookup('@chosen_name')).users;
  assert.equal(profile.id,a.user.id);
  assert.equal(profile.phone,undefined);
});

test('own phone cannot be made public via onboarding, username edits, suggestions or a later phone change',async t=>{
  const {call,login,challenge}=await fixture(t);
  const a=await login('+79001300001'),b=await login('+79001300002');
  const names={first_name:'Юрий',last_name:'Иванов'};
  for(const username of ['79001300001_1','@name79001300001','7_900_130_00_01']){
    const check=await call('/users/username/check?username='+username,a.token);
    assert.equal(check.valid,false);
    assert.deepEqual(check.suggestions,[]);
    await call('/users/me/username',a.token,{username},400);
    await call('/users/me/onboarding',a.token,{...names,username},400);
  }
  assert.equal((await call('/me',a.token)).username,a.user.username);
  const nick='name7900130000';
  await call('/users/me/username',b.token,{username:nick});
  const {suggestions}=await call('/users/username/check?username='+nick,a.token);
  assert.ok(suggestions.length>0);
  assert.ok(!suggestions.includes(nick+'1'));
  const nextPhone='+79009998877',verify=await challenge(nextPhone,a.token);
  await call('/users/me/username',a.token,{username:'name79009998877'});
  assert.equal((await verify(409)).code,'PHONE_IN_USERNAME');
  assert.equal((await call('/me',a.token)).phone,a.user.phone);
  await call('/users/me/username',a.token,{username:'new_nick'});
  assert.equal((await verify()).user.username,'new_nick');
});

test('Windows code and approved QR survive username migration and return the same private profile',async t=>{
  const f=await fixture(t),{call}=f;
  const phone='+79001300988',mobile=await f.login(phone),id=mobile.user.id;
  f.db.prepare('UPDATE users SET username=? WHERE id=?').run(phone.slice(1),id);
  const client_secret='x'.repeat(43);
  const challenge=await call('/auth/desktop/request',null,{phone,request_id:crypto.randomUUID(),client_secret});
  const qr=await call('/auth/qr/request',null,{platform:'windows'});
  await call('/auth/qr/scan',mobile.token,{qr_text:qr.qr_text});
  await call('/auth/qr/confirm',mobile.token,{qr_text:qr.qr_text,approve:true});
  await f.restart();
  const me=await call('/me',mobile.token);
  assert.match(me.username,/^user_[a-z]{12}$/);
  const chat=f.db.prepare('SELECT chat_id FROM login_code_channels WHERE owner=?').get(id).chat_id;
  const history=()=>call('/chats/'+chat+'/messages',mobile.token);
  const code=(await history()).at(-1).text.match(/\b\d{6}\b/)?.[0];
  assert.ok(code);
  const byCode=await call('/auth/desktop/verify',null,{challenge_id:challenge.challenge_id,client_secret,code});
  const byQr=await call('/auth/qr/poll',null,{id:qr.id,poll_token:qr.poll_token});
  for(const session of [byCode,byQr]){
    assert.equal(session.platform,'windows');
    assert.equal(session.user.id,id);
    assert.equal(session.user.username,me.username);
    assert.equal(session.user.profile_url,me.profile_url);
  }
  const after=await history();
  assert.equal(after.filter(message=>message.text.includes('Вход с нового устройства')).length,2);
  assert.ok(!after[0].text.includes(code));
});
