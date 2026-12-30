import {callRequestBudget} from './call-request-budget.mjs';
import {createCallLog} from './call-log.mjs';
import {createPresence} from './presence.mjs';
import {loginCodeMessages} from './login-code-messages.mjs';
import {profilePosts,expireStories} from './profile-posts.mjs';
import {accountAppearance} from './appearance.mjs';
import {createNewsChannel} from './news.mjs';
import http from 'node:http';
import {folders} from './folders.mjs';
import {contacts} from './contacts.mjs';
import {initAdminSchema,readAdminSettings} from './admin-config.mjs';
import {botMenus} from './bot-menus.mjs';
import {callDebugBot} from './call-debug-bot.mjs';
import {callLogAccess} from './call-log-access.mjs';
import {createAdminServer} from './admin.mjs';
import { messaging } from './messaging.mjs';
import { notifications } from './push.mjs';
import { calls } from './calls.mjs';
import { mobile } from './mobile.mjs';
import { expressions } from './expressions.mjs';
import { profiles } from './profiles.mjs';
import { communities } from './communities.mjs';
import { topics,topicNotification,topicNotificationMode } from './topics.mjs';
import { usernames } from './usernames.mjs';
import { phoneAuth } from './phone-auth.mjs';
import { createTranscriber } from './transcription.mjs';
import { DatabaseSync } from 'node:sqlite';
import { randomInt, createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const digest = value => createHash('sha256').update(value).digest('hex');
const fail = (status, message) => Object.assign(new Error(message), { status });
export function createApp({ pushSender, callLogOptions={}, callDebugOptions={}, phoneAuthOptions={}, adminOptions={}, smsOptions={}, transcriber=createTranscriber(), database = process.env.DB_PATH || './data/volna.db', newsEnabled = database!==':memory:'&&process.env.VOLNA_NEWS_CHANNEL!=='0', uploads = process.env.UPLOAD_PATH || join(dirname(database === ':memory:' ? './data/volna.db' : database), 'uploads'), origins = (process.env.ALLOWED_ORIGINS || 'http://localhost:8080,http://localhost:5173,https://localhost,app://volna').split(',') } = {}) {
  if (database !== ':memory:') mkdirSync(dirname(database), { recursive: true });
  const db = new DatabaseSync(database);
  const legacy = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (legacy && !db.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='phone')) {
    db.close(); throw Error('Legacy authentication database: run scripts/migrate-phone-auth.sh before starting 0.12.0. Backup is mandatory.');
  }
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, phone TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY, pair TEXT UNIQUE NOT NULL);
    CREATE TABLE IF NOT EXISTS members(chat_id INTEGER REFERENCES chats(id), user_id INTEGER REFERENCES users(id), last_read INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(chat_id,user_id));
    CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES chats(id), sender_id INTEGER NOT NULL REFERENCES users(id), text TEXT NOT NULL, client_id TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(sender_id,client_id));
    CREATE INDEX IF NOT EXISTS messages_chat ON messages(chat_id,id);
    CREATE INDEX IF NOT EXISTS members_user ON members(user_id,chat_id);
    CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires);`);
  // New IDs cannot accidentally reuse legacy Android cache/account IDs.
  if (!db.prepare("SELECT 1 FROM sqlite_sequence WHERE name='users'").get()) db.prepare("INSERT INTO sqlite_sequence(name,seq) VALUES('users',?)").run(randomInt(1000000000,2000000000));
  if(!db.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='last_seen'))db.exec('ALTER TABLE users ADD COLUMN last_seen INTEGER');
  const profileColumns=new Set(db.prepare('PRAGMA table_info(users)').all().map(c=>c.name));
  for(const [name,type] of Object.entries({first_name:"TEXT NOT NULL DEFAULT ''",last_name:"TEXT NOT NULL DEFAULT ''",profile_setup_required:'INTEGER NOT NULL DEFAULT 0'}))if(!profileColumns.has(name))db.exec(`ALTER TABLE users ADD COLUMN ${name} ${type}`);
  initAdminSchema(db);
  const streams = new Map(), limits = new Map();
  let presenceService;
  let newsService;
  let loginCodeService;
  let diagnosticBot;
  const userById = (id,own=false) => {
    const row=db.prepare('SELECT id,username,name,bio,avatar_id,avatar_hidden,phone,last_seen,first_name,last_name,profile_setup_required,emoji_status FROM users WHERE id=?').get(id);
    if(!row)return;
    const user={id:row.id,username:row.username,name:row.name,bio:row.bio,online:presenceService?.online(row.id)||false,last_seen:row.last_seen};
    if(own&&row.emoji_status)user.emoji_status=row.emoji_status;
    if(own){user.phone=row.phone;user.first_name=row.first_name;user.last_name=row.last_name;user.profile_setup_required=!!row.profile_setup_required;}
    user.avatar_url=row.avatar_hidden?null:row.avatar_id?`/api/files/${row.avatar_id}`:null;
    return usernameService?.decorate(user)||user;
  };
  let usernameService;
  let mobileService;
  let contactService;
  const auth = req => {
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    const session = db.prepare('SELECT * FROM sessions WHERE token=? AND expires>?').get(digest(token), Date.now());
    if (!session) throw fail(401, 'Войдите в аккаунт заново');
    if(db.prepare('SELECT admin_blocked FROM users WHERE id=?').get(session.user_id)?.admin_blocked)throw fail(403,'Аккаунт заблокирован администратором');
    mobileService?.touch(req,session);newsService?.enroll(session.user_id);
    return session;
  };
  const member = (chat, user) => {
    if(db.prepare('SELECT admin_blocked FROM users WHERE id=?').get(user)?.admin_blocked)throw fail(403,'Аккаунт заблокирован администратором');
    if(db.prepare('SELECT admin_deleted FROM chats WHERE id=?').get(chat)?.admin_deleted)throw fail(404,'Чат удалён администратором');
    if (!db.prepare('SELECT 1 FROM members WHERE chat_id=? AND user_id=?').get(chat, user)) throw fail(404, 'Чат не найден');
  };
  const publish = (users, event) => {
    for (const id of users) for (const res of streams.get(id) || []) {
      let visible=event;
      if(event.message){
        const message=handleMessaging.forViewer(event.message,id);
        if(!message)continue;
        visible={...event,message};
      }
      if (!res.write(`data: ${JSON.stringify(contactService?.personalize(id,visible)||visible)}\n\n`)) res.end();
    }
  };
  const presenceChanged=uid=>{const viewers=db.prepare("SELECT DISTINCT other.user_id FROM members me JOIN members other ON me.chat_id=other.chat_id JOIN chats c ON c.id=me.chat_id WHERE c.kind='direct' AND me.user_id=? AND other.user_id<>?").all(uid,uid).map(row=>row.user_id).filter(id=>contactService?.canSeePresence(id,uid));publish(viewers,{type:'chats'});};
  presenceService=createPresence({db,onChange:presenceChanged});
  let pushService;
  const broadcast = (chat, event) => {const users=db.prepare('SELECT user_id FROM members WHERE chat_id=?').all(chat).map(x=>x.user_id);if(['message','message-update'].includes(event.type)){for(const uid of users)publish([uid],{...event,notify:event.notify===false?false:topicNotification(db,chat,uid,event.message.text,event.message.reply_to),silent:event.message.silent===1||topicNotificationMode(db,chat,uid)==='silent'});if(event.type==='message')pushService?.message(chat,event.message);}else publish(users,event);};
  const json = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(contactService?.personalize(res.volnaViewer,data)||data)); };
  const body = async req => {
    if(req.volnaParsedBody){const data=req.volnaParsedBody;delete req.volnaParsedBody;return data;}
    const path=req.url?.split('?')[0];
    const maxBytes=/^\/api\/chats\/\d+\/(draft|changes)$/.test(path)?65536:path?.startsWith('/api/me/appearance/')?12582912:path==='/api/folders'?262144:path==='/api/contacts/sync'?65536:20000;
    const chunks=[];
    let bytes=0;
    for await(const chunk of req){
      bytes+=chunk.length;
      if(bytes>maxBytes)throw fail(413,'Слишком большой запрос');
      chunks.push(chunk);
    }
    // A chunk may end in the middle of a UTF-8 character.
    const raw=Buffer.concat(chunks,bytes).toString('utf8');
    try { const value = JSON.parse(raw || '{}'); if (!value || Array.isArray(value) || typeof value !== 'object') throw Error(); return value; } catch { throw fail(400, 'Некорректный JSON'); }
  };
  const limit = (key, max) => {
    const now = Date.now(); let item = limits.get(key);
    if (!item || item.until < now) { item = { count: 0, until: now + 60000 }; limits.set(key, item); }
    if (++item.count > max) throw Object.assign(fail(429, 'Слишком много запросов. Подождите минуту'),{retry_at:item.until});
  };
  const disconnect=(uid,token)=>{presenceService?.removeSession(token);for(const stream of streams.get(uid)||[])if(stream.sessionToken===token)stream.end();};
  const phoneService=phoneAuth({db,smsOptions,json,body,userById,auth,disconnect,onLoginCode:event=>loginCodeService?.deliver(event),onNewSession:event=>loginCodeService?.newSession(event),onChallengeChanged:()=>loginCodeService?.refresh(),loginCheck:(uid)=>{if(uid&&db.prepare('SELECT admin_blocked FROM users WHERE id=?').get(uid)?.admin_blocked)throw fail(403,'Аккаунт заблокирован администратором');if(!uid&&!readAdminSettings(db).registration_enabled)throw fail(403,'Регистрация новых пользователей временно закрыта');},...phoneAuthOptions});
  const handleAppearance = accountAppearance({db,body,json});
  const handleFolders = folders({db,body,json,publish});
  const handleProfiles = profiles({db,uploads,auth,publish,userById,json,body});
  usernameService=usernames({db,body,json,userById,publish,uploads});
  const handlePosts=profilePosts({db,uploads,auth,body,json,userById,publish});
  let expressionService;
  const handleMessaging = messaging({db,uploads,auth,member,broadcast,userById,json,body,transcriber,expressions:()=>expressionService,serviceMessages:()=>loginCodeService,onMessage:row=>diagnosticBot?.message(row),isOnline:id=>presenceService.online(id),canSeePresence:(uid,id)=>contactService?.canSeePresence(uid,id)||false,publish});
  expressionService=expressions({db,uploads,body,json,member,publish});
  handleMessaging.cleanupUnused();
  const handleCommunities = communities({db,member,broadcast,publish,json,body,userById,hydrate:handleMessaging.hydrate,online:id=>presenceService?.online(id)||false});
  loginCodeService=loginCodeMessages({db,broadcast,hydrate:row=>handleMessaging.hydrate(row,{serviceContent:true}),clock:phoneAuthOptions.clock||Date.now});
  const handleTopics=topics({db,body,json,member,broadcast,publish});
  const callLog=createCallLog({directory:database===':memory:'?null:join(dirname(database),'logs'),...callLogOptions});callLog.write('server.started',{reason:'call_logging_enabled'});
  const callDebug=callLogAccess({db,file:callLog.file,clock:adminOptions.clock||Date.now});
  const commandMenus=botMenus({db,json,member});
  diagnosticBot=callDebugBot({menus:commandMenus,db,access:callDebug,broadcast,hydrate:handleMessaging.hydrate,adminPhone:adminOptions.adminPhone,publicOrigin:callDebugOptions.publicOrigin??(process.env.CHAT_DOMAIN?`https://${process.env.CHAT_DOMAIN}`:undefined),clock:adminOptions.clock||Date.now});
  let callService;
  pushService = notifications({callLog:callLog.write,db,auth,body,json,sender:pushSender,callReceipt:id=>callService?.receipt(id),contactDisplay:(uid,id,name)=>contactService?.display(uid,id,name)||name});

  callService = calls({log:callLog.write,db,auth,body,json,userById,onRing:pushService.call,onEnd:pushService.endCall,onEvent:(users,event)=>publish(users,event),onChange:(chat,users)=>publish(users,{type:'chats',chat_id:chat,call_history:true})});
  mobileService=mobile({db,auth,body,json,userById,online:id=>presenceService?.online(id)||false,
    disconnect:(uid,token)=>{presenceService?.removeSession(token);for(const stream of streams.get(uid)||[])if(stream.sessionToken===token)stream.end();}});
  contactService=contacts({db,body,json,publish,userById});
  const adminService=createAdminServer({callDebug,db,smsOptions,uploads,json,body,publish,broadcast,hydrate:handleMessaging.hydrate,userById,disconnectUser:uid=>{for(const stream of streams.get(uid)||[])stream.end();},cleanupFiles:handleMessaging.cleanupUnused,callService,...adminOptions});
  if(newsEnabled)newsService=createNewsChannel({db,uploads});
  const cleanup = setInterval(() => {
    loginCodeService.refresh();
    const now = Date.now(); for (const [key, entry] of limits) if (entry.until < now) limits.delete(key);
    phoneService.cleanup(); adminService.cleanup();callDebug.cleanup();
    handleMessaging.expireDrafts();
    if(expireStories(db,now))handleMessaging.cleanupUnused();
    for (const list of streams.values()) for (const res of list) if (res.sessionExpires < now) res.end();
  }, 30000); cleanup.unref();
  const server = http.createServer(async (req, res) => {
    if (req.method === 'POST' && req.url?.split('?')[0] === '/api/uploads') {
      req.setTimeout(120000, () => { if (!req.complete) req.destroy(); });
    }
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Cache-Control', 'no-store');
    try {
      const origin = req.headers.origin;
      if (origin && !origins.includes(origin)) throw fail(403, 'Источник запроса не разрешён');
      if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Access-Control-Allow-Credentials','true'); res.setHeader('Vary', 'Origin'); }
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-File-Name, X-Volna-Call-Diagnostics');
      res.setHeader('Access-Control-Expose-Headers','Retry-After, X-Volna-Preview');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
      const url = new URL(req.url, 'http://local'); const path = url.pathname; const method = req.method;
      if(path.startsWith('/api/call-debug/')){limit('call-debug:'+req.socket.remoteAddress,60);if(callDebug.publicHandle(req,res,url))return;}
      if (path === '/api/health' && method === 'GET') return json(res, 200, { ok: true });
      if (['/api/register','/api/login','/api/password'].includes(path) || path.startsWith('/api/auth/telegram/')) throw fail(404,'Этот способ входа удалён');
      if (path.startsWith('/api/auth/') || path.startsWith('/api/v1/auth/otp/')) { if(await phoneService.handle(req,res,url))return; }
      if (url.pathname.startsWith("/api/public/users/")) { limit("public:"+req.socket.remoteAddress,120); if(await usernameService.publicHandle(req,res,url))return; }
      if(path.endsWith("/ringing-receipt")){limit("receipt:"+req.socket.remoteAddress,120);if(await callService.receiptHandle(req,res,url))return;}
      const session = auth(req), uid = session.user_id;
      res.volnaViewer=uid;
      adminService.guard(req,url,session);
      if(await handleFolders(req,res,url,uid))return;
      if(path==='/api/presence'&&method==='POST'){limit('presence:'+uid,180);const data=await body(req);auth(req);return json(res,200,presenceService.update(uid,session.token,data));}
      if (path === '/api/me' && method === 'GET') {
        const user=userById(uid,true);
        return json(res, 200, user);
      }
      if (path === '/api/logout' && method === 'POST') {
        res.setHeader('Set-Cookie',['volna.refresh=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=0',`volna.refresh.${uid}=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=0`,'volna.account=; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=0']);
        presenceService.removeSession(session.token);db.prepare('DELETE FROM sessions WHERE token=?').run(session.token);
        for (const stream of streams.get(uid) || []) if (stream.sessionToken === session.token) stream.end();
        return json(res, 200, { ok: true });
      }
      if (path === '/api/events' && method === 'GET') {
        const list = streams.get(uid) || new Set(); if (list.size >= 8) throw fail(429, 'Слишком много подключений');
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Connection': 'keep-alive', 'X-Accel-Buffering': 'no' });
        res.sessionToken = session.token; res.sessionExpires = session.expires;
        list.add(res); streams.set(uid, list);res.write('data: {"type":"ready"}\n\n');
        const heartbeat = setInterval(() => { if (!res.write(': heartbeat\n\n')) res.end(); }, 20000);
        res.on('close', () => { clearInterval(heartbeat); list.delete(res); if (!list.size) {streams.delete(uid);} }); return;
      }
      const callBudget=callRequestBudget(path,method);
      if(callBudget){
        const pollDevice=callBudget.bucket==='poll'?url.searchParams.get('device'):null;
        if(pollDevice&&/^[a-f0-9]{32}$/.test(pollDevice)){
          limit(`call:${session.token}:all-polls`,900);
          limit(`call:${session.token}:poll:${pollDevice}`,callBudget.max);
        }else limit(`call:${session.token}:${callBudget.bucket}`,callBudget.max);
      }
      else limit(`user:${uid}`, 240);
      if(path==='/api/chats'&&method==='GET')diagnosticBot.ensure(uid);
      if(commandMenus.handle(req,res,url,uid))return;
      if(await handleAppearance(req,res,url,uid))return;
      if (await contactService.handle(req,res,url,uid)) return;
      if (await mobileService.handle(req,res,url,session)) return;
      if (await pushService.handle(req,res,url,uid)) return;
      if (await callService.handle(req,res,url,uid)) return;
      if (await usernameService.handle(req,res,url,uid)) return;
      if (await handleProfiles(req,res,url,uid)) return;
      if (await handlePosts(req,res,url,uid)) return;
      if (await handleTopics(req,res,url,uid)) return;
      if (await handleCommunities(req,res,url,uid)) return;
      if (await expressionService.handle(req,res,url,uid)) return;
      if (await handleMessaging(req,res,url,uid)) return;
      if (path === '/api/chats' && method === 'GET') {
        const rows = db.prepare(`SELECT c.id, me.last_read, other.last_read AS peer_read, u.id AS peer_id,u.name,u.username,
          (SELECT text FROM messages WHERE chat_id=c.id ORDER BY id DESC LIMIT 1) AS last_text,
          (SELECT created_at FROM messages WHERE chat_id=c.id ORDER BY id DESC LIMIT 1) AS last_at,
          (SELECT COUNT(*) FROM messages WHERE chat_id=c.id AND id>me.last_read AND sender_id<>?) AS unread
          FROM chats c JOIN members me ON me.chat_id=c.id AND me.user_id=?
          JOIN members other ON other.chat_id=c.id AND other.user_id<>? JOIN users u ON u.id=other.user_id
          ORDER BY COALESCE(last_at,'') DESC,c.id DESC`).all(uid, uid, uid);
        return json(res, 200, rows);
      }
      if (path === '/api/chats' && method === 'POST') {
        const { user_id } = await body(req); const peer = Number(user_id);
        if (!Number.isSafeInteger(peer) || peer === uid || !userById(peer)) throw fail(400, 'Пользователь не найден');
        const pair = [uid, peer].sort((a,b) => a-b).join(':');
        db.exec('BEGIN IMMEDIATE'); let chat;
        try { db.prepare('INSERT OR IGNORE INTO chats(pair) VALUES(?)').run(pair); chat = db.prepare('SELECT id FROM chats WHERE pair=?').get(pair);
          for (const id of [uid, peer]) db.prepare('INSERT OR IGNORE INTO members(chat_id,user_id) VALUES(?,?)').run(chat.id, id); db.exec('COMMIT');
        } catch(e) { db.exec('ROLLBACK'); throw e; }
        broadcast(chat.id, { type: 'chats' }); return json(res, 200, chat);
      }
      const match = path.match(/^\/api\/chats\/(\d+)\/(messages|read|delivered)$/);
      if (match) {
        const chat = Number(match[1]); member(chat, uid);
        if (match[2] === 'messages' && method === 'GET') {
          const before = Number(url.searchParams.get('before') || Number.MAX_SAFE_INTEGER);
          if (!Number.isSafeInteger(before) || before < 1) throw fail(400, 'Некорректный курсор');
          return json(res, 200, db.prepare('SELECT * FROM messages WHERE chat_id=? AND id<? ORDER BY id DESC LIMIT 50').all(chat, before).reverse());
        }
        if (match[2] === 'messages' && method === 'POST') {
          const data = await body(req); const text = String(data.text || '').trim(); const client = String(data.client_id || '');
          if (!text || text.length > 4000 || !/^[a-zA-Z0-9-]{16,64}$/.test(client)) throw fail(400, 'Сообщение: 1–4000 символов; требуется client_id');
          const existing = db.prepare('SELECT * FROM messages WHERE sender_id=? AND client_id=?').get(uid, client);
          if (existing && (existing.chat_id !== chat || existing.text !== text)) throw fail(409, 'Идентификатор уже использован');
          if (existing) return json(res, 200, existing);
          const result = db.prepare('INSERT INTO messages(chat_id,sender_id,text,client_id,created_at) VALUES(?,?,?,?,?)').run(chat, uid, text, client, new Date().toISOString());
          const message = db.prepare('SELECT * FROM messages WHERE id=?').get(Number(result.lastInsertRowid));
          broadcast(chat, { type: 'message', message }); return json(res, 201, message);
        }
        if (match[2] === 'delivered' && method === 'POST') {
          const {message_id}=await body(req);member(chat,uid);
          if(!Number.isSafeInteger(message_id)||!db.prepare('SELECT 1 FROM messages WHERE id=? AND chat_id=?').get(message_id,chat))throw fail(400,'Сообщение не найдено');
          const old=db.prepare('SELECT last_delivered FROM members WHERE chat_id=? AND user_id=?').get(chat,uid).last_delivered;
          if(message_id>old){db.prepare('UPDATE members SET last_delivered=? WHERE chat_id=? AND user_id=?').run(message_id,chat,uid);broadcast(chat,{type:'delivered',chat_id:chat});}
          return json(res,200,{ok:true});
        }
        if (match[2] === 'read' && method === 'POST') {
          const { message_id } = await body(req); const id = Number(message_id);
          if (!Number.isSafeInteger(id) || !db.prepare('SELECT 1 FROM messages WHERE id=? AND chat_id=?').get(id, chat)) throw fail(400, 'Сообщение не найдено');
          db.prepare('UPDATE members SET last_read=MAX(last_read,?) WHERE chat_id=? AND user_id=?').run(id, chat, uid);
          db.prepare('UPDATE chat_preferences SET manual_unread=0 WHERE user_id=? AND chat_id=?').run(uid,chat);
          broadcast(chat, { type: 'read', chat_id: chat, user_id: uid, message_id: id }); return json(res, 200, { ok: true });
        }
      }
      throw fail(404, 'Не найдено');
    } catch(e) {if(e.status===429&&!res.headersSent){e.retry_at=e.retry_at||Date.now()+60000;res.setHeader('Retry-After',String(Math.max(1,Math.ceil((e.retry_at-Date.now())/1000))));}const callPath=req.url?.split('?')[0]||'';if(callPath==='/api/calls/diagnostics'&&!res.volnaViewer)callLog.write('call.diagnostics_rejected',{http_status:e.status||500,reason:'diagnostics_request_rejected_before_auth'});if(callPath.startsWith('/api/calls/')&&!callPath.endsWith('/diagnostics'))callLog.write('call.request_failed',{call_id:callPath.match(/^\/api\/calls\/([a-f0-9]{32})(?:\/|$)/)?.[1],operation:callPath.split('/').at(-1)?.replace(/[^a-z-]/g,'').slice(0,32),user_id:res.volnaViewer,http_status:e.status||500,reason:['STALE_CALL_VERSION','CALL_ANSWERED_ELSEWHERE'].includes(e.code)?e.code:e.status===409?'state_conflict':e.status===404?'call_or_peer_unavailable':e.status===403?'forbidden':e.status===401?'unauthorized':e.status===400?'invalid_request':'request_failed'}); if(req.aborted&&e.code==='ECONNRESET'&&req.method==='POST'&&req.url?.split('?')[0]==='/api/uploads')return; if (!e.status) console.error(e); if (!res.headersSent) json(res, e.status || 500, { error: e.status ? e.message : 'Ошибка сервера', ...(e.status&&e.code?{code:e.code}:{}),...(e.status&&e.retry_at?{retry_at:e.retry_at,server_time:Date.now()}:{}),...(e.status&&e.suggestions?{suggestions:e.suggestions}:{}) }); else res.end(); }
  });
  // Allow a 100 MiB upload on slow mobile links. Bound inactivity separately.
  server.requestTimeout = 30 * 60 * 1000; server.headersTimeout = 15000;
  return { server, adminServer:adminService.server, db, push:pushService, close: async () => { await adminService.close();callService.close();contactService.close();presenceService.close();handleMessaging.close();clearInterval(cleanup);await pushService.close(); for (const list of streams.values()) for (const res of list) res.end(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); db.close();callLog.write('server.stopped');callLog.close(); } };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = createApp(); app.server.listen(Number(process.env.PORT || 3000), '0.0.0.0', () => console.log('Volna API listening on :'+(process.env.PORT || 3000)));
  app.adminServer.listen(Number(process.env.ADMIN_PORT||8998),'0.0.0.0',()=>console.log('Volna admin listening on :'+(process.env.ADMIN_PORT||8998)));
  for (const signal of ['SIGTERM','SIGINT']) process.on(signal, async () => { await app.close(); process.exit(0); });
}
