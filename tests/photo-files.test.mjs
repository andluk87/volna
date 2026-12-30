import {maxFileBytes} from '../client/src/file-limits.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {albumRows,albumCellStyle} from '../client/src/media-album.mjs';
const {photoPayload}=createRequire(import.meta.url)('../client/electron/photo-files.cjs');
test('Windows save only accepts image bytes and generates a safe image filename',()=>{const bytes=Uint8Array.from([137,80,78,71,13,10,26,10,0]);const value=photoPayload({bytes,mime:'image/png',name:'../../file.exe'});assert.equal(value.name,'file.png');assert.equal(value.bytes.length,9);assert.throws(()=>photoPayload({bytes,mime:'image/jpeg'}));assert.throws(()=>photoPayload({bytes:new Uint8Array([1,2,3]),mime:'image/png'}));assert.throws(()=>photoPayload({bytes:new Uint8Array(21*1024*1024),mime:'image/png'}));});
test('four-photo album has one hero and three equal thumbnails',()=>{assert.deepEqual(albumRows(4),[1,3]);assert.equal(albumCellStyle(4,0).gridColumn,'span 12');for(let i=1;i<4;i++)assert.equal(albumCellStyle(4,i).gridColumn,'span 4');});
test('media sequence keys identify a message occurrence, preserving separately forwarded copies',async()=>{const {mergeMedia}=await import('../client/src/media-repository.mjs');const file={id:'same',mime:'image/png'};const rows=mergeMedia({...file,message:{id:10}},{...file,message:{id:11}},{...file,message:{id:10}});assert.equal(rows.length,2);assert.deepEqual(rows.map(f=>f.message.id),[10,11]);});
test('media cache is bounded, least-recently-used and isolated between accounts',async()=>{const {MediaCache}=await import('../client/src/media-repository.mjs');const cache=new MediaCache(10),a={id:'a',messageId:1},b={id:'b',messageId:2},c={id:'c',messageId:3};cache.put(a,'one',new Blob(['1234']));cache.put(b,'one',new Blob(['1234']));assert.ok(cache.get(a,'one'));cache.put(c,'one',new Blob(['1234']));assert.equal(cache.get(b,'one'),undefined);assert.ok(cache.get(a,'one'));assert.equal(cache.get(a,'two'),undefined);cache.clear('one');assert.equal(cache.bytes,0);});

test('Windows saves original photos up to the shared attachment limit and refuses larger payloads',()=>{
 assert.equal(maxFileBytes,100*1024*1024);
 const bytes=new Uint8Array(maxFileBytes+1);
 bytes.set([255,216,255]);
 const input={bytes:bytes.subarray(0,maxFileBytes),mime:'image/jpeg',name:'original.jpg'};
 assert.equal(photoPayload(input).bytes.length,maxFileBytes);
 assert.throws(()=>photoPayload({...input,bytes}),/too large/);
});
