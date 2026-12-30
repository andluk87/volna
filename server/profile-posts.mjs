import {closeSync,fstatSync,openSync,readSync} from 'node:fs';
import {join} from 'node:path';
const fail=(status,message)=>Object.assign(new Error(message),{status});
const storyLifetime=86400000;
function transaction(db,fn){
 db.exec('BEGIN IMMEDIATE');
 try{const value=fn();db.exec('COMMIT');return value;}
 catch(error){db.exec('ROLLBACK');throw error;}
}

// Approval is stored per recipient and tied to the original direct conversation.
// Recheck membership, moderation and the clock on every list and file request.
const storyAccess=`p.story_expires>? AND p.deleted=0 AND p.archived=0 AND u.admin_blocked=0
 AND (p.attachment_id IS NULL OR EXISTS(
   SELECT 1 FROM attachments a WHERE a.id=p.attachment_id AND a.admin_blocked=0))
 AND (p.user_id=? OR EXISTS(
   SELECT 1 FROM story_recipients r JOIN chats c ON c.id=r.chat_id
   JOIN members owner ON owner.chat_id=c.id AND owner.user_id=p.user_id
   JOIN members viewer ON viewer.chat_id=c.id AND viewer.user_id=r.user_id
   WHERE r.story_id=p.id AND r.user_id=? AND c.kind='direct' AND c.admin_deleted=0))`;

// A reserved upload stays private after deletion, even if the filesystem
// collector has not yet run. Never fall through to the generic owner grant.
export function canReadStoryFile(db,id,uid){
 const story=db.prepare('SELECT story_id FROM story_files WHERE file=?').get(id);
 if(!story)return false;
 const visible=db.prepare(`SELECT 1 FROM profile_posts p JOIN users u ON u.id=p.user_id
   WHERE p.id=? AND p.attachment_id=? AND ${storyAccess}`).get(story.story_id,id,Date.now(),uid,uid);
 if(!visible)throw fail(404,'Файл недоступен');
 return true;
}

export function expireStories(db,now=Date.now()){
 if(!db.prepare('SELECT 1 FROM profile_posts WHERE deleted=0 AND story_expires<=? LIMIT 1').get(now))return 0;
 return transaction(db,()=>{
  db.prepare('DELETE FROM story_recipients WHERE story_id IN (SELECT id FROM profile_posts WHERE deleted=0 AND story_expires<=?)').run(now);
  return db.prepare("UPDATE profile_posts SET deleted=1,text='',attachment_id=NULL WHERE deleted=0 AND story_expires<=?").run(now).changes;
 });
}

function installStories(db){
 transaction(db,()=>{
  if(!db.prepare('PRAGMA table_info(profile_posts)').all().some(column=>column.name==='story_expires')){
   db.exec('ALTER TABLE profile_posts ADD COLUMN story_expires INTEGER');
  }
  db.exec(`CREATE INDEX IF NOT EXISTS story_expiration ON profile_posts(story_expires) WHERE deleted=0 AND story_expires IS NOT NULL;
   CREATE TABLE IF NOT EXISTS story_recipients(
    story_id INTEGER NOT NULL REFERENCES profile_posts(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    chat_id INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
    PRIMARY KEY(story_id,user_id));
   CREATE INDEX IF NOT EXISTS stories_by_viewer ON story_recipients(user_id,story_id);
   CREATE TABLE IF NOT EXISTS story_files(
    file TEXT PRIMARY KEY REFERENCES attachments(id) ON DELETE CASCADE,
    story_id INTEGER NOT NULL UNIQUE REFERENCES profile_posts(id) ON DELETE CASCADE);`);
  if(!db.prepare('PRAGMA table_info(story_recipients)').all().some(column=>column.name==='seen_at')){
   db.exec('ALTER TABLE story_recipients ADD COLUMN seen_at INTEGER');
  }
 });
}

function validMedia(directory,attachment){
 let fd;
 try{
  fd=openSync(join(directory,attachment.id),'r');
  const bytes=Buffer.alloc(12);
  if(fstatSync(fd).size!==attachment.size||readSync(fd,bytes,0,12,0)!==12)return false;
  switch(attachment.mime){
   case 'image/png':return bytes.toString('hex',0,8)==='89504e470d0a1a0a';
   case 'image/jpeg':return bytes.toString('hex',0,3)==='ffd8ff';
   case 'image/webp':return bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
   case 'video/mp4':return bytes.toString('ascii',4,8)==='ftyp';
   case 'video/webm':return bytes.toString('hex',0,4)==='1a45dfa3';
   default:return false;
  }
 }catch{return false;}
 finally{if(fd!==undefined)closeSync(fd);}
}

