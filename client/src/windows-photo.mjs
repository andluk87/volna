import {maxFileBytes,maxFileMiB} from './file-limits.mjs';
export const WINDOWS_PHOTO_EDGE=2560;
const maxPixels=50_000_000;
const invalid='Не удалось прочитать фото. Можно отправить оригинал файлом.';

function checkDimensions(width,height){
 if(!width||!height)throw Error(invalid);
 if(width*height>maxPixels)throw Error('Фото слишком большое: максимум 50 мегапикселей');
}
const tag=(view,offset)=>String.fromCharCode(...new Uint8Array(view.buffer,view.byteOffset+offset,4));

async function headerAt(file,head,offset,length){
 if(offset+length<=head.byteLength)return new DataView(head.buffer,offset,length);
 return new DataView(await file.slice(offset,offset+length).arrayBuffer());
}

// Check headers before decoding, including the preview. In an APNG, acTL must
// precede IDAT, but a large colour profile or EXIF chunk may precede acTL.
async function animatedPng(file,head){
 let offset=8;
 for(let count=0;count<1024&&offset+8<=file.size;count++){
  const data=await headerAt(file,head,offset,8);
  const kind=tag(data,4);
  if(kind==='acTL')return true;
  if(kind==='IDAT'||kind==='IEND')return false;
  offset+=12+data.getUint32(0);
 }
 throw Error(invalid);
}
async function checkJpeg(file,head){
 let offset=2;
 for(let count=0;count<1024&&offset+9<=file.size;count++){
  const data=await headerAt(file,head,offset,9);
  if(data.getUint8(0)!==0xff)break;
  const marker=data.getUint8(1);
  if(marker===0xff){offset++;continue;}
  if(marker===0xda||marker===0xd9)break;
  if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker)){
   checkDimensions(data.getUint16(7),data.getUint16(5));return;
  }
  offset+=2+data.getUint16(2);
 }
 throw Error(invalid);
}

export async function inspectWindowsPhoto(file){
 const head=new DataView(await file.slice(0,65536).arrayBuffer());
 if(head.byteLength<10)throw Error(invalid);
 if(head.getUint16(0)===0xffd8){await checkJpeg(file,head);return {format:'jpeg',animated:false};}
 if(head.getUint32(0)===0x89504e47&&head.byteLength>=33){
  checkDimensions(head.getUint32(16),head.getUint32(20));
  return {format:'png',animated:await animatedPng(file,head)};
 }
 if(tag(head,0)==='RIFF'&&head.byteLength>=30&&tag(head,8)==='WEBP'){
  const chunk=tag(head,12);
  if(chunk==='VP8X'){
   checkDimensions(1+(head.getUint32(24,true)&0xffffff),1+(head.getUint32(26,true)>>>8));
   return {format:'webp',animated:!!(head.getUint8(20)&2)};
  }
  if(chunk==='VP8L'){
   const dims=head.getUint32(21,true);
   checkDimensions(1+(dims&0x3fff),1+((dims>>>14)&0x3fff));
  }else if(chunk==='VP8 '){
   checkDimensions(head.getUint16(26,true)&0x3fff,head.getUint16(28,true)&0x3fff);
  }
  return {format:'webp',animated:false};
 }
 // Keep GIFs intact, including ones whose first frame is a static poster.
 if(tag(head,0)==='GIF8'){
  checkDimensions(head.getUint16(6,true),head.getUint16(8,true));
  return {format:'gif',animated:true};
 }
 if(head.byteLength>=12&&tag(head,4)==='ftyp'&&tag(head,8)==='avis')return {format:'avif',animated:true};
 return {format:'other',animated:false};
}

async function encode(canvas,mime,quality){
 const blob=canvas.convertToBlob?await canvas.convertToBlob({type:mime,quality}):
  await new Promise(resolve=>canvas.toBlob(resolve,mime,quality));
 if(!blob?.size)throw Error('Не удалось сжать фото');
 return blob;
}
async function encodePhoto(canvas,format,size){
 // Preserve fine text in small screenshots. JPEG cannot retain transparency.
 if(format==='png'&&size<=1536*1024){
  const png=await encode(canvas,'image/png');
  if(png.size<=1536*1024)return png;
 }
 if(format!=='jpeg')return encode(canvas,'image/webp',.94);
 const small=Math.max(canvas.width,canvas.height)<=1600;
 const jpeg=await encode(canvas,'image/jpeg',small ? .94 : .90);
 return jpeg.size<=2*1024*1024?jpeg:encode(canvas,'image/jpeg',.82);
}

export async function renderWindowsPhoto(file,rotation,format,canvas){
 const ctx=canvas.getContext('2d',{alpha:format!=='jpeg'});
 if(!ctx)return null;
 let bitmap;
 try{bitmap=await createImageBitmap(file,{imageOrientation:'from-image'});}
 catch{throw Error(invalid);}
 try{
  checkDimensions(bitmap.width,bitmap.height);
  const factor=Math.min(1,WINDOWS_PHOTO_EDGE/Math.max(bitmap.width,bitmap.height));
  const w=Math.max(1,Math.round(bitmap.width*factor)),h=Math.max(1,Math.round(bitmap.height*factor));
  canvas.width=rotation%180?h:w;
  canvas.height=rotation%180?w:h;
  ctx.imageSmoothingEnabled=true;
  ctx.imageSmoothingQuality='high';
  ctx.translate(canvas.width/2,canvas.height/2);
  ctx.rotate(rotation*Math.PI/180);
  ctx.drawImage(bitmap,-w/2,-h/2,w,h);
 }finally{bitmap.close();}
 try{
  const blob=await encodePhoto(canvas,format,file.size);
  if(blob.size>maxFileBytes)throw Error('После обработки фото больше '+maxFileMiB+' МБ');
  const ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}[blob.type];
  if(!ext)throw Error('Не удалось сохранить фото');
  return new File([blob],(file.name.replace(/\.[^.]+$/,'')||'Фото')+'.'+ext,{type:blob.type});
 }finally{canvas.width=canvas.height=1;}
}
