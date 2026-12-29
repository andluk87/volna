import assert from 'node:assert/strict';
import {readFile,writeFile,unlink,mkdir} from 'node:fs/promises';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp} from '../server/index.mjs';
import {randomUUID} from 'node:crypto';
const root=new URL('../client/',import.meta.url).pathname,html=root+'qa-desktop-login112.html',js=root+'src/qa-desktop-login112.jsx';let clock=Date.now(),counter=835000;const sms=[];
const app=createApp({database:':memory:',origins:['http://localhost:5209'],phoneAuthOptions:{clock:()=>clock,smsReady:true,codeGenerator:()=>String(++counter),sender:async value=>{sms.push(value);return{id:'fixture'};}}});await new Promise(r=>app.server.listen(0,'127.0.0.1',r));const api='http://127.0.0.1:'+app.server.address().port;
const call=async(path,data,token)=>{const r=await fetch(api+'/api'+path,{method:data===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},...(data===undefined?{}:{body:JSON.stringify(data)})});assert.ok(r.ok,await r.clone().text());return r.json();};
const phone='+79991234567',start=await call('/auth/sms/request',{phone}),mobile=await call('/auth/sms/verify',{sms_session_id:start.sms_session_id,code:sms.at(-1).code});
await mkdir('work/login112',{recursive:true});await writeFile(html,'<div id="root"></div><script type="module" src="/src/qa-desktop-login112.jsx"></script>');await writeFile(js,`import React,{useState,useCallback} from 'react';import {createRoot} from 'react-dom/client';import PhoneQrLogin from './PhoneQrLogin';import DesktopChrome from './DesktopChrome';import './style.css';import './windows-polish.css';function App(){const [session,setSession]=useState(null),accept=useCallback(async value=>{if(window.__failSave){window.__failSave=false;throw Error('Ошибка сохранения сеанса');}window.__session=value;setSession(value)},[]);return session?<output>Вход выполнен · {session.user.id} · {session.platform}</output>:<PhoneQrLogin onSession={accept}/>;}createRoot(document.getElementById('root')).render(<><DesktopChrome/><App/></>);`);
const vite=await createServer({root,configFile:false,envFile:false,define:{'import.meta.env.VITE_API_URL':JSON.stringify('')},server:{host:'127.0.0.1',port:5209,strictPort:true,proxy:{'/api':api}},logLevel:'error'});await vite.listen();let browser;
try{
 browser=await chromium.launch({executablePath:'/usr/bin/chromium',headless:true,args:['--no-sandbox']});const context=await browser.newContext({viewport:{width:804,height:630},colorScheme:'dark'});
 await context.addInitScript(()=>{window.__changes=[];window.__checks=0;window.__preferences={language:'ru',autoUpdate:true,beta:false,tray:true,monochrome:false,taskbar:true,systemFrame:false,systemScale:true,systemAccent:false,scale:1,version:'0.12.112'};window.volnaDesktop={platform:'win32',windowFrame:'overlay',setWindowTheme:async()=>{},preferences:async()=>window.__preferences,setPreferences:async patch=>{window.__changes.push(patch);Object.assign(window.__preferences,patch);if(!window.__preferences.tray&&!window.__preferences.taskbar)window.__preferences.taskbar=true;if(window.__preferences.systemAccent)window.__accent?.('#aa77cc');return {...window.__preferences};},systemAccent:async()=>'#aa77cc',onSystemAccent:fn=>{window.__accent=fn;return()=>{};},updateState:async()=>({status:'idle',currentVersion:'0.12.112'}),onUpdate:()=>()=>{},checkUpdates:async()=>{window.__checks++;return{status:'current',message:'Установлена последняя версия'};},update:async()=>({}),connectionSettings:async()=>{},restart:async()=>{}};document.addEventListener('DOMContentLoaded',()=>{document.documentElement.dataset.desktop='true';document.documentElement.dataset.windowFrame='overlay';});});
 const page=await context.newPage(),errors=[],qrBodies=[],phoneRequests=[];let lost=false;await page.route('**/api/auth/desktop/request',async route=>{phoneRequests.push(route.request().postDataJSON());const response=await route.fetch();if(!lost&&response.ok()){lost=true;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Ответ временно недоступен'})});}return route.fulfill({response});});page.on('pageerror',e=>errors.push(e.message));page.on('response',async r=>{if(new URL(r.url()).pathname==='/api/auth/qr/request'&&r.ok())qrBodies.push(await r.json());});
 await page.goto('http://localhost:5209/qa-desktop-login112.html');await page.getByRole('button',{name:'Начать общение',exact:true}).waitFor();assert.equal(qrBodies.length,0,'welcome does not create QR sessions');assert.equal(await page.locator('.desktop-titlebar').count(),1);await page.screenshot({path:'work/login112/welcome.png'});
 await page.getByRole('button',{name:'Настройки',exact:true}).click();await page.getByRole('dialog',{name:'Настройки',exact:true}).waitFor();await page.getByRole('switch',{name:'Использовать монохромную иконку'}).check();await page.getByRole('switch',{name:'Обновлять автоматически'}).uncheck();await page.getByRole('button',{name:'Проверить наличие обновлений'}).click();await page.getByText('Установлена последняя версия',{exact:true}).waitFor();assert.equal(await page.evaluate(()=>window.__checks),1);await page.getByRole('button',{name:'Цветная',exact:true}).click();await page.screenshot({path:'work/login112/settings.png'});await page.getByRole('dialog',{name:'Настройки',exact:true}).evaluate(node=>node.scrollTop=0);await page.screenshot({path:'work/login112/settings-top.png'});assert.ok((await page.evaluate(()=>window.__changes)).some(x=>x.monochrome===true));await page.getByRole('button',{name:'Закрыть Настройки',exact:true}).click();
 await page.getByRole('button',{name:'Начать общение',exact:true}).click();await page.getByRole('img',{name:'QR-код входа VLN'}).waitFor();await page.screenshot({path:'work/login112/qr.png'});assert.ok(qrBodies.length>=1);await page.getByRole('button',{name:'Вход по номеру телефона',exact:true}).click();await page.getByRole('textbox',{name:'Номер телефона',exact:true}).fill('9991234567');await page.screenshot({path:'work/login112/phone.png'});await page.getByRole('button',{name:'Продолжить',exact:true}).click();await page.getByRole('alert').filter({hasText:'Ответ временно недоступен'}).waitFor();await page.getByRole('button',{name:'Продолжить',exact:true}).click();await page.getByRole('textbox',{name:'Код входа',exact:true}).waitFor();assert.equal(phoneRequests.length,2);assert.equal(phoneRequests[0].request_id,phoneRequests[1].request_id);assert.equal(phoneRequests[0].client_secret,phoneRequests[1].client_secret);assert.equal(sms.length,1,'Windows requested no extra SMS');const channel=app.db.prepare('SELECT chat_id FROM login_code_channels WHERE owner=?').get(mobile.user.id).chat_id,rows=await call('/chats/'+channel+'/messages',undefined,mobile.token),code=rows.at(-1).text.match(/Код входа в Волну: (\d{6})/)[1];await page.screenshot({path:'work/login112/code.png'});
 await page.getByRole('textbox',{name:'Код входа',exact:true}).fill('000000');await page.getByRole('button',{name:'Продолжить',exact:true}).click();await page.getByRole('alert').filter({hasText:'Неверный код'}).waitFor();await page.getByRole('textbox',{name:'Код входа',exact:true}).fill(code);await page.getByRole('button',{name:'Продолжить',exact:true}).click();await page.getByText('Вход выполнен',{exact:false}).waitFor();assert.equal((await page.evaluate(()=>window.__session)).platform,'windows');assert.deepEqual(errors,[]);await context.close();
 const qrContext=await browser.newContext({viewport:{width:390,height:700}});await qrContext.addInitScript(()=>{window.volnaDesktop={platform:'win32',preferences:async()=>({language:'ru'}),setPreferences:async x=>x};});const qPage=await qrContext.newPage();let secondQr;qPage.on('response',async r=>{if(new URL(r.url()).pathname==='/api/auth/qr/request'&&r.ok())secondQr=await r.json();});await qPage.goto('http://localhost:5209/qa-desktop-login112.html');await qPage.getByRole('button',{name:'Начать общение',exact:true}).click();await qPage.getByRole('img',{name:'QR-код входа VLN'}).waitFor();while(!secondQr)await qPage.waitForTimeout(25);const qr=secondQr;await call('/auth/qr/scan',{qr_text:qr.qr_text},mobile.token);await call('/auth/qr/confirm',{qr_text:qr.qr_text,approve:true},mobile.token);await qPage.getByText('Вход выполнен',{exact:false}).waitFor();await qrContext.close();
 await checkLoginRecovery(browser,'http://localhost:5209/qa-desktop-login112.html');
 console.log('PASS Windows welcome/settings/QR/phone: private service OTP, wrong code, Windows session, unchanged QR confirmation, no extra SMS; screenshots in work/login112');
}finally{await browser?.close();await vite.close();await app.close();await Promise.all([unlink(html),unlink(js)]);}

// Exercise failure paths with a separate browser profile and a deterministic API.
// The success cases above still go through the real in-memory server.
async function checkLoginRecovery(browser,url){
 const context=await browser.newContext({viewport:{width:840,height:720}});
 await context.addInitScript(()=>{
  window.volnaDesktop={
   platform:'win32',preferences:async()=>({language:'ru'}),
   setPreferences:async()=>{throw Error('Ошибка настройки');}
  };
 });
 const page=await context.newPage(),errors=[],phones=[],verifications=[],cancelled=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.setDefaultTimeout(5000);
 await page.clock.install();
 let qrCount=0,pollCount=0;
 await page.route('**/api/auth/**',route=>{
  const req=route.request(),data=req.postDataJSON();
  const reply=(json,status=200)=>route.fulfill({status,json});
  switch(new URL(req.url()).pathname){
   case '/api/auth/qr/request':
    qrCount++;
    if(qrCount===1)return reply({error:'Сбой загрузки QR'},503);
    if(qrCount===2)return reply({error:'Подождите',server_time:1000,retry_at:11000},429);
    return reply({id:qrCount,poll_token:'fixture',qr_text:'volna://login/'+'b'.repeat(43),expires_in:30});
   case '/api/auth/qr/poll':
    pollCount++;
    if(data.id===3)return reply({error:'Попытка входа не найдена'},404);
    if(data.id===4&&pollCount===2)return reply({error:'Нет ответа'},503);
    return reply({status:data.id===4?'scanned':'rejected'});
   case '/api/auth/desktop/request':
    phones.push(data);
    if(phones.length===1)return reply({error:'Подождите',server_time:1000,retry_at:61000},429);
    return reply({challenge_id:String(phones.length),expires_in:45,resend_available_at:31000,server_time:1000});
   case '/api/auth/desktop/cancel':
    cancelled.push(data.challenge_id);
    return reply({ok:true});
   case '/api/auth/desktop/verify':
    verifications.push(data);
    if(data.challenge_id==='3')return reply({error:'Неверный код',code:'ATTEMPTS_EXCEEDED'},400);
    return reply({token:'fixture',platform:'windows',user:{id:123}});
   default:return reply({error:'Неожиданный запрос'},400);
  }
 });
 const button=name=>page.getByRole('button',{name,exact:typeof name==='string'});
 const input=name=>page.getByRole('textbox',{name,exact:true});
 const refresh=button('Обновить QR-код'),next=button('Продолжить'),code=input('Код входа');
 const alert=page.getByRole('alert');
 await page.goto(url);
 await button('Начать общение').click();
 await alert.filter({hasText:'Сбой загрузки QR'}).waitFor();
 await button('Настройки').click();
 const dialog=page.getByRole('dialog',{name:'Настройки',exact:true});
 await dialog.waitFor();
 assert.equal(await dialog.getByRole('alert').count(),0);
 await dialog.getByRole('switch',{name:'Обновлять автоматически'}).click();
 await dialog.getByRole('alert').filter({hasText:'Ошибка настройки'}).waitFor();
 await page.keyboard.press('Escape');
 await alert.filter({hasText:'Сбой загрузки QR'}).waitFor();
 await refresh.click();
 await alert.filter({hasText:'Подождите'}).waitFor();
 assert.ok(await refresh.isDisabled());
 await page.clock.fastForward(11000);
 await refresh.click();
 await page.getByText('Время действия QR-кода истекло',{exact:true}).waitFor();
 await page.clock.fastForward(10000);
 assert.equal(pollCount,1,'missing QR challenge must stop polling');
 await refresh.click();
 await alert.filter({hasText:'Нет ответа'}).waitFor();
 await page.clock.fastForward(3100);
 await page.getByText('Подтвердите вход на телефоне',{exact:true}).waitFor();
 assert.equal(await alert.count(),0,'successful poll clears previous error');
 await page.clock.fastForward(31000);
 await page.getByText('Время действия QR-кода истекло',{exact:true}).waitFor();
 assert.equal(await page.getByText('Подтвердите вход на телефоне',{exact:true}).count(),0);
 const pollsAtExpiry=pollCount;
 await page.clock.fastForward(10000);
 assert.equal(pollCount,pollsAtExpiry,'expired QR must stop polling');
 await refresh.click();
 await page.getByText('Вход отклонён на телефоне',{exact:true}).waitFor();
 await button('Вход по номеру телефона').click();
 const number=input('Номер телефона');
 await number.fill('+39 06 6982 0000');
 assert.equal(await input('Код страны').inputValue(),'+39');
 await next.click();
 await alert.filter({hasText:'Подождите'}).waitFor();
 assert.equal(phones[0].phone,'+390669820000');
 assert.ok(await button(/^Продолжить/).isDisabled());
 await page.getByRole('combobox',{name:'Страна'}).selectOption('RU');
 await number.fill('8 (999) 123-45-67');
 await next.click();
 await code.waitFor();
 assert.equal(phones[1].phone,'+79991234567','retry delay belongs to the previous number');
 await page.clock.fastForward(46000);
 await page.getByText('Код больше не действует. Запросите новый.',{exact:true}).waitFor();
 assert.ok(await code.isDisabled()&&await next.isDisabled());
 await button('Запросить новый код').click();
 await page.locator('.login-code-input:enabled').waitFor();
 await code.evaluate(node=>{
  const clipboardData=new DataTransfer();clipboardData.setData('text','123 456');
  node.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData}));
 });
 assert.equal(await code.inputValue(),'123456');
 await next.click();
 await alert.filter({hasText:'Неверный код'}).waitFor();
 assert.ok(await code.isDisabled());
 assert.equal(verifications[0].challenge_id,'3');
 await Promise.all([page.waitForResponse('**/api/auth/desktop/cancel'),button('Изменить номер').click()]);
 await number.waitFor();
 await next.click();
 await code.fill('234567');
 await page.evaluate(()=>window.__failSave=true);
 await next.click();
 await alert.filter({hasText:'Ошибка сохранения сеанса'}).waitFor();
 await button('Повторить вход').click();
 await page.getByText('Вход выполнен',{exact:false}).waitFor();
 assert.deepEqual(verifications.map(v=>v.challenge_id),['3','4'],'retry storage without consuming the OTP twice');
 assert.deepEqual(cancelled,['3']);
 assert.deepEqual(errors,[]);
 await context.close();
 console.log('PASS Windows QR retry, expiry, settings errors, phone correction, OTP resend, cancellation and session save retry');
}
