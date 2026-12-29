import {renderWindowsPhoto} from './windows-photo.mjs';

self.onmessage=async({data:{file,rotation,format}})=>{
 if(typeof OffscreenCanvas!=='function'||!OffscreenCanvas.prototype.convertToBlob||typeof createImageBitmap!=='function'){
  self.postMessage({fallback:true});return;
 }
 try{
  const result=await renderWindowsPhoto(file,rotation,format,new OffscreenCanvas(1,1));
  self.postMessage(result?{result}:{fallback:true});
 }catch(error){self.postMessage({error:error.message||'Не удалось обработать фото'});}
};
