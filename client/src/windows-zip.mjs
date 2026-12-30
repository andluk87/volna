import {maxFileBytes,maxFileMiB} from './file-limits.mjs';

// ZIP32 is sufficient for the ten attachments and 100 MiB upload cap.
// Write local headers only once sizes and CRCs are known. Blob parts keep
// incompressible files as references instead of retaining their content twice.
const table=Uint32Array.from({length:256},(_,n)=>{
 for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;
 return n;
});
const tooLarge=()=>Error('Архив превышает '+maxFileMiB+' МБ. Уберите часть файлов.');
export function safeFileName(name){
 const value=String(name).normalize('NFC').replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'_').trim().replace(/[. ]+$/,'');
 return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value)?'_'+value:value||'Файл';
}
function distinct(name,used){
 const original=safeFileName(name),dot=original.lastIndexOf('.');
 const base=dot>0?original.slice(0,dot):original,ext=dot>0?original.slice(dot):'';
 let n=1,candidate=original;
 while(used.has(candidate.toLowerCase()))candidate=base+' ('+(++n)+')'+ext;
 used.add(candidate.toLowerCase());
 return new TextEncoder().encode(candidate);
}
async function pack(file,limit){
 let crc=0xffffffff;
 const input=file.stream().pipeThrough(new TransformStream({
  transform(chunk,controller){
   for(let i=0;i<chunk.length;i++)crc=table[(crc^chunk[i])&255]^(crc>>>8);
   controller.enqueue(chunk);
  }
 }));
 const deflate=typeof CompressionStream!=='undefined';
 const reader=(deflate?input.pipeThrough(new CompressionStream('deflate-raw')):input).getReader();
 const parts=[];
 let total=0;
 for(;;){
  const {value,done}=await reader.read();
  if(done)break;
  total+=value.length;
  if(Math.min(file.size,total)>limit){await reader.cancel();throw tooLarge();}
  if(deflate&&total<file.size)parts.push(value);
  else parts.length=0;
 }
 return {crc:(crc^0xffffffff)>>>0,data:parts.length?new Blob(parts):file};
}
function header(file,name,crc,data,offset,central){
 const bytes=new DataView(new ArrayBuffer(central?46:30));
 const word=(i,n)=>bytes.setUint16(i,n,true);
 const long=(i,n)=>bytes.setUint32(i,n,true);
 const date=new Date(file.lastModified||Date.now()),at=central?6:4;
 long(0,central?0x02014b50:0x04034b50);
 if(central){word(4,20);long(42,offset);}
 word(at,20);word(at+2,0x800);word(at+4,data===file?0:8);
 word(at+6,date.getHours()<<11|date.getMinutes()<<5|date.getSeconds()>>1);
 word(at+8,Math.min(127,Math.max(0,date.getFullYear()-1980))<<9|(date.getMonth()+1)<<5|date.getDate());
 long(at+10,crc);long(at+14,data.size);long(at+18,file.size);word(at+22,name.length);
 return bytes;
}
export async function makeArchive(files,progress=()=>{}){
 if(!files.length||files.length>10)throw Error('Для архива выберите от 1 до 10 файлов');
 const local=[],central=[],used=new Set();
 let offset=0,dir=0;
 for(const file of files){
  progress(used.size+1);
  const name=distinct(file.name,used);
  if(name.length>65535)throw Error('Слишком длинное имя файла');
  const limit=maxFileBytes-offset-dir-(30+46+2*name.length+22);
  if(limit<=0)throw tooLarge();
  const {crc,data}=await pack(file,limit);
  local.push(header(file,name,crc,data,offset,false),name,data);
  central.push(header(file,name,crc,data,offset,true),name);
  dir+=46+name.length;offset+=30+name.length+data.size;
 }
 const end=new DataView(new ArrayBuffer(22));
 end.setUint32(0,0x06054b50,true);
 end.setUint16(8,files.length,true);end.setUint16(10,files.length,true);
 end.setUint32(12,dir,true);end.setUint32(16,offset,true);
 const title=files.length===1?safeFileName(files[0].name).replace(/\.[^.]+$/,''):'Архив';
 return new File([...local,...central,end],(title||'Архив')+'.zip',{type:'application/zip'});
}
