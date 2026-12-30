import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const port=5798,url='http://127.0.0.1:'+port,dir='work/windows-stories';
await mkdir(dir,{recursive:true});
const api=createApp({database:':memory:',origins:[url],uploads:dir+'/uploads'});
await new Promise(resolve=>api.server.listen(0,'127.0.0.1',resolve));
const target='http://127.0.0.1:'+api.server.address().port;
const register=async(username,name)=>(await fixtureFetch(target+'/api/register',{method:'POST',body:JSON.stringify({username,name})})).json();
let browser,vite,page;
const errors=[];
try{
 const alice=await register('dialog_owner','Андрей');
 const request=async(path,data,session=alice)=>{
  const response=await fetch(target+'/api'+path,{method:data===undefined?'GET':'POST',
   headers:{Authorization:'Bearer '+session.token,'Content-Type':'application/json'},body:JSON.stringify(data)});
  assert.ok(response.ok,await response.clone().text());return response.json();
 };
 const peer=await register('story_recipient','Лена'),other=await register('story_other','Глеб');
 await request('/chats',{user_id:peer.user.id});
 await request('/chats',{user_id:other.user.id});
 vite=await createServer({root,configFile:false,cacheDir:'../'+dir+'/vite',server:{host:'127.0.0.1',port,strictPort:true,proxy:{'/api':target},hmr:false},
  plugins:[{name:'dialog-test-session',enforce:'pre',transform(code,id){
   if(id.endsWith('/src/main.jsx'))return code.replace('restoreSession().then(result=>','Promise.resolve(window.__session).then(result=>');
  }}],logLevel:'error'});
 await vite.listen();
 browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 async function client(user){
  const context=await browser.newContext({viewport:{width:1102,height:626}});
 await context.addInitScript(session=>{
  window.__session=session;localStorage.setItem('volna.notification.onboarding.done','true');
  localStorage.setItem('volna.appearance',JSON.stringify({theme:'dark'}));
  window.volnaDesktop={platform:'win32',windowFrame:'overlay',onShortcut:()=>()=>{},onOpenChat:()=>()=>{},onShowCall:()=>()=>{},
   onUpdate:callback=>{window.__update=callback;return()=>{};},updateState:async()=>null,unreadCount:async()=>{},notifyMessage:async()=>{},
   callState:async()=>{},notificationStatus:async()=>({systemEnabled:true}),loadSession:async()=>null};

  },user);
  const win=await context.newPage();win.setDefaultTimeout(13000);
  win.on('pageerror',e=>errors.push(e.message));
  await win.goto(url+'/app',{waitUntil:'domcontentloaded',timeout:45000});
  await win.locator('.chat-row').first().waitFor();
  return win;
 }
 page=await client(alice);
 const shot=async label=>{if(process.env.VOLNA_MEDIA_SHOTS)await page.screenshot({path:process.env.VOLNA_MEDIA_SHOTS+'/'+label+'.png',animations:'disabled'});};
 const button=(area,name)=>area.getByRole('button',{name,exact:true});
 await page.locator('.chat-row').filter({hasText:'Лена'}).click();
 await page.getByLabel('Действия с чатом',{exact:true}).click();
 await button(page,'Опубликовать историю').click();
 const compose=page.getByRole('dialog',{name:'Опубликовать историю',exact:true});
 await compose.getByLabel('Текст истории').fill('До встречи на берегу');
 const post=button(compose,'Опубликовать');
 assert.equal(await compose.locator('input:checked').count(),0);
 assert.equal(await post.isDisabled(),true);
 await compose.getByLabel('Фото или видео для истории').setInputFiles(root+'public/icons/icon-192.png');
 await compose.getByAltText('Предпросмотр истории').waitFor();
 await compose.locator('label').filter({hasText:'Лена'}).locator('input').check();
 assert.equal(await compose.locator('input:checked').count(),1);
 await shot('story-compose');
 let allowCommit;
 const barrier=new Promise(resolve=>{allowCommit=resolve;});
 await page.route('**/api/stories',async route=>{
  if(route.request().method()==='POST')await barrier;
  await route.continue();
 });
 const committing=page.waitForRequest(request=>request.url().endsWith('/api/stories')&&request.method()==='POST');
 await post.click();await committing;
 try{
  assert.equal(await button(compose,'Отмена').isDisabled(),true);
  assert.equal(await compose.locator('header button').isDisabled(),true);
  await page.keyboard.press('Escape');
  assert.equal(await compose.isVisible(),true);
 }finally{allowCommit();}
 await compose.waitFor({state:'hidden'});
 await page.locator('.story-strip').waitFor();
 const feed=await request('/stories',undefined,peer);
 assert.equal(feed.length,1);assert.equal(feed[0].text,'До встречи на берегу');assert.match(feed[0].attachment.mime,/^image\//);assert.match(feed[0].attachment.name,/^История\.(png|webp|jpg)$/);
 assert.equal((await request('/stories',undefined,other)).length,0);
 await request('/stories',{text:'Скоро лето',client_id:crypto.randomUUID(),recipients:[peer.user.id]});
 const reader=await client(peer);
 const strip=reader.locator('.story-strip');
 await reader.getByRole('button',{name:'Истории · новых 2'}).waitFor();
 await strip.click();
 const viewer=reader.locator('.story-viewer');
 await viewer.getByAltText('Фото истории').waitFor();
 await reader.waitForFunction(()=>document.querySelector('.story-stage img')?.naturalWidth>0);
 await button(viewer,'Пауза').click();
 await button(viewer,'Продолжить').waitFor();
 assert.equal(await button(viewer,'Удалить историю').count(),0);
 await reader.keyboard.press('ArrowRight');
 await viewer.getByText('Скоро лето').waitFor();
 await button(viewer,'Предыдущая история').click();await viewer.getByAltText('Фото истории').waitFor();
 await reader.keyboard.press('Escape');
 await reader.getByRole('button',{name:'Истории · новых 0'}).waitFor();
 for(let n=0;n<50&&(await request('/stories',undefined,peer)).some(s=>!s.seen);n++)await reader.waitForTimeout(100);
 assert.ok((await request('/stories',undefined,peer)).every(s=>s.seen));
 await reader.evaluate(id=>localStorage.removeItem('volna.desktop.storyViews.'+id),peer.user.id);
 await reader.reload({waitUntil:'domcontentloaded'});
 await reader.getByRole('button',{name:'Истории · новых 0'}).waitFor();
 await strip.click();await viewer.getByAltText('Фото истории').waitFor();
 await button(viewer,'Пауза').click();
 await page.bringToFront();
 await page.locator('.story-strip').click();
 const own=page.locator('.story-viewer');
 await own.getByAltText('Фото истории').waitFor();await button(own,'Пауза').click();
 await page.waitForFunction(()=>document.querySelector('.story-stage img')?.naturalWidth>0);
 await shot('story-view');
 await button(own,'Удалить историю').click();await button(page.locator('.story-confirm'),'Отмена').click();
 await button(own,'Удалить историю').click();await button(page.locator('.story-confirm'),'Удалить').click();
 await own.waitFor({state:'hidden'});
 assert.deepEqual((await request('/stories',undefined,peer)).map(item=>item.text),['Скоро лето']);
 await reader.bringToFront();
 await viewer.waitFor({state:'hidden'});
 // Expiry must also close a paused story, without waiting for a poll.
 api.db.prepare('UPDATE profile_posts SET story_expires=? WHERE deleted=0 AND story_expires IS NOT NULL').run(Date.now()+3000);
 await reader.evaluate(()=>window.dispatchEvent(new Event('volna-stories-updated')));
 await strip.click();await viewer.getByText('Скоро лето').waitFor();
 await button(viewer,'Пауза').click();
 await viewer.waitFor({state:'hidden'});await strip.waitFor({state:'hidden'});
 // Another session of the same account reads the story while Windows is open.
 const mobile=await request('/stories',{text:'С телефона',client_id:crypto.randomUUID(),recipients:[peer.user.id]});
 await reader.getByRole('button',{name:'Истории · новых 1'}).waitFor();
 await request('/stories/'+mobile.id+'/seen',{},peer);
 await reader.getByRole('button',{name:'Истории · новых 0'}).waitFor();
 await request('/stories/'+mobile.id+'/delete',{});
 await strip.waitFor({state:'hidden'});
 assert.deepEqual(errors,[]);
 console.log('PASS Windows stories, named recipients, photo access, text navigation, seen IDs, pause, deletion and cancellation');
} catch(error){
 if(page){
  console.error(errors,(await page.locator('body').innerText()).slice(0,620));
  if(process.env.VOLNA_MEDIA_SHOTS)await page.screenshot({path:process.env.VOLNA_MEDIA_SHOTS+'/story-fail.png'});
 }
 throw error;
} finally {await browser?.close();await vite?.close();await api.close();}
