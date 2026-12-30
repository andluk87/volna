import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

const root=fileURLToPath(new URL('../client/',import.meta.url));
await mkdir(root+'../work',{recursive:true});
const dir=await mkdtemp(root+'../work/reactions-');
const origins=[],errors=[];
const api=createApp({database:':memory:',uploads:dir+'/uploads',origins});
let vite,browser;
try{
 await new Promise(resolve=>api.server.listen(0,'127.0.0.1',resolve));
 const target='http://127.0.0.1:'+api.server.address().port;
 vite=await createServer({root,configFile:false,cacheDir:dir+'/vite',server:{host:'127.0.0.1',port:0,proxy:{'/api':target},fs:{allow:[root+'..',root+'node_modules']},hmr:false},logLevel:'error'});
 await vite.listen();
 const base='http://127.0.0.1:'+vite.httpServer.address().port;
 origins.push(base);
 const register=async username=>(await fixtureFetch(target+'/api/register',{method:'POST',body:JSON.stringify({username,name:username})})).json();
 const alice=await register('reactionalice'),bob=await register('reactionbob');
 const request=async(path,data,session=alice)=>{
  const response=await fetch(target+'/api'+path,{method:data?'POST':'GET',headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.ok(response.ok,response.statusText);return response.json();
 };
 const chat=await request('/chats',{user_id:bob.user.id});
 const send=(text,session)=>request('/chats/'+chat.id+'/messages',{text,client_id:crypto.randomUUID()},session);
 const incoming=await send('Можем начать в десять?',bob),own=await send('Договорились, до завтра!',alice);
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await browser.newPage({viewport:{width:1070,height:760},colorScheme:'dark',reducedMotion:'reduce'});
 page.setDefaultTimeout(15000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.context().grantPermissions(['clipboard-write','clipboard-read'],{origin:base});
 await page.addInitScript(session=>{
  localStorage.setItem('volna.notification.onboarding.done','true');
  const noop=()=>()=>{};
  window.volnaDesktop={platform:'win32',windowFrame:'overlay',loadAccounts:async()=>({selected:session.user.id,accounts:[session]}),
   saveAccounts:async()=>{},setWindowTheme:async()=>{},onShortcut:noop,onOpenChat:noop,onShowCall:noop,onUpdate:noop,updateState:async()=>null,unreadCount:async()=>{},notifyMessage:async()=>{},callState:async()=>{},notificationStatus:async()=>({systemEnabled:true})};
 },alice);
 const row=page.locator('#message-'+incoming.id),sent=page.locator('#message-'+own.id),popup=page.locator('body>.message-popup');
 const open=async()=>{
  await page.goto(base+'/app');await page.locator('.chat-row').filter({hasText:'reactionbob'}).click();await row.waitFor();
 };
 const key=value=>page.keyboard.press(value);
 const active=async selector=>page.waitForFunction(selector=>document.activeElement?.matches(selector),selector);
 const bounds=async()=>{
  await popup.waitFor();const r=await popup.boundingBox(),v=page.viewportSize(),c=await page.locator('.conversation').boundingBox();
  assert.ok(r.x>=c.x+7&&r.x+r.width<=c.x+c.width-7&&r.y>=35&&r.y+r.height<=v.height-7,JSON.stringify({r,v,c}));
  assert.equal(await popup.evaluate(p=>p.scrollWidth-p.clientWidth),0);
 };
 const menuitem=name=>popup.getByRole('menuitem',{name,exact:true});
 const button=name=>popup.getByRole('button',{name,exact:true});
 const screenshot=async name=>{if(process.env.MENU_SCREENSHOTS)await page.screenshot({path:process.env.MENU_SCREENSHOTS+'/'+name+'.png'});};
 await open();
 const quick=row.getByRole('button',{name:'Быстрая реакция 👍',exact:true});
 const thumbs=row.getByRole('button',{name:'Реакция 👍',exact:true});
 await row.hover();await quick.click();await thumbs.waitFor();
 await row.hover();await quick.click();await thumbs.waitFor({state:'hidden'});
 await row.locator('.message-text').click({button:'right'});await bounds();
 assert.equal(await menuitem('Удалить у всех').count(),0);
 await active('[role=menuitem]');await key('ArrowUp');await active('[aria-label="Реакция 👍"]');
 await key('ArrowRight');await active('[aria-label="Реакция ❤️"]');await key('Enter');
 await row.getByRole('button',{name:'Реакция ❤️'}).click({button:'right'});
 await page.getByRole('dialog',{name:'Реакции',exact:true}).waitFor();await popup.waitFor({state:'hidden'});await key('Escape');
 await row.focus();await key('Shift+F10');await bounds();
 assert.equal(await button('Реакция ❤️').getAttribute('aria-pressed'),'true');
 await screenshot('incoming');
 await key('2');await row.getByRole('button',{name:'Реакция ❤️'}).waitFor({state:'hidden'});
 await sent.click({button:'right'});await bounds();await screenshot('sent');
 await key('End');await active('[aria-keyshortcuts=Delete]');await key('Home');
 await key('Control+c');await popup.waitFor({state:'hidden'});
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),own.text);
 await row.locator('.message-text').click({button:'right'});await button('Другие реакции').click();
 await active('[aria-label="Найти эмодзи"]');await bounds();
 await popup.getByRole('textbox').fill('ракета');await button('ракета 🚀').waitFor();
 await key('Enter');await popup.waitFor({state:'hidden'});await row.getByRole('button',{name:'Реакция 🚀'}).waitFor();
 const saved=await request('/chats/'+chat.id+'/messages');
 assert.deepEqual(saved.find(m=>m.id===incoming.id).reactions.map(r=>r.emoji),['🚀']);
 await row.locator('.message-text').click({button:'right'});await button('Другие реакции').click();await active('[aria-label="Найти эмодзи"]');
 await key('Escape');await active('.reaction-expand');await key('Escape');await popup.waitFor({state:'hidden'});
 const policy=['👍','👎','😃','🔥','😍','🎉','😎','😡','😞','🤯','🤔','🌻','😮','❤️','👏','🤝','🍰','💬','👀','🚀','🥕','🍕','✨','🌊'];
 const setPolicy=values=>api.db.prepare('UPDATE chats SET allowed_reactions=? WHERE id=?').run(JSON.stringify(values),chat.id);
 setPolicy(policy);await page.emulateMedia({colorScheme:'light'});await page.setViewportSize({width:430,height:365});await open();
 await row.locator('.message-text').click({button:'right'});await button('Другие реакции').click();await bounds();
 assert.equal(await popup.locator('.message-quick-reactions button[aria-pressed]').count(),24);
 assert.equal(await popup.locator('.message-quick-reactions').evaluate(p=>p.scrollWidth-p.clientWidth),0);
 await screenshot('restricted');
 await key('Escape');await active('.reaction-expand');await button('Другие реакции').click();await button('Реакция 🌊').click();
 await row.getByRole('button',{name:'Реакция 🌊'}).waitFor();
 setPolicy([]);await open();assert.equal(await row.locator('.windows-quick-reaction').count(),0);await row.locator('.message-text').click({button:'right'});await bounds();
 assert.equal(await popup.getByRole('toolbar').count(),0);await menuitem('Ответить').click();await popup.waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);
 console.log('PASS Windows message actions, scoped reactions, people, keyboard, clipboard, picker and permissions');
}finally{
 await browser?.close();await vite?.close();await api.close();await rm(dir,{recursive:true,force:true});
}
