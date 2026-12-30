import {makeArchive} from './windows-zip.mjs';
self.onmessage=async({data})=>{
 try{
  const file=await makeArchive(data,index=>self.postMessage({index}));
  self.postMessage({file});
 }catch(e){self.postMessage({error:e.message||'Не удалось создать ZIP-архив'});}
};
