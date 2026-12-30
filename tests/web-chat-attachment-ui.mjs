import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium,expect} from '../client/node_modules/@playwright/test/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const dir=await mkdtemp(tmpdir()+'/volna-web-file-');
const entry='/src/qa-chat-attachments.jsx';
const fixture={
 name:'attachment-fixture',
 configureServer(server){
  server.middlewares.use('/test.html',(_,res)=>{
   res.setHeader('Content-Type','text/html');
   res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  });
 },
 resolveId(id){if(id===entry)return root+entry.slice(1);},
 load(id){if(id===root+entry.slice(1))return `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import Attachment from './Attachment';
  const picture={name:'camera.jpg',mime:'image/jpeg',id:'a'.repeat(48),size:500000};
  const documentFile={...picture,mime:'application/octet-stream',id:'b'.repeat(48)};
  createRoot(document.querySelector('#root')).render(<main>
    <Attachment file={picture} token="fixture" messageId={41}/>
    <Attachment file={documentFile} token="fixture" messageId={42}/>
  </main>);
 `;}
};
let vite,browser;
try{
 vite=await createServer({root,configFile:false,plugins:[fixture],cacheDir:dir+'/vite',envFile:false,publicDir:false,
  server:{host:'127.0.0.1',port:0,fs:{allow:[root+'..',dir]},hmr:false},logLevel:'error'});
 await vite.listen();
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
 const page=await browser.newPage();
 page.setDefaultTimeout(15000);
 const errors=[],requests=[];
 page.on('pageerror',e=>errors.push(e.message));
 const pictures=await page.evaluate(()=>[160,1280].map(width=>{
   const canvas=document.createElement('canvas');
   canvas.width=width;canvas.height=width/2;
   return canvas.toDataURL('image/jpeg').split(',')[1];
 }));
 await page.route('**/api/files/**',route=>{
   const url=new URL(route.request().url()),id=url.searchParams.get('message_id'),small=url.searchParams.get('preview')==='1';
   requests.push([id,small]);
   return route.fulfill({status:200,body:Buffer.from(pictures[small?0:1],'base64'),contentType:id==='42'?'application/octet-stream':'image/jpeg',headers:small?{'X-Volna-Preview':'1'}:{}});
 });
 await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/test.html');
 await expect(page.locator('.image-open img')).toHaveJSProperty('naturalWidth',160);
 const card=page.locator('.document-attachment');
 await expect(card).toContainText('camera.jpg');
 await expect(card.locator('img')).toHaveCount(0);
 assert.deepEqual(requests,[['41',true]]);
 await card.getByRole('button',{name:'Загрузить'}).click();
 const link=card.locator('a[download]');
 await expect(link).toHaveAttribute('download','camera.jpg');
 const size=await link.evaluate(async link=>(await (await fetch(link.href)).blob()).size);
 assert.equal(size,Buffer.from(pictures[1],'base64').length);
 await page.locator('.image-open').click();
 await expect(page.locator('.media-transform img')).toHaveJSProperty('naturalWidth',1280,{timeout:12000});
 assert.deepEqual(requests,[['41',true],['42',false],['41',false]]);
 assert.deepEqual(errors,[]);
 console.log('PASS Web image tile, idle document, explicit download and full-size viewer',requests);
}finally{await browser?.close();await vite?.close();await rm(dir,{recursive:true,force:true});}
