import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {execFileSync,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {mkdtemp,rm,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createApp,fixtureFetch} from './phone-fixture.mjs';
import {initAdminSchema,readAdminSettings,validateAdminSettings} from '../server/admin-config.mjs';
import {photoPreviews} from '../server/photo-previews.mjs';

const MiB=1024*1024;
async function fixture(t,proxy=false){
  const uploads=await mkdtemp(join(tmpdir(),'volna-file-'));
  const app=createApp({database:':memory:',uploads});
  app.server.listen(0,'127.0.0.1');
  await once(app.server,'listening');
  const port=app.server.address().port;
  const direct='http://127.0.0.1:'+port+'/api';
  let base=direct,container;
  t.after(async()=>{
    if(container)spawnSync('docker',['rm','-f',container]);
    await app.close();await rm(uploads,{recursive:true,force:true});
  });
  const register=async username=>(await fixtureFetch(direct+'/register',{method:'POST',body:JSON.stringify({username})})).json();
  const sender=await register('sendfiles'),peer=await register('receivefiles');
  if(proxy){
    const conf=(await readFile('docker/nginx.conf','utf8')).replace('listen 80;','listen 127.0.0.1:18088;').replaceAll('server:3000','127.0.0.1:'+port);
    const config=join(uploads,'test.conf');
    await writeFile(config,conf);
    container=execFileSync('docker',['run','--rm','--detach','--network','host','-v',config+':/etc/nginx/conf.d/default.conf:ro','nginx:1.28-alpine'],{encoding:'utf8'}).trim();
    base='http://127.0.0.1:18088/api';
    for(let i=0;i<60;i++){
      if(await fetch(base+'/health').then(r=>r.ok,()=>false))break;
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    assert.equal((await fetch(base+'/health')).status,200);
  }
  const headers=user=>({Authorization:'Bearer '+user.token});
  const send=async(path,data)=>{const res=await fetch(base+path,{method:'POST',headers:{...headers(sender),'Content-Type':'application/json'},body:JSON.stringify(data)});assert.ok(res.ok,'failed '+path+' '+res.status);return res.json();};
  const upload=(body,mime='application/octet-stream',name='chat.bin')=>fetch(base+'/uploads',{method:'POST',headers:{...headers(sender),'Content-Type':mime,'X-File-Name':encodeURIComponent(name)},body,duplex:'half'});
  const chat=await send('/chats',{user_id:peer.user.id});
  const post=async file=>send('/chats/'+chat.id+'/messages',{text:'',attachment_id:file.id,client_id:randomUUID()});
  const get=(file,id,preview=false)=>fetch(base+'/files/'+file.id+'?message_id='+id+(preview?'&preview=1':''),{headers:headers(peer)});
  const gallery=async type=>(await fetch(base+'/chats/'+chat.id+'/media?type='+type,{headers:headers(peer)})).json();
  return {app,uploads,upload,post,get,send,gallery};
}

test('migrate the old ceiling once, preserving stricter upload limits and quotas',()=>{
  for(const [limit,quota,expected] of [[20,200,100],[20,42,42],[8,200,8]]){
    const db=new DatabaseSync(':memory:');
    try{
      db.exec('CREATE TABLE admin_config(id INTEGER PRIMARY KEY, value TEXT NOT NULL)');
      db.prepare('INSERT INTO admin_config VALUES(1,?)').run(JSON.stringify({upload_max_mb:limit,user_storage_mb:quota}));
      initAdminSchema(db);
      const settings=validateAdminSettings(readAdminSettings(db));
      assert.equal(settings.upload_max_mb,expected);
      assert.equal(settings.user_storage_mb,quota);
      assert.throws(()=>validateAdminSettings({...settings,upload_max_mb:101}));
      db.prepare('UPDATE admin_config SET value=?').run(JSON.stringify({...settings,upload_max_mb:20}));
      initAdminSchema(db);
      assert.equal(readAdminSettings(db).upload_max_mb,20);
    }finally{db.close();}
  }
});

test('chat files above 20 MiB stream intact through the upload and recipient download paths',async t=>{
  const proxy=process.env.VOLNA_TEST_NGINX==='1';
  const {app,uploads,upload,post,get}=await fixture(t,proxy);
  const bytes=(proxy?100:23)*MiB;
  const hash=createHash('sha256');
  const input=async function*(){
    for(let n=0;n<bytes/MiB;n++){
      const part=Buffer.alloc(MiB,n%251);hash.update(part);yield part;
    }
  };
  const response=await upload(input());
  assert.equal(response.status,201);
  const file=await response.json();
  assert.equal(file.size,bytes);
  const message=await post(file);
  const out=await get(file,message.id);
  assert.equal(out.status,200);
  assert.equal(Number(out.headers.get('content-length')),bytes);
  const received=createHash('sha256');
  for await(const part of out.body)received.update(part);
  assert.equal(received.digest('hex'),hash.digest('hex'));
  console.log('Verified upload, message and recipient download, bytes:',bytes,'nginx:',proxy);
  if(proxy){
    const tooBig=await upload(Buffer.alloc(100*MiB+1));
    assert.equal(tooBig.status,413);
    await tooBig.text();
    console.log('Verified nginx rejects 100 MiB + 1 byte');
  }
  app.db.prepare('INSERT OR REPLACE INTO admin_config VALUES(1,?)').run(JSON.stringify({upload_max_mb:1}));
  const rejected=await upload((async function*(){yield Buffer.alloc(MiB);yield Buffer.from([1]);})());
  assert.equal(rejected.status,413);
  assert.match((await rejected.json()).error,/1 МБ/);
  assert.equal(app.db.prepare('SELECT COUNT(*) AS n FROM attachments').get().n,1);
  assert.deepEqual((await readdir(uploads)).filter(f=>f.endsWith('.part')),[]);
});

test('thumbnail generation is shared, bounded and distinct from originals',async()=>{
  let count=0,active=0,peak=0;
  const previews=photoPreviews(async()=>{
    count++;peak=Math.max(peak,++active);
    await new Promise(resolve=>setTimeout(resolve,4));
    active--;return {mime:'image/jpeg',bytes:Buffer.alloc(5000)};
  });
  const file={id:'a',mime:'image/jpeg',size:MiB};
  await Promise.all(Array.from({length:6},()=>previews.get(file,'ignored')));
  assert.equal(count,1);
  await previews.get(file,'ignored');assert.equal(count,1);
  previews.forget('a');
  await Promise.all(['a','b','c','d'].map(id=>previews.get({...file,id},'ignored')));
  assert.equal(count,5);assert.equal(peak,2);
  assert.equal(await previews.get({...file,mime:'image/gif'},'ignored'),null);
  assert.equal(await previews.get({...file,size:123},'ignored'),null);
});

test('preview respects message ACL, keeps orientation and never replaces an original',async t=>{
  const hasPillow=spawnSync('python3',['-I','-c','from PIL import Image']).status===0;
  if(!hasPillow && process.env.VOLNA_TEST_NGINX!=='1'){t.skip('server container supplies python3-pil');return;}
  assert.ok(hasPillow);
  const {upload,get,post,send,gallery}=await fixture(t);
  const source=execFileSync('python3',['-I','-c',`import sys
from PIL import Image
im=Image.effect_noise((2560,1600),55).convert('RGB')
exif=im.getexif()
exif[274]=6
im.save(sys.stdout.buffer,format='JPEG',quality=90,exif=exif)`],{maxBuffer:10*MiB});
  const file=await (await upload(source,'image/jpeg','камера.jpg')).json();
  const message=await post(file);
  const response=await get(file,message.id,true);
  assert.equal(response.status,200);
  assert.equal(response.headers.get('x-volna-preview'),'1');
  assert.match(response.headers.get('access-control-expose-headers'),/X-Volna-Preview/i);
  const preview=Buffer.from(await response.arrayBuffer());
  assert.ok(preview.length<source.length/2);
  const size=execFileSync('python3',['-I','-c','import sys;from PIL import Image;print(Image.open(sys.stdin.buffer).size)'],{input:preview,encoding:'utf8'});
  assert.equal(size.trim(),'(600, 960)');
  console.log('Photo bytes: original',source.length,'preview',preview.length);
  // Identical JPEG bytes and extension, but the sender explicitly chose File.
  const document=await (await upload(source,'application/octet-stream','камера.jpg')).json();
  const card=await post(document);
  assert.equal(card.attachment.mime,'application/octet-stream');
  assert.equal(card.attachment.name,'камера.jpg');
  assert.equal(card.attachment.size,source.length);
  assert.deepEqual((await gallery('files')).map(row=>row.id),[card.id]);
  assert.deepEqual((await gallery('media')).map(row=>row.id),[message.id]);
  const download=await get(document,card.id,true);
  assert.equal(download.headers.has('x-volna-preview'),false);
  assert.equal(download.headers.get('content-type'),'application/octet-stream');
  assert.deepEqual(Buffer.from(await download.arrayBuffer()),source);
  const original=await get(file,message.id);
  assert.equal(original.headers.has('x-volna-preview'),false);
  assert.deepEqual(Buffer.from(await original.arrayBuffer()),source);
  assert.equal((await get(file,message.id+1,true)).status,404);
  await send('/messages/'+message.id+'/delete',{});
  assert.equal((await get(file,message.id,true)).status,404);
  const corrupt=Buffer.alloc(300*1024,27);
  const other=await (await upload(corrupt,'image/png')).json();
  const copy=await get(other,(await post(other)).id,true);
  assert.equal(copy.headers.has('x-volna-preview'),false);
  assert.deepEqual(Buffer.from(await copy.arrayBuffer()),corrupt);
});
