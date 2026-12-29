import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const dir='work/windows-gallery',port=5887;
await mkdir(dir,{recursive:true});
const photo=await readFile(root+'public/site/wave-news.jpg');
const fixture=`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import './style.css';
 import './web-layout.css';
 import './web-k.css';
 import './windows-desktop.css';
 import './windows-workspace.css';
 import PhotoViewer from './PhotoViewer';
 import {PhotoActionsContext} from './photo-actions';
 document.documentElement.dataset.desktop='true';
 const gallery=Array.from({length:11},(_,i)=>{
  const id=i+1;
  return {id:'image-'+id,name:'Фото-'+id+'.jpg',mime:id===8?'video/mp4':'image/jpeg',
   size:id===7?12*1024*1024:id===6?1024*1024:180000,
   message:{id,chat_id:91,sender_name:'Вера',text:'Подпись к фото '+id}};
 });
 const root=createRoot(document.getElementById('root'));
 window.openViewer=id=>root.render(<PhotoActionsContext.Provider value={{canDelete:()=>true,onAction:()=>{}}}>
  <PhotoViewer file={gallery[id-1]} gallery={gallery} token="viewer-test" onClose={()=>root.render(null)}/>
 </PhotoActionsContext.Provider>);
 window.openViewer(5);
`;
const vite=await createServer({root,configFile:false,cacheDir:'../'+dir+'/vite',server:{host:'127.0.0.1',port,strictPort:true,hmr:false},
 plugins:[{name:'windows-gallery-test',enforce:'pre',transform(code,id){if(id.endsWith('/src/main.jsx'))return fixture;}}],logLevel:'error'});
await vite.listen();
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
const page=await browser.newPage({viewport:{width:1180,height:752}});
page.setDefaultTimeout(15000);
const errors=[],requests=[];
page.on('pageerror',error=>errors.push(error.message));
let releaseNext;
const waiting=new Promise(resolve=>{releaseNext=resolve;});
try{
 await page.addInitScript(()=>{
  window.volnaDesktop={platform:'win32',mediaFullscreen:async value=>{window.fullscreen=value;}};
  Object.defineProperty(navigator,'connection',{value:{saveData:false,effectiveType:'4g'}});
  const create=URL.createObjectURL,revoke=URL.revokeObjectURL;
  window.openUrls=new Set();
  URL.createObjectURL=blob=>{const url=create(blob);window.openUrls.add(url);return url;};
  URL.revokeObjectURL=url=>{window.openUrls.delete(url);revoke(url);};
 });
 await page.route('**/api/files/**',async route=>{
  const request=route.request(),url=new URL(request.url()),id=Number(url.pathname.split('-').at(-1));
  assert.equal(request.headers().authorization,'Bearer viewer-test');
  assert.equal(url.searchParams.get('message_id'),String(id));
  requests.push(id);
  if(id===6)await waiting;
  if(id===9&&requests.filter(n=>n===9).length===1)return route.fulfill({contentType:'image/jpeg',body:Buffer.from('invalid')});
  await route.fulfill({contentType:'image/jpeg',body:photo}).catch(()=>{});
 });
 const nextRequest=page.waitForRequest(r=>r.url().includes('image-6?'),{timeout:45000});
 await page.goto('http://127.0.0.1:'+port+'/app',{waitUntil:'domcontentloaded',timeout:45000});
 const button=name=>page.getByRole('button',{name,exact:true});
 const ready=id=>page.waitForFunction(id=>{
  const image=document.querySelector('.media-transform img');
  return image?.alt==='Фото-'+id+'.jpg'&&image.naturalWidth&&getComputedStyle(image).visibility==='visible';
 },id);
 await ready(5);
 await nextRequest;
 await page.waitForFunction(()=>document.querySelectorAll('.media-thumbnails img').length===2);
 assert.deepEqual([...requests].sort(),[4,5,6]);
 await page.screenshot({path:dir+'/gallery.png'});
 await page.keyboard.press('ArrowRight');
 await page.getByText('Загрузка фото…').waitFor();
 await page.screenshot({path:dir+'/loading.png'});
 releaseNext();await ready(6);
 assert.equal(requests.filter(id=>id===6).length,1,'in-flight prefetch is reused');
 await page.mouse.move(840,335);await page.mouse.wheel(0,-240);
 await page.waitForFunction(()=>parseInt(document.querySelector('.windows-photo-zoom').innerText)>100);
 await page.waitForFunction(()=>new DOMMatrix(getComputedStyle(document.querySelector('.media-transform')).transform).m41<-15);
 await page.mouse.down();await page.mouse.move(700,300,{steps:4});await page.mouse.up();
 await ready(6);
 await page.keyboard.press('0');assert.equal(await button('Сбросить масштаб').innerText(),'100%');
 await page.mouse.dblclick(590,345);await page.waitForFunction(()=>document.querySelector('.windows-photo-zoom').innerText==='200%');
 await button('Сбросить масштаб').click();
 await button('Повернуть фото').click();
 await page.waitForFunction(()=>{const box=document.querySelector('.media-transform img').getBoundingClientRect();return box.height>box.width;});
 assert.ok(!requests.includes(7)&&!requests.includes(8),'no prefetch of large images and video');
 await button('Меню фото').click();await page.getByRole('menuitem',{name:'Удалить'}).click();
 await page.keyboard.press('ArrowRight');await ready(6);assert.ok(!requests.includes(7));
 await page.keyboard.press('Escape');
 await page.keyboard.press('ArrowLeft');await ready(5);
 assert.equal(requests.filter(id=>id===5).length,1);
 await page.setViewportSize({width:430,height:570});
 await page.waitForFunction(()=>document.querySelector('.windows-photo-bounds').clientWidth<430);
 const caption=await page.locator('.media-caption').boundingBox(),strip=await page.locator('.media-thumbnails').boundingBox();
 assert.ok(caption.y+caption.height<=strip.y+1,'caption clear of thumbnails');
 await page.screenshot({path:dir+'/narrow.png'});
 await page.mouse.click(210,205);
 await page.waitForFunction(()=>document.querySelector('.media-panels-hidden .windows-photo-bounds')?.clientWidth===430);
 await page.keyboard.press('Tab');
 await page.waitForFunction(()=>!document.querySelector('.media-panels-hidden'));
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>!window.fullscreen&&window.openUrls.size===0);
 await page.evaluate(()=>{navigator.connection.saveData=true;window.openViewer(9);});
 await page.getByRole('alert').getByText('Повторить загрузку').click();
 await ready(9);await page.waitForTimeout(450);
 assert.deepEqual(requests.filter(id=>id>=7),[9,9]);
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('volna-media-event',{detail:{type:'removed',chat_id:91}})));
 await page.waitForFunction(()=>!document.querySelector('.media-transform img')&&window.openUrls.size===0);
 assert.deepEqual(errors,[]);
 console.log('PASS Windows gallery: scoped downloads, prefetch handoff, zoom, drag, rotation, confirmation guard, navigation, retry, data saver and URL revocation.');
} catch(error){
 await page.screenshot({path:dir+'/error.png'});
 console.error(errors,requests,await page.locator('body').innerText());throw error;
} finally {releaseNext();await browser.close();await vite.close();}
