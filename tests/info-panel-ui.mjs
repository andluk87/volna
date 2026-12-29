import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';
import {createApp,fixtureFetch} from './phone-fixture.mjs';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const dir=await mkdtemp(tmpdir()+'/volna-info-');
const origins=[],errors=[];
const api=createApp({database:':memory:',uploads:dir+'/uploads',origins});
let vite,browser;
try{
 await new Promise(resolve=>api.server.listen(0,'127.0.0.1',resolve));
 const target='http://127.0.0.1:'+api.server.address().port;
 vite=await createServer({root,configFile:false,cacheDir:dir+'/vite',server:{host:'127.0.0.1',port:0,proxy:{'/api':target},fs:{allow:[root+'..',dir]}},logLevel:'error'});
 await vite.listen();
 const base='http://127.0.0.1:'+vite.httpServer.address().port;
 origins.push(base);
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 async function open(session,name){
  const page=await browser.newPage({viewport:{width:1366,height:840},reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(session=>{
   localStorage.setItem('volna.notification.onboarding.done','true');
   const noop=()=>()=>{};
   window.volnaDesktop={platform:'win32',windowFrame:'overlay',loadAccounts:async()=>session?{selected:session.user.id,accounts:[session]}:null,
    saveAccounts:async()=>{},setWindowTheme:async()=>{},onShortcut:noop,onOpenChat:noop,onShowCall:noop,onUpdate:noop,updateState:async()=>null,unreadCount:async()=>{},notifyMessage:async()=>{},callState:async()=>{},notificationStatus:async()=>({systemEnabled:true})};
  },session);
  await page.goto(base+'/app'+(session?'':'?demo=1'));
  if(!session)await page.getByRole('button',{name:'Открыть демо',exact:true}).click();
  await page.locator('.chat-row').filter({hasText:name}).click();
  await page.getByRole('button',{name:'Информация о чате',exact:true}).click();
  const panel=page.getByRole('dialog',{name:'Информация о чате',exact:true});
  const button=name=>panel.getByRole('button',{name,exact:true});
  const tab=name=>panel.getByRole('tab',{name,exact:true}).click();
  async function rows(count){
   await page.waitForFunction(count=>document.querySelector('.info-content[aria-busy=false]')&&document.querySelectorAll('.info-item').length===count,count);
   assert.equal(await panel.getByRole('alert').count(),0);
  }
  return {page,panel,button,tab,rows};
 }
 const demo=await open(null,'Анна Смирнова');
 await demo.rows(2);
 await demo.button('Фото').click();await demo.rows(1);
 await demo.button('Открыть изображение Пейзаж.png').click();
 await demo.page.waitForFunction(()=>document.querySelector('.media-transform img')?.naturalWidth>0&&!document.querySelector('.media-page-status'));
 assert.equal(await demo.page.locator('.media-fullscreen [role=alert]').count(),0);
 await demo.page.getByRole('button',{name:'Закрыть изображение'}).click();
 await demo.button('Видео').click();await demo.rows(1);
 await demo.button('Открыть видео VLN.mp4').click();
 await demo.page.waitForFunction(()=>document.querySelector('.media-transform video')?.readyState>=1);
 await demo.page.keyboard.press('Escape');
 await demo.tab('Файлы');await demo.rows(1);
 await demo.button('Загрузить').click();
 await demo.panel.getByRole('link',{name:'Скачать'}).waitFor();
 await demo.tab('Ссылки');await demo.rows(1);
 await demo.panel.locator('a[href="https://volna.lknet.ru"]').waitFor();
 await demo.tab('Голос');await demo.rows(1);
 await demo.button('Воспроизвести аудио').waitFor();
 await demo.page.close();

 const register=async username=>(await fixtureFetch(target+'/api/register',{method:'POST',body:JSON.stringify({username,name:username})})).json();
 const alice=await register('galleryalice'),bob=await register('gallerybob');
 const headers={Authorization:'Bearer '+alice.token};
 const chat=await (await fetch(target+'/api/chats',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({user_id:bob.user.id})})).json();
 const upload=await fetch(target+'/api/uploads',{method:'POST',headers:{...headers,'Content-Type':'image/png','X-File-Name':'photo.png'},body:await readFile(root+'public/icons/icon-192.png')});
 assert.equal(upload.status,201);
 const file=await upload.json();
 const insert=api.db.prepare('INSERT INTO messages(chat_id,sender_id,text,client_id,created_at,attachment_id) VALUES(?,?,?,?,?,?)');
 for(let i=0;i<81;i++)insert.run(chat.id,alice.user.id,'https://example.test/'+i,crypto.randomUUID(),new Date().toISOString(),file.id);

 const live=await open(bob,'galleryalice');
 await live.rows(40);
 const more=live.button('Показать ещё');
 // A failed third page must not replace the first two pages on retry.
 await more.click();await live.rows(80);
 await live.page.route(url=>url.pathname==='/api/chats/'+chat.id+'/media'&&url.searchParams.has('cursor'),
  route=>route.fulfill({status:503,json:{error:'Временная ошибка'}}),{times:1});
 await more.click();await live.panel.getByRole('alert').filter({hasText:'Временная ошибка'}).waitFor();
 assert.equal(await live.panel.locator('.info-item').count(),80);
 await live.button('Повторить').click();await live.rows(81);
 assert.equal(await more.count(),0);
 await live.panel.locator('.info-item').last().locator('.image-open').click();
 await live.page.waitForFunction(()=>document.querySelector('.media-transform img')?.naturalWidth>0&&!document.querySelector('.media-page-status'));
 assert.equal(await live.page.locator('.media-caption').innerText(),'https://example.test/0');
 await live.page.keyboard.press('Escape');
 await live.button('Фото').click();await live.rows(40);
 await live.page.route(url=>url.pathname==='/api/chats/'+chat.id+'/media'&&url.searchParams.has('cursor'),
  route=>route.fulfill({status:400,json:{error:'Курсор медиа устарел или повреждён'}}),{times:1});
 await more.click();await live.button('Обновить').click();await live.rows(40);
 await more.click();await live.rows(80);
 await live.button('Видео').click();await live.rows(0);
 await live.panel.getByText('Пока нет видео').waitFor();
 for(const label of ['Файлы','Голос']){await live.tab(label);await live.rows(0);}
 await live.tab('Ссылки');await live.rows(50);await more.click();await live.rows(81);
 assert.equal(await live.panel.locator('a[href^="https://example.test/"]').count(),81);
 assert.equal(await more.count(),0);
 const first=api.db.prepare('SELECT MIN(id) AS id FROM messages WHERE chat_id=?').get(chat.id);
 const deleted=await fetch(target+'/api/messages/'+first.id+'/delete',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:'{}'});
 assert.ok(deleted.ok);await live.rows(80);
 assert.equal(await live.panel.locator('a[href="https://example.test/0"]').count(),0);
 await live.page.close();
 assert.deepEqual(errors,[]);
 console.log('PASS: demo and real chat info, photo and video viewers, file downloads, links in captions, audio, empty tabs, paging and retry.');
}finally{
 await browser?.close();await vite?.close();await api.close();await rm(dir,{recursive:true,force:true});
}
