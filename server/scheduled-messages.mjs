import {randomUUID} from 'node:crypto';
import {repeatKinds,validTimeZone,nextRepeat} from '../shared/scheduled-time.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
export function scheduledMessages({db,member,canPublish,send,isOnline=()=>false,canSeePresence=()=>false,publish,releaseDeletedAttachment=()=>{},clock=Date.now}){
 db.exec(`CREATE TABLE IF NOT EXISTS scheduled_messages(id INTEGER PRIMARY KEY,sender INTEGER NOT NULL,chat_id INTEGER NOT NULL,payload TEXT NOT NULL,due INTEGER NOT NULL,when_online INTEGER NOT NULL DEFAULT 0,peer INTEGER,status TEXT NOT NULL DEFAULT 'pending',error TEXT,created INTEGER NOT NULL,client_id TEXT NOT NULL,UNIQUE(sender,client_id));
 CREATE INDEX IF NOT EXISTS scheduled_due ON scheduled_messages(status,due);
 CREATE TABLE IF NOT EXISTS scheduled_files(job INTEGER NOT NULL REFERENCES scheduled_messages(id) ON DELETE CASCADE,file TEXT NOT NULL REFERENCES attachments(id),PRIMARY KEY(job,file));
 CREATE INDEX IF NOT EXISTS scheduled_files_file ON scheduled_files(file);`);
 const storyFile=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='story_files'").get()
   ?db.prepare('SELECT 1 FROM story_files WHERE file=?'):null;
 const cols=new Set(db.prepare('PRAGMA table_info(scheduled_messages)').all().map(r=>r.name));
 for(const [name,type]of Object.entries({repeat_rule:'TEXT',occurrence:'INTEGER NOT NULL DEFAULT 0',initial_due:'INTEGER',request_key:'TEXT'}))if(!cols.has(name))db.exec(`ALTER TABLE scheduled_messages ADD COLUMN ${name} ${type}`);
 db.prepare('UPDATE scheduled_messages SET initial_due=due WHERE initial_due IS NULL').run();
 function rule(data,online){const kind=data.repeat??'never';if(!repeatKinds.includes(kind)||online&&kind!=='never')throw fail(400,'Некорректный режим повторения');if(kind==='never')return null;const zone=data.time_zone;if(!validTimeZone(zone))throw fail(400,'Выберите часовой пояс повторения');return JSON.stringify({kind,time_zone:zone});}
 function reusable(job){return new Set(db.prepare('SELECT file FROM scheduled_files WHERE job=?').all(job).map(r=>r.file));}
 function notify(uid){publish([uid],{type:'scheduled'});}
 function validate(chat,uid,payload,reuse=new Set()){
  if(db.prepare('SELECT admin_blocked FROM users WHERE id=?').get(uid)?.admin_blocked)throw fail(403,'Аккаунт заблокирован');
  member(chat,uid);canPublish(chat,uid);
  if(typeof payload.text!=='string'||payload.text.length>4000||!payload.text.trim()&&!payload.attachment_id&&!payload.attachment_ids?.length)throw fail(400,'Введите текст или прикрепите файл');
  const ids=payload.attachment_ids||[payload.attachment_id].filter(Boolean);
  if(!Array.isArray(ids)||payload.attachment_ids!==undefined&&ids.length===0||ids.length>10||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{48}$/.test(id)))throw fail(400,'Некорректные вложения');
  if(payload.media_spoiler!==undefined&&typeof payload.media_spoiler!=='boolean'||payload.media_spoiler&&!ids.length)throw fail(400,'Спойлер доступен для фото и видео');
  for(const id of ids){
   const f=db.prepare('SELECT owner_id,admin_blocked,size,mime FROM attachments WHERE id=?').get(id);
   if(!f)throw Object.assign(fail(403,'Вложение недоступно для отправки'),{code:'UPLOAD_EXPIRED'});
   if(f.owner_id!==uid||f.admin_blocked||!f.size||storyFile?.get(id)||!reuse.has(id)&&db.prepare('SELECT 1 FROM messages WHERE attachment_id=?').get(id))throw fail(403,'Вложение недоступно для отправки');
   if(payload.media_spoiler&&!/^(image|video)\//.test(f.mime))throw fail(400,'Спойлер доступен для фото и видео');
  }
  return ids;
 }
 function create(chat,uid,data){
  if(typeof data.client_id!=='string'||!/^[a-zA-Z0-9-]{16,48}$/.test(data.client_id)||typeof data.when_online!=='boolean'&&data.when_online!==undefined)throw fail(400,'Некорректный запрос отложенной отправки');
  const payload=Object.fromEntries(['text','attachment_id','attachment_ids','reply_to','reply_quote','emoji_entities','silent','effect','client_id','media_spoiler'].filter(key=>data[key]!==undefined).map(key=>[key,data[key]]));payload.text=String(payload.text||'');
  if(payload.silent!==undefined&&typeof payload.silent!=='boolean'||payload.effect!==undefined&&!['👍','👎','❤️','🔥','🎉','💩','🥰'].includes(payload.effect))throw fail(400,'Некорректные параметры сообщения');
  const online=data.when_online===true,due=online?0:Number(data.schedule_at),repeat=rule(data,online);
  let peer=null;
  if(online){if(db.prepare('SELECT kind FROM chats WHERE id=?').get(chat)?.kind!=='direct')throw fail(400,'Ожидание активности доступно только в личном чате');peer=db.prepare('SELECT user_id FROM members WHERE chat_id=? AND user_id<>?').get(chat,uid)?.user_id;if(!peer||!canSeePresence(uid,peer))throw fail(403,'Статус активности этого контакта недоступен');}
  const encoded=JSON.stringify(payload),key=JSON.stringify([chat,payload,due,online,repeat]),old=db.prepare('SELECT * FROM scheduled_messages WHERE sender=? AND client_id=?').get(uid,data.client_id);
  if(old){if(old.request_key?old.request_key!==key:old.chat_id!==chat||old.payload!==encoded||old.initial_due!==due||old.when_online!==Number(online)||repeat!==null)throw fail(409,'Идентификатор уже использован');return old;}
  if(!online&&(!Number.isSafeInteger(due)||due<clock()+1000||due>clock()+366*86400000))throw fail(400,'Выберите время в течение ближайшего года');
  const files=validate(chat,uid,payload);
  if(db.prepare("SELECT COUNT(*) n FROM scheduled_messages WHERE sender=? AND status IN ('pending','failed')").get(uid).n>=100)throw fail(409,'Не более 100 отложенных сообщений');
  db.exec('BEGIN IMMEDIATE');let id;try{id=Number(db.prepare('INSERT INTO scheduled_messages(sender,chat_id,payload,due,when_online,peer,created,client_id,repeat_rule,initial_due,request_key) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(uid,chat,encoded,due,Number(online),peer,clock(),data.client_id,repeat,due,key).lastInsertRowid);for(const file of files)db.prepare('INSERT INTO scheduled_files VALUES(?,?)').run(id,file);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
  notify(uid);return db.prepare('SELECT * FROM scheduled_messages WHERE id=?').get(id);
 }
 // Manual delivery must attempt exactly this occurrence, even if the timer's
 // batch is full. Preserve the scheduled time if sending fails.
 function deliver(job,manual=false){
  let messages;
  try{
   if(job.when_online&&!manual){
    if(!canSeePresence(job.sender,job.peer))throw fail(403,'Статус активности контакта больше недоступен');
    if(!isOnline(job.peer))return;
   }
   const payload=JSON.parse(job.payload);
   db.exec('BEGIN IMMEDIATE');
   try{
    const current=db.prepare('SELECT * FROM scheduled_messages WHERE id=?').get(job.id);
    if(!current||['sender','chat_id','status','payload','due','occurrence','repeat_rule','when_online'].some(key=>current[key]!==job[key])){
     throw fail(409,'Отложенное сообщение изменилось');
    }
    validate(job.chat_id,job.sender,payload,reusable(job.id));
    messages=send(job.chat_id,job.sender,{...payload,client_id:job.repeat_rule?payload.client_id+'-r'+job.occurrence:payload.client_id},{reuse:true});
    if(job.repeat_rule){
     const next=nextRepeat(JSON.parse(job.repeat_rule),job.initial_due,job.occurrence,clock());
     db.prepare("UPDATE scheduled_messages SET status='pending',due=?,occurrence=?,error=NULL WHERE id=?").run(next.due,next.index,job.id);
    }else{
     db.prepare("UPDATE scheduled_messages SET status='sent',error=NULL WHERE id=?").run(job.id);
     db.prepare('DELETE FROM scheduled_files WHERE job=?').run(job.id);
    }
    db.exec('COMMIT');
   }catch(e){db.exec('ROLLBACK');throw e;}
  }catch(e){
   db.prepare(`UPDATE scheduled_messages SET status='failed',error=?
    WHERE id=? AND sender=? AND status=? AND payload=? AND due=? AND occurrence=?`).run(
     e.status?e.message:'Не удалось отправить сообщение',job.id,job.sender,job.status,job.payload,job.due,job.occurrence);
   notify(job.sender);
   if(manual)throw e;
   return;
  }
  for(const message of messages)publish(null,{scheduledDelivery:true,message});
  notify(job.sender);
 }
 let onlineCursor=0;
 function tick(){
  const due=db.prepare("SELECT * FROM scheduled_messages WHERE status='pending' AND when_online=0 AND due<=? ORDER BY due,id LIMIT 100").all(clock());
  let waiting=db.prepare("SELECT * FROM scheduled_messages WHERE status='pending' AND when_online=1 AND id>? ORDER BY id LIMIT 100").all(onlineCursor);
  if(!waiting.length){onlineCursor=0;waiting=db.prepare("SELECT * FROM scheduled_messages WHERE status='pending' AND when_online=1 ORDER BY id LIMIT 100").all();}
  if(waiting.length)onlineCursor=waiting.at(-1).id;
  for(const job of [...due,...waiting])deliver(job);
 }
 function list(uid,chat){
  member(chat,uid);
  const jobs=db.prepare("SELECT id,chat_id,payload,due,when_online,status,error,created,repeat_rule,occurrence FROM scheduled_messages WHERE sender=? AND chat_id=? AND status<>'sent' ORDER BY due,id").all(uid,chat);
  const files=db.prepare('SELECT a.id,a.name,a.mime,a.size FROM attachments a JOIN scheduled_files s ON s.file=a.id WHERE s.job=?');
  return jobs.map(j=>{
   const payload=JSON.parse(j.payload),attachments=files.all(j.id);
   if(payload.attachment_ids)attachments.sort((a,b)=>payload.attachment_ids.indexOf(a.id)-payload.attachment_ids.indexOf(b.id));
   return {...j,payload,repeat_rule:j.repeat_rule?JSON.parse(j.repeat_rule):null,attachments};
  });
 }
 function cancel(uid,id){
  const job=db.prepare('SELECT * FROM scheduled_messages WHERE id=? AND sender=?').get(id,uid);
  if(!job)throw fail(404,'Отложенное сообщение не найдено');
  if(job.status==='sent')throw fail(409,'Сообщение уже отправлено');
  const files=reusable(id);
  db.prepare('DELETE FROM scheduled_messages WHERE id=?').run(id);
  for(const file of files)releaseDeletedAttachment(file);
  notify(uid);
 }
 function update(uid,id,data){
  const job=db.prepare("SELECT * FROM scheduled_messages WHERE id=? AND sender=? AND status<>'sent'").get(id,uid);if(!job)throw fail(404,'Отложенное сообщение не найдено');
  const payload=JSON.parse(job.payload);if(data.when_online!==undefined&&typeof data.when_online!=='boolean')throw fail(400,'Некорректный режим отправки');if(data.text!==undefined){if(typeof data.text!=='string')throw fail(400,'Некорректный текст');if(payload.text!==data.text)payload.emoji_entities=[];payload.text=data.text;}
  if(data.silent!==undefined){if(typeof data.silent!=='boolean')throw fail(400,'Некорректные параметры сообщения');payload.silent=data.silent;}
  const online=data.when_online===true,due=online?0:Number(data.schedule_at),repeat=rule(data,online);
  let peer=job.peer;if(online){if(db.prepare('SELECT kind FROM chats WHERE id=?').get(job.chat_id)?.kind!=='direct')throw fail(400,'Ожидание активности доступно только в личном чате');peer=db.prepare('SELECT user_id FROM members WHERE chat_id=? AND user_id<>?').get(job.chat_id,uid)?.user_id;}
  if(!online&&(!Number.isSafeInteger(due)||due<clock()+1000||due>clock()+366*86400000))throw fail(400,'Выберите время в течение ближайшего года');
  if(online&&(!peer||!canSeePresence(uid,peer)))throw fail(403,'Статус активности контакта недоступен');
  validate(job.chat_id,uid,payload,reusable(job.id));
  // New payload identity avoids colliding with an occurrence already delivered before editing.
  payload.client_id=randomUUID();
  db.prepare("UPDATE scheduled_messages SET payload=?,due=?,initial_due=?,when_online=?,repeat_rule=?,peer=?,occurrence=0,status='pending',error=NULL WHERE id=?").run(JSON.stringify(payload),due,due,Number(online),repeat,peer,id);notify(uid);
 }
 function sendNow(uid,id){
  const job=db.prepare('SELECT * FROM scheduled_messages WHERE id=? AND sender=?').get(id,uid);
  if(!job)throw fail(404,'Сообщение не найдено');
  if(job.status==='sent')throw fail(409,'Сообщение уже отправлено');
  deliver(job,true);
 }
 const timer=setInterval(tick,1000);timer.unref();return {create,list,cancel,update,sendNow,tick,close:()=>clearInterval(timer)};
}
