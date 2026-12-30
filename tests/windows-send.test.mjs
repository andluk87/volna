import test from 'node:test';
import assert from 'node:assert/strict';
import {windowsSelection,materializeSelection,desktopSize} from '../client/src/windows-send.mjs';
import {maxFileBytes} from '../client/src/file-limits.mjs';

const photo=new File(['source'],'Снимок.jpg',{type:'image/jpeg',lastModified:123});
const video=new File(['frames'],'Путь.mp4',{type:'video/mp4'});
const zip=new File(['text'],'Архив.zip',{type:'application/zip'});
const noop=()=>{};

test('a mixed batch preserves originals, including after switching modes',async()=>{
 const initial=windowsSelection([photo,video]);
 assert.ok(initial.every(f=>f.windowsMode==='media'));
 const mixed=windowsSelection([zip],initial);
 assert.ok(mixed.every(f=>f.windowsMode==='file'));
 assert.equal(initial[0].windowsMode,'media');
 const ready=await materializeSelection(mixed,assert.fail,noop,new AbortController().signal);
 const files=[ready.file,...ready.files];
 assert.deepEqual(files.map(f=>f.mime),['application/octet-stream','application/octet-stream','application/zip']);
 assert.equal(files[0].raw.name,photo.name);
 assert.equal(files[0].raw.lastModified,123);
 assert.deepEqual(await Promise.all(files.map(f=>f.raw.text())),['source','frames','text']);
 assert.ok(files.every(f=>!('windowsMode' in f)));
});

test('photo preparation respects rotation and cancellation before the next decode',async()=>{
 const items=windowsSelection([photo,photo]);items[0].rotation=90;
 const controller=new AbortController(),steps=[];
 await assert.rejects(materializeSelection(items,async(file,angle)=>{
  assert.equal(file,photo);assert.equal(angle,90);controller.abort();return photo;
 },i=>steps.push(i),controller.signal),{name:'AbortError'});
 assert.deepEqual(steps,[1]);
 const result=await materializeSelection(items,async(blob,angle)=>new File([String(angle)],blob.name,{type:'image/jpeg'}),noop,new AbortController().signal);
 assert.equal(await result.file.raw.text(),'90');
 assert.equal(await result.files[0].raw.text(),'0');
 assert.equal(await items[0].raw.text(),'source');
});

test('validation applies across multiple selections and preserves the 100 MiB boundary',()=>{
 assert.throws(()=>windowsSelection([photo],windowsSelection(Array(10).fill(video))),/10 вложений/);
 assert.throws(()=>windowsSelection([new File([],'empty')]),/пуст/);
 const item={size:maxFileBytes,name:'точно.zip',type:'application/zip'};
 assert.equal(windowsSelection([item])[0].size,maxFileBytes);
 assert.throws(()=>windowsSelection([{...item,size:maxFileBytes+1}]),/100 МБ/);
 assert.equal(desktopSize(0,maxFileBytes),'0,0 МБ');
 assert.equal(desktopSize(1572864),'1,5 МБ');
});

test('Windows ZIP preserves byte content, UTF-8 paths, duplicate names, sizes and checksums',async()=>{
 const {inflateRawSync,crc32}=await import('node:zlib');
 const {makeArchive}=await import('../client/src/windows-zip.mjs');
 const original=new File(['абв'.repeat(10000)],'Текст.txt');
 const files=[original,new File(['x'],'текст.txt'),new File(['z'],'../файл'),new File(['a'],'CON')];
 const archive=await makeArchive(files);
 assert.equal(archive.name,'Архив.zip');
 const data=Buffer.from(await archive.arrayBuffer());
 const end=data.length-22;
 assert.equal(data.readUInt32LE(end),0x06054b50);
 assert.equal(data.readUInt16LE(end+10),files.length);
 let offset=0,central=data.readUInt32LE(end+16);
 assert.equal(central+data.readUInt32LE(end+12),end);
 for(const [index,name] of ['Текст.txt','текст (2).txt','.._файл','_CON'].entries()){
  assert.equal(data.readUInt32LE(offset),0x04034b50);
  assert.equal(data.readUInt16LE(offset+6),2048);
  assert.equal(data.readUInt32LE(central),0x02014b50);
  assert.equal(data.readUInt32LE(central+42),offset);
  const bytes=data.readUInt16LE(offset+26),start=offset+30+bytes;
  assert.equal(data.toString('utf8',offset+30,start),name);
  assert.equal(data.toString('utf8',central+46,central+46+bytes),name);
  const method=data.readUInt16LE(offset+8);
  assert.equal(method,index===0?8:0);
  const packed=data.subarray(start,start+data.readUInt32LE(offset+18));
  const raw=method?inflateRawSync(packed):packed;
  assert.deepEqual(raw,Buffer.from(await files[index].arrayBuffer()));
  assert.equal(data.readUInt32LE(offset+14),crc32(raw));
  assert.equal(data.readUInt32LE(central+16),crc32(raw));
  assert.equal(data.readUInt32LE(offset+22),raw.length);
  offset=start+packed.length;central+=46+bytes;
 }
 assert.equal(central,end);
 assert.equal(offset,data.readUInt32LE(end+16));
});
