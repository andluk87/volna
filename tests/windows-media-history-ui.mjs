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
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 page=await browser.newPage({viewport:{width:1250,height:800},reducedMotion:'reduce'});
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(18000);
 const samples=await page.evaluate(()=>[[1800,1020],[1000,1570],[1200,1200]].map(([w,h])=>{
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const g=canvas.getContext('2d'),colors=g.createLinearGradient(0,0,w,h);
  colors.addColorStop(0,'#83deec');colors.addColorStop(1,'#044586');g.fillStyle=colors;g.fillRect(0,0,w,h);
  g.fillStyle='#ffde89';g.beginPath();g.arc(w*.68,h*.35,100,0,Math.PI*2);g.fill();
  return canvas.toDataURL('image/jpeg',.95).split(',')[1];
 }));
 const {writeFile}=await import('node:fs/promises');
 const add=app.db.prepare('INSERT INTO attachments(id,owner_id,name,mime,size,created_at) VALUES(?,?,?,?,?,?)');
 const insert=app.db.prepare('INSERT INTO messages(chat_id,sender_id,text,client_id,created_at,attachment_id) VALUES(?,?,?,?,?,?) RETURNING id');
 const rows=[];
 const checkPreview=process.env.VOLNA_TEST_PREVIEW==='1';
 for(let i=0;i<120;i++){
  if(checkPreview&&i===119){
   // A sender on a different device uploads a high-detail camera JPEG.
   const large=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=2304;canvas.height=1536;
    const g=canvas.getContext('2d'),pixels=g.createImageData(canvas.width,canvas.height);
    let sample=123;
    for(let n=0;n<pixels.data.length;n+=4){
     sample=(Math.imul(sample,1664525)+1013904223)>>>0;
     const v=sample>>>24;
     pixels.data.set([v,v,255-v,255],n);
    }
    g.putImageData(pixels,0,0);
    return canvas.toDataURL('image/jpeg',.88).split(',')[1];
   });
   const headers={Authorization:'Bearer '+bob.token};
   const file=await (await fetch(api+'/api/uploads',{method:'POST',headers:{...headers,'Content-Type':'image/jpeg','X-File-Name':'phone.jpg'},body:Buffer.from(large,'base64')})).json();
   assert.ok(file.size>192*1024);
   const sent=await (await fetch(api+'/api/chats/'+c.id+'/messages',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({client_id:crypto.randomUUID(),attachment_id:file.id})})).json();
   assert.ok(sent.id);
   rows.push({...sent,file:file.id,bytes:file.size});
   continue;
  }
  const id=crypto.randomUUID().replaceAll('-','')+'f'.repeat(16),data=Buffer.from(samples[i%3],'base64');
  await writeFile(dir+'/uploads/'+id,data);
  add.run(id,bob.user.id,'view-'+i+'.jpg','image/jpeg',data.length,Date.now());
  const message=insert.get(c.id,bob.user.id,'',crypto.randomUUID(),new Date(Date.now()-(121-i)*60000).toISOString(),id);
  rows.push({...message,file:id});
 }
 app.db.prepare('UPDATE members SET last_read=? WHERE user_id=? AND chat_id=?').run(rows.at(-1).id,alice.user.id,c.id);
 await page.addInitScript(session=>{
  localStorage.setItem('volna.notification.onboarding.done','true');
  const noop=()=>()=>{};
  window.volnaDesktop={platform:'win32',
   watchDownload:async url=>url.startsWith('blob:')?'test-handle':null,
   onDownloadFinished:callback=>{window.__finish=callback;return()=>{};},
   revealDownload:async id=>{window.__revealed=id;return true;},windowFrame:'overlay',loadAccounts:async()=>({selected:session.user.id,accounts:[session]}),saveAccounts:async()=>{},setWindowTheme:async()=>{},onShortcut:noop,onOpenChat:noop,onShowCall:noop,onUpdate:noop,updateState:async()=>null,unreadCount:async()=>{},notifyMessage:async()=>{},callState:async()=>{},notificationStatus:async()=>({systemEnabled:true})};
 },alice);
 const gets=[],posts=[];
 let active=0,peak=0,uploading=0,concurrent=0;
 const delay=ms=>new Promise(r=>setTimeout(r,ms));
 await page.route('**/api/files/**',async route=>{
  const url=new URL(route.request().url());gets.push(url);peak=Math.max(peak,++active);
  try{await delay(90);await route.continue();}finally{active--;}
 });
 await page.route('**/api/uploads',async route=>{
  posts.push(route.request().headers()['x-file-name']);concurrent=Math.max(concurrent,++uploading);
  try{await delay(220);await route.continue();}finally{uploading--;}
 });
 const last=page.locator('#message-'+rows.at(-1).id+' img');
 const open=async()=>{await page.locator('.chat-row').filter({hasText:'Борис'}).click();await expect(last).toBeInViewport();await page.waitForTimeout(380);};
 await page.goto(origins[0]+'/app');await open();
 const remaining=()=>page.locator('.messages').evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight);
 await expect.poll(remaining).toBeLessThan(2);
 const photoBounds=await last.boundingBox(),timeBounds=await page.locator('#message-'+rows.at(-1).id+' > .message-meta').boundingBox();
 assert.ok(timeBounds.y+timeBounds.height<=photoBounds.y+photoBounds.height,'time is overlaid on photo');

 await expect.poll(()=>page.evaluate(async()=>(await import('/src/media-repository.mjs')).mediaPreviews.entries.size),{timeout:8000}).toBeGreaterThan(0);
 if(process.env.VOLNA_MEDIA_SHOTS)await page.screenshot({path:process.env.VOLNA_MEDIA_SHOTS+'/history.png'});
 // Both a warm original and a downsized preview may serve the same history tile.
 const initialSize=await last.evaluate(img=>img.naturalWidth);
 if(checkPreview){
  const photo=rows.at(-1),requests=()=>gets.filter(url=>url.pathname.endsWith(photo.file));
  assert.equal(initialSize,960);
  assert.deepEqual(requests().map(url=>url.searchParams.get('preview')),['1']);
  const size=await last.evaluate(async img=>(await (await fetch(img.src)).blob()).size);
  assert.ok(size<photo.bytes/2);
  await last.click();
  await page.waitForFunction(()=>document.querySelector('.media-transform img')?.naturalWidth===2304);
  assert.deepEqual(requests().map(url=>url.searchParams.get('preview')),['1',null]);
  await page.keyboard.press('Escape');
  await expect(page.locator('.media-transform img')).toHaveCount(0);
  await page.context().grantPermissions(['clipboard-write','clipboard-read'],{origin:origins[0]});
  await page.evaluate(()=>{window.volnaDesktop.savePhoto=async({name,bytes})=>{
   window.savedPhoto={name,size:bytes.byteLength};return {saved:true};
  };});
  await last.click({button:'right'});
  await page.getByRole('menuitem',{name:'Сохранить как…',exact:true}).click();
  await expect.poll(()=>page.evaluate(()=>window.savedPhoto)).toEqual({name:'phone.jpg',size:photo.bytes});
  await expect(page.locator('.message-popup')).toHaveCount(0);
  await last.click({button:'right'});
  await page.getByRole('menuitem',{name:'Копировать изображение',exact:true}).click();
  await expect(page.locator('.message-popup')).toHaveCount(0);
  assert.deepEqual(await page.evaluate(async()=>{
   const [item]=await navigator.clipboard.read();
   const image=await createImageBitmap(await item.getType('image/png'));
   try{return [image.width,image.height];}finally{image.close();}
  }),[2304,1536]);
  assert.deepEqual(requests().map(url=>url.searchParams.get('preview')),['1',null]);
  assert.deepEqual(errors,[]);
  console.log('PASS Windows received thumbnail and opened full image',size,photo.bytes);
 }else if(process.env.VOLNA_TEST_FILES==='1'){
  // Images chosen with File are ordinary documents, including a multi-select.
  const inputs=samples.slice(0,2).map((s,i)=>({name:'original-'+i+'.jpg',mimeType:'image/jpeg',buffer:Buffer.from(s,'base64')}));
  await page.getByLabel('Выбрать файл',{exact:true}).setInputFiles(inputs);
  await expect(page.locator('.windows-send .windows-send-item')).toHaveCount(2);
  assert.equal(await page.locator('.windows-send .draft-file img').count(),0);
  await page.locator('.windows-send .windows-submit').click();
  const cards=page.locator('.messages .document-attachment').filter({hasText:'original-'});
  await expect(cards).toHaveCount(2);
  const documents=app.db.prepare('SELECT a.id,a.mime,a.name,m.album_id FROM messages m JOIN attachments a ON m.attachment_id=a.id WHERE m.sender_id=? ORDER BY m.id').all(alice.user.id);
  assert.equal(documents.length,2);
  const requested=()=>gets.filter(url=>documents.some(doc=>url.pathname.endsWith(doc.id)));
  for(const [i,doc] of documents.entries()){
   assert.equal(doc.mime,'application/octet-stream');assert.equal(doc.name,inputs[i].name);
   assert.equal(doc.album_id,null);
  }
  await page.waitForTimeout(300);
  assert.equal(requested().length,0);
  const downloaded=page.waitForEvent('download');
  await cards.first().getByRole('button',{name:'Загрузить',exact:true}).click();
  await expect.poll(()=>requested().length).toBe(1);
  assert.equal(requested()[0].searchParams.has('preview'),false);
  const {readFile}=await import('node:fs/promises');
  const result=await downloaded;
  assert.equal(result.suggestedFilename(),inputs[0].name);
  assert.deepEqual(await readFile(await result.path()),inputs[0].buffer);
  await page.evaluate(()=>window.__finish({state:'completed',handle:'test-handle'}));
  const savedDocument=cards.first().getByRole('button',{name:'Показать в папке',exact:true});
  await savedDocument.click();
  await page.waitForFunction(()=>window.__revealed==='test-handle');
  await page.evaluate(()=>{window.__revealed=null;});
  await savedDocument.click({button:'right'});
  await expect(page.getByRole('menuitem',{name:'Сохранить как…',exact:true})).toBeVisible();
  await page.getByRole('menuitem',{name:'Показать в папке',exact:true}).click();
  await page.waitForFunction(()=>window.__revealed==='test-handle');
  assert.equal(requested().length,1);
  // A slow transfer remains cancellable. Closing it must not trigger a save.
  let resume;
  const wait=new Promise(resolve=>{resume=resolve;});
  let extraDownload=false;
  page.once('download',()=>{extraDownload=true;});
  await page.route(url=>url.pathname.endsWith(documents[1].id),async route=>{
   await wait;await route.continue().catch(()=>{});
  },{times:1});
  try{
   await cards.last().getByRole('button',{name:'Загрузить',exact:true}).click();
   await expect(cards.last().locator('.file-progress')).toBeVisible();
   await cards.last().getByRole('button',{name:'Отменить загрузку',exact:true}).click();
   await expect(cards.last().getByRole('button',{name:'Загрузить',exact:true})).toBeVisible();
  }finally{resume();}
  await page.waitForTimeout(300);
  assert.equal(extraDownload,false);
  for(const [i,doc] of documents.entries())assert.deepEqual(await readFile(dir+'/uploads/'+doc.id),inputs[i].buffer);
  assert.deepEqual(errors,[]);
  console.log('PASS Windows original file cards, preserved bytes and manual loading');
 }else{
 assert.ok(initialSize>=1000);

 // Start counting after the first viewport has finished loading. The last
 // prefetch can start while we wait for the in-memory thumbnail above.
 const settled=async()=>{
  // The thumbnail queue delays neighboring rows for 170ms. A zero active
  // count by itself does not mean that layout and prefetching are settled.
  const busy=()=>page.locator('.windows-history-photo[aria-busy="true"]').count();
  await expect.poll(async()=>{
   if(active||await busy())return false;
   const before=gets.length;
   await page.waitForTimeout(380);
   return !active&&!(await busy())&&before===gets.length;
  },{timeout:10000}).toBe(true);
 };
 await settled();
 const initial=gets.length;
 await page.keyboard.press('Escape');
 await open();
 await settled();
 const seen=new Set(gets.slice(0,initial).map(u=>u.href));
 const reopened=gets.slice(initial).filter(u=>seen.has(u.href)).length;
 if(reopened)console.log('History requests before and after reopening',gets.map(u=>u.searchParams.get('message_id')),initial);
 assert.ok((await last.evaluate(img=>img.naturalWidth))<=initialSize);

 const scroller=page.locator('.messages');
 const locate=()=>scroller.evaluate(el=>{
  const box=el.getBoundingClientRect();
  const row=Array.from(el.querySelectorAll('article[id]')).find(row=>row.getBoundingClientRect().bottom>box.top+1);
  return row&&{id:row.id,y:row.getBoundingClientRect().top};
 });
 await scroller.evaluate(el=>el.scrollTop=el.scrollHeight*.36);
 await expect(page.locator('.windows-scroll-date[data-shown]')).toBeVisible({timeout:1500});
 const anchor=await locate();await page.waitForTimeout(750);
 const drift=Math.abs((await page.locator('#'+anchor.id).boundingBox()).y-anchor.y);
 await scroller.evaluate(el=>el.scrollTop=el.scrollHeight);
 await page.waitForTimeout(280);
 const before=gets.length;
 await page.getByLabel('Выбрать фото',{exact:true}).setInputFiles(samples.map((s,i)=>({name:'send-'+i+'.jpg',mimeType:'image/jpeg',buffer:Buffer.from(s,'base64')})));
 await expect(page.locator('.windows-send .windows-send-item')).toHaveCount(samples.length);
 await page.locator('.windows-send .windows-submit').click();
 await page.locator('.media-album .image-open img').nth(2).waitFor();
 await page.waitForTimeout(350);
 if(process.env.VOLNA_MEDIA_SHOTS)await page.screenshot({path:process.env.VOLNA_MEDIA_SHOTS+'/album.png'});
 const redownloads=gets.slice(before).filter(url=>!rows.some(r=>url.pathname.endsWith(r.file))).length;
 console.log({initial,reopened,drift,peak,concurrent,redownloads,posts,errors});
 assert.deepEqual(errors,[]);
 assert.equal(reopened,0);assert.equal(redownloads,0);assert.equal(concurrent,2);assert.equal(posts.length,3);
 assert.ok(drift<=2);assert.ok(initial<12);assert.ok(peak<=4);
 assert.ok(gets.every(url=>url.searchParams.has('message_id')));
 assert.deepEqual(await page.locator('.media-album img').evaluateAll(nodes=>nodes.map(i=>i.alt)),['send-0.jpg','send-1.jpg','send-2.jpg']);
 // Reorder only the presentation. Neither changing order nor navigating
 // the dialog should upload replacements or change the messages' IDs.
 const album=page.locator('.messages .media-album').last();
 const ids=async()=>album.locator('article[data-message-id]').evaluateAll(nodes=>nodes.map(el=>Number(el.dataset.messageId)));
 await page.locator('.chat-row.active .dialog-media canvas[data-ready]').nth(2).waitFor();
 const original=await ids(),swapped=[original[1],original[0],original[2]];
 const dialog=page.getByRole('dialog',{name:'Изменить порядок',exact:true});
 const cells=dialog.locator('.windows-order-cell');
 const openOrder=async()=>{
  await album.locator('.image-open').first().click({button:'right'});
  await page.getByRole('menuitem',{name:'Редактировать',exact:true}).click();
  await page.getByLabel('Действия с медиа',{exact:true}).click();
  if(process.env.VOLNA_MEDIA_SHOTS)await page.screenshot({path:process.env.VOLNA_MEDIA_SHOTS+'/edit.png'});
  await page.getByRole('button',{name:'Изменить порядок',exact:true}).click();
  await expect(cells).toHaveCount(3);
  await expect(cells.locator('img')).toHaveCount(3);
 };
 const saveOrder=async expected=>{
  await dialog.getByRole('button',{name:'Сохранить',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(ids).toEqual(expected);
  await expect(album.locator('.image-open img')).toHaveCount(3);
 };
 await openOrder();
 await cells.first().press('ArrowRight');
 await expect(cells.nth(1)).toHaveAttribute('title','send-0.jpg');
 await saveOrder(swapped);
 await openOrder();
 await expect(cells.first()).toHaveAttribute('title','send-1.jpg');
 await cells.first().dragTo(cells.nth(1));
 await expect(cells.first()).toHaveAttribute('title','send-0.jpg');
 await saveOrder(original);
 assert.equal(posts.length,3);
 console.log('PASS sent album order via keyboard and drag without re-uploading');
 const toggleCover=async name=>{
  await album.locator('.image-open').first().click({button:'right'});
  await page.getByRole('menuitem',{name:'Редактировать',exact:true}).click();
  await page.getByLabel('Действия с медиа',{exact:true}).click();
  await page.getByRole('button',{name,exact:true}).click();
 };
 await toggleCover('Скрыть под спойлер');
 await expect(album.locator('.spoiler-cover')).toHaveCount(3);
 await expect(album.locator('.image-open img')).toHaveCount(0);
 await album.locator('.spoiler-cover').first().click();
 await expect(album.locator('.image-open img')).toHaveCount(1);
 await expect(album.locator('.spoiler-cover')).toHaveCount(2);
 await toggleCover('Снять спойлер');
 await expect(album.locator('.image-open img')).toHaveCount(3);
 assert.deepEqual(await ids(),original);
 assert.equal(posts.length,3);
 console.log('PASS spoiler toggle, reveal and restore without uploading media again');
 // The user keeps scrolling while an older page is on the wire.
 let resume;
 const hold=new Promise(r=>resume=r);
 await page.route('**/api/chats/*/messages?before=*',async route=>{await hold;await route.continue();});
 await scroller.evaluate(el=>el.scrollTop=0);await page.waitForTimeout(500);
 await page.getByRole('button',{name:'Более ранние сообщения'}).click();
 await scroller.evaluate(el=>el.scrollTop=630);await page.waitForTimeout(350);
 const paused=await locate();resume();
 await page.locator('#message-'+rows[38].id).waitFor({state:'attached'});
 await page.waitForTimeout(700);
 const offset=(await page.locator('#'+paused.id).boundingBox()).y-paused.y;
 assert.ok(Math.abs(offset)<2,'history moved '+offset+'px after prepend');
 assert.ok(await page.locator('.messages .windows-history-photo img').count()<16,'offscreen images released');
 assert.deepEqual(errors,[]);
 console.log('PASS Windows image history, viewport anchoring, no repeated downloads or album echo, ordered uploads.');
 }
}finally{await browser?.close();await vite?.close();await app.close();await rm(dir,{recursive:true,force:true});}
