import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {downloadHistory} from '../client/electron/download-history.cjs';
import {documentDownloads} from '../client/src/windows-downloads.mjs';

const url=()=> 'blob:app://volna/'+randomUUID();
function client(){
 const messages=[];
 return {messages,isDestroyed:()=>false,send:(event,payload)=>messages.push([event,payload])};
}
function item(blob,path){
 return Object.assign(new EventEmitter(),{getURL:()=>blob,getSavePath:()=>path});
}
test('Only a completed, same-window document can be revealed, without sending its path to the page',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'volna-doc-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const file=join(directory,'Пример.txt');
 writeFileSync(file,'example');
 const shown=[],first=client(),second=client();
 const history=downloadHistory({showItemInFolder:value=>shown.push(value)});
 assert.equal(history.watch(first,file),null);
 assert.equal(history.watch(first,'https://example.test/x'),null);
 assert.equal(history.watch(first,'blob:other://volna/'+randomUUID()),null);
 const blob=url(),handle=history.watch(first,blob);
 assert.equal(history.watch(first,blob),null);
 const other=item(blob,file);
 history.attach(second,other);
 other.emit('done',{},'completed');
 assert.equal(await history.reveal(first,handle),false);
 const real=item(blob,file);
 history.attach(first,real);
 assert.equal(await history.reveal(first,handle),false);
 real.emit('done',{},'completed');
 assert.deepEqual(first.messages,[['desktop:download-finished',{handle,state:'completed'}]]);
 assert.equal(await history.reveal(second,handle),false);
 assert.equal(await history.reveal(first,file),false);
 assert.equal(await history.reveal(first,handle),true);
 assert.deepEqual(shown,[file]);
 rmSync(file);
 assert.equal(await history.reveal(first,handle),false);
 writeFileSync(file,'replacement');
 assert.equal(await history.reveal(first,handle),false);
});
test('Failed, cancelled, forgotten and evicted download handles never reveal files',async t=>{
 const directory=mkdtempSync(join(tmpdir(),'volna-doc-'));
 t.after(()=>rmSync(directory,{recursive:true,force:true}));
 const file=join(directory,'test.txt');
 writeFileSync(file,'contents');
 const shown=[],owner=client(),history=downloadHistory({showItemInFolder:path=>shown.push(path),limit:1});
 const save=(state,forget=false)=>{
  const blob=url(),handle=history.watch(owner,blob),entry=item(blob,file);
  history.attach(owner,entry);
  if(forget)history.forget(owner);
  entry.emit('done',{},state);
  return handle;
 };
 for(const state of ['cancelled','interrupted'])assert.equal(await history.reveal(owner,save(state)),false);
 const first=save('completed'),second=save('completed');
 assert.equal(await history.reveal(owner,first),false);
 const late=save('completed',true);
 assert.equal(await history.reveal(owner,late),false);
 assert.equal(await history.reveal(owner,second),false);
 assert.deepEqual(shown,[]);
});
test('Document rows wait for native completion and allow download again when a file disappears',async()=>{
 let finish,observerCalls=0,handle='example',available=true;
 const downloads=documentDownloads({
  onDownloadFinished:callback=>{finish=callback;return()=>{finish=null;};},
  watchDownload:async()=>handle,
  revealDownload:async id=>available&&id===handle
 });
 const controller=new AbortController();
 const unsubscribe=downloads.subscribe(()=>observerCalls++);
 await downloads.watch('doc',url(),controller.signal);
 assert.equal(downloads.status('doc'),'saving');
 assert.equal(await downloads.reveal('doc'),false);
 finish({state:'completed',handle:'unrelated'});
 assert.equal(downloads.has('doc'),false);
 finish({state:'completed',handle});
 assert.equal(downloads.has('doc'),true);
 assert.equal(await downloads.reveal('doc'),true);
 available=false;
 assert.equal(await downloads.reveal('doc'),false);
 assert.equal(downloads.has('doc'),false);
 assert.equal(observerCalls,3);
 unsubscribe();
 await downloads.watch('doc',url(),controller.signal);
 finish({state:'cancelled',handle});
 assert.equal(downloads.status('doc'),'');
 controller.abort();
 await downloads.watch('other',url(),controller.signal);
 assert.equal(downloads.status('other'),'');
 downloads.dispose();
 assert.equal(finish,null);
 const browser=documentDownloads(null);
 await browser.watch('doc',url(),new AbortController().signal);
 assert.equal(browser.status('doc'),'');
 assert.equal(await browser.reveal('doc'),false);
});
