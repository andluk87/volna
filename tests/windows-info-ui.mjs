import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const dir=await mkdtemp(tmpdir()+'/volna-win-info-'),origins=[],errors=[];
const app=createApp({database:':memory:',uploads:dir+'/uploads',origins});
let vite,browser;
try{
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 const target='http://127.0.0.1:'+app.server.address().port;
 vite=await createServer({root,configFile:false,envFile:false,define:{'import.meta.env.VITE_API_URL':JSON.stringify('')},
  cacheDir:dir+'/vite',server:{hmr:false,watch:null,host:'127.0.0.1',port:0,proxy:{'/api':target},fs:{allow:[root+'..',dir]}},logLevel:'error'});
 await vite.listen();
 const base='http://127.0.0.1:'+vite.httpServer.address().port;
 origins.push(base);
 const register=async(username,name)=>(await fixtureFetch(target+'/api/register',{method:'POST',body:JSON.stringify({username,name})})).json();
 const alice=await register('infoalice','Алиса'),bob=await register('infobob','Борис Зимин'),bot=await register('infobot','Тестовый помощник');
 async function request(session,path,data){
  const res=await fetch(target+'/api'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.ok(res.ok,path+' '+res.status);return res.json();
 }
 const upload=await fetch(target+'/api/uploads',{method:'POST',headers:{Authorization:'Bearer '+bob.token,'Content-Type':'image/png','X-File-Name':'avatar.png'},body:await readFile(root+'public/icons/icon-192.png')});
 assert.equal(upload.status,201);
 const file=await upload.json();
 await request(bob,'/profile',{name:bob.user.name,bio:'Гуляю по набережной и фотографирую маяки.',avatar_id:file.id});
 const direct=await request(alice,'/chats',{user_id:bob.user.id});
 await request(alice,'/chats',{user_id:bot.user.id});
 app.db.prepare('INSERT INTO bot_menus(user_id,commands) VALUES(?,?)').run(bot.user.id,JSON.stringify([]));
 await request(alice,'/communities',{client_id:crypto.randomUUID(),kind:'group',title:'Планы поездки',description:'Маршруты выходного дня'});
 const insert=app.db.prepare('INSERT INTO messages(chat_id,sender_id,text,client_id,created_at,attachment_id) VALUES(?,?,?,?,?,?)');
 for(let i=0;i<8;i++)insert.run(direct.id,bob.user.id,'https://example.test/route/'+i,crypto.randomUUID(),new Date().toISOString(),file.id);
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1280,height:800},reducedMotion:'reduce',permissions:['clipboard-read','clipboard-write']});
 await context.addInitScript(session=>{
  localStorage.setItem('volna.notification.onboarding.done','true');
  localStorage.setItem('volna.appearance',JSON.stringify({theme:'light'}));
  const noop=()=>()=>{};
  window.__calls=[];
  window.volnaDesktop={platform:'win32',windowFrame:'overlay',secondary:true,startCall:async call=>window.__calls.push(call),loadAccounts:async()=>({selected:session.user.id,accounts:[session]}),
   saveAccounts:async()=>{},setWindowTheme:async()=>{},onShortcut:noop,onOpenChat:noop,onShowCall:noop,onUpdate:noop,updateState:async()=>null,unreadCount:async()=>{},notifyMessage:async()=>{},callState:async()=>{},notificationStatus:async()=>({systemEnabled:true})};
 },alice);
 const page=await context.newPage();
 page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
 const panel=page.getByRole('dialog',{name:'Информация о чате',exact:true});
 const button=name=>panel.getByRole('button',{name,exact:true});
 const tab=name=>panel.getByRole('tab',{name,exact:true});
 const open=async name=>{
  await page.locator('.chat-row').filter({hasText:name}).click();
  await page.getByRole('button',{name:'Информация о чате',exact:true}).click();
  await panel.getByRole('heading',{name,exact:true}).waitFor();
 };
 const shot=async name=>{
  if(!process.env.VOLNA_INFO_SCREENSHOTS)return;
  await mkdir('work/windows-info',{recursive:true});
  await page.screenshot({path:'work/windows-info/'+name+'.png',animations:'disabled'});
 };
 await page.goto(base+'/app');
 await open(bob.user.name);
 await button('Голосовой звонок').waitFor();
 await button('Видеозвонок').waitFor();
 await panel.getByText('Гуляю по набережной и фотографирую маяки.').waitFor();
 await panel.locator('.image-open').first().waitFor();
 await shot('light');
 await button('Увеличить фото профиля').click();
 await page.waitForFunction(()=>document.querySelector('.windows-profile-photo img')?.naturalWidth>0);
 await page.keyboard.press('Escape');
 await page.locator('.windows-profile-photo').waitFor({state:'hidden'});
 await panel.waitFor();
 await button('Скопировать имя пользователя').click();
 await panel.getByText('Скопировано').waitFor();
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'@infobob');
 await button('Открыть профиль').click();
 await page.getByRole('button',{name:'Закрыть профиль'}).click();
 const notifications=panel.getByRole('switch',{name:'Уведомления'});
 await notifications.click();
 await panel.locator('[role=switch]:not(:checked):enabled').waitFor();
 assert.equal((await request(alice,'/chats')).find(c=>c.id===direct.id).muted,1);
 await tab('Медиа').press('ArrowRight');
 await panel.getByText('Пока нет файлов').waitFor();
 await tab('Файлы').press('ArrowRight');
 await panel.locator('a[href="https://example.test/route/7"]').waitFor();
 await tab('Ссылки').press('Home');
 await panel.locator('.image-open').first().waitFor();
 await button('Искать в этом чате').click();
 await page.getByLabel('Текст поиска').waitFor();
 await page.getByLabel('Закрыть панель').click();
 for(const label of ['Голосовой звонок','Видеозвонок']){
  await page.getByRole('button',{name:'Информация о чате',exact:true}).click();
  await button(label).click();
  await panel.waitFor({state:'hidden'});
 }
 assert.deepEqual(await page.evaluate(()=>window.__calls),[false,true].map(video=>({chatId:direct.id,accountId:alice.user.id,video})));
 await page.getByLabel('Настройки и действия',{exact:true}).click();
 await page.getByRole('switch',{name:'Ночной режим',exact:true}).click();
 await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
 await page.keyboard.press('Escape');
 await open(bot.user.name);
 await panel.getByRole('link',{name:'@infobot'}).waitFor();
 await panel.getByText('бот',{exact:true}).waitFor();
 assert.equal(await page.locator('.conversation-head [aria-label="Позвонить"]').count(),0);
 assert.equal(await button('Голосовой звонок').count(),0);
 await button('Закрыть информацию').click();
 await open('Планы поездки');
 await panel.getByText('Маршруты выходного дня').waitFor();
 assert.equal(await button('Видеозвонок').count(),0);
 await panel.locator('summary').filter({hasText:'Участники'}).click();
 await panel.getByText('Владелец').waitFor();
 await shot('group');
 await button('Закрыть информацию').click();
 await open(bob.user.name);
 await button('Видеозвонок').waitFor();
 await panel.locator('.image-open').first().waitFor();
 await shot('dark');
 await page.setViewportSize({width:340,height:540});
 await page.waitForFunction(()=>document.querySelector('.info-panel')?.getAttribute('aria-modal')==='true');
 await shot('narrow');
 assert.ok(await panel.evaluate(el=>{
  const bounds=el.getBoundingClientRect(),scroll=el.querySelector('.info-scroll');
  return bounds.top>=28&&bounds.bottom<=innerHeight+1&&bounds.right<=innerWidth+1&&scroll.scrollWidth<=scroll.clientWidth+1;
 }));
 await page.route('**/api/chats/'+direct.id+'/preferences',r=>r.fulfill({status:503,json:{error:'Временная ошибка'}}),{times:1});
 await notifications.click();
 await panel.getByRole('alert').filter({hasText:'Не удалось изменить настройку уведомлений'}).waitFor();
 assert.equal(await notifications.isChecked(),false);
 await notifications.click();
 await panel.locator('[role=switch]:checked:enabled').waitFor();
 assert.equal(await panel.getByRole('alert').count(),0);
 await button('Закрыть информацию').press('Shift+Tab');
 assert.ok(await panel.evaluate(el=>el.contains(document.activeElement)));
 await page.keyboard.press('Escape');
 await panel.waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);
 console.log('PASS Windows chat information, profile photo, copy, notifications, keyboard, search, bot and group actions, light/dark and narrow layout');
}finally{
 await browser?.close();await vite?.close();await app.close();await rm(dir,{recursive:true,force:true});
}
