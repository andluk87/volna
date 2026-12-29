import assert from 'node:assert/strict';
import {after,before,test} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const entry='/src/durable-composer-test.js';
const origin='http://127.0.0.1:5773';
let cacheDir,vite,browser;

// Mount the hook alone. The virtual entry never loads the app, auth or a server session.
const source=`
 import {createElement,useEffect} from 'react';
 import {createRoot} from 'react-dom/client';
 import useDrafts from './useDrafts.js';
 import {emptyDraft} from './drafts.mjs';
 import {restoreComposers,restorePending,savePending} from './outgoing.mjs';
 const owner=37;
 function Composer(){
   const [items,setItems]=useDrafts(owner);
   useEffect(()=>{
     window.editor={
       items,stored:()=>restoreComposers(owner),pending:()=>restorePending(owner),
       write:(chat,text,file=null)=>setItems(all=>({...all,[chat]:{...emptyDraft(),text,file}})),
       async send(chat){
         const snapshot=items[chat];
         await savePending({clientId:crypto.randomUUID(),owner,chat_id:chat,snapshot,options:{},created:Date.now()},true);
         setItems(all=>all[chat]===snapshot?{...all,[chat]:emptyDraft()}:all);
       }
     };
   },[items]);
   return null;
 }
 createRoot(document.querySelector('main')).render(createElement(Composer));
`;
before(async()=>{
  cacheDir=await mkdtemp(join(tmpdir(),'volna-drafts-vite-'));
  vite=await createServer({root,configFile:false,cacheDir,publicDir:false,logLevel:'error',
    server:{host:'127.0.0.1',port:5773,strictPort:true,hmr:false,fs:{allow:[join(root,'..'),cacheDir]}},
    optimizeDeps:{include:['react','react-dom/client'],noDiscovery:true},
    plugins:[{name:'composer-harness',resolveId:id=>id===entry?join(root,entry):null,load:id=>id===join(root,entry)?source:null}]
  });
  await vite.listen();
  browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true});
});
after(async()=>{await browser?.close();await vite?.close();if(cacheDir)await rm(cacheDir,{recursive:true,force:true});});

async function tabs(t){
  const context=await browser.newContext(),errors=[];
  t.after(async()=>{await context.close();assert.deepEqual(errors,[]);});
  return async (legacy=false)=>{
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route(origin+'/',r=>r.fulfill({contentType:'text/html',body:`<main></main><script type="module" src="${entry}"></script>`}));
    if(legacy)await page.addInitScript(()=>sessionStorage.setItem('volna.drafts.v1.37',JSON.stringify({8:{text:'legacy',at:Date.now()}})));
    await page.goto(origin+'/');
    await page.waitForFunction(()=>!!window.editor);
    return page;
  };
}

test('sending from an older tab preserves the newer draft and file after both tabs close',async t=>{
  const open=await tabs(t),a=await open();
  await a.evaluate(()=>editor.write(9,'older'));
  await a.waitForFunction(async()=>(await editor.stored())[9]?.text==='older');
  const b=await open();
  await b.waitForFunction(()=>editor.items[9]?.text==='older');
  await b.evaluate(()=>editor.write(9,'newer',{id:'local-note',raw:new File(['note'],'draft.txt')}));
  await b.waitForFunction(async()=>(await editor.stored())[9]?.text==='newer');
  await a.evaluate(()=>editor.send(9));
  await a.waitForFunction(()=>editor.items[9]?.text==='');
  assert.equal(await a.evaluate(async()=>(await editor.pending())[0].snapshot.text),'older');
  assert.equal(await b.evaluate(async()=>(await editor.stored())[9]?.text),'newer');
  await a.close();await b.close();
  const fresh=await open();
  await fresh.waitForFunction(()=>editor.items[9]?.text==='newer');
  assert.equal(await fresh.evaluate(()=>editor.items[9].file.raw.text()),'note');
});

test('legacy session draft is persisted without an edit and survives closing its tab',async t=>{
  const open=await tabs(t),a=await open(true);
  await a.waitForFunction(()=>editor.items[8]?.text==='legacy');
  await a.waitForFunction(async()=>(await editor.stored())[8]?.text==='legacy');
  await a.close();
  const b=await open();
  await b.waitForFunction(()=>editor.items[8]?.text==='legacy');
});

test('aborting the outbox transaction leaves the original composer intact until a successful retry',async t=>{
  const open=await tabs(t),a=await open();
  await a.evaluate(()=>editor.write(12,'unsent'));
  await a.waitForFunction(async()=>(await editor.stored())[12]?.text==='unsent');
  const rolledBack=await a.evaluate(async()=>{
    const original=IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put=function(...args){
      const request=original.apply(this,args);
      if(this.name==='outbox')request.addEventListener('success',()=>this.transaction.abort(),{once:true});
      return request;
    };
    try{await editor.send(12);return false;}
    catch{return true;}
    finally{IDBObjectStore.prototype.put=original;}
  });
  assert.equal(rolledBack,true);
  assert.deepEqual(await a.evaluate(()=>editor.pending()),[]);
  assert.equal(await a.evaluate(async()=>(await editor.stored())[12]?.text),'unsent');
  await a.evaluate(()=>editor.send(12));
  assert.equal(await a.evaluate(async()=>(await editor.stored())[12]),undefined);
  assert.equal(await a.evaluate(async()=>(await editor.pending())[0].snapshot.text),'unsent');
});
