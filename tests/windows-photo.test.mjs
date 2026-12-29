import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectWindowsPhoto} from '../client/src/windows-photo.mjs';

test('Windows reads APNG animation control past a large profile without scanning pixel data',async()=>{
 const png=Buffer.alloc(33);
 png.write('89504e470d0a1a0a0000000d49484452',0,'hex');
 png.writeUInt32BE(640,16);png.writeUInt32BE(480,20);
 const profile=Buffer.alloc(75012);
 profile.writeUInt32BE(75000);profile.write('iCCP',4);profile.write('acTL',200);
 const chunk=kind=>new Blob([png,profile,Buffer.alloc(4),kind]);
 assert.equal((await inspectWindowsPhoto(chunk('acTL'))).animated,true);
 assert.equal((await inspectWindowsPhoto(chunk('IDAT'))).animated,false);
 await assert.rejects(inspectWindowsPhoto(chunk('tEXt')),/прочитать фото/);
});

test('Windows refuses oversized JPEG after APP segments and WebP before invoking the decoder',async()=>{
 const app=Buffer.alloc(65537);app.write('ffe1ffff',0,'hex');
 const jpeg=new Blob([Buffer.from('ffd8','hex'),app,Buffer.from('ffc000110827102710','hex')]);
 const webp=Buffer.alloc(30);
 webp.write('RIFF');webp.write('WEBPVP8X',8);webp.writeUIntLE(9999,24,3);webp.writeUIntLE(9999,27,3);
 for(const photo of [jpeg,new Blob([webp])])await assert.rejects(inspectWindowsPhoto(photo),/50 мегапикселей/);
});
