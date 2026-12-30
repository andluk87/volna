import {canReadStoryFile,expireStories} from './profile-posts.mjs';
import {scheduledMessages} from './scheduled-messages.mjs';
import {cloudDrafts} from './cloud-drafts.mjs';
import {chatCalendar} from './chat-calendar.mjs';
import {replyQuote,validQuote} from '../shared/reply-quote.mjs';
import {chatMedia} from './chat-media.mjs';
import {interactivePayload} from '../shared/interactive.mjs';
import {readAdminSettings} from './admin-config.mjs';
import {isEmoji} from '../shared/emoji-text.mjs';
import {mkdirSync, renameSync, unlinkSync} from 'node:fs';
import {open, readFile, readdir, stat, unlink} from 'node:fs/promises';
import {pipeline} from 'node:stream/promises';
import {photoPreviews} from './photo-previews.mjs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
const error=(status,message)=>Object.assign(new Error(message),{status});
const emojis=['👍','❤️','😂','🔥','🎉','😢','👏','😍','🤔','😮','🙏','💯','👎','🥰','🤣','😎','😭','🤝','💪','👋','✨','💙','😡','🤗'];
export function messaging({db,uploads,auth,member,broadcast,userById,json,body,transcriber,expressions=()=>null,serviceMessages=()=>null,onMessage=()=>{},isOnline=()=>false,canSeePresence=()=>false,publish=()=>{}}) {
  mkdirSync(uploads,{recursive:true});
  const previews=photoPreviews();
  // Interrupted processes may leave partial uploads. Never touch a live transfer.
  async function cleanPartials(){
    for(const name of await readdir(uploads)){
      if(!/^\.incoming-[a-f0-9]{48}\.part$/.test(name))continue;
      const path=join(uploads,name);
      try{if((await stat(path)).mtimeMs<Date.now()-86400000)await unlink(path);}
      catch(e){if(e.code!=='ENOENT')console.error('Partial upload cleanup failed',e.code);}
    }
  }
  cleanPartials().catch(e=>console.error('Upload directory check failed',e.code));
  db.exec('CREATE TABLE IF NOT EXISTS chat_visibility(user_id INTEGER NOT NULL REFERENCES users(id),chat_id INTEGER NOT NULL REFERENCES chats(id),hidden_before INTEGER NOT NULL DEFAULT 0,deleted INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,chat_id))');
  const cutoff=(chat,uid)=>db.prepare('SELECT hidden_before FROM chat_visibility WHERE user_id=? AND chat_id=?').get(uid,chat)?.hidden_before||0;
  const visibleReply=(result,uid,hidden)=>{
    if(!result?.reply)return result;
    const sourceChat=result.reply.chat_id;
    if(sourceChat===result.chat_id&&result.reply.id<=(hidden??cutoff(sourceChat,uid)))return {...result,reply:null,reply_to:null,reply_quote:null};
    const accessible=sourceChat===result.chat_id||!!db.prepare('SELECT 1 FROM members m JOIN chats c ON c.id=m.chat_id WHERE m.chat_id=? AND m.user_id=? AND c.admin_deleted=0 AND c.topic_deleted=0').get(sourceChat,uid)&&result.reply.id>cutoff(sourceChat,uid);
    return {...result,reply:{...result.reply,can_jump:accessible&&!result.reply.deleted}};
  };
  const visibleHydrate=(row,uid)=>visibleReply(hydrate(row,{serviceContent:true}),uid);
  // Additive migration: safe for the original 0.1 database and repeated starts.
  db.exec('BEGIN IMMEDIATE');
  try {
    const columns=new Set(db.prepare('PRAGMA table_info(messages)').all().map(x=>x.name));
    for(const [name,type] of Object.entries({sync_revision:'INTEGER NOT NULL DEFAULT 0',interactive:'TEXT',expression_id:'TEXT',album_id:'TEXT',album_order:'INTEGER',media_spoiler:'INTEGER NOT NULL DEFAULT 0',attachment_id:'TEXT',reply_to:'INTEGER',reply_quote:'TEXT',edited_at:'TEXT',deleted_at:'TEXT',forwarded_name:'TEXT',forward_source:'INTEGER',transcript:'TEXT',silent:'INTEGER NOT NULL DEFAULT 0',effect:'TEXT'}))
      if(!columns.has(name))db.exec(`ALTER TABLE messages ADD COLUMN ${name} ${type}`);
    db.exec(`CREATE TABLE IF NOT EXISTS attachments(id TEXT PRIMARY KEY,owner_id INTEGER NOT NULL REFERENCES users(id),name TEXT NOT NULL,mime TEXT NOT NULL,size INTEGER NOT NULL,created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS reactions(message_id INTEGER NOT NULL REFERENCES messages(id),user_id INTEGER NOT NULL REFERENCES users(id),emoji TEXT NOT NULL,PRIMARY KEY(message_id,user_id,emoji));
      CREATE TABLE IF NOT EXISTS pins(chat_id INTEGER NOT NULL REFERENCES chats(id),message_id INTEGER NOT NULL REFERENCES messages(id),PRIMARY KEY(chat_id,message_id));
      CREATE INDEX IF NOT EXISTS messages_album ON messages(album_id);
      CREATE INDEX IF NOT EXISTS messages_attachment ON messages(attachment_id);
      CREATE INDEX IF NOT EXISTS messages_reply_source ON messages(reply_to) WHERE reply_to IS NOT NULL;
      CREATE TRIGGER IF NOT EXISTS sync_message_changes AFTER UPDATE OF
        text,interactive,deleted_at,edited_at,attachment_id,album_id,album_order,media_spoiler,expression_id,reply_quote
        ON messages BEGIN
        UPDATE messages SET sync_revision=sync_revision+1 WHERE id=NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS sync_reply_changes AFTER UPDATE OF text,deleted_at ON messages BEGIN
        UPDATE messages SET sync_revision=sync_revision+1 WHERE reply_to=NEW.id;
      END;
      CREATE TRIGGER IF NOT EXISTS sync_add_reaction AFTER INSERT ON reactions BEGIN
        UPDATE messages SET sync_revision=sync_revision+1 WHERE id=NEW.message_id;
      END;
      CREATE TRIGGER IF NOT EXISTS sync_remove_reaction AFTER DELETE ON reactions BEGIN
        UPDATE messages SET sync_revision=sync_revision+1 WHERE id=OLD.message_id;
      END;
      CREATE TRIGGER IF NOT EXISTS sync_add_pin AFTER INSERT ON pins BEGIN
        UPDATE messages SET sync_revision=sync_revision+1 WHERE id=NEW.message_id;
      END;
      CREATE TRIGGER IF NOT EXISTS sync_remove_pin AFTER DELETE ON pins BEGIN
        UPDATE messages SET sync_revision=sync_revision+1 WHERE id=OLD.message_id;
      END;
      COMMIT;`);
  }catch(e){db.exec('ROLLBACK');throw e;}
  // Transcriptions are private per-request UI results, never part of message history.
  db.prepare('UPDATE messages SET transcript=NULL WHERE transcript IS NOT NULL').run();
  if(db.prepare('PRAGMA user_version').get().user_version<6)db.exec('PRAGMA user_version=6');
  db.function('casefold',{deterministic:true},value=>String(value||'').toLocaleLowerCase('ru-RU'));
  const permission=(chat,uid)=>{
    member(chat,uid);
    return db.prepare('SELECT c.kind,c.posting_policy,c.topic_closed,c.admin_locked,COALESCE((SELECT admin_locked FROM chats WHERE id=c.parent_id),0) AS parent_locked,m.role FROM chats c JOIN members m ON m.chat_id=c.id WHERE c.id=? AND m.user_id=?').get(chat,uid);
  };
  const canPublish=(chat,uid)=>{const c=permission(chat,uid);if(c.admin_locked||c.parent_locked)throw error(403,'Отправка сообщений в этом чате ограничена администратором');if(c.topic_closed&&!['owner','admin'].includes(c.role))throw error(403,'Тема закрыта для сообщений участников');if((c.kind==='channel'||c.kind==='group'&&c.posting_policy==='admins')&&!['admin','owner'].includes(c.role))throw error(403,'Публиковать могут только администраторы');return c;};
  const canModerate=(chat,uid)=>{const c=permission(chat,uid);return ['group','channel'].includes(c.kind)&&['admin','owner'].includes(c.role);};
  const get=id=>db.prepare('SELECT * FROM messages WHERE id=?').get(id);
  const hydrate=(row,options)=>{
    if(!row)return null;
    const topic=db.prepare("SELECT c.parent_id,c.title,c.general_name,c.topics_enabled,(SELECT title FROM chats WHERE id=c.parent_id) AS group_title FROM chats c WHERE c.id=?").get(row.chat_id);row={...row,group_id:topic?.parent_id||row.chat_id,topic_id:topic?.parent_id||topic?.topics_enabled?row.chat_id:null,message_thread_id:topic?.parent_id||topic?.topics_enabled?row.chat_id:null,topic_name:topic?.parent_id?topic.title:topic?.topics_enabled?topic.general_name:null,group_name:topic?.parent_id?topic.group_title:topic?.title||null};
    if(row.deleted_at)return {...row,text:'',attachment_id:null,expression_id:null,emoji_entities:[],reply_to:null,reply_quote:null,forwarded_name:null,attachment:null,reply:null,reactions:[],pinned:false,poll:null,checklist:null,interactive:null};
    const reply=row.reply_to?get(row.reply_to):null;
    const sender=userById(row.sender_id);
    return {...row,transcript:null,text:options?.serviceContent===true?(serviceMessages()?.text(row)??row.text):row.text,reply_quote:!reply||reply.deleted_at?null:row.reply_quote,...(row.interactive?JSON.parse(row.interactive):{}),emoji_entities:expressions()?.hydrateEntities(row.id)||[],expression:row.expression_id?db.prepare('SELECT i.id,i.pack_id,p.kind FROM expression_items i JOIN expression_packs p ON p.id=i.pack_id WHERE i.id=?').get(row.expression_id):null,sender_name:sender?.name||'Пользователь',sender_username:sender?.username||'',attachment:row.attachment_id?db.prepare('SELECT id,name,mime,size FROM attachments WHERE id=?').get(row.attachment_id):null,
      reply:reply?{id:reply.id,sender_id:reply.sender_id,name:userById(reply.sender_id)?.name,text:reply.deleted_at?'Сообщение удалено':row.reply_quote?JSON.parse(row.reply_quote).text:reply.text||'Вложение',quote:!reply.deleted_at&&row.reply_quote?JSON.parse(row.reply_quote):null,chat_id:reply.chat_id,can_jump:reply.chat_id===row.chat_id,deleted:!!reply.deleted_at}:null,
      reactions:db.prepare('SELECT r.emoji,r.user_id,u.name FROM reactions r JOIN users u ON u.id=r.user_id WHERE r.message_id=? ORDER BY r.emoji,r.rowid').all(row.id).map(reaction=>({...reaction,avatar_url:userById(reaction.user_id)?.avatar_url||null})),
      pinned:!!db.prepare('SELECT 1 FROM pins WHERE message_id=?').get(row.id)};
  };
  const mediaPage=chatMedia({db,hydrate:visibleHydrate,member,cutoff});
  const changed=(row,extra={})=>broadcast(row.chat_id,{type:'message-update',message:hydrate(row),...extra});
  const authorized=(id,uid)=>{const row=get(id);if(!row)throw error(404,'Сообщение не найдено');member(row.chat_id,uid);if(row.id<=cutoff(row.chat_id,uid))throw error(404,'Сообщение не найдено');return row;};
  // Keep the original message IDs, attachments, captions and timeline cursors intact.
  // The ordinal is presentation metadata local to a single album.
  function reorderAlbum(row,uid,ids){
    if(row.sender_id!==uid)throw error(403,'Изменить порядок может только автор альбома');
    if(!row.album_id)throw error(400,'Сообщение не входит в альбом');
    if(!Array.isArray(ids)||ids.length<2||ids.length>10||ids.some(id=>!Number.isSafeInteger(id)||id<=0)||
       new Set(ids).size!==ids.length||!ids.includes(row.id))throw error(400,'Укажите все сообщения альбома без повторов');
    const changedIds=new Set();
    db.exec('BEGIN IMMEDIATE');
    try{
      canPublish(row.chat_id,uid);
      const chat=db.prepare('SELECT topic_deleted,parent_id FROM chats WHERE id=?').get(row.chat_id);
      if(chat.topic_deleted)throw error(404,'Тема удалена');
      if(chat.parent_id)member(chat.parent_id,uid);
      const hidden=cutoff(row.chat_id,uid);
      const members=db.prepare(`SELECT m.id,m.album_order,m.sender_id,m.expression_id,a.mime,a.admin_blocked
        FROM messages m LEFT JOIN attachments a ON a.id=m.attachment_id
        WHERE m.chat_id=? AND m.album_id=? AND m.deleted_at IS NULL LIMIT 11`).all(row.chat_id,row.album_id);
      if(members.some(m=>m.id<=hidden||m.sender_id!==uid||m.admin_blocked||m.expression_id||
        !m.mime||!m.mime.match(/^(image|video)\//)))throw error(404,'Альбом недоступен');
      const positions=new Map(members.map(m=>[m.id,m.album_order]));
      if(ids.length!==members.length||!ids.every(id=>positions.has(id)))throw error(409,'Состав альбома изменился. Откройте его заново');
      const save=db.prepare('UPDATE messages SET album_order=? WHERE id=?');
      ids.forEach((id,index)=>{
        if(positions.get(id)===index)return;
        save.run(index,id);changedIds.add(id);
      });
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    return ids.map(id=>{
      const message=hydrate(get(id));
      if(changedIds.has(id))broadcast(row.chat_id,{type:'message-update',message,notify:false});
      return visibleReply(message,uid);
    });
  }
  // A spoiler is a visual preference on the message, never on a shared file.
  function setMediaSpoiler(row,uid,hidden){
    if(row.sender_id!==uid)throw error(403,'Изменить видимость может только автор');
    if(typeof hidden!=='boolean')throw error(400,'Укажите видимость медиа');
    const changedIds=[];
    let members;
    db.exec('BEGIN IMMEDIATE');
    try{
      canPublish(row.chat_id,uid);
      const chat=db.prepare('SELECT topic_deleted,parent_id FROM chats WHERE id=?').get(row.chat_id);
      if(chat.topic_deleted)throw error(404,'Тема удалена');
      if(chat.parent_id)member(chat.parent_id,uid);
      const after=cutoff(row.chat_id,uid);
      members=db.prepare(`SELECT m.id,m.media_spoiler,m.sender_id,m.expression_id,a.mime,a.admin_blocked
        FROM messages m LEFT JOIN attachments a ON a.id=m.attachment_id
        WHERE m.chat_id=? AND (m.id=? OR m.album_id=?) AND m.deleted_at IS NULL LIMIT 11`).all(row.chat_id,row.id,row.album_id);
      if(!members.length||members.length>10||members.some(m=>m.id<=after||m.sender_id!==uid||m.admin_blocked||
        m.expression_id||!/^(image|video)\//.test(m.mime)))throw error(404,'Медиа недоступно');
      const save=db.prepare('UPDATE messages SET media_spoiler=? WHERE id=?');
      for(const m of members)if(m.media_spoiler!==Number(hidden)){
        save.run(Number(hidden),m.id);changedIds.push(m.id);
      }
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
    return members.map(({id})=>{
      const message=hydrate(get(id));
      if(changedIds.includes(id))broadcast(row.chat_id,{type:'message-update',message,notify:false});
      return visibleReply(message,uid);
    });
  }
  const clientId=value=>{if(typeof value!=='string'||!/^[a-zA-Z0-9-]{16,64}$/.test(value))throw error(400,'Некорректный идентификатор сообщения');return value;};
  function insert(chat,uid,data,{scheduledReuse=false}={}){
    canPublish(chat,uid);
    const interactive=interactivePayload(data);if(interactive&&(data.attachment_id||data.expression_id))throw error(400,'Опрос или список отправляется отдельно от вложения');
    if(data.media_spoiler!==undefined&&typeof data.media_spoiler!=='boolean'||data.media_spoiler&&(!data.attachment_id||data.expression_id||data.forward_expression_id))throw error(400,'Спойлер доступен для фото и видео');
    if(data.silent!==undefined&&typeof data.silent!=='boolean'||data.effect!==undefined&&!['👍','👎','❤️','🔥','🎉','💩','🥰'].includes(data.effect))throw error(400,'Некорректные параметры сообщения');
    const cid=clientId(data.client_id),rawText=String(data.text||interactive?.poll?.question||interactive?.checklist?.title||''),text=rawText,reply=data.reply_to||null,source=data.forward_source||null,quote=replyQuote(data.reply_quote);
    if(data.expression_id&&(typeof data.expression_id!=='string'||!/^[a-f0-9]{32}$/.test(data.expression_id)))throw error(400,'Некорректный элемент набора');
    const expression=data.expression_id?expressions()?.getItem(data.expression_id,uid):null;
    if(expression?.kind==='emoji')throw error(400,'Пользовательский эмодзи вставляется в текст');
    const attachment=expression?.attachment_id||data.attachment_id||null;
    if(data.emoji_entities!==undefined&&!Array.isArray(data.emoji_entities))throw error(400,'Некорректные пользовательские эмодзи');
    const entities=expressions()?.entities(text,data.emoji_entities,uid,!!source)||[];
    if(attachment&&(typeof attachment!=='string'||!/^[a-f0-9]{48}$/.test(attachment)))throw error(400,'Некорректный файл');
    if(quote&&!reply)throw error(400,'Цитата требует исходного сообщения');
    if(reply&&(!Number.isSafeInteger(reply)||reply<1))throw error(400,'Некорректный ответ');
    const existing=db.prepare('SELECT * FROM messages WHERE sender_id=? AND client_id=?').get(uid,cid);
    if(existing){if(existing.id<=cutoff(existing.chat_id,uid))throw Object.assign(error(409,'Сообщение относится к очищенной истории. Отправьте его заново'),{code:'HISTORY_CLEARED'});if(JSON.stringify(interactivePayload(existing.interactive?JSON.parse(existing.interactive):{}))!==JSON.stringify(interactive))throw error(409,'Идентификатор уже использован');if(existing.chat_id!==chat||existing.forward_source!==source||(!source&&(existing.silent!==Number(data.silent||false)||(existing.effect||null)!==(data.effect||null)||existing.text!==text||existing.attachment_id!==attachment||existing.reply_to!==reply||(existing.reply_quote||null)!==(quote?JSON.stringify(quote):null)||existing.expression_id!==(expression?.id||null)||JSON.stringify(expressions()?.hydrateEntities(existing.id)||[])!==JSON.stringify(entities))))throw error(409,'Идентификатор уже использован');return {row:existing,created:false};}
    if(text.length>4000||(!text.trim()&&!attachment))throw error(400,'Введите текст до 4000 символов или прикрепите файл');
    if(reply){const quoted=get(reply);if(!quoted||quoted.deleted_at||quoted.id<=cutoff(quoted.chat_id,uid)||(!quote&&quoted.chat_id!==chat))throw error(400,'Сообщение для ответа недоступно');member(quoted.chat_id,uid);if(quote&&!validQuote(quoted.text,quote))throw error(400,'Цитата не совпадает с исходным сообщением');}
    if(attachment){const file=db.prepare('SELECT * FROM attachments WHERE id=?').get(attachment);
      if(!file&&!source&&!expression)throw Object.assign(error(404,'Файл не найден'),{code:'UPLOAD_EXPIRED'});
      if(!file||file.admin_blocked)throw error(404,'Файл не найден');
      if(db.prepare('SELECT 1 FROM story_files WHERE file=?').get(attachment))throw error(403,'Вложение истории недоступно для отправки');
      if(!source&&!expression&&(file.owner_id!==uid||!scheduledReuse&&(db.prepare('SELECT 1 FROM messages WHERE attachment_id=?').get(attachment)||db.prepare('SELECT 1 FROM scheduled_files WHERE file=?').get(attachment))))throw error(403,'Файл уже отправлен или принадлежит другому пользователю');
      if(data.media_spoiler&&!/^(image|video)\//.test(file.mime))throw error(400,'Спойлер доступен для фото и видео');
    }
    const result=db.prepare('INSERT INTO messages(chat_id,sender_id,text,client_id,created_at,attachment_id,reply_to,forwarded_name,forward_source,expression_id) VALUES(?,?,?,?,?,?,?,?,?,?)').run(chat,uid,text,cid,new Date().toISOString(),attachment,reply,data.forwarded_name||null,source,expression?.id||data.forward_expression_id||null);
    const messageId=Number(result.lastInsertRowid);db.prepare('UPDATE messages SET silent=?,effect=?,media_spoiler=? WHERE id=?').run(data.silent?1:0,data.effect||null,Number(!!data.media_spoiler),messageId);
    if(quote)db.prepare('UPDATE messages SET reply_quote=? WHERE id=?').run(JSON.stringify(quote),messageId);
    if(interactive)db.prepare('UPDATE messages SET interactive=? WHERE id=?').run(JSON.stringify(interactive),messageId);
    expressions()?.recordEntities(messageId,entities);
    if(expression)expressions()?.usage(uid,expression.id,true);
    if(!source)for(const id of new Set(entities.map(e=>e.id)))expressions()?.usage(uid,id,true);
    return {row:get(messageId),created:true};
  }
  // Deleted messages retain attachment metadata. Their bytes can be freed only
  // once the last live reference, including a scheduled repeat, is gone.
  function releaseDeletedAttachment(id){
    if(!id||!db.prepare('SELECT 1 FROM messages WHERE attachment_id=? AND deleted_at IS NOT NULL').get(id))return;
    if(expressions()?.fileUsed(id)||db.prepare('SELECT 1 FROM messages WHERE attachment_id=? AND deleted_at IS NULL').get(id)
      ||db.prepare('SELECT 1 FROM scheduled_files WHERE file=?').get(id)
      ||db.prepare('SELECT 1 FROM profile_posts WHERE attachment_id=? AND deleted=0').get(id)
      ||db.prepare('SELECT 1 FROM users WHERE avatar_id=?').get(id))return;
    try{unlinkSync(join(uploads,id));}catch(e){if(e.code!=='ENOENT'){console.error('Attachment cleanup failed',e.code);return;}}
    previews.forget(id);
    db.prepare('UPDATE attachments SET size=0 WHERE id=?').run(id);
  }
  const scheduled=scheduledMessages({db,member,canPublish,isOnline,canSeePresence,releaseDeletedAttachment,publish:(users,event)=>{if(event.scheduledDelivery)broadcast(event.message.chat_id,{type:'message',message:event.message});else publish(users,event);},send:(chat,uid,data,options={})=>{
   const ids=data.attachment_ids||[data.attachment_id||null],messages=[];
   for(let i=0;i<ids.length;i++){
     const result=insert(chat,uid,{...data,attachment_ids:undefined,attachment_id:ids[i],text:i===0?data.text:'',emoji_entities:i===0?data.emoji_entities:[],effect:i===0?data.effect:undefined,client_id:ids.length>1?data.client_id+'-'+i:data.client_id},{scheduledReuse:options.reuse});
     if(ids.length>1)db.prepare('UPDATE messages SET album_id=? WHERE id=?').run(uid+':'+data.client_id,result.row.id);
     if(result.created)messages.push(hydrate(get(result.row.id)));
   }
   return messages;
  }});
  const cleanupUnused=()=>{
    // Startup must initialize expressions before collecting unreferenced files.
    const expressionService=expressions();
    if(!expressionService)return;
    expireStories(db);
    drafts.expire();
    const unused=db.prepare('SELECT id FROM attachments WHERE created_at<? AND NOT EXISTS (SELECT 1 FROM messages WHERE attachment_id=attachments.id) AND NOT EXISTS (SELECT 1 FROM users WHERE avatar_id=attachments.id) AND NOT EXISTS (SELECT 1 FROM profile_posts WHERE attachment_id=attachments.id AND deleted=0)').all(Date.now()-86400000);
    for(const file of unused){
      if(expressionService.fileUsed(file.id)||db.prepare('SELECT 1 FROM scheduled_files WHERE file=?').get(file.id))continue;
      // Let SQLite reject any additional references before touching the file.
      db.exec('SAVEPOINT attachment_cleanup');
      try{db.prepare('DELETE FROM attachments WHERE id=?').run(file.id);}
      catch(e){
        db.exec('ROLLBACK TO attachment_cleanup; RELEASE attachment_cleanup');
        if(e.code==='ERR_SQLITE_ERROR'&&e.errcode===787)continue;
        throw e;
      }
      try{unlinkSync(join(uploads,file.id));}
      catch(e){if(e.code!=='ENOENT'){db.exec('ROLLBACK TO attachment_cleanup; RELEASE attachment_cleanup');continue;}}
      previews.forget(file.id);
      db.exec('RELEASE attachment_cleanup');
    }
  };
  let uploadCount=0;
  const pendingTranscriptions=new Map();let activeTranscriptions=0;
  const drafts=cloudDrafts({db,auth,member,canPublish,expressions,body,json,publish});
  const handle=async(req,res,url,uid)=>{
    if(url.pathname.endsWith('/draft')&&await drafts(req,res,url,uid))return true;
    const path=url.pathname,method=req.method;
    const schedulePath=path.match(/^\/api\/chats\/(\d+)\/scheduled$/),scheduleItem=path.match(/^\/api\/scheduled\/(\d+)(?:\/(send))?$/);
    if(schedulePath){const chat=Number(schedulePath[1]);if(method==='GET'){json(res,200,scheduled.list(uid,chat));return true;}if(method==='POST'){const data=await body(req);json(res,201,scheduled.create(chat,uid,data));return true;}}
    if(scheduleItem){if(method==='PATCH'&&!scheduleItem[2]){const data=await body(req);scheduled.update(uid,Number(scheduleItem[1]),data);json(res,200,{ok:true});return true;}if(method==='DELETE'){scheduled.cancel(uid,Number(scheduleItem[1]));json(res,200,{ok:true});return true;}if(method==='POST'&&scheduleItem[2]==='send'){await body(req);scheduled.sendNow(uid,Number(scheduleItem[1]));json(res,200,{ok:true});return true;}}
    if(path==='/api/search/messages'&&method==='GET'){
      const q=(url.searchParams.get('q')||'').trim().slice(0,200),before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);
      if(!Number.isSafeInteger(before)||before<1)throw error(400,'Некорректный курсор');
      const rows=q.length<2?[]:db.prepare(`SELECT m.* FROM messages m JOIN members c ON c.chat_id=m.chat_id
        WHERE c.user_id=? AND m.id>COALESCE((SELECT hidden_before FROM chat_visibility WHERE user_id=c.user_id AND chat_id=m.chat_id),0) AND m.id<? AND m.deleted_at IS NULL AND instr(casefold(m.text),casefold(?))>0
        ORDER BY m.id DESC LIMIT 50`).all(uid,before,q);
      json(res,200,rows.map(row=>visibleHydrate(row,uid)));return true;
    }
    if(path==='/api/uploads'&&method==='POST'){
      if(uploadCount>=4)throw error(429,'Загрузки заняты, попробуйте ещё раз');
      const settings=readAdminSettings(db),maxFile=settings.upload_max_mb*1024*1024;
      const size=Number(req.headers['content-length']);if(size>maxFile)throw error(413,`Максимальный размер файла — ${settings.upload_max_mb} МБ`);
      let name;try{name=decodeURIComponent(String(req.headers['x-file-name']||'file'));}catch{throw error(400,'Некорректное имя файла');}
      name=name.replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,180)||'file';
      const given=String(req.headers['content-type']||'').split(';')[0];
      const mime=/^(image\/(png|jpeg|gif|webp)|video\/(mp4|webm)|audio\/(webm|ogg|mpeg|mp4|wav))$/.test(given)?given:'application/octet-stream';
      const id=randomBytes(24).toString('hex');
      const partial=join(uploads,'.incoming-'+id+'.part'), target=join(uploads,id);
      let staged=false, total=0;
      uploadCount++;
      try{
        const sink=await open(partial,'wx',0o600);
        staged=true;
        try{
          // Wait for each write before taking another chunk. No file-sized Buffer.
          for await(const chunk of req.iterator({destroyOnReturn:false})){
            total+=chunk.length;
            if(total>maxFile){
              req.resume();
              throw error(413,`Максимальный размер файла — ${settings.upload_max_mb} МБ`);
            }
            await sink.writeFile(chunk);
          }
        }finally{await sink.close();}
        if(!total)throw error(400,'Файл пуст');
        if(!req.complete||req.aborted||(Number.isFinite(size)&&size!==total))throw error(400,'Загрузка прервалась');
        // Keep the quota check and publication together across parallel uploads.
        auth(req);
        cleanupUnused();
        const current=readAdminSettings(db);
        if(current.maintenance)throw error(503,current.maintenance_message);
        if(total>current.upload_max_mb*1024*1024)throw error(413,`Максимальный размер файла — ${current.upload_max_mb} МБ`);
        const used=db.prepare('SELECT COALESCE(SUM(size),0) AS size FROM attachments WHERE owner_id=?').get(uid).size;
        if(used+total>current.user_storage_mb*1024*1024)throw error(413,`Лимит хранилища аккаунта — ${current.user_storage_mb} МБ`);
        renameSync(partial,target);
        staged=false;
        try{db.prepare('INSERT INTO attachments(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)').run(id,uid,name,mime,total,Date.now());}
        catch(e){unlinkSync(target);throw e;}
        json(res,201,{id,name,mime,size:total});return true;
      }finally{
        uploadCount--;
        if(staged)await unlink(partial).catch(e=>{if(e.code!=='ENOENT')console.error('Partial upload cleanup failed',e.code);});
      }
    }
    const discard=path.match(/^\/api\/uploads\/([a-f0-9]{48})\/discard$/);
    if(discard&&method==='POST'){
      const file=db.prepare('SELECT * FROM attachments WHERE id=? AND owner_id=?').get(discard[1],uid);
      if(!file||file.admin_blocked)throw error(404,'Файл не найден');
      if(db.prepare('SELECT 1 FROM scheduled_files WHERE file=?').get(file.id)||db.prepare('SELECT 1 FROM messages WHERE attachment_id=?').get(file.id)||db.prepare('SELECT 1 FROM users WHERE avatar_id=?').get(file.id)||db.prepare('SELECT 1 FROM profile_posts WHERE attachment_id=? AND deleted=0').get(file.id)||expressions()?.fileUsed(file.id))throw error(409,'Файл уже используется');
      try{unlinkSync(join(uploads,file.id));}catch(e){if(e.code!=='ENOENT')throw e;}
      previews.forget(file.id);
      db.prepare('DELETE FROM attachments WHERE id=?').run(file.id);json(res,200,{ok:true});return true;
    }
    const fileMatch=path.match(/^\/api\/files\/([a-f0-9]{48})$/);
    if(fileMatch&&method==='GET'){
      const id=fileMatch[1], path=join(uploads,id);
      function checkAccess(){
        const file=db.prepare('SELECT * FROM attachments WHERE id=?').get(id);
        const attached=db.prepare('SELECT 1 FROM messages WHERE attachment_id=?').get(id);
        const accessible=db.prepare('SELECT 1 FROM messages m JOIN members c ON c.chat_id=m.chat_id JOIN chats ch ON ch.id=m.chat_id LEFT JOIN chat_visibility v ON v.chat_id=m.chat_id AND v.user_id=c.user_id WHERE m.attachment_id=? AND m.deleted_at IS NULL AND c.user_id=? AND m.id>COALESCE(v.hidden_before,0) AND ch.admin_deleted=0 AND ch.topic_deleted=0 LIMIT 1').get(id,uid);
        if(url.searchParams.has('message_id')){const mid=Number(url.searchParams.get('message_id'));if(!Number.isSafeInteger(mid)||mid<1)throw error(400,'Некорректное сообщение');const message=authorized(mid,uid);if(message.deleted_at||message.attachment_id!==id)throw error(404,'Медиа недоступно');}
        if(file&&!file.admin_blocked&&canReadStoryFile(db,id,uid))return file;
        const post=db.prepare('SELECT 1 FROM profile_posts p JOIN users u ON u.id=p.user_id WHERE p.attachment_id=? AND p.story_expires IS NULL AND p.deleted=0 AND u.admin_blocked=0 AND (p.archived=0 OR p.user_id=?) LIMIT 1').get(id,uid);
        const avatar=db.prepare('SELECT 1 FROM users WHERE avatar_id=? AND avatar_hidden=0').get(id);
        if(expressions()?.blockedFile(id))throw error(404,'Эмодзи заблокирован');
        const ownUpload=file?.owner_id===uid&&(!attached||db.prepare('SELECT 1 FROM scheduled_files WHERE file=?').get(id));
        if(!file||file.admin_blocked||(!accessible&&!avatar&&!post&&!expressions()?.fileAccessible(id,uid)&&!ownUpload))throw error(404,'Файл недоступен');
        return file;
      }
      const file=checkAccess();
      const small=url.searchParams.get('preview')==='1' && url.searchParams.has('message_id')
        ? await previews.get(file,path) : null;
      if(res.destroyed)return true;
      let input;
      try{input=await open(path,'r');}catch{throw error(404,'Файл отсутствует в хранилище');}
      try{
        const {size}=await input.stat();
        if(res.destroyed)return true;
        // The message or session could have been removed during decoding.
        auth(req);
        checkAccess();
        if(size!==file.size)throw error(404,'Вложение повреждено');
        const headers={'Cache-Control':'private, no-store','Content-Security-Policy':"default-src 'none'; sandbox"};
        if(small){
          res.writeHead(200,{...headers,'Content-Type':small.mime,'Content-Length':small.bytes.length,'X-Volna-Preview':'1'});
          res.end(small.bytes);
        }else{
          res.writeHead(200,{...headers,'Content-Type':file.mime,'Content-Length':size,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`});
          try{await pipeline(input.createReadStream(),res);}
          catch(e){if(!['ERR_STREAM_PREMATURE_CLOSE','ECONNRESET'].includes(e.code))throw e;}
        }
      }finally{await input.close();}
      return true;
    }
    if(path==='/api/saved'&&method==='POST'){
      const pair='saved:'+uid;db.prepare('INSERT OR IGNORE INTO chats(pair) VALUES(?)').run(pair);const chat=db.prepare('SELECT id FROM chats WHERE pair=?').get(pair);
      db.prepare("UPDATE chats SET kind='saved' WHERE id=?").run(chat.id);
      db.prepare('INSERT OR IGNORE INTO members(chat_id,user_id) VALUES(?,?)').run(chat.id,uid);json(res,200,chat);return true;
    }
    if(path==='/api/chats'&&method==='GET'){
      const rows=db.prepare(`SELECT c.id,me.last_read,COALESCE(other.last_read,me.last_read) AS peer_read,COALESCE(u.id,?) AS peer_id,
        CASE WHEN c.pair LIKE 'saved:%' THEN 'Избранное' ELSE u.name END AS name,COALESCE(u.username,'saved') AS username,
        CASE WHEN c.pair LIKE 'saved:%' THEN 1 ELSE 0 END AS saved,
        (SELECT CASE WHEN deleted_at IS NOT NULL THEN 'Сообщение удалено' WHEN text='' THEN '📎 Вложение' ELSE text END FROM messages WHERE chat_id=c.id ORDER BY id DESC LIMIT 1) AS last_text,
        (SELECT created_at FROM messages WHERE chat_id=c.id ORDER BY id DESC LIMIT 1) AS last_at,
        (SELECT COUNT(*) FROM messages WHERE chat_id=c.id AND id>me.last_read AND sender_id<>? AND deleted_at IS NULL) AS unread
        FROM chats c JOIN members me ON me.chat_id=c.id AND me.user_id=? LEFT JOIN members other ON other.chat_id=c.id AND other.user_id<>?
        LEFT JOIN users u ON u.id=other.user_id ORDER BY saved DESC,COALESCE(last_at,'') DESC,c.id DESC`).all(uid,uid,uid,uid);
      json(res,200,rows);return true;
    }
    const calendar=path.match(/^\/api\/chats\/(\d+)\/calendar$/);
    if(calendar&&method==='GET'){const chat=Number(calendar[1]);member(chat,uid);json(res,200,chatCalendar({db,uid,chat,params:url.searchParams,hydrate:row=>visibleHydrate(row,uid)}));return true;}
    const album=path.match(/^\/api\/chats\/(\d+)\/album$/);
    if(album&&method==='POST'){
      const chat=Number(album[1]),data=await body(req);canPublish(chat,uid);
      const cid=clientId(data.client_id),ids=data.attachment_ids,rawText=String(data.text||''),text=rawText,reply=data.reply_to||null;
      if(cid.length>48||!Array.isArray(ids)||ids.length<2||ids.length>10||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||!/^[a-f0-9]{48}$/.test(id)))throw error(400,'Альбом: от 2 до 10 разных фото или видео');
      if(data.emoji_entities!==undefined&&!Array.isArray(data.emoji_entities))throw error(400,'Некорректные пользовательские эмодзи');const emoji=expressions()?.entities(text,data.emoji_entities,uid)||[];
      const key=uid+':'+cid,previous=db.prepare('SELECT * FROM messages WHERE album_id=? ORDER BY id').all(key);
      if(previous.length){
        if(JSON.stringify(expressions()?.hydrateEntities(previous[0].id)||[])!==JSON.stringify(emoji)||previous.length!==ids.length||previous.some((m,i)=>m.chat_id!==chat||m.attachment_id!==ids[i]||m.text!==(i===0?text:'')||m.reply_to!==reply||(m.reply_quote||null)!==(data.reply_quote?JSON.stringify(replyQuote(data.reply_quote)):null)))throw error(409,'Идентификатор альбома уже использован');
        if(previous[0].id<=cutoff(chat,uid))throw Object.assign(error(409,'Альбом относится к очищенной истории. Отправьте его заново'),{code:'HISTORY_CLEARED'});
        json(res,200,previous.map(row=>visibleHydrate(row,uid)));return true;
      }
      const rows=[];db.exec('BEGIN IMMEDIATE');
      try{
        for(let i=0;i<ids.length;i++){
          const file=db.prepare('SELECT mime FROM attachments WHERE id=?').get(ids[i]);
          if(!file)throw Object.assign(error(400,'Файл не найден'),{code:'UPLOAD_EXPIRED'});
          if(!file.mime.match(/^(image|video)\//))throw error(400,'В альбоме могут быть только фото и видео');
          const result=insert(chat,uid,{client_id:cid+'-'+i,text:i===0?rawText:'',emoji_entities:i===0?data.emoji_entities:[],silent:data.silent,media_spoiler:data.media_spoiler,effect:i===0?data.effect:undefined,attachment_id:ids[i],reply_to:reply,reply_quote:data.reply_quote});
          if(!result.created)throw error(409,'Идентификатор уже использован');
          db.prepare('UPDATE messages SET album_id=? WHERE id=?').run(key,result.row.id);rows.push(get(result.row.id));
        }
        db.exec('COMMIT');
      }catch(e){db.exec('ROLLBACK');throw e;}
      const result=rows.map(hydrate);for(const message of result)broadcast(chat,{type:'message',message});json(res,201,result.map(message=>visibleReply(message,uid)));return true;
    }
    // Revalidate an already loaded window after losing the event stream.
    // Only changed rows are hydrated. No chat contents appear in URLs.
    const delta=path.match(/^\/api\/chats\/(\d+)\/changes$/);
    if(delta&&method==='POST'){
      const chat=Number(delta[1]),versions=(await body(req))?.versions;
      auth(req);member(chat,uid);
      if(!Array.isArray(versions)||!versions.length||versions.length>1000||
        versions.some(v=>!Array.isArray(v)||v.length!==2||!Number.isSafeInteger(v[0])||v[0]<1||
          !Number.isSafeInteger(v[1])||v[1]<-1))
        throw error(400,'Некорректные версии сообщений');
      const known=new Map(versions);
      if(known.size!==versions.length)throw error(400,'Повтор идентификатора сообщения');
      const rows=db.prepare(`SELECT id,sync_revision FROM messages
        WHERE chat_id=? AND id>? AND id IN (SELECT value FROM json_each(?)) ORDER BY id`)
        .all(chat,cutoff(chat,uid),JSON.stringify([...known.keys()]));
      const updates=[];
      let more=false;
      for(const row of rows){
        const version=known.get(row.id);
        known.delete(row.id);
        if(version===row.sync_revision)continue;
        if(updates.length===50){more=true;continue;}
        updates.push(visibleHydrate(get(row.id),uid));
      }
      res.setHeader('Cache-Control','private, no-store');
      json(res,200,{updates,removed:[...known.keys()],more});return true;
    }
    // Reconcile old media on reconnect without hydrating hundreds of full messages.
    const mediaState=path.match(/^\/api\/chats\/(\d+)\/media-state$/);
    if(mediaState&&method==='POST'){
      const chat=Number(mediaState[1]);
      const ids=(await body(req))?.message_ids;
      auth(req);member(chat,uid);
      if(!Array.isArray(ids)||ids.length<1||ids.length>1000||ids.some(id=>!Number.isSafeInteger(id)||id<1))
        throw error(400,'Некорректные идентификаторы сообщений');
      const rows=db.prepare(`SELECT m.id,m.media_spoiler,m.album_order FROM messages m
        JOIN attachments a ON m.attachment_id=a.id AND a.admin_blocked=0
        WHERE m.chat_id=? AND m.id>? AND m.deleted_at IS NULL AND m.id IN (SELECT value FROM json_each(?))
        ORDER BY m.id`).all(chat,cutoff(chat,uid),JSON.stringify(ids));
      res.setHeader('Cache-Control','private, no-store');
      json(res,200,rows);return true;
    }
    const messages=path.match(/^\/api\/chats\/(\d+)\/(messages|pins|search|media)$/);
    if(messages){
      const chat=Number(messages[1]),action=messages[2];member(chat,uid);
      if(method==='GET'){
        const hidden=cutoff(chat,uid);
        if(action==='media'&&url.searchParams.has('album_id')){const album=url.searchParams.get('album_id');if(!album||album.length>160)throw error(400,'Некорректный альбом');const rows=db.prepare('SELECT m.* FROM messages m JOIN attachments a ON a.id=m.attachment_id AND a.admin_blocked=0 WHERE m.chat_id=? AND m.album_id=? AND m.id>? AND m.deleted_at IS NULL ORDER BY m.album_order,m.id LIMIT 10').all(chat,album,hidden);json(res,200,rows.map(row=>visibleHydrate(row,uid)));return true;}
        if(action==='media'&&(url.searchParams.has('direction')||url.searchParams.has('anchorMediaId')||url.searchParams.has('cursor')||['photo','video','photo_video'].includes(url.searchParams.get('type')))){json(res,200,mediaPage(chat,uid,url.searchParams));return true;}
        if(action==='messages'&&url.searchParams.get('forum')==='1'){
          const group=db.prepare('SELECT kind,parent_id FROM chats WHERE id=?').get(chat);if(group.kind!=='group'||group.parent_id)throw error(400,'Общая лента доступна только для основной группы');
          const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);if(!Number.isSafeInteger(before)||before<1)throw error(400,'Некорректный курсор');
          const after=Number(url.searchParams.get('after')||0);if(!Number.isSafeInteger(after)||after<0)throw error(400,'Некорректный курсор');
          const q=(url.searchParams.get('q')||'').trim().slice(0,200);
          const rows=db.prepare(`SELECT m.* FROM messages m JOIN chats c ON c.id=m.chat_id JOIN members me ON me.chat_id=c.id AND me.user_id=? LEFT JOIN chat_visibility v ON v.chat_id=c.id AND v.user_id=? WHERE (c.id=? OR c.parent_id=?) AND c.topic_deleted=0 AND c.admin_deleted=0 AND m.id>COALESCE(v.hidden_before,0) AND m.id<? AND m.id>? AND m.deleted_at IS NULL AND (?='' OR instr(casefold(m.text),casefold(?))>0) ORDER BY m.id ${after?'ASC':'DESC'} LIMIT 50`).all(uid,uid,chat,chat,before,after,q,q);if(!after)rows.reverse();
          json(res,200,rows.map(row=>visibleHydrate(row,uid)));return true;
        }
        let rows;
        if(action==='pins')rows=db.prepare('SELECT m.* FROM messages m JOIN pins p ON p.message_id=m.id WHERE p.chat_id=? AND m.id>? AND m.deleted_at IS NULL ORDER BY m.id DESC LIMIT 20').all(chat,hidden);
        else{
          const before=Number(url.searchParams.get('before')||Number.MAX_SAFE_INTEGER);if(!Number.isSafeInteger(before)||before<1)throw error(400,'Некорректный курсор');
          if(action==='media'){
            const type=url.searchParams.get('type')||'all';
            const filters={all:'m.attachment_id IS NOT NULL',media:"(a.mime LIKE 'image/%' OR a.mime LIKE 'video/%')",files:"a.mime NOT LIKE 'image/%' AND a.mime NOT LIKE 'video/%' AND a.mime NOT LIKE 'audio/%'",voice:"a.mime LIKE 'audio/%'",animations:"a.mime IN ('image/gif','image/webp')",links:"(instr(m.text,'https://')>0 OR instr(m.text,'http://')>0)"};
            if(!Object.hasOwn(filters,type))throw error(400,'Неизвестный тип медиа');
            rows=db.prepare(`SELECT m.* FROM messages m LEFT JOIN attachments a ON a.id=m.attachment_id WHERE m.chat_id=? AND m.id>? AND m.id<? AND m.deleted_at IS NULL AND (${filters[type]}) ORDER BY m.id DESC LIMIT 50`).all(chat,hidden,before);
          }
          else if(action==='search'){
            const q=(url.searchParams.get('q')||'').trim().slice(0,200);
            const tag=url.searchParams.get('tag');
            if(url.searchParams.get('tags')==='1'){
              const tags=db.prepare('SELECT r.emoji,count(*) AS total FROM messages m JOIN reactions r ON r.message_id=m.id AND r.user_id=? WHERE m.chat_id=? AND m.id>? AND m.deleted_at IS NULL GROUP BY r.emoji ORDER BY total DESC,r.emoji LIMIT 100').all(uid,chat,hidden);
              json(res,200,{tags});return true;
            }
            if(tag){
              if(!isEmoji(tag))throw error(400,'Некорректный тег');
              rows=db.prepare("SELECT m.* FROM messages m JOIN reactions r ON m.id=r.message_id AND r.user_id=? AND r.emoji=? LEFT JOIN attachments a ON a.id=m.attachment_id WHERE m.chat_id=? AND m.id>? AND m.id<? AND m.deleted_at IS NULL AND (?='' OR instr(casefold(m.text),casefold(?))>0 OR instr(casefold(COALESCE(a.name,'')),casefold(?))>0) ORDER BY m.id DESC LIMIT 50").all(uid,tag,chat,hidden,before,q,q,q);
            }else rows=q?db.prepare('SELECT m.* FROM messages m LEFT JOIN attachments a ON a.id=m.attachment_id WHERE m.chat_id=? AND m.id>? AND m.id<? AND m.deleted_at IS NULL AND (instr(casefold(m.text),casefold(?))>0 OR instr(casefold(COALESCE(a.name,\'\')),casefold(?))>0) ORDER BY m.id DESC LIMIT 50').all(chat,hidden,before,q,q):[];
          }else if(url.searchParams.has('around')){
            const around=Number(url.searchParams.get('around'));
            if(!Number.isSafeInteger(around)||around<=hidden||!db.prepare('SELECT 1 FROM messages WHERE id=? AND chat_id=?').get(around,chat))throw error(404,'Сообщение не найдено');
            rows=[...db.prepare('SELECT * FROM messages WHERE chat_id=? AND id>? AND id<=? ORDER BY id DESC LIMIT 25').all(chat,hidden,around).reverse(),...db.prepare('SELECT * FROM messages WHERE chat_id=? AND id>? ORDER BY id LIMIT 25').all(chat,around)];
          }else if(url.searchParams.has('after')){const after=Number(url.searchParams.get('after'));if(!Number.isSafeInteger(after)||after<1)throw error(400,'Некорректный курсор');rows=db.prepare('SELECT * FROM messages WHERE chat_id=? AND id>? ORDER BY id LIMIT 50').all(chat,Math.max(hidden,after));}else rows=db.prepare('SELECT * FROM messages WHERE chat_id=? AND id>? AND id<? ORDER BY id DESC LIMIT 50').all(chat,hidden,before).reverse();
        }
        json(res,200,rows.map(row=>visibleHydrate(row,uid)));return true;
      }
      if(action==='messages'&&method==='POST'){
        const data=await body(req);const result=insert(chat,uid,{text:data.text,client_id:data.client_id,attachment_id:data.attachment_id,reply_to:data.reply_to,reply_quote:data.reply_quote,expression_id:data.expression_id,emoji_entities:data.emoji_entities,poll:data.poll,checklist:data.checklist,silent:data.silent,media_spoiler:data.media_spoiler,effect:data.effect});
        const message=hydrate(result.row);if(result.created)broadcast(chat,{type:'message',message});onMessage(result.row);json(res,result.created?201:200,visibleReply(message,uid));return true;
      }
    }
    const messageMatch=path.match(/^\/api\/messages\/(\d+)(?:\/(edit|delete|react|pin|forward|transcribe|vote|check|album-order|media-spoiler))?$/);
    if(messageMatch){
      let row=authorized(Number(messageMatch[1]),uid);const action=messageMatch[2];
      if(method==='GET'&&!action){json(res,200,visibleHydrate(row,uid));return true;}
      if(method!=='POST')return false;
      if(action==='transcribe'){
        if(row.deleted_at)throw error(410,'Сообщение удалено');
        if(!row.attachment_id)throw error(400,'В сообщении нет аудио');
        const file=db.prepare('SELECT * FROM attachments WHERE id=?').get(row.attachment_id);
        if(!file||!file.mime.startsWith('audio/')||!file.name.startsWith('Голосовое-'))throw error(400,'Распознавание доступно только для голосовых сообщений');
        if(file.size>20*1024*1024)throw error(413,'Для распознавания нужна запись до 20 МБ');
        const options=await body(req);member(row.chat_id,uid);
        if(options.force!==undefined&&typeof options.force!=='boolean')throw error(400,'Некорректный режим распознавания');
        const current=get(row.id);if(!current||current.deleted_at)throw error(410,'Сообщение удалено');
        if(row.id<=cutoff(row.chat_id,uid))throw error(404,'Сообщение не найдено');
        if(!transcriber)throw error(503,'Распознавание на сервере не настроено');
        let job=pendingTranscriptions.get(row.id);
        if(!job){
          if(activeTranscriptions>=2)throw error(429,'Сейчас распознаются другие сообщения. Попробуйте через минуту');
          activeTranscriptions++;
          job=(async()=>{
            try{
              const bytes=await readFile(join(uploads,file.id));
              const transcript=await transcriber({bytes,name:file.name,mime:file.mime});
              const latest=get(row.id);if(!latest||latest.deleted_at)throw error(410,'Сообщение удалено');
              return transcript;
            }finally{activeTranscriptions--;pendingTranscriptions.delete(row.id);}
          })();
          pendingTranscriptions.set(row.id,job);
        }
        const transcript=await job;authorized(row.id,uid);if(row.id<=cutoff(row.chat_id,uid))throw error(404,'Сообщение не найдено');res.setHeader('Cache-Control','no-store');json(res,200,{transcript});return true;
      }
      const data=await body(req);
      row=authorized(Number(messageMatch[1]),uid);
      if(row.deleted_at){if(action==='delete'&&(row.sender_id===uid||canModerate(row.chat_id,uid))){json(res,200,visibleHydrate(row,uid));return true;}throw error(410,'Сообщение удалено');}
      if(action==='media-spoiler'){json(res,200,setMediaSpoiler(row,uid,data.hidden));return true;}
      if(action==='album-order'){json(res,200,reorderAlbum(row,uid,data.message_ids));return true;}
      let reactionEvent;
      if(action==='vote'||action==='check'){
        const interactive=row.interactive?JSON.parse(row.interactive):null;
        if(action==='vote'){
          const poll=interactive?.poll;if(!poll)throw error(400,'В сообщении нет опроса');
          if(!(data.option===null||Number.isSafeInteger(data.option)&&data.option>=0&&data.option<poll.options.length))throw error(400,'Неверный вариант ответа');
          for(const o of poll.options)o.voters=o.voters.filter(id=>id!==uid);
          if(data.option!==null)poll.options[data.option].voters.push(uid);
        }else{
          canPublish(row.chat_id,uid);const checklist=interactive?.checklist;if(!checklist)throw error(400,'В сообщении нет списка');
          if(!Number.isSafeInteger(data.item)||data.item<0||data.item>=checklist.items.length||typeof data.done!=='boolean')throw error(400,'Неверный пункт списка');
          checklist.items[data.item].done=data.done;
        }
        db.prepare('UPDATE messages SET interactive=? WHERE id=?').run(JSON.stringify(interactive),row.id);
      }else if(action==='edit'){
        if(row.interactive)throw error(400,'Опросы и списки нельзя изменять как текст');
        canPublish(row.chat_id,uid);
        if(row.sender_id!==uid)throw error(403,'Можно изменять только свои сообщения');
        const text=String(data.text||'');if(text.length>4000||(!text.trim()&&!row.attachment_id))throw error(400,'Введите текст до 4000 символов');
        if(data.emoji_entities!==undefined&&!Array.isArray(data.emoji_entities))throw error(400,'Некорректные пользовательские эмодзи');
        const entities=expressions()?.entities(text,data.emoji_entities,uid,false,new Set((expressions()?.hydrateEntities(row.id)||[]).map(e=>e.id)))||[];
        db.exec('BEGIN IMMEDIATE');try{db.prepare('UPDATE messages SET text=?,edited_at=? WHERE id=?').run(text,new Date().toISOString(),row.id);expressions()?.recordEntities(row.id,entities);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}
      }else if(action==='delete'){
        if(row.sender_id!==uid&&!canModerate(row.chat_id,uid))throw error(403,'Можно удалять только свои сообщения');
        db.exec('BEGIN IMMEDIATE');try{
          db.prepare('UPDATE messages SET text=\'\',transcript=NULL,deleted_at=? WHERE id=?').run(new Date().toISOString(),row.id);
          expressions()?.recordEntities(row.id,[]);
          db.prepare('DELETE FROM reactions WHERE message_id=?').run(row.id);db.prepare('DELETE FROM pins WHERE message_id=?').run(row.id);db.exec('COMMIT');
        }catch(e){db.exec('ROLLBACK');throw e;}
        releaseDeletedAttachment(row.attachment_id);
      }else if(action==='react'){
        const policy=db.prepare('SELECT allowed_reactions FROM chats WHERE id=COALESCE((SELECT parent_id FROM chats WHERE id=?),?)').get(row.chat_id,row.chat_id)?.allowed_reactions;
        if(data.active&&policy!==null&&policy!==undefined&&!JSON.parse(policy).includes(data.emoji))throw error(403,'Эта реакция отключена в настройках группы');
        if(!isEmoji(data.emoji)||typeof data.active!=='boolean')throw error(400,'Некорректная реакция');
        if(data.active&&!db.prepare('SELECT 1 FROM reactions WHERE message_id=? AND user_id=? AND emoji=?').get(row.id,uid,data.emoji)){const userMax=Math.max(20,Math.min(100,Number(process.env.EMOJI_REACTIONS_PER_USER)||20)),messageMax=Math.max(userMax,Math.min(100,Number(process.env.EMOJI_REACTION_TYPES)||100));if(db.prepare('SELECT count(*) n FROM reactions WHERE message_id=? AND user_id=?').get(row.id,uid).n>=userMax)throw error(400,'Достигнут лимит реакций пользователя');if(!db.prepare('SELECT 1 FROM reactions WHERE message_id=? AND emoji=?').get(row.id,data.emoji)&&db.prepare('SELECT count(DISTINCT emoji) n FROM reactions WHERE message_id=?').get(row.id).n>=messageMax)throw error(400,'Достигнут лимит типов реакций');}const result=data.active?db.prepare('INSERT OR IGNORE INTO reactions VALUES(?,?,?)').run(row.id,uid,data.emoji):db.prepare('DELETE FROM reactions WHERE message_id=? AND user_id=? AND emoji=?').run(row.id,uid,data.emoji);
        if(result.changes)reactionEvent={user_id:uid,emoji:data.emoji,active:data.active};
      }else if(action==='pin'){
        const permissions=permission(row.chat_id,uid);if(['group','channel'].includes(permissions.kind)&&!['admin','owner'].includes(permissions.role))throw error(403,'Закреплять могут только администраторы');
        if(typeof data.pinned!=='boolean')throw error(400,'Укажите pinned');
        if(data.pinned){if(db.prepare('SELECT COUNT(*) AS n FROM pins WHERE chat_id=?').get(row.chat_id).n>=20&&!db.prepare('SELECT 1 FROM pins WHERE message_id=?').get(row.id))throw error(400,'Максимум 20 закреплений');db.prepare('INSERT OR IGNORE INTO pins VALUES(?,?)').run(row.chat_id,row.id);}
        else db.prepare('DELETE FROM pins WHERE message_id=?').run(row.id);
      }else if(action==='forward'){
        const chat=Number(data.chat_id);member(chat,uid);
        const result=insert(chat,uid,{text:row.text,attachment_id:row.attachment_id,forwarded_name:row.forwarded_name||userById(row.sender_id).name,forward_source:row.id,media_spoiler:!!row.media_spoiler,client_id:data.client_id,emoji_entities:expressions()?.hydrateEntities(row.id),forward_expression_id:row.expression_id,...(row.interactive?JSON.parse(row.interactive):{})});
        const message=hydrate(result.row);if(result.created)broadcast(chat,{type:'message',message});json(res,result.created?201:200,message);return true;
      }else return false;
      const updated=get(row.id);changed(updated,reactionEvent?{reaction:reactionEvent}:{});json(res,200,visibleReply(hydrate(updated),uid));return true;
    }
    return false;
  };
  handle.forViewer=(message,uid)=>{
    const hidden=cutoff(message.chat_id,uid);
    return message.id<=hidden?null:visibleReply(message,uid,hidden);
  };
  handle.expireDrafts=drafts.expire;
  handle.cleanupUnused=cleanupUnused;handle.hydrate=hydrate;handle.close=scheduled.close;handle.scheduledTick=scheduled.tick;
  return handle;
}
