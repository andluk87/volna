import {randomInt} from 'node:crypto';
import {readFileSync} from 'node:fs';import {join} from 'node:path';
const fail=(status,message,extra={})=>Object.assign(new Error(message),{status,...extra});
export const reservedUsernames=new Set('admin administrator root support help volna api app auth login logout register settings profile users groups topics download downloads assets icons static public index landing offline sw manifest robots favicon health www mail ftp server moderator system bot notifications security privacy terms'.split(' '));
export function canonicalUsername(value){return typeof value==='string'?value.trim().replace(/^@/,'').toLowerCase():'';}
export function usernameContainsPhone(value,phone){
 return /^\+[1-9]\d{7,14}$/.test(phone)&&value.replace(/\D/g,'').includes(phone.slice(1));
}
export function usernameProblem(value,{phone}={}){
 if(!/^[a-z0-9_]{4,32}$/.test(value))return 'От 4 до 32 символов: латинские буквы, цифры и _';
 if(usernameContainsPhone(value,phone))return 'Публичный ник не должен содержать ваш номер телефона';
 if(/^\d+$/.test(value))return 'Для собственного ника добавьте латинскую букву или _';
 if(reservedUsernames.has(value))return 'Этот username зарезервирован';return null;
}
// Called inside the same write transaction as the insert or migration.
export function availableUsername(db,random=randomInt){
 const taken=db.prepare('SELECT 1 FROM users WHERE username_normalized=?');
 for(let attempt=0;attempt<16;attempt++){
  const nick='user_'+Array.from({length:12},()=>String.fromCharCode(97+random(26))).join('');
  if(!taken.get(nick))return nick;
 }
 throw Error('Не удалось подобрать свободный ник');
}
function migratePhoneUsernames(db){
 // Apply the same privacy rule to legacy automatic aliases and older
 // custom names containing the entire owner's phone. Partial matches stay.
 const rows=db.prepare("SELECT id,username,phone FROM users WHERE phone LIKE '+%' AND username GLOB '*[0-9]*'").all();
 const changed=[],update=db.prepare('UPDATE users SET username=? WHERE id=?');
 for(const row of rows){
  if(!usernameContainsPhone(row.username,row.phone))continue;
  update.run(availableUsername(db),row.id);
  changed.push(row.id);
 }
 // Suppress the old opaque-alias -> phone migration on a downgrade.
 db.prepare("INSERT OR IGNORE INTO auth_settings(key,value) VALUES('phone-usernames-v1','done')").run();
 // Existing clients request only contacts changed since their last sync.
 // Older databases may predate the address book entirely.
 if(!changed.length||!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='account_contacts'").get())return;
 const ids=JSON.stringify(changed);
 db.prepare(`UPDATE contact_settings SET version=version+1 WHERE owner IN (
  SELECT owner FROM account_contacts WHERE deleted=0 AND linked IN (SELECT value FROM json_each(?))
 )`).run(ids);
 db.prepare(`UPDATE account_contacts SET version=(SELECT version FROM contact_settings WHERE owner=account_contacts.owner),updated=?
  WHERE deleted=0 AND linked IN (SELECT value FROM json_each(?))`).run(Date.now(),ids);
}
export function usernames({db,body,json,userById,publish,uploads,publicBase=process.env.PUBLIC_BASE_URL||'https://volna.lknet.ru'}){
 const origin=new URL(publicBase);if(origin.protocol!=='https:'||origin.username||origin.password||origin.search||origin.hash)throw Error('PUBLIC_BASE_URL requires HTTPS');const base=origin.href.replace(/\/$/,'');
 db.exec('BEGIN IMMEDIATE');try{
 const cols=new Set(db.prepare('PRAGMA table_info(users)').all().map(x=>x.name));
 for(const [name,type] of Object.entries({username_normalized:'TEXT',created_at:'TEXT',updated_at:'TEXT'}))if(!cols.has(name))db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
 db.exec(`UPDATE users SET username_normalized=lower(username),created_at=COALESCE(created_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')),updated_at=COALESCE(updated_at,strftime('%Y-%m-%dT%H:%M:%fZ','now'))
 WHERE username_normalized IS NOT lower(username) OR created_at IS NULL OR updated_at IS NULL;
 CREATE UNIQUE INDEX IF NOT EXISTS users_username_normalized ON users(username_normalized);
 CREATE TRIGGER IF NOT EXISTS user_profile_timestamp AFTER UPDATE OF name,bio,avatar_id,avatar_hidden ON users BEGIN UPDATE users SET updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id; END;
 CREATE TRIGGER IF NOT EXISTS username_insert AFTER INSERT ON users BEGIN UPDATE users SET username_normalized=lower(NEW.username),created_at=COALESCE(NEW.created_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')),updated_at=COALESCE(NEW.updated_at,strftime('%Y-%m-%dT%H:%M:%fZ','now')) WHERE id=NEW.id; END;
 CREATE TRIGGER IF NOT EXISTS username_update AFTER UPDATE OF username ON users BEGIN UPDATE users SET username_normalized=lower(NEW.username),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.id; END;`);
 migratePhoneUsernames(db);
 db.exec('COMMIT');
 }catch(e){db.exec('ROLLBACK');throw e;}
 const decorate=user=>user&&({...user,display_username:'@'+user.username,profile_url:base+'/'+user.username});
 const free=(nick,uid)=>!reservedUsernames.has(nick)&&!db.prepare('SELECT 1 FROM users WHERE username_normalized=? AND id<>?').get(nick,uid);
 const ownerPhone=uid=>db.prepare('SELECT phone FROM users WHERE id=?').get(uid)?.phone;
 function suggestions(nick,uid){const out=[],phone=ownerPhone(uid);for(let i=1;out.length<5&&i<10000;i++){const suffix=i===1?'1':i===2?'24':i===3?'_01':i===4?'_volna':'_'+i;const candidate=nick.slice(0,32-suffix.length)+suffix;if(!usernameProblem(candidate,{phone})&&free(candidate,uid)&&!out.includes(candidate))out.push(candidate);}return out;}
 function check(value,uid){const username=canonicalUsername(value);const reason=usernameProblem(username,{phone:ownerPhone(uid)});if(reason)return {available:false,valid:false,username,reason,suggestions:reservedUsernames.has(username)?suggestions(username,uid):[]};const available=free(username,uid);return {available,valid:true,username,...(!available?{suggestions:suggestions(username,uid)}:{})};}
 function search(raw,uid){const q=String(raw||'').trim().slice(0,100),nick=canonicalUsername(q);if(nick.length<2)return [];
 // Exact phone discovery, including its privacy policy and rate limit, is
 // handled exclusively by contacts before username search.
 if(/^[+0-9\s().-]+$/.test(q))return [];
 const rows=db.prepare(`SELECT id FROM users WHERE id<>? AND phone NOT LIKE 'deleted:%' AND (instr(username_normalized,?)=1 OR instr(casefold(name),casefold(?))>0 OR CAST(id AS TEXT)=?) ORDER BY CASE WHEN username_normalized=? THEN 0 WHEN instr(username_normalized,?)=1 THEN 1 ELSE 2 END,username_normalized LIMIT 30`).all(uid,nick,nick,nick,nick,nick);
 const allowed=rows.filter(({id})=>{const u=db.prepare('SELECT phone,username FROM users WHERE id=?').get(id);if(!u?.username.match(/^\d+(?:_\d+)?$/))return true;const policy=db.prepare('SELECT discovery FROM contact_settings WHERE owner=?').get(id)?.discovery||'everyone';if(policy==='everyone')return true;if(policy==='nobody')return false;return !!db.prepare('SELECT 1 FROM account_contacts c,json_each(c.phones) p WHERE c.owner=? AND c.deleted=0 AND p.value=(SELECT phone FROM users WHERE id=?)').get(id,uid);});
 const aliases=db.prepare("SELECT DISTINCT linked AS id FROM account_contacts WHERE owner=? AND deleted=0 AND linked IS NOT NULL AND (instr(casefold(custom_name),casefold(?))>0 OR instr(casefold(phonebook_name),casefold(?))>0) LIMIT 30").all(uid,q,q);
 return [...new Map([...allowed,...aliases].map(({id})=>[id,decorate(userById(id))])).values()];
 }
 async function publicHandle(req,res,url){const m=url.pathname.match(/^\/api\/public\/users\/([a-zA-Z0-9_]{4,32})(\/avatar)?$/);if(!m||req.method!=='GET')return false;
 const row=db.prepare("SELECT id,avatar_id,avatar_hidden,username FROM users WHERE username_normalized=? AND phone NOT LIKE 'deleted:%'").get(m[1].toLowerCase());if(!row||(/^\d+(?:_\d+)?$/.test(row.username)&&(db.prepare('SELECT discovery FROM contact_settings WHERE owner=?').get(row.id)?.discovery||'everyone')!=='everyone'))throw fail(404,'Профиль не найден');
 if(m[2]){if(row.avatar_hidden||!row.avatar_id)throw fail(404,'Фото не найдено');const file=db.prepare('SELECT mime,admin_blocked FROM attachments WHERE id=?').get(row.avatar_id);if(!file||file.admin_blocked||!['image/png','image/jpeg','image/webp'].includes(file.mime))throw fail(404,'Фото не найдено');const data=readFileSync(join(uploads,row.avatar_id));res.writeHead(200,{'Content-Type':file.mime,'Content-Length':data.length});res.end(data);}
 else{const user=decorate(userById(row.id));user.avatar_url=row.avatar_hidden||!row.avatar_id?null:`/api/public/users/${user.username}/avatar`;delete user.online;delete user.last_seen;json(res,200,user);}return true;
 }
 async function handle(req,res,url,uid){const path=url.pathname;
 if(path==='/api/users/username/check'&&req.method==='GET'){json(res,200,check(url.searchParams.get('username'),uid));return true;}
 if(path==='/api/users/me/onboarding'&&req.method==='POST'){
 const data=await body(req),first=typeof data.first_name==='string'?data.first_name.trim():'',last=typeof data.last_name==='string'?data.last_name.trim():'';
 if(!first||!last||first.length>32||last.length>32||first.length+last.length>63||/[\x00-\x1f\x7f]/.test(first+last))throw fail(400,'Введите имя и фамилию, до 32 символов каждое');
 const username=canonicalUsername(data.username),reason=usernameProblem(username,{phone:ownerPhone(uid)});if(reason)throw fail(400,reason);
 if(!free(username,uid))throw fail(409,'Этот ник уже занят',{suggestions:suggestions(username,uid)});
 try{db.prepare('UPDATE users SET first_name=?,last_name=?,name=?,username=?,profile_setup_required=0 WHERE id=?').run(first,last,first+' '+last,username,uid);}
 catch(e){if(String(e.message).includes('UNIQUE'))throw fail(409,'Этот ник уже занят',{suggestions:suggestions(username,uid)});throw e;}
 const peers=db.prepare('SELECT DISTINCT peer.user_id FROM members m JOIN members peer ON peer.chat_id=m.chat_id WHERE m.user_id=?').all(uid).map(r=>r.user_id);
 publish([...new Set([uid,...peers])],{type:'profile',user_id:uid,user:decorate(userById(uid))});json(res,200,{success:true,user:decorate(userById(uid,true))});return true;
 }
 if(path==='/api/users/me/username'&&['PATCH','POST'].includes(req.method)){
 const data=await body(req),result=check(data.username,uid);if(!result.valid)throw fail(400,result.reason,{suggestions:result.suggestions});if(!result.available)throw fail(409,'Этот username уже занят',{suggestions:result.suggestions});
 try{db.prepare('UPDATE users SET username=? WHERE id=?').run(result.username,uid);}catch(e){if(e.code==='ERR_SQLITE_ERROR'&&String(e.message).includes('UNIQUE'))throw fail(409,'Этот username уже занят',{suggestions:suggestions(result.username,uid)});throw e;}
 const user=decorate(userById(uid,true));const peers=db.prepare('SELECT DISTINCT peer.user_id FROM members m JOIN members peer ON peer.chat_id=m.chat_id WHERE m.user_id=?').all(uid).map(r=>r.user_id);publish([...new Set([uid,...peers])],{type:'profile',user_id:uid,user:decorate(userById(uid))});json(res,200,{success:true,username:user.username,display_username:user.display_username,profile_url:user.profile_url,user});return true;
 }
 if(['/api/users','/api/users/search'].includes(path)&&req.method==='GET'){const users=search(url.searchParams.get('q'),uid);json(res,200,path.endsWith('/search')?{users}:users);return true;}
 return false;
 }
 return {handle,publicHandle,decorate};
}
