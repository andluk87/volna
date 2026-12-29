import {desktopAuth} from './desktop-auth.mjs';
import {androidSmsHashes,maskedPhone} from './sms-message.mjs';
import {createSmsRouter} from './sms-providers.mjs';
export {notificoreSender} from './sms-providers.mjs';
import {readAdminSettings} from './admin-config.mjs';
import {availableUsername,usernameContainsPhone} from './usernames.mjs';
import {randomBytes, randomInt, createHash, createHmac, timingSafeEqual} from 'node:crypto';
const fail=(status,message,code,retryAt)=>Object.assign(new Error(message),{status,...(code?{code}:{}),...(retryAt?{retry_at:retryAt}:{})});
export const tokenHash=value=>createHash('sha256').update(String(value)).digest('hex');
const secret=()=>randomBytes(32).toString('base64url');
export function normalizePhone(value){
  if(typeof value!=='string'||value.length>40||!/^[+0-9\s()-]+$/.test(value))throw fail(400,'Укажите номер с кодом страны, например +7 900 123-45-67');
  const clean=value.replace(/[\s()-]/g,'');
  if(!/^\+[1-9][0-9]{7,14}$/.test(clean))throw fail(400,'Нужен международный номер с кодом страны');
  return clean;
}
export function phoneAuth({db,body,json,userById,auth,disconnect=()=>{},sender,smsOptions={},clock=Date.now,
  codeGenerator=()=>String(randomInt(0,1000000)).padStart(6,'0'),trustProxy=process.env.AUTH_TRUST_PROXY==='1',
  loginCheck=()=>{},onLoginCode=()=>{},onNewSession=()=>{},onChallengeChanged=()=>{},logger=event=>console.info('[sms]',JSON.stringify(event)),
  referenceStart=Number(process.env.SMS_REFERENCE_START||0),smsReady,appHashes=androidSmsHashes()}){
  const sms=createSmsRouter({db,...smsOptions});sender??=sms.send;const isSmsReady=()=>typeof smsReady==='function'?smsReady():smsReady??sms.ready();
  if(!db.prepare('PRAGMA table_info(users)').all().some(c=>c.name==='phone_verified_at'))db.exec('ALTER TABLE users ADD COLUMN phone_verified_at INTEGER NOT NULL DEFAULT 0');
  db.exec(`CREATE TABLE IF NOT EXISTS auth_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sms_challenges(id TEXT PRIMARY KEY,phone TEXT NOT NULL,code_hash TEXT NOT NULL,
      reference TEXT UNIQUE NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL,used INTEGER,attempts INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,ip TEXT NOT NULL,provider_id TEXT);
    CREATE INDEX IF NOT EXISTS sms_phone_created ON sms_challenges(phone,created);
    CREATE INDEX IF NOT EXISTS sms_ip_created ON sms_challenges(ip,created);
    CREATE TABLE IF NOT EXISTS auth_audit(id INTEGER PRIMARY KEY AUTOINCREMENT,event TEXT NOT NULL,created INTEGER NOT NULL,ip TEXT NOT NULL,user_id INTEGER);
    CREATE TABLE IF NOT EXISTS refresh_sessions(id TEXT PRIMARY KEY,refresh_hash TEXT UNIQUE NOT NULL,
      access_id TEXT UNIQUE NOT NULL REFERENCES sessions(token) ON DELETE CASCADE,user_id INTEGER NOT NULL REFERENCES users(id),
      platform TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS qr_challenges(id TEXT PRIMARY KEY,scan_hash TEXT UNIQUE NOT NULL,poll_hash TEXT NOT NULL,
      platform TEXT NOT NULL,agent TEXT NOT NULL,ip TEXT NOT NULL,created INTEGER NOT NULL,expires INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',user_id INTEGER REFERENCES users(id),approved_by TEXT);`);
  if(!db.prepare('PRAGMA table_info(sms_challenges)').all().some(c=>c.name==='provider'))db.exec("ALTER TABLE sms_challenges ADD COLUMN provider TEXT NOT NULL DEFAULT 'notificore'");
  for(const [name,type] of [['android','INTEGER NOT NULL DEFAULT 0'],['app_hash',"TEXT NOT NULL DEFAULT ''"],['request_id','TEXT'],['purpose',"TEXT NOT NULL DEFAULT 'login'"],['owner','INTEGER']])if(!db.prepare('PRAGMA table_info(sms_challenges)').all().some(c=>c.name===name))db.exec(`ALTER TABLE sms_challenges ADD COLUMN ${name} ${type}`);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS sms_idempotency ON sms_challenges(phone,request_id)');
  db.prepare('INSERT OR IGNORE INTO auth_settings VALUES(?,?)').run('hmac',randomBytes(32).toString('hex'));
  if(!Number.isSafeInteger(referenceStart)||referenceStart<0)throw Error('SMS_REFERENCE_START must be a non-negative integer');
  db.prepare('INSERT OR IGNORE INTO auth_settings VALUES(?,?)').run('sms-reference',String(referenceStart));
  const log=event=>{try{logger(event);}catch{}};
  const hmacKey=db.prepare("SELECT value FROM auth_settings WHERE key='hmac'").get().value;
  const hmac=(phone,code,id)=>createHmac('sha256',hmacKey).update(`${phone}\0${id}\0${code}`).digest('hex');
  const ip=req=>trustProxy?String(req.headers['x-real-ip']||req.socket.remoteAddress).slice(0,100):req.socket.remoteAddress||'unknown';
  const audit=(event,req,uid=null)=>db.prepare('INSERT INTO auth_audit(event,created,ip,user_id) VALUES(?,?,?,?)').run(event,clock(),ip(req),uid);
  const agent=req=>String(req.headers['user-agent']||'Волна').replace(/[\x00-\x1f\x7f]/g,'').slice(0,160);
  const transaction=callback=>{db.exec('BEGIN IMMEDIATE');try{const result=callback();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}};
  const checkPhoneChange=(uid,phone)=>{
    const user=db.prepare('SELECT phone,username FROM users WHERE id=?').get(uid);
    if(usernameContainsPhone(user.username,phone))throw fail(409,'Сначала измените публичный ник. Он содержит новый номер телефона','PHONE_IN_USERNAME');
    return user;
  };
  const issue=(uid,platform,req)=>{
    loginCheck(uid);
    const token=secret(),refresh=secret(),id=secret(),now=clock(),expires=now+3600000;
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(tokenHash(token),uid,expires);
    db.prepare('INSERT INTO refresh_sessions VALUES(?,?,?,?,?,?,?)').run(id,tokenHash(refresh),tokenHash(token),uid,platform,now,now+90*86400000);
    db.prepare('INSERT INTO session_details VALUES(?,?,?,?)').run(tokenHash(token),agent(req),now,now);
    audit('session-created',req,uid);
    return {platform,token,access_token:token,refresh_token:refresh,expires,refresh_expires:now+90*86400000,user:userById(uid,true)};
  };
  function qrForScan(value){
    if(typeof value!=='string'||!/^volna:\/\/login\/[A-Za-z0-9_-]{43}$/.test(value))throw fail(400,'Это не QR-код входа Волны');
    const row=db.prepare('SELECT * FROM qr_challenges WHERE scan_hash=?').get(tokenHash(value.slice('volna://login/'.length)));
    if(!row||row.expires<=clock()||!['pending','scanned'].includes(row.status))throw fail(410,'QR-код истёк или уже использован');return row;
  }
  const android=session=>{if(db.prepare('SELECT platform FROM refresh_sessions WHERE access_id=?').get(session.token)?.platform!=='android')throw fail(403,'Подтвердите вход в Android-приложении');};
  const cookies=req=>Object.fromEntries(String(req.headers.cookie||'').split(';').map(part=>part.trim().split('=')).filter(pair=>pair.length===2));
  const cookie=(name,value,age)=>`${name}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/api/auth; Max-Age=${age}`;
  function notifySession(req,result){if(result.platform==='windows'&&result.token)try{onNewSession({userId:result.user.id,platform:result.platform,agent:agent(req),ip:ip(req),created:clock()});}catch{log({event:'session-notification-failed'});}}
  function deliver(req,res,result,select=true){
    if(result.platform==='web'&&result.refresh_token){
      const age=Math.max(0,Math.floor((result.refresh_expires-clock())/1000)),uid=result.user.id;
      const retained=Object.keys(cookies(req)).filter(name=>/^volna\.refresh\.[1-9]\d*$/.test(name)&&name!==`volna.refresh.${uid}`);
      res.setHeader('Set-Cookie',[...(select?[cookie('volna.refresh',result.refresh_token,age),cookie('volna.account',uid,age)]:[]),cookie(`volna.refresh.${uid}`,result.refresh_token,age),...retained.slice(4).map(name=>cookie(name,'',0))]);
      const safe={...result};delete safe.refresh_token;json(res,200,safe);
    }else json(res,200,result);
  }
  const limits=new Map();
  const challengeInfo=row=>({challenge_id:row.id,sms_session_id:row.id,masked_phone:maskedPhone(row.phone),otp_length:6,expires_at:row.expires,resend_available_at:row.created+60000,server_time:clock(),status:row.expires<=clock()&&row.status==='sent'?'expired':row.status,sms_nonce:row.id.slice(0,8),sms_retriever:!!row.app_hash,expires_in:Math.max(0,Math.ceil((row.expires-clock())/1000)),resend_after:Math.max(0,Math.ceil((row.created+60000-clock())/1000))});
  const desktop=desktopAuth({db,body,json,clock,normalizePhone,hmac,codeGenerator,ip,audit,transaction,issue,deliver:(req,res,result)=>{notifySession(req,result);deliver(req,res,result);},onLoginCode,onChallengeChanged,loginCheck,log});
  async function handle(req,res,url){
    const v1=url.pathname.startsWith('/api/v1/auth/otp/');
    const operation=v1?url.pathname.slice('/api/v1/auth/otp/'.length):'';
    let path=v1?({start:'/api/auth/sms/request',resend:'/api/auth/sms/request',verify:'/api/auth/sms/verify',status:'/api/auth/sms/status',cancel:'/api/auth/sms/cancel'}[operation]||url.pathname):url.pathname,post=req.method==='POST';
    const changing=['/api/auth/phone/change/request','/api/auth/phone/change/verify'].includes(path);const changeOwner=changing?auth(req).user_id:null;if(changing)loginCheck(changeOwner);if(changing)path=path.endsWith('/request')?'/api/auth/sms/request':'/api/auth/sms/verify';
    if(path==='/api/auth/config'&&req.method==='GET'){json(res,200,{mode:'phone-qr-v1',sms_enabled:isSmsReady(),sms_retriever_hashes:appHashes});return true;}
    if(!path.startsWith('/api/auth/')&&!v1)return false;
    const address=ip(req),now=clock();let bucket=limits.get(address);if(!bucket||bucket.until<now){bucket={count:0,until:now+60000};limits.set(address,bucket);}if(++bucket.count>240)throw fail(429,'Подождите минуту','RATE_LIMITED',bucket.until);
    if(url.pathname.startsWith('/api/auth/desktop/'))return desktop(req,res,url);
    if(path==='/api/auth/accounts'&&req.method==='GET'){
      const jar=cookies(req),accounts=[];
      for(const [name,value] of Object.entries(jar)){const match=name.match(/^volna\.refresh\.([1-9]\d*)$/);if(!match||!Number.isSafeInteger(Number(match[1]))||!/^[A-Za-z0-9_-]{43}$/.test(value))continue;const row=db.prepare("SELECT user_id FROM refresh_sessions WHERE refresh_hash=? AND expires>? AND platform='web'").get(tokenHash(value),clock());if(row&&row.user_id===Number(match[1])&&!accounts.some(a=>a.id===row.user_id)){const user=userById(row.user_id,true);if(user)accounts.push(user);}}
      json(res,200,{accounts:accounts.slice(0,5),selected:Number(jar['volna.account'])||null});return true;
    }
    if(path==='/api/auth/clear'&&post){const data=await body(req),jar=cookies(req),uid=data.account_id??Number(jar['volna.account']);if(data.account_id!==undefined&&(!Number.isSafeInteger(uid)||uid<1))throw fail(400,'Некорректный аккаунт');res.setHeader('Set-Cookie',[cookie('volna.refresh','',0),cookie('volna.account','',0),...(uid?[cookie(`volna.refresh.${uid}`,'',0)]:[])]);json(res,200,{ok:true});return true;}
    if(['/api/auth/sms/status','/api/auth/sms/cancel'].includes(path)&&post){
      const data=await body(req),row=db.prepare('SELECT * FROM sms_challenges WHERE id=?').get(String(data.challenge_id||''));
      if(!row)throw fail(404,'Попытка входа не найдена','CHALLENGE_NOT_FOUND');
      if(path.endsWith('/cancel')){db.prepare("UPDATE sms_challenges SET status='cancelled' WHERE id=? AND status IN ('created','sent')").run(row.id);try{onChallengeChanged();}catch{}json(res,200,{status:'cancelled'});}else json(res,200,challengeInfo(row));return true;
    }
    if(path==='/api/auth/sms/request'&&post){
      if(!isSmsReady())throw fail(503,'Отправка SMS пока не настроена');
      const data=await body(req);let previous;
      if(v1){
        if(typeof data.request_id!=='string'||! /^[A-Za-z0-9_-]{16,80}$/.test(data.request_id))throw fail(400,'Некорректный идентификатор запроса','INVALID_REQUEST');
        if(operation==='resend'){
          previous=db.prepare('SELECT * FROM sms_challenges WHERE id=?').get(String(data.challenge_id||''));
          if(!previous||!previous.android)throw fail(404,'Попытка входа не найдена','CHALLENGE_NOT_FOUND');
          data.phone=previous.phone;data.app_hash=previous.app_hash;
        }else{if(data.platform!=='android')throw fail(400,'Укажите платформу Android','INVALID_REQUEST');data.phone=data.phone_e164;}
      }
      const phone=normalizePhone(data.phone),now=clock(),address=ip(req);
      if(v1){
        const duplicate=db.prepare('SELECT * FROM sms_challenges WHERE phone=? AND request_id=?').get(phone,data.request_id);
        if(duplicate){if(duplicate.status==='sent'&&duplicate.expires>now){json(res,200,{success:true,...challengeInfo(duplicate)});return true;}throw fail(duplicate.status==='created'?409:410,'Запрос уже обработан. Проверьте текущую попытку',duplicate.status==='created'?'REQUEST_IN_PROGRESS':'REQUEST_ALREADY_PROCESSED');}
        if(previous&&now<previous.created+60000)throw fail(429,'Повторная отправка пока недоступна','RATE_LIMITED',previous.created+60000);
      }
      const appHash=v1&&appHashes.includes(data.app_hash)?data.app_hash:'';
      const existingUser=db.prepare('SELECT id FROM users WHERE phone=?').get(phone);if(changing&&existingUser)throw fail(409,'Этот номер уже используется. Аккаунты и переписки не объединяются','PHONE_IN_USE');loginCheck(changing?changeOwner:existingUser?.id);sms.validatePhone(phone);
      if(changing)checkPhoneChange(changeOwner,phone);
      const settings=readAdminSettings(db);
      const challenge=transaction(()=>{
        const recent=db.prepare('SELECT * FROM sms_challenges WHERE phone=? ORDER BY created DESC LIMIT 1').get(phone);
        if(recent&&now-recent.created<60000)throw fail(429,'Отправить код повторно можно через 60 секунд','RATE_LIMITED',recent.created+60000);
        const quotaExpiry=(condition,args,window,maximum)=>{
          const cutoff=now-window;
          const row=db.prepare(`SELECT created FROM (SELECT created FROM sms_challenges WHERE ${condition} created>? UNION ALL SELECT created FROM admin_sms WHERE ${condition} created>?) ORDER BY created DESC LIMIT 1 OFFSET ?`).get(...args,cutoff,...args,cutoff,maximum-1);
          return row?row.created+window:0;
        };
        const retryAt=Math.max(quotaExpiry('phone=? AND ',[phone],3600000,settings.sms_phone_hour),quotaExpiry('ip=? AND ',[address],3600000,settings.sms_ip_hour),quotaExpiry('',[],86400000,settings.sms_day));
        if(retryAt)throw fail(429,'Лимит SMS исчерпан. Попробуйте позже','RATE_LIMITED',retryAt);
        const id=secret();let code;
        for(let i=0;i<100;i++){code=codeGenerator();if(!/^\d{6}$/.test(code))throw Error('Invalid SMS generator');if(!recent||hmac(phone,code,recent.id)!==recent.code_hash)break;if(i===99)throw Error('SMS generator repeated previous code');}
        const counter=Number(db.prepare("SELECT value FROM auth_settings WHERE key='sms-reference'").get().value)+1;
        if(!Number.isSafeInteger(counter))throw Error('SMS reference counter exhausted');
        db.prepare("UPDATE auth_settings SET value=? WHERE key='sms-reference'").run(String(counter));
        const reference='ext_id_'+String(counter).padStart(3,'0');
        db.prepare("UPDATE sms_challenges SET status='expired' WHERE phone=? AND status IN ('created','sent')").run(phone);
        db.prepare('INSERT INTO sms_challenges(id,phone,code_hash,reference,created,expires,status,ip) VALUES(?,?,?,?,?,?,?,?)').run(id,phone,hmac(phone,code,id),reference,now,now+300000,'created',address);
        db.prepare('UPDATE sms_challenges SET android=?,app_hash=?,request_id=? WHERE id=?').run(v1?1:0,appHash,v1?data.request_id:null,id);
        if(changing)db.prepare("UPDATE sms_challenges SET purpose='phone-change',owner=? WHERE id=?").run(changeOwner,id);
        audit('sms-request',req);return {id,phone,code,reference,provider:sms.selected(),android:v1,appHash};
      });
      try{
        db.prepare('UPDATE sms_challenges SET provider=? WHERE id=?').run(challenge.provider||sms.selected(),challenge.id);
        const provider=await sender(challenge);
        db.prepare("UPDATE sms_challenges SET status='sent',provider_id=? WHERE id=? AND status='created'").run(provider?.id||'',challenge.id);
        log({event:'accepted',reference:challenge.reference,provider:challenge.provider});
        if(!changing&&existingUser)try{onLoginCode({userId:existingUser.id,challengeId:challenge.id,code:challenge.code});}catch{log({event:'device-code-delivery-failed',reference:challenge.reference});}
        json(res,200,v1?{success:true,...challengeInfo(db.prepare('SELECT * FROM sms_challenges WHERE id=?').get(challenge.id))}:{success:true,sms_session_id:challenge.id,expires_in:300,resend_after:60});
      }catch(e){const networkCodes=['ECONNREFUSED','ECONNRESET','ENOTFOUND','EAI_AGAIN','ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT'];const diagnostic=e.smsDiagnostic||{kind:['AbortError','TimeoutError'].includes(e.name)?'timeout':networkCodes.includes(e.cause?.code)?e.cause.code:'provider-unavailable'};log({event:'failed',reference:challenge.reference,provider:challenge.provider,...diagnostic});db.prepare("UPDATE sms_challenges SET status='failed' WHERE id=?").run(challenge.id);audit('sms-failed',req);throw fail(503,'Не удалось отправить SMS. Повторите позже',v1?'SMS_UNAVAILABLE':undefined,challengeInfo(db.prepare('SELECT * FROM sms_challenges WHERE id=?').get(challenge.id)).resend_available_at);}
      return true;
    }
    if(path==='/api/auth/sms/verify'&&post){
      const data=await body(req);if(v1)data.sms_session_id=data.challenge_id;const code=typeof data.code==='string'?data.code.replace('-', ''):'';
      if(!/^\d{6}$/.test(code)||typeof data.sms_session_id!=='string')throw fail(400,'Введите шесть цифр из SMS');
      const result=transaction(()=>{
        const row=db.prepare('SELECT * FROM sms_challenges WHERE id=?').get(data.sms_session_id);
        if(!row)return {error:fail(v1?404:410,'Попытка входа не найдена','CHALLENGE_NOT_FOUND')};
        if((row.purpose==='phone-change')!==changing||changing&&row.owner!==changeOwner)return {error:fail(403,'Подтвердите смену номера в том же аккаунте','CHALLENGE_OWNER_MISMATCH')};
        if(row.status==='blocked')return {error:fail(410,'Слишком много попыток. Запросите новый код','ATTEMPTS_EXCEEDED')};
        if(row.expires<=clock()||row.status!=='sent')return {error:fail(410,'Код истёк или уже использован. Запросите новый','CODE_EXPIRED')};
        const actual=Buffer.from(hmac(row.phone,code,row.id),'hex');
        if(!timingSafeEqual(actual,Buffer.from(row.code_hash,'hex'))){
          db.prepare("UPDATE sms_challenges SET attempts=attempts+1,status=CASE WHEN attempts+1>=5 THEN 'blocked' ELSE status END WHERE id=?").run(row.id);
          audit('sms-invalid',req);return {error:fail(400,'Неверный код. Попробуйте ещё раз',row.attempts+1>=5?'ATTEMPTS_EXCEEDED':'INVALID_CODE')};
        }
        if(changing){
          if(db.prepare('SELECT id FROM users WHERE phone=? AND id<>?').get(row.phone,changeOwner))return {error:fail(409,'Номер уже используется','PHONE_IN_USE')};
          const old=checkPhoneChange(changeOwner,row.phone);
          db.prepare('UPDATE users SET phone=?,phone_verified_at=? WHERE id=?').run(row.phone,clock(),changeOwner);
          db.prepare("UPDATE sms_challenges SET status='expired' WHERE phone=? AND status IN ('created','sent') AND id<>?").run(old.phone,row.id);
          db.prepare("UPDATE sms_challenges SET status='verified',used=? WHERE id=?").run(clock(),row.id);audit('phone-changed',req,changeOwner);return {success:true,user:userById(changeOwner,true)};
        }
        let user=db.prepare('SELECT id FROM users WHERE phone=?').get(row.phone);
        loginCheck(user?.id);
        if(!user){const inserted=db.prepare('INSERT INTO users(username,name,phone,profile_setup_required) VALUES(?,?,?,1)').run(availableUsername(db),'',row.phone);user={id:Number(inserted.lastInsertRowid)};}
        db.prepare('UPDATE users SET phone_verified_at=? WHERE id=?').run(clock(),user.id);
        db.prepare("UPDATE sms_challenges SET status='verified',used=? WHERE id=?").run(clock(),row.id);
        return issue(user.id,'android',req);
      });
      try{onChallengeChanged();}catch{}
      if(result.error)throw result.error;json(res,200,result);return true;
    }
    if(path==='/api/auth/refresh'&&post){
      const data=await body(req);if(data.account_id!==undefined&&(!Number.isSafeInteger(data.account_id)||data.account_id<1))throw fail(400,'Некорректный аккаунт');if(!data.refresh_token){const jar=cookies(req);data.refresh_token=data.account_id?jar[`volna.refresh.${data.account_id}`]:jar['volna.refresh'];}
      if(typeof data.refresh_token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(data.refresh_token))throw fail(401,'Войдите заново');
      const result=transaction(()=>{
        const row=db.prepare('SELECT * FROM refresh_sessions WHERE refresh_hash=? AND expires>?').get(tokenHash(data.refresh_token),clock());
        if(!row||data.account_id&&row.user_id!==data.account_id)throw fail(401,'Сеанс завершён. Войдите заново');loginCheck(row.user_id);
        const oldToken=row.access_id,token=secret(),refresh=secret(),expires=clock()+3600000;
        const details=db.prepare('SELECT * FROM session_details WHERE token=?').get(oldToken);
        db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(tokenHash(token),row.user_id,expires);
        db.prepare('UPDATE refresh_sessions SET refresh_hash=?,access_id=? WHERE id=?').run(tokenHash(refresh),tokenHash(token),row.id);
        db.prepare('INSERT INTO session_details VALUES(?,?,?,?)').run(tokenHash(token),agent(req),details?.created||row.created,clock());
        db.prepare('UPDATE push_subscriptions SET session_token=? WHERE session_token=?').run(tokenHash(token),oldToken);
        db.prepare('DELETE FROM sessions WHERE token=?').run(oldToken);disconnect(row.user_id,oldToken);audit('refresh',req,row.user_id);
        return {platform:row.platform,token,access_token:token,refresh_token:refresh,expires,refresh_expires:row.expires,user:userById(row.user_id,true)};
      });deliver(req,res,result,data.select!==false);return true;
    }
    if(path==='/api/auth/qr/request'&&post){
      const data=await body(req);if(!['web','windows'].includes(data.platform))throw fail(400,'Укажите Web или Windows');
      if(db.prepare("SELECT COUNT(*) n FROM auth_audit WHERE event='qr-request' AND ip=? AND created>?").get(ip(req),clock()-60000).n>=10)throw fail(429,'Подождите минуту');
      const id=secret(),scan=secret(),poll=secret(),now=clock();
      db.prepare('INSERT INTO qr_challenges(id,scan_hash,poll_hash,platform,agent,ip,created,expires) VALUES(?,?,?,?,?,?,?,?)').run(id,tokenHash(scan),tokenHash(poll),data.platform,agent(req),ip(req),now,now+180000);
      audit('qr-request',req);json(res,200,{id,poll_token:poll,qr_text:'volna://login/'+scan,expires_in:180});return true;
    }
    if(path==='/api/auth/qr/poll'&&post){
      const data=await body(req),row=db.prepare('SELECT * FROM qr_challenges WHERE id=? AND poll_hash=?').get(String(data.id||''),tokenHash(data.poll_token||''));
      if(!row)throw fail(404,'Попытка входа не найдена');
      if(row.expires<=clock()){db.prepare("UPDATE qr_challenges SET status='expired' WHERE id=? AND status NOT IN ('used','rejected')").run(row.id);json(res,200,{status:'expired'});return true;}
      if(row.status==='approved'){
        const result=transaction(()=>{const current=db.prepare('SELECT * FROM qr_challenges WHERE id=?').get(row.id);if(current.status!=='approved')throw fail(410,'QR уже использован');
          if(!db.prepare('SELECT 1 FROM refresh_sessions r JOIN sessions s ON r.access_id=s.token WHERE r.id=? AND s.user_id=? AND r.platform=\'android\' AND r.expires>?').get(row.approved_by,row.user_id,clock())){db.prepare("UPDATE qr_challenges SET status='rejected' WHERE id=?").run(row.id);return {status:'rejected'};}
          db.prepare("UPDATE qr_challenges SET status='used' WHERE id=?").run(row.id);return {status:'used',...issue(row.user_id,row.platform,req)};});notifySession(req,result);deliver(req,res,result);
      }else json(res,200,{status:row.status});return true;
    }
    if(['/api/auth/qr/scan','/api/auth/qr/confirm'].includes(path)&&post){
      const session=auth(req);android(session);const data=await body(req);
      const result=transaction(()=>{
        const row=qrForScan(data.qr_text);
        if(path.endsWith('/scan')){
          if(row.user_id&&row.user_id!==session.user_id)throw fail(409,'QR уже отсканирован другим аккаунтом');
          db.prepare("UPDATE qr_challenges SET status='scanned',user_id=? WHERE id=?").run(session.user_id,row.id);
          return {platform:row.platform,device:row.agent,ip:row.ip,expires_at:row.expires};
        }
        if(row.status!=='scanned'||row.user_id!==session.user_id)throw fail(403,'Сначала отсканируйте QR этим аккаунтом');
        if(typeof data.approve!=='boolean')throw fail(400,'Подтвердите или отклоните вход');
        db.prepare('UPDATE qr_challenges SET status=?,approved_by=? WHERE id=?').run(data.approve?'approved':'rejected',db.prepare('SELECT id FROM refresh_sessions WHERE access_id=?').get(session.token).id,row.id);
        audit(data.approve?'qr-approved':'qr-rejected',req,session.user_id);return {success:true};
      });deliver(req,res,result);return true;
    }
    throw fail(404,'Этот способ входа недоступен');
  }
  function cleanup(){
    const now=clock();for(const [key,row] of limits)if(row.until<now)limits.delete(key);db.prepare('DELETE FROM sessions WHERE token IN (SELECT access_id FROM refresh_sessions WHERE expires<?)').run(now);
    db.prepare('DELETE FROM sms_challenges WHERE created<?').run(now-7*86400000);
    db.prepare('DELETE FROM desktop_login_challenges WHERE created<?').run(now-7*86400000);
    db.prepare('DELETE FROM qr_challenges WHERE expires<?').run(now-3600000);
    db.prepare('DELETE FROM auth_audit WHERE created<?').run(now-30*86400000);
  }
  return {handle,cleanup};
}