function stories({db,uploads,auth,body,json,publish}){
 installStories(db);
 const visibleRows=`SELECT p.id,p.user_id,u.name,p.text,p.created,p.story_expires AS expires,
   CASE WHEN u.avatar_hidden=0 AND u.avatar_id IS NOT NULL THEN '/api/files/'||u.avatar_id END AS avatar_url,
   a.id AS file,a.name AS filename,a.mime,a.size
   FROM profile_posts p JOIN users u ON p.user_id=u.id
   LEFT JOIN attachments a ON a.id=p.attachment_id WHERE ${storyAccess}`;
 const serialize=({file,filename,mime,size,...row})=>({...row,attachment:file?{id:file,name:filename,mime,size}:null});
 const audience=id=>db.prepare('SELECT user_id FROM story_recipients WHERE story_id=? ORDER BY user_id').all(id).map(r=>r.user_id);
 function create(uid,data){
  const now=Date.now();
  const text=data.text===undefined?'':data.text;
  const file=data.attachment_id??null;
  if(typeof data.client_id!=='string'||!/^[a-zA-Z0-9-]{16,64}$/.test(data.client_id))throw fail(400,'Некорректный идентификатор истории');
  if(typeof text!=='string'||text.trim().length>1000||(!text.trim()&&!file))throw fail(400,'Введите до 1000 символов или выберите фото или видео');
  if(file!==null&&(typeof file!=='string'||!/^[a-f0-9]{48}$/.test(file)))throw fail(400,'Некорректное вложение');
  if(!Array.isArray(data.recipients)||!data.recipients.length||data.recipients.length>100||
     data.recipients.some(id=>!Number.isSafeInteger(id)||id<1||id===uid)||
     new Set(data.recipients).size!==data.recipients.length)throw fail(400,'Выберите от 1 до 100 собеседников');
  const recipients=[...data.recipients].sort((a,b)=>a-b);
  const old=db.prepare('SELECT * FROM profile_posts WHERE user_id=? AND client_id=?').get(uid,data.client_id);
  if(old){
   if(old.deleted||!old.story_expires||old.story_expires<=now||old.text!==text.trim()||old.attachment_id!==file||
      JSON.stringify(audience(old.id))!==JSON.stringify(recipients))throw fail(409,'Идентификатор уже использован');
   return {id:old.id,created:false};
  }
  if(db.prepare('SELECT COUNT(*) n FROM profile_posts WHERE user_id=? AND story_expires IS NOT NULL AND created>?').get(uid,now-3600000).n>=20)throw fail(429,'До 20 историй в час');
  const peer=db.prepare(`SELECT c.id FROM members m JOIN members v ON v.chat_id=m.chat_id
    JOIN chats c ON c.id=m.chat_id JOIN users u ON u.id=v.user_id
    WHERE m.user_id=? AND v.user_id=? AND c.kind='direct' AND c.admin_deleted=0 AND u.admin_blocked=0`);
  const chats=recipients.map(id=>peer.get(uid,id)?.id);
  if(chats.some(id=>!id))throw fail(403,'Выберите доступных собеседников из личных чатов');
  if(file){
   const attachment=db.prepare('SELECT * FROM attachments WHERE id=? AND owner_id=? AND admin_blocked=0').get(file,uid);
   if(!attachment||!['image/jpeg','image/webp','image/png','video/mp4','video/webm'].includes(attachment.mime)||
      attachment.size<1||attachment.size>20*1024*1024||!validMedia(uploads,attachment))throw fail(400,'Фото или видео до 20 МБ');
   if(db.prepare(`SELECT 1 WHERE EXISTS(SELECT 1 FROM messages WHERE attachment_id=?)
     OR EXISTS(SELECT 1 FROM users WHERE avatar_id=?)
     OR EXISTS(SELECT 1 FROM profile_posts WHERE attachment_id=?)
     OR EXISTS(SELECT 1 FROM story_files WHERE file=?)
     OR EXISTS(SELECT 1 FROM scheduled_files WHERE file=?)
     OR EXISTS(SELECT 1 FROM expression_items WHERE attachment_id=?)
     OR EXISTS(SELECT 1 FROM message_emoji WHERE attachment_id=?)`).get(file,file,file,file,file,file,file))throw fail(409,'Файл уже используется');
  }
  const id=Number(db.prepare(`INSERT INTO profile_posts(user_id,client_id,text,attachment_id,created,story_expires)
   VALUES(?,?,?,?,?,?)`).run(uid,data.client_id,text.trim(),file,now,now+storyLifetime).lastInsertRowid);
  if(file)db.prepare('INSERT INTO story_files(file,story_id) VALUES(?,?)').run(file,id);
  const store=db.prepare('INSERT INTO story_recipients(story_id,user_id,chat_id) VALUES(?,?,?)');
  recipients.forEach((recipient,index)=>store.run(id,recipient,chats[index]));
  return {id,created:true};
 }
 return async(req,res,url,uid)=>{
  res.setHeader('Cache-Control','private, no-store');
  if(url.pathname==='/api/stories'&&req.method==='GET'){
   // Never page a user's own active stories out of the deletion UI when
   // many peers publish at once. The hourly quota already limits this set.
   const now=Date.now();
   const own=db.prepare(`${visibleRows} AND p.user_id=? ORDER BY p.id DESC`).all(now,uid,uid,uid);
   const incoming=db.prepare(`${visibleRows}
    AND p.id IN (SELECT story_id FROM story_recipients WHERE user_id=?)
    ORDER BY p.id DESC LIMIT 200`).all(now,uid,uid,uid);
   const seen=new Set(db.prepare('SELECT story_id FROM story_recipients WHERE user_id=? AND seen_at IS NOT NULL').all(uid).map(r=>r.story_id));
   json(res,200,[...own,...incoming].map(row=>({...serialize(row),seen:row.user_id===uid||seen.has(row.id)})));
   return true;
  }
  if(url.pathname==='/api/stories'&&req.method==='POST'){
   const data=await body(req);auth(req);
   const result=transaction(db,()=>create(uid,data));
   const row=db.prepare(visibleRows+' AND p.id=?').get(Date.now(),uid,uid,result.id);
   if(!row)throw fail(404,'История недоступна');
   if(result.created)publish([uid,...data.recipients],{type:'stories',user_id:uid});
   json(res,result.created?201:200,{...serialize(row),seen:true});return true;
  }
  const view=url.pathname.match(/^\/api\/stories\/(\d+)\/seen$/);
  if(view&&req.method==='POST'){
   await body(req);auth(req);
   const id=Number(view[1]),now=Date.now();
   if(!Number.isSafeInteger(id)||id<1||!db.prepare(visibleRows+' AND p.id=?').get(now,uid,uid,id))
    throw fail(404,'История недоступна');
   const result=db.prepare('UPDATE story_recipients SET seen_at=? WHERE story_id=? AND user_id=? AND seen_at IS NULL').run(now,id,uid);
   // A user's other sessions need this state. Do not send read receipts to authors or peers.
   if(result.changes)publish([uid],{type:'story-seen',user_id:uid,story_id:id});
   json(res,200,{ok:true});return true;
  }
  const match=url.pathname.match(/^\/api\/stories\/(\d+)\/delete$/);
  if(match&&req.method==='POST'){
   await body(req);auth(req);
   const id=Number(match[1]);
   if(!Number.isSafeInteger(id)||id<1)throw fail(404,'История недоступна');
   const recipients=transaction(db,()=>{
    const changed=db.prepare("UPDATE profile_posts SET deleted=1,text='',attachment_id=NULL WHERE id=? AND user_id=? AND deleted=0 AND story_expires>?").run(id,uid,Date.now());
    if(!changed.changes)throw fail(404,'История недоступна');
    const ids=audience(id);
    db.prepare('DELETE FROM story_recipients WHERE story_id=?').run(id);
    return ids;
   });
   publish([uid,...recipients],{type:'stories',user_id:uid,deleted_story_id:id});
   json(res,200,{ok:true});return true;
  }
  return false;
 };
}

