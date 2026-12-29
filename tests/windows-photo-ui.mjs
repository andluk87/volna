import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {chromium} from '../client/node_modules/playwright-core/index.mjs';
import {createServer} from '../client/node_modules/vite/dist/node/index.js';

const root=fileURLToPath(new URL('../client/',import.meta.url));
const dir=await mkdtemp((process.env.TMPDIR||tmpdir())+'/windows-photo-');
const entry='/src/qa-win-photo.jsx';
const fixture={
 name:'photo-editor-fixture',
 configureServer(server){
  server.middlewares.use('/test.html',(_,res)=>{
   res.setHeader('Content-Type','text/html');
   res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob:");
   res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  });
 },
 resolveId(id){if(id===entry)return root+entry.slice(1);},
 load(id){if(id===root+entry.slice(1))return `
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import PhotoEditor from './PhotoEditor';
  import {preparePhoto} from './prepare-photo.mjs';
  const root=createRoot(document.querySelector('#root'));
  window.prepare=preparePhoto;
  window.openPhoto=file=>{
   delete window.output;
   root.render(<PhotoEditor key={file.name} file={file} onReady={f=>window.output=f} onClose={()=>root.render(null)}/>);
  };`;}
};
const errors=[];
let vite,browser;
try{
 vite=await createServer({root,configFile:false,plugins:[fixture],cacheDir:dir+'/vite',publicDir:false,
  server:{host:'127.0.0.1',port:0,fs:{allow:[root,root+'node_modules',dir]},hmr:false},logLevel:'error'});
 await vite.listen();
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_EXECUTABLE_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
 const page=await browser.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto('http://127.0.0.1:'+vite.httpServer.address().port+'/test.html');
 await page.waitForFunction(()=>!!window.openPhoto);
 const result=await page.evaluate(async()=>{
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
  const file=async(type,name)=>new File([await new Promise(r=>canvas.toBlob(r,type,.98))],name,{type});
  const bitmap=window.createImageBitmap.bind(window);
  async function inspect(photo){
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
   const b=await bitmap(photo);
   canvas.width=b.width;canvas.height=b.height;ctx.drawImage(b,0,0);b.close();
   const pixel=p=>Array.from(ctx.getImageData(canvas.width*p,canvas.height*p,1,1).data);
   return {name:photo.name,mime:photo.type,size:photo.size,w:canvas.width,h:canvas.height,start:pixel(.25),end:pixel(.75)};
  }
  canvas.width=96;canvas.height=48;
  ctx.fillStyle='red';ctx.fillRect(0,0,48,48);
  const png=await file('image/png','alpha.png'),webp=await file('image/webp','alpha.webp');
  ctx.fillStyle='blue';ctx.fillRect(48,0,48,48);
  const landscape=await file('image/jpeg','photo.jpg');
  // A little-endian EXIF IFD with orientation 6 (clockwise 90 degrees).
  const exif=Uint8Array.of(255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,6,0,0,0,0,0,0,0);
  const camera=new File([landscape.slice(0,2),exif,landscape.slice(2)],'camera.jpg',{type:landscape.type});
  canvas.width=4096;canvas.height=3072;
  const tile=ctx.createImageData(256,256);let seed=42;
  for(let i=0;i<tile.data.length;i+=4){
   seed=(1664525*seed+1013904223)>>>0;
   tile.data[i]=seed&255;tile.data[i+1]=(seed>>>8)&255;tile.data[i+2]=(seed>>>16)&255;tile.data[i+3]=255;
  }
  for(let x=0;x<4096;x+=256)for(let y=0;y<3072;y+=256)ctx.putImageData(tile,x,y);
  const big=await file('image/jpeg','large.jpg');
  canvas.width=canvas.height=1;
  const web=await inspect(await prepare(big,90));
  window.volnaDesktop={platform:'win32'};
  let tick=0,active=0,peak=0,total=0;
  const WorkerClass=window.Worker;
  window.Worker=class extends WorkerClass{
   constructor(...args){super(...args);total++;peak=Math.max(peak,++active);}
   terminate(){active--;super.terminate();}
  };
  window.createImageBitmap=()=>{throw Error('Decoded in the renderer');};
  const timer=setInterval(()=>tick++,10),start=performance.now();
  const shrunk=await prepare(big);
  const elapsed=Math.round(performance.now()-start);
  clearInterval(timer);
  const album=await Promise.all([prepare(camera),prepare(camera,90),prepare(png),prepare(webp,90)]);
  const stripped=!(await album[0].text()).includes('Exif');
  const [upright,turned,transparent,alphaWebp]=await Promise.all(album.map(inspect));
  // Two 2×2 frames (red, blue) in each of the supported animation containers.
  const animations=[
   ['gif','R0lGODlhAgACAPAAAP8AAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAMgAAACwAAAAAAgACAAACAoRRACH5BAAyAAAALAAAAAACAAIAgAAA/wAAAAIChFEAOw=='],
   ['png','iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAABAAAAAQBPJcTWAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAACAAAAAgAAAAAAAAAAAAEAAQAA5AEz4QAAABBJREFUeJxj+MvAAEQMEAoAH64D9fYYKlkAAAAaZmNUTAAAAAEAAAACAAAAAgAAAAAAAAAAAAEAAQAAf3LZNQAAABNmZEFUAAAAAnicY2Bg+AdGYAoAF94D+TuTGfYAAAAASUVORK5CYII='],
   ['webp','UklGRsAAAABXRUJQVlA4WAoAAAACAAAAAQAAAQAAQU5JTQYAAAD/////AABBTk1GSAAAAAAAAAAAAAEAAAEAAPQBAAJWUDggMAAAANABAJ0BKgIAAgACADQloAJ0ugH4AAOwAP7wxAv/ILlhdcjX/yA/5Af8gP/48gAAAEFOTUZEAAAAAAAAAAAAAQAAAQAA9AEAAFZQOCAsAAAAlAEAnQEqAgACAAAANCWgAnS6AAOYAP75k2//kB//kB//kB//ID/iF3sgMAA=']
  ].map(([ext,bytes])=>new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'movie.'+ext,{type:'image/'+ext}));
  const unchanged=await Promise.all(animations.map(async image=>await prepare(image)===image));
  let oversize=false;
  const enormous=await png.arrayBuffer(),dimensions=new DataView(enormous);
  dimensions.setUint32(16,10000);dimensions.setUint32(20,8000);
  try{await prepare(new File([enormous],'big.png',{type:png.type}));}catch(e){oversize=e.message.includes('50 мегапикселей');}
  const bad=new File(['invalid photo data'],'invalid.jpg',{type:'image/jpeg'});
  const recovered=await Promise.allSettled([prepare(bad),prepare(png)]);
  window.createImageBitmap=bitmap;
  window.Worker=class{constructor(){throw Error('No worker');}};
  const fallback=await inspect(await prepare(camera));
  window.Worker=WorkerClass;
  Object.assign(window,{camera,animated:animations[1]});
  return {web,large:await inspect(shrunk),original:big.size,elapsed,tick,peak,total,active,stripped,
   upright,turned,transparent,alphaWebp,unchanged,oversize,recovered:recovered.map(x=>x.status),fallback};
 });
 assert.deepEqual([result.web.w,result.web.h,result.web.mime],[1200,1600,'image/jpeg']);
 assert.deepEqual([result.large.w,result.large.h,result.large.mime],[2560,1920,'image/jpeg']);
 assert.ok(result.large.size<result.original/2);
 assert.ok(result.tick>0&&result.total>=5&&result.peak<=2&&result.active===0);
 assert.ok(result.stripped&&result.oversize);
 for(const photo of [result.upright,result.fallback]){
  assert.deepEqual([photo.w,photo.h],[48,96]);assert.ok(photo.start[0]>230&&photo.end[2]>230);
 }
 assert.deepEqual([result.turned.w,result.turned.h],[96,48]);
 assert.ok(result.turned.start[2]>230&&result.turned.end[0]>230);
 assert.deepEqual([result.transparent.mime,result.transparent.w,result.transparent.h],['image/png',96,48]);
 assert.deepEqual([result.alphaWebp.mime,result.alphaWebp.w,result.alphaWebp.h],['image/webp',48,96]);
 for(const photo of [result.transparent,result.alphaWebp])assert.deepEqual([photo.start[3],photo.end[3]],[255,0]);
 assert.deepEqual(result.unchanged,[true,true,true]);
 assert.deepEqual(result.recovered,['rejected','fulfilled']);
 const add=page.getByRole('button',{name:'Добавить к сообщению'});
 await page.evaluate(()=>openPhoto(camera));
 await page.getByRole('button',{name:'Повернуть на 90°'}).click();
 await page.getByRole('checkbox',{name:/2560/}).uncheck();
 await add.click();
 assert.ok(await page.evaluate(()=>output===camera),'original attachment preserves EXIF and bytes');
 await page.evaluate(()=>openPhoto(animated));
 await page.getByText('Анимация отправится в исходном виде.',{exact:false}).waitFor();
 assert.equal(await page.getByRole('button',{name:'Повернуть на 90°'}).count(),0);
 await add.click();assert.ok(await page.evaluate(()=>output===animated));
 assert.deepEqual(errors,[]);
 console.log('PASS Windows worker resize, EXIF, alpha, rotations, animation, original, queue, fallback and web',JSON.stringify({
  bytesIn:result.original,bytesOut:result.large.size,workerMs:result.elapsed,rendererTicks:result.tick,peakWorkers:result.peak}));
}finally{await browser?.close();await vite?.close();await rm(dir,{recursive:true,force:true});}
