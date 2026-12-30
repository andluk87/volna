import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const port=5784,url='http://127.0.0.1:'+port,dir='work/windows-dialogs';
await mkdir(dir,{recursive:true});
const api=createApp({database:':memory:',origins:[url],uploads:dir+'/uploads'});
await new Promise(resolve=>api.server.listen(0,'127.0.0.1',resolve));
const target='http://127.0.0.1:'+api.server.address().port;
const register=async(username,name)=>(await fixtureFetch(target+'/api/register',{method:'POST',body:JSON.stringify({username,name})})).json();
let browser,vite,page;
const errors=[];
try{
 const alice=await register('dialog_owner','Андрей');
 const request=async(path,data)=>{
  const response=await fetch(target+'/api'+path,{method:data===undefined?'GET':'POST',
   headers:{Authorization:'Bearer '+alice.token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.ok(response.ok,await response.clone().text());return response.json();
 };
 const chats=[];
 for(const [index,name] of ['Вера Соколова','Вера Павлова','Миша Грачёв','Лена','Денис Климов','Полина Миронова','Артём','Анна','Соня','Никита Марков','Саша Тихонов'].entries()){
  const id=Number(api.db.prepare('INSERT INTO users(username,name,phone) VALUES(?,?,?)').run('dialoguser'+index,name,'+7900555000'+index).lastInsertRowid);
  const chat=await request('/chats',{user_id:id});chats.push(chat);
  const text=['Уже в рюкзаке 🌊','Встречаемся у входа?','Вижу, спасибо!','Я нашёл тот самый объектив','Забронировала столик на семь','Билеты уже на почте','Тогда договорились','Я ещё захватил плед','Положу книгу в рюкзак','Кафе открывается к восьми','Маршрут пришлю вечером'][index];
  api.db.prepare('INSERT INTO messages(chat_id,sender_id,text,created_at,client_id) VALUES(?,?,?,?,?)').run(
    chat.id,index%3===0?alice.user.id:id,text,new Date(Date.now()-index*1800000).toISOString(),crypto.randomUUID());
 }
 // Rows include real media metadata, but the list must not request the files.
 for(const [index,name,mime] of [[5,'Документы.zip','application/octet-stream'],[6,'Голосовое-123.ogg','audio/ogg'],[7,'Кадр.jpg','image/jpeg']]){
  const file=String(index).repeat(48);
  api.db.prepare('INSERT INTO attachments(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)').run(file,alice.user.id,name,mime,100,Date.now());
  api.db.prepare("UPDATE messages SET text='',attachment_id=? WHERE chat_id=?").run(file,chats[index].id);
 }
 const folders=await request('/folders');
 await request('/folders',{version:folders.version,folders:[{id:'work',name:'Работа',chats:[chats[3].id],color:'#4db344'},{id:'study',name:'Учёба',chats:[chats[4].id]},{id:'channels',name:'Каналы',types:['channel']}]});
 vite=await createServer({root,configFile:false,cacheDir:'../'+dir+'/vite',server:{host:'127.0.0.1',port,strictPort:true,proxy:{'/api':target},hmr:false},
  plugins:[{name:'dialog-test-session',enforce:'pre',transform(code,id){
   if(id.endsWith('/src/main.jsx'))return code.replace('restoreSession().then(result=>','Promise.resolve(window.__session).then(result=>');
  }}],logLevel:'error'});
 await vite.listen();
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const context=await browser.newContext({viewport:{width:1220,height:806}});
 await context.addInitScript(session=>{
  window.__session=session;localStorage.setItem('volna.notification.onboarding.done','true');
  localStorage.setItem('volna.appearance',JSON.stringify({theme:'light'}));
  window.volnaDesktop={platform:'win32',windowFrame:'overlay',onShortcut:()=>()=>{},onOpenChat:()=>()=>{},onShowCall:()=>()=>{},
   onUpdate:callback=>{window.__update=callback;return()=>{};},updateState:async()=>null,unreadCount:async()=>{},notifyMessage:async()=>{},
   callState:async()=>{},notificationStatus:async()=>({systemEnabled:true}),loadSession:async()=>null};
 },alice);
 page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(error.message));
 const mediaRequests=[];
 page.on('request',req=>{if(/\/api\/files\/[567]{48}/.test(req.url()))mediaRequests.push(req.url());});
 await page.goto(url+'/app',{waitUntil:'domcontentloaded',timeout:45000});
 const sidebar=page.locator('.app>.sidebar'),rail=sidebar.locator('.desktop-folder-rail'),input=sidebar.getByLabel('Поиск пользователей и чатов');
 const rows=sidebar.locator('.chat-row'),current=sidebar.locator('.chat-row.active'),write=sidebar.getByRole('button',{name:'Новое сообщение',exact:true});
 const tab=(area,name)=>area.getByRole('tab',{name,exact:true});
 const shot=async label=>sidebar.screenshot({path:dir+'/'+label+'.png'});
 await rail.waitFor();
 const menu=page.getByLabel('Настройки и действия',{exact:true});
 const drawer=sidebar.locator('.main-menu .app-menu-content');
 const accountList=drawer.getByRole('button',{name:'Аккаунты',exact:true});
 const theme=drawer.getByRole('switch',{name:'Ночной режим'});
 const snapshot=label=>page.screenshot({path:dir+'/'+label+'.png',animations:'disabled'});
 await page.setViewportSize({width:1102,height:626});
 await page.getByRole('heading',{name:'Выберите, кому хотели бы написать'}).waitFor();
 await page.waitForFunction(()=>document.querySelector('.column-resize')?.getAttribute('aria-valuenow')==='416');
 assert.equal(Math.round((await rail.boundingBox()).width),72);
 assert.equal(Math.round((await rows.first().boundingBox()).height),62);
 await menu.click();await theme.click();await page.mouse.move(640,170);
 await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
 await snapshot('welcome');
 assert.equal(await sidebar.locator('.dialog-shortcuts button').count(),3);
 // The new-message button cannot steal clicks from a chat during scrolling.
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.desktop-write')).pointerEvents==='none');
 for(const [kind,label] of [['file','Документы.zip'],['voice','Голосовое сообщение'],['photo','Фото']]){
  const media=sidebar.locator('.dialog-media[data-kind='+kind+']');
  assert.equal((await media.textContent()).trim(),label);
  assert.equal(await media.locator('svg').count(),1);
 }
 assert.deepEqual(mediaRequests,[]);
 await menu.click();await accountList.waitFor();await snapshot('drawer');
 assert.equal(Math.round((await drawer.boundingBox()).width),274);
 assert.equal(await accountList.getAttribute('aria-expanded'),'false');
 await accountList.click();await drawer.getByRole('button',{name:'Добавить аккаунт'}).waitFor();
 await page.keyboard.press('Escape');await drawer.waitFor({state:'hidden'});
 await menu.click();assert.equal(await accountList.getAttribute('aria-expanded'),'false');
 await drawer.getByRole('button',{name:'Установить эмодзи-статус'}).click();
 const status=page.getByRole('dialog',{name:'Эмодзи-статус',exact:true});
 await status.getByRole('button',{name:'🌊',exact:true}).click();
 await status.getByRole('button',{name:'Сохранить',exact:true}).click();
 await status.waitFor({state:'hidden'});
 assert.equal((await request('/me')).emoji_status,'🌊');
 await menu.click();
 assert.match(await drawer.locator('.menu-account strong').innerText(),/🌊/);
 await drawer.getByRole('button',{name:'Изменить эмодзи-статус'}).click();
 await status.getByRole('button',{name:'Убрать статус',exact:true}).click();
 await status.waitFor({state:'hidden'});
 assert.equal((await request('/me')).emoji_status,undefined);
 await menu.click();
 await drawer.getByRole('button',{name:/О программе/}).click();
 await page.getByRole('dialog',{name:'О программе',exact:true}).waitFor();
 await page.keyboard.press('Escape');
 await menu.click();
 await theme.click();await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
 const foldersButton=rail.getByRole('button',{name:'Редактировать папки',exact:true});
 const placement=async(name,orientation)=>{
  await foldersButton.click();
  const dialog=page.getByRole('dialog',{name:'Настройки',exact:true});
  if(orientation==='horizontal'){
   await dialog.getByText('Только значки',{exact:true}).click();
   await dialog.getByText('Теги для чатов',{exact:true}).click();
  }
  await dialog.getByText(name,{exact:true}).click();
  await page.waitForFunction(value=>document.querySelector('.desktop-folder-rail')?.getAttribute('aria-orientation')===value,orientation);
  await page.keyboard.press('Escape');
  await dialog.getByText('Папки чатов',{exact:true}).first().waitFor();
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
 };
 await placement('Над чатами','horizontal');
 await page.reload({waitUntil:'domcontentloaded',timeout:45000});await rail.waitFor();
 assert.equal(await rail.getAttribute('aria-orientation'),'horizontal');
 assert.equal(await rail.evaluate(node=>getComputedStyle(node).flexDirection),'row');
 assert.equal(await rail.getAttribute('data-display'),'icons');
 await tab(rail,'Работа').click();await sidebar.locator('.chat-folder-tag').filter({hasText:'Работа'}).waitFor();
 await tab(rail,'Все чаты').click();
 await snapshot('top-folders');
 await placement('Слева от чатов','vertical');
 await page.setViewportSize({width:1220,height:806});
 await rows.first().click();
 await current.waitFor();await page.mouse.move(900,200);
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.chat-row.active')).backgroundColor==='rgb(65, 159, 217)');
 assert.equal(await current.locator('strong').evaluate(node=>getComputedStyle(node).color),'rgb(255, 255, 255)');
 await shot('light');
 assert.equal(await rows.count(),9);
 await tab(rail,'Все чаты').click({button:'right'});
 await sidebar.getByRole('menuitem',{name:'Показывать чаты из папок'}).click();
 assert.equal(await rows.count(),11);
 await page.reload({waitUntil:'domcontentloaded',timeout:45000});
 await rail.waitFor();await rows.filter({hasText:'Денис Климов'}).waitFor();
 assert.equal(await rows.count(),11);
 await tab(rail,'Все чаты').press('Shift+F10');
 await sidebar.getByRole('menuitem',{name:'Скрывать чаты из папок'}).click();
 assert.equal(await rows.count(),9);
 const unreadRow=rows.filter({hasText:'Вера Павлова'});
 await unreadRow.click({button:'right'});
 await sidebar.getByRole('button',{name:'В архив',exact:true}).click();
 const archive=sidebar.locator('.archive-entry:has(.archive-avatar)');
 await archive.waitFor();assert.match(await archive.innerText(),/Вера Павлова/);
 assert.equal(await archive.locator('.badge').innerText(),'1');
 await archive.click();await unreadRow.click({button:'right'});
 await sidebar.getByRole('button',{name:'Вернуть из архива',exact:true}).click();
 await unreadRow.waitFor({state:'hidden'});await sidebar.locator('.filter-return').click();
 await unreadRow.waitFor();
 await rows.first().focus();await page.keyboard.press('ArrowDown');assert.ok(await rows.nth(1).evaluate(node=>node===document.activeElement));
 await input.click();await input.fill('Вера');await tab(sidebar,'Чаты').click();
 await input.press('ArrowDown');await input.press('ArrowDown');
 assert.match(await sidebar.locator('[data-cursor=true]').innerText(),/Вера Павлова/);
 await input.press('Enter');await current.filter({hasText:'Вера Павлова'}).waitFor();
 await input.click();await sidebar.getByText('Недавние',{exact:false}).first().waitFor();
 await sidebar.getByLabel('Очистить недавние чаты').click();
 assert.equal(await rows.count(),0);
 await input.fill('рюкзак');await tab(sidebar,'Сообщения').click();
 await sidebar.locator('.global-search-result').first().waitFor();await input.press('ArrowDown');await shot('search');
 await input.press('Enter');await page.locator('.message-jump-highlight').waitFor();
 await input.click();await input.fill('Вера');await tab(sidebar,'Сообщения').click();
 await sidebar.getByText('Ничего не найдено').waitFor();
 await input.press('Escape');await write.waitFor();await input.click();
 await tab(sidebar,'Люди').click();await input.fill('dialoguser2');
 await sidebar.locator('[id^=dialog-person-]').first().waitFor();await input.press('Enter');
 await current.filter({hasText:'Миша Грачёв'}).waitFor();
 await input.click();await input.fill('Вера');await tab(rail,'Работа').click();await write.waitFor();
 assert.equal(await rows.count(),1);
 await page.keyboard.press('ArrowDown');assert.equal(await tab(rail,'Учёба').getAttribute('aria-selected'),'true');
 await tab(rail,'Все чаты').click();
 await tab(rail,'Работа').dragTo(tab(rail,'Учёба'));
 await page.waitForFunction(()=>document.querySelectorAll('.desktop-folder-rail [role=tab]')[1]?.getAttribute('aria-label')==='Учёба');
 assert.equal((await request('/folders')).folders[0].name,'Учёба');
 await page.getByLabel('Настройки и действия',{exact:true}).click();
 await page.getByRole('switch',{name:'Ночной режим'}).click();await page.mouse.move(850,200);
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.chat-row.active')).backgroundColor==='rgb(43, 82, 120)');
 await shot('dark');
 await page.setViewportSize({width:870,height:446});await page.evaluate(()=>window.__update({status:'available'}));
 const list=sidebar.locator('.chat-list'),footer=sidebar.locator('.desktop-update');await footer.waitFor();
 await list.evaluate(node=>{node.scrollTop=node.scrollHeight;});
 const last=await rows.last().boundingBox(),button=await write.boundingBox(),bar=await footer.boundingBox();
 assert.ok(last.y+last.height<=button.y&&button.y+button.height<=bar.y);
 await page.waitForFunction(()=>getComputedStyle(document.querySelector('.desktop-write')).pointerEvents==='auto');
 await write.click();await page.getByRole('dialog',{name:'Контакты',exact:true}).waitFor();await page.keyboard.press('Escape');
 await page.setViewportSize({width:460,height:580});await page.getByRole('dialog',{name:'Контакты',exact:true}).waitFor({state:'hidden'});
 await page.keyboard.press('Control+k');await input.waitFor();await input.fill('Вера');
 await page.waitForFunction(()=>document.querySelector('.desktop-folder-rail').getAttribute('aria-orientation')==='horizontal');
 await shot('narrow');
 assert.equal(await sidebar.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
 assert.deepEqual(errors,[]);
 console.log('PASS Windows dialog list, emoji status, archive, folder reordering, keyboard search, recent chats, folders, update footer and light, dark and narrow layouts');
} catch(error){
 if(page){await page.screenshot({path:dir+'/failure.png'});console.error(errors,await page.locator('body').innerText().then(text=>text.slice(0,350)));}
 throw error;
} finally {await browser?.close();await vite?.close();await api.close();}