export function profilePosts({db,uploads,auth,body,json,userById,publish}){
 db.exec(`CREATE TABLE IF NOT EXISTS profile_posts(
  id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_id TEXT NOT NULL,text TEXT NOT NULL,attachment_id TEXT REFERENCES attachments(id),
  created INTEGER NOT NULL,archived INTEGER NOT NULL DEFAULT 0,deleted INTEGER NOT NULL DEFAULT 0,
  UNIQUE(user_id,client_id));CREATE INDEX IF NOT EXISTS profile_posts_owner ON profile_posts(user_id,archived,id);CREATE INDEX IF NOT EXISTS profile_posts_attachment ON profile_posts(attachment_id) WHERE deleted=0;`);
 const handleStories=stories({db,uploads,auth,body,json,publish});
 const view=({story_expires,...row})=>({...row,attachment:row.attachment_id?db.prepare('SELECT id,name,mime,size FROM attachments WHERE id=? AND admin_blocked=0').get(row.attachment_id)||null:null});
 const notify=uid=>publish([uid],{type:'profile-posts',user_id:uid});
 return async(req,res,url,uid)=>{
  if(url.pathname==='/api/stories'||url.pathname.startsWith('/api/stories/'))return handleStories(req,res,url,uid);
  const list=url.pathname.match(/^\/api\/users\/(\d+)\/posts$/);
  if(list&&req.method==='GET'){
   const owner=Number(list[1]),archive=url.searchParams.get('archive')==='1',before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);
   if(!Number.isSafeInteger(before)||before<1)throw fail(400,'Некорректный курсор');
   if(archive&&owner!==uid)throw fail(403,'Архив доступен только владельцу');
   if(!userById(owner)||db.prepare('SELECT admin_blocked FROM users WHERE id=?').get(owner)?.admin_blocked)throw fail(404,'Профиль недоступен');
   json(res,200,db.prepare('SELECT p.* FROM profile_posts p WHERE p.story_expires IS NULL AND p.user_id=? AND p.archived=? AND p.deleted=0 AND p.id<? AND (p.attachment_id IS NULL OR EXISTS(SELECT 1 FROM attachments a WHERE a.id=p.attachment_id AND a.admin_blocked=0)) ORDER BY p.id DESC LIMIT 30').all(owner,archive?1:0,before).map(view));return true;
  }
  if(url.pathname==='/api/posts'&&req.method==='POST'){
   const data=await body(req);auth(req);if(data.text!==undefined&&typeof data.text!=='string')throw fail(400,'Некорректный текст');const text=typeof data.text==='string'?data.text.trim():'',file=data.attachment_id??null;
   if(typeof data.client_id!=='string'||!/^[a-zA-Z0-9-]{16,64}$/.test(data.client_id)||text.length>4000||(!text&&!file))throw fail(400,'Введите текст до 4000 символов или выберите фото/видео');
   if(file!==null&&(typeof file!=='string'||!/^[a-f0-9]{48}$/.test(file)))throw fail(400,'Некорректное вложение');
   const old=db.prepare('SELECT * FROM profile_posts WHERE user_id=? AND client_id=?').get(uid,data.client_id);
   if(old){if(old.story_expires!==null||old.text!==text||old.attachment_id!==file)throw fail(409,'Идентификатор уже использован');if(old.deleted)throw fail(409,'Публикация уже удалена');json(res,200,view(old));return true;}
   if(file){const attachment=db.prepare('SELECT * FROM attachments WHERE id=? AND owner_id=? AND admin_blocked=0').get(file,uid);
    if(!attachment||!/^image\/(jpeg|png|webp)$|^video\/(mp4|webm)$/.test(attachment.mime)||attachment.size>20*1024*1024)throw fail(400,'Фото или видео до 20 МБ');
    if(db.prepare('SELECT 1 FROM story_files WHERE file=?').get(file)||db.prepare('SELECT 1 FROM messages WHERE attachment_id=?').get(file)||db.prepare('SELECT 1 FROM users WHERE avatar_id=?').get(file)||db.prepare('SELECT 1 FROM profile_posts WHERE attachment_id=? AND deleted=0').get(file))throw fail(409,'Файл уже используется');
   }
   if(db.prepare('SELECT COUNT(*) n FROM profile_posts WHERE user_id=? AND story_expires IS NULL AND created>?').get(uid,Date.now()-3600000).n>=20)throw fail(429,'До 20 публикаций в час');
   const id=db.prepare('INSERT INTO profile_posts(user_id,client_id,text,attachment_id,created) VALUES(?,?,?,?,?)').run(uid,data.client_id,text,file,Date.now()).lastInsertRowid;
   notify(uid);json(res,201,view(db.prepare('SELECT * FROM profile_posts WHERE id=?').get(id)));return true;
  }
  const action=url.pathname.match(/^\/api\/posts\/(\d+)\/(archive|delete)$/);
  if(action&&req.method==='POST'){
   const data=await body(req);auth(req);const row=db.prepare('SELECT * FROM profile_posts WHERE id=? AND user_id=? AND deleted=0 AND story_expires IS NULL').get(Number(action[1]),uid);if(!row)throw fail(404,'Публикация недоступна');
   if(action[2]==='archive'){if(typeof data.archived!=='boolean')throw fail(400,'Укажите состояние архива');db.prepare('UPDATE profile_posts SET archived=? WHERE id=?').run(data.archived?1:0,row.id);}
   else db.prepare('UPDATE profile_posts SET deleted=1,attachment_id=NULL,text=\'\' WHERE id=?').run(row.id);
   notify(uid);json(res,200,{ok:true});return true;
  }
  return false;
 };
}
