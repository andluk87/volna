const fail=(status,message)=>Object.assign(new Error(message),{status});
const lifetime=7*24*60*60*1000;
const allowed=new Set(['version','text','emoji_entities']);
const entityFields=new Set(['id','start','length']);

function validate(data){
  const entities=data.emoji_entities===undefined?[]:data.emoji_entities;
  if(Object.keys(data).some(key=>!allowed.has(key))||
    !Number.isSafeInteger(data.version)||data.version<0||
    typeof data.text!=='string'||data.text.length>4000||!data.text.isWellFormed()||data.text.includes('\0')||
    !Array.isArray(entities)||entities.length>100||
    entities.some(e=>!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).some(key=>!entityFields.has(key))))
    throw fail(400,'Некорректный черновик');
  return entities;
}

// Private to the account and chat. Keep a version when erasing content so an
// old offline edit cannot resurrect a cleared or expired draft.
export function cloudDrafts({db,auth,member,canPublish,expressions,body,json,publish}){
  db.exec(`CREATE TABLE IF NOT EXISTS cloud_drafts(
    user_id INTEGER NOT NULL, chat_id INTEGER NOT NULL,
    version INTEGER NOT NULL, text TEXT NOT NULL, emoji_json TEXT NOT NULL,
    updated_at INTEGER NOT NULL, PRIMARY KEY(user_id,chat_id),
    FOREIGN KEY(chat_id,user_id) REFERENCES members(chat_id,user_id) ON DELETE CASCADE);
    CREATE INDEX IF NOT EXISTS cloud_draft_expiry ON cloud_drafts(updated_at) WHERE updated_at>0;`);
  // clear-history and delete-chat both write the viewer-specific cutoff.
  for(const [suffix,action] of [['insert','INSERT'],['update','UPDATE OF hidden_before']]){
    db.exec(`CREATE TRIGGER IF NOT EXISTS clear_cloud_draft_${suffix} AFTER ${action} ON chat_visibility BEGIN
      UPDATE cloud_drafts SET version=version+1,text='',emoji_json='[]',updated_at=0
        WHERE user_id=NEW.user_id AND chat_id=NEW.chat_id AND updated_at>0;
    END;`);
  }
  const lookup=db.prepare('SELECT version,text,emoji_json FROM cloud_drafts WHERE user_id=? AND chat_id=?');
  const put=db.prepare(`INSERT INTO cloud_drafts(user_id,chat_id,version,text,emoji_json,updated_at) VALUES(?,?,?,?,?,?)
    ON CONFLICT(user_id,chat_id) DO UPDATE SET version=excluded.version,text=excluded.text,
    emoji_json=excluded.emoji_json,updated_at=excluded.updated_at`);
  const purge=db.prepare(`UPDATE cloud_drafts SET version=version+1,text='',emoji_json='[]',updated_at=0
    WHERE updated_at>0 AND updated_at<=? RETURNING user_id,chat_id`);
  const notify=(user_id,chat_id)=>publish([user_id],{type:'draft',user_id,chat_id});
  function expire(){
    for(const row of purge.all(Date.now()-lifetime))notify(row.user_id,row.chat_id);
  }
  function access(chat,uid){
    canPublish(chat,uid);
    const row=db.prepare('SELECT parent_id,topic_deleted FROM chats WHERE id=?').get(chat);
    if(!row||row.topic_deleted)throw fail(404,'Чат не найден');
    if(row.parent_id)member(row.parent_id,uid);
    if(db.prepare('SELECT 1 FROM login_code_channels WHERE chat_id=?').get(chat))
      throw fail(403,'Служебный канал доступен только для чтения');
  }
  function hydrate(text,entities,uid,reading){
    if(!entities.length)return [];
    const engine=expressions();
    const available=db.prepare('SELECT 1 FROM attachments WHERE id=? AND admin_blocked=0');
    // Re-check pack access, Unicode boundaries, fallback text and file status.
    // A removed emoji remains readable as the plain fallback in the draft.
    try{
      const enriched=engine.entities(text,entities,uid);
      const visible=enriched.filter(e=>available.get(e.attachment_id)&&!engine.blockedFile(e.attachment_id));
      if(!reading&&visible.length!==enriched.length)throw fail(400,'Эмодзи недоступен');
      return visible;
    }catch(error){
      if(reading&&[400,404].includes(error.status))return [];
      if(error.status===404)throw fail(400,'Эмодзи недоступен');
      throw error;
    }
  }
  const handle=async(req,res,url,uid)=>{
    const match=url.pathname.match(/^\/api\/chats\/(\d+)\/draft$/);
    if(!match)return false;
    res.setHeader('Cache-Control','private, no-store');
    const chat=Number(match[1]);
    if(!Number.isSafeInteger(chat)||chat<1)throw fail(404,'Чат не найден');
    const writing=req.method==='POST';
    if(!writing&&req.method!=='GET')throw fail(405,'Метод не поддерживается');
    const data=writing?await body(req):null;
    if(writing&&auth(req).user_id!==uid)throw fail(401,'Войдите в аккаунт заново');
    expire();
    let result,changed=false;
    if(writing)db.exec('BEGIN IMMEDIATE');
    try{
      access(chat,uid);
      const old=lookup.get(uid,chat)??{version:0,text:'',emoji_json:'[]'};
      if(writing){
        const entities=hydrate(data.text,validate(data),uid,false);
        const serialized=JSON.stringify(entities.map(({id,start,length})=>({id,start,length})));
        changed=data.text!==old.text||serialized!==old.emoji_json;
        if(changed&&data.version!==old.version)throw fail(409,'Черновик изменён на другом устройстве');
        const version=old.version+Number(changed);
        if(changed)put.run(uid,chat,version,data.text,serialized,data.text.length?Date.now():0);
        result={version,text:data.text,emoji_entities:entities};
        db.exec('COMMIT');
      }else{
        result={version:old.version,text:old.text,emoji_entities:hydrate(old.text,JSON.parse(old.emoji_json),uid,true)};
      }
    }catch(error){
      if(writing)db.exec('ROLLBACK');
      throw error;
    }
    if(changed)notify(uid,chat);
    json(res,200,result);
    return true;
  };
  handle.expire=expire;
  return handle;
}
