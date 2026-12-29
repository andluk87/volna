import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {MediaCache} from '../client/src/media-repository.mjs';
import {mediaQueue} from '../client/src/media-queue.mjs';
import {uploadWindowsAlbum} from '../client/src/windows-album-upload.mjs';

const file=i=>({id:'asset',messageId:i});
const blob=new Blob(['original']);
function setup(){
 const requests=[],previews=new MediaCache(100),cache=new MediaCache(24,previews);
 const queue=mediaQueue((asset,token,signal)=>new Promise((resolve,reject)=>{
  requests.push({id:asset.messageId,token,signal,resolve:()=>resolve(blob),reject});
 }),cache);
 return {...queue,requests,cache,previews};
}
test('Windows media deduplicates within one message and session, never across forwards or accounts',async()=>{
 const {load,requests}=setup(),a=new AbortController(),b=new AbortController();
 const chat=load(file(1),'me',a.signal),viewer=load(file(1),'me',b.signal,0);
 const forwarded=load(file(2),'me'),other=load(file(1),'other');
 await tick();assert.equal(requests.length,3);
 a.abort();await assert.rejects(chat,{name:'AbortError'});
 assert.equal(requests[0].signal.aborted,false);
 requests.forEach(r=>r.resolve());
 assert.deepEqual(await Promise.all([viewer,forwarded,other]),[blob,blob,blob]);
 assert.equal(await load(file(1),'me'),blob);assert.equal(requests.length,3);
});
test('Windows media limits background jobs, promotes selected images and admits visible ones first',async()=>{
 const {load,requests}=setup();
 const all=[1,2,3,4,5].map(i=>load(file(i),'me',null,3));
 await tick();assert.deepEqual(requests.map(r=>r.id),[1,2]);
 all.push(load(file(6),'me'),load(file(5),'me',null,0),load(file(7),'me'));
 await tick();assert.deepEqual(requests.map(r=>r.id),[1,2,5,6]);
 for(let i=0;i<7;i++){requests[i].resolve();await tick();}
 await Promise.all(all);assert.deepEqual(requests.map(r=>r.id),[1,2,5,6,7,3,4]);
});
test('Windows history revocation rejects pending work and removes previews without reviving late responses',async()=>{
 const {load,clear,cache,previews,requests}=setup();
 const first=load(file(1),'me'),cancelled=new AbortController();
 const pending=load(file(2),'me',cancelled.signal);
 await tick();cancelled.abort();await assert.rejects(pending,{name:'AbortError'});
 assert.equal(requests[1].signal.aborted,true);
 previews.put(file(1),'me',blob);previews.put(file(1),'other',blob);
 clear('me',1);await assert.rejects(first,{name:'AbortError'});
 requests.forEach(r=>r.resolve());await tick();
 assert.equal(cache.bytes,0);assert.equal(previews.get(file(1),'me'),undefined);
 assert.equal(previews.get(file(1),'other'),blob);
 cache.put(file(3),'me',blob);previews.put(file(3),'me',blob);clear('me');
 assert.equal(cache.bytes,0);assert.equal(previews.bytes,blob.size);
});
test('Windows album retains receipts after partial failure, retries only missing files in original order',async()=>{
 const files=[0,1,2,3].map(id=>({raw:{id},size:10})),sent=[];
 const {signal}=new AbortController(),report=()=>{};
 await assert.rejects(uploadWindowsAlbum(files,signal,async raw=>{
  sent.push(raw.id);if(raw.id===0)throw Error('offline');await tick();return raw;
 },report),/offline/);
 assert.deepEqual(sent,[0,1]);assert.equal(files[1].uploaded.id,1);
 await uploadWindowsAlbum(files,signal,async raw=>{sent.push(raw.id);return raw;},report);
 assert.deepEqual(sent,[0,1,0,2,3]);assert.deepEqual(files.map(f=>f.uploaded.id),[0,1,2,3]);
});
test('Cancelling an album stops queueing and settles both in-flight uploads before cleanup',async()=>{
 const files=[1,2,3].map(id=>({raw:{id},size:10})),settled=[];
 const c=new AbortController();
 const album=uploadWindowsAlbum(files,c.signal,async raw=>{await tick();settled.push(raw.id);return raw;},()=>{});
 c.abort();await assert.rejects(album,{name:'AbortError'});
 assert.deepEqual(settled,[1,2]);assert.equal(files[2].uploaded,undefined);
});
