import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {chromium,expect} from '../client/node_modules/@playwright/test/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

const root=new URL('../client/',import.meta.url).pathname;
const dir=await mkdtemp(tmpdir()+'/volna-win-conversation-'),origins=[];
const app=createApp({database:':memory:',origins,uploads:dir+'/uploads'});
let browser,vite,page;
const errors=[];
try{
 await new Promise(resolve=>app.server.listen(0,'127.0.0.1',resolve));
 const api='http://127.0.0.1:'+app.server.address().port;
 vite=await createServer({root,cacheDir:dir+'/vite',envFile:false,server:{host:'127.0.0.1',port:0,proxy:{'/api':api},hmr:false,watch:null,fs:{allow:[root+'..',dir]}},logLevel:'error'});
 await vite.listen();origins.push('http://127.0.0.1:'+vite.httpServer.address().port);
 const register=async(username,name)=>(await fixtureFetch(api+'/api/register',{method:'POST',body:JSON.stringify({username,name})})).json();
 const alice=await register('desk_alice','Алиса'),bob=await register('desk_bob','Борис');
 const c=await (await fetch(api+'/api/chats',{method:'POST',headers:{Authorization:'Bearer '+alice.token,'Content-Type':'application/json'},body:JSON.stringify({user_id:bob.user.id})})).json();
 const insert=app.db.prepare('INSERT INTO messages(chat_id, sender_id, text, client_id, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id');
 const rows=Array.from({length:104},(_,i)=>insert.get(c.id,bob.user.id,(i%35===0?'Маяк ':'Поездка ')+i,crypto.randomUUID(),new Date(Date.now()-(105-i)*60000).toISOString()));
 app.db.prepare('UPDATE members SET last_read=? WHERE user_id=? AND chat_id=?').run(rows[4].id,alice.user.id,c.id);
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 page=await browser.newPage({viewport:{width:1270,height:800},reducedMotion:'reduce'});
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(20000);
 await page.addInitScript(session=>{
  localStorage.setItem('volna.notification.onboarding.done','true');
  const noop=()=>()=>{};
  window.volnaDesktop={platform:'win32',windowFrame:'overlay',loadAccounts:async()=>({selected:session.user.id,accounts:[session]}),
   saveAccounts:async()=>{},setWindowTheme:async()=>{},onShortcut:noop,onOpenChat:noop,onShowCall:noop,onUpdate:noop,updateState:async()=>null,unreadCount:async()=>{},notifyMessage:async()=>{},callState:async()=>{},notificationStatus:async()=>({systemEnabled:true})};
 },alice);
 const open=async()=>{await page.goto(origins[0]+'/app');await page.locator('.chat-row').filter({hasText:'Борис'}).click();await page.locator('.message-row article').last().waitFor();};
 const button=name=>page.getByRole('button',{name,exact:true});
 const editor=page.getByRole('textbox',{name:'Сообщение',exact:true});
 const search=page.getByLabel('Текст поиска',{exact:true});
 const hits=page.locator('.desktop-search-hit');
 await open();
 await expect(page.locator('.unread-divider')).toBeInViewport();
 await expect(page.locator('#message-'+rows[5].id)).toBeInViewport();
 await expect(page.locator('#message-'+rows.at(-1).id)).toHaveCount(0);
 const lastRead=()=>app.db.prepare('SELECT last_read FROM members WHERE user_id=? AND chat_id=?').get(alice.user.id,c.id).last_read;
 assert.equal(lastRead(),rows[4].id);
 await button('К последним сообщениям').click();
 await expect.poll(lastRead,{timeout:10000}).toBe(rows.at(-1).id);
 await expect(page.locator('.unread-divider')).toHaveCount(0);
 await editor.press('Control+k');await expect(page.locator('.search-sidebar input').first()).toBeFocused();
 await button('Закрыть поиск').click();
 await editor.press('Control+f');await search.fill('маяк');
 await expect(hits).toHaveCount(3,{timeout:15000});
 const bounds=await page.locator('.desktop-chat-search').boundingBox();
 assert.ok(bounds.x+bounds.width<=(await page.locator('.conversation').boundingBox()).x+1);
 await expect(hits.first().locator('mark')).toHaveText('Маяк');
 await search.press('ArrowDown');await search.press('Enter');
 await expect(page.locator('#message-'+rows[35].id)).toBeInViewport();
 await expect(search).toBeVisible();
 await button('Следующий результат').click();
 await expect(page.locator('#message-'+rows[0].id)).toBeInViewport();
 await button('Открыть календарь').click();
 await expect(page.locator('.chat-calendar')).toBeVisible();await page.keyboard.press('Escape');
 await button('Очистить запрос').click();await expect(search).toHaveValue('');
 await search.press('Escape');await expect(search).toHaveCount(0);
 await button('К последним сообщениям').click();
 await expect(page.locator('#message-'+rows.at(-1).id)).toBeInViewport();
 const conversation=page.locator('.conversation'),rect=await conversation.boundingBox();
 const data=await page.evaluateHandle(async()=>{
  const transfer=new DataTransfer();
  const blob=await (await fetch('/icons/icon-192.png')).blob();
  transfer.items.add(new File([blob],'report.png',{type:'image/png'}));
  return transfer;
 });
 for(const [ratio,name] of [[.2,'report.png'],[.8,'report.png']]){
  const event={dataTransfer:data,clientX:rect.x+80,clientY:rect.y+ratio*rect.height};
  await conversation.dispatchEvent('dragover',event);
  await expect(page.locator('.desktop-drop .active')).toContainText(ratio<.5?'файлом':'как фото');
  await conversation.dispatchEvent('drop',event);
  await button('Убрать вложение '+name).click();
 }
 await data.dispose();
 await editor.fill('Черновик');await editor.press('Control+ArrowUp');
 await expect(page.locator('.reply-context-edit')).toContainText('Поездка 103');
 await editor.press('Control+ArrowUp');await expect(page.locator('.reply-context-edit')).toContainText('Поездка 102');
 await editor.press('Control+ArrowDown');await expect(page.locator('.reply-context-edit')).toContainText('Поездка 103');
 await editor.press('Escape');await expect(editor).toHaveText('Черновик');
 await editor.press('Control+/');
 await page.getByRole('radio',{name:'Ctrl + Enter',exact:true}).check();
 await page.keyboard.press('Escape');await editor.fill('Первая');await editor.press('Enter');await editor.pressSequentially('Вторая');
 await expect(editor).toContainText('Вторая');
 await editor.press('Control+Enter');await expect(page.locator('.messages .message:not(.pending-message)').last()).toContainText('Первая');
 await open();await editor.press('Control+/');await expect(page.getByRole('radio',{name:'Ctrl + Enter',exact:true})).toBeChecked();
 await page.keyboard.press('Escape');await page.setViewportSize({width:430,height:540});
 await button('Поиск в переписке').click();await search.fill('Маяк');await hits.last().click();
 await expect(search).toHaveCount(0);await expect(page.locator('#message-'+rows[0].id)).toBeInViewport();
 await page.keyboard.press('Escape');await expect(page.locator('.chat-row').first()).toBeVisible();
 // A single unread incoming message can be followed by more than a page of own messages.
 app.db.prepare('UPDATE messages SET sender_id=? WHERE chat_id=? AND id>?').run(alice.user.id,c.id,rows[5].id);
 app.db.prepare('UPDATE members SET last_read=? WHERE user_id=? AND chat_id=?').run(rows[4].id,alice.user.id,c.id);
 await open();
 await expect(page.locator('.unread-divider')).toBeInViewport();
 await expect(page.locator('#message-'+rows[5].id)).toBeInViewport();
 await expect(page.locator('#message-'+rows.at(-1).id)).toHaveCount(0);
 assert.equal(lastRead(),rows[4].id);
 // Use the same endpoint as the Android editor. Only the owner's window sees the draft.
 const cloud=async(session,data)=>{
  const response=await fetch(api+'/api/chats/'+c.id+'/draft',{method:data?'POST':'GET',
   headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.equal(response.status,200);return response.json();
 };
 await button('К последним сообщениям').click();
 await expect(editor).toBeVisible();
 await editor.fill('На компьютере');
 await expect.poll(async()=>(await cloud(alice)).text,{timeout:12000}).toBe('На компьютере');
 assert.equal((await cloud(bob)).text,'');
 const saved=await cloud(alice);
 const remote=await cloud(alice,{version:saved.version,text:'Продолжено на телефоне',emoji_entities:[]});
 await expect(editor).toContainText('Продолжено на телефоне',{timeout:10000});
 await editor.fill('Ещё печатаю');
 await cloud(alice,{version:remote.version,text:'Другая версия',emoji_entities:[]});
 await expect(editor).toContainText('Ещё печатаю');
 await button('Оставить мой').click();
 await expect.poll(async()=>(await cloud(alice)).text,{timeout:10000}).toBe('Ещё печатаю');
 await editor.press('Control+Enter');
 await expect.poll(async()=>(await cloud(alice)).text,{timeout:10000}).toBe('');
 console.log('PASS Windows cloud draft restore, concurrent change, conflict and send');
 assert.deepEqual(errors,[]);console.log('PASS Windows: unread boundary, original and optimised drag/drop, keyboard search and jumps, calendar, drafts and replies, send mode across restarts, narrow window.');
} catch(e){console.error(errors);throw e;}
finally{await browser?.close();await vite?.close();await app.close();await rm(dir,{recursive:true,force:true});}
