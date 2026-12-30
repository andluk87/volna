const {randomUUID}=require('node:crypto');
const {isAbsolute}=require('node:path');
const {stat}=require('node:fs/promises');

// The renderer never gets a path. A handle belongs to one WebContents and only
// authorizes Explorer to select a file saved by that WebContents' DownloadItem.
function downloadHistory({showItemInFolder,limit=256}){
 const owners=new WeakMap();
 function forget(contents){
  const owner=owners.get(contents);
  if(!owner)return;
  owners.delete(contents);
  for(const entry of owner.pending.values())clearTimeout(entry.timer);
 }
 function watch(contents,url){
  if(typeof url!=='string'||!/^blob:app:\/\/volna\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(url))return null;
  let owner=owners.get(contents);
  if(!owner){
   owner={pending:new Map(),saved:new Map()};
   owners.set(contents,owner);
  }
  if(owner.pending.size>=32||owner.pending.has(url))return null;
  const handle=randomUUID();
  const finish=(state,file)=>{
   if(owners.get(contents)!==owner||contents.isDestroyed())return;
   if(!owner.pending.delete(url))return;
   if(state==='completed'){
    if(typeof file==='string'&&isAbsolute(file)){
     if(owner.saved.size>=limit)owner.saved.delete(owner.saved.keys().next().value);
     owner.saved.set(handle,file);
    }else state='interrupted';
   }
   contents.send('desktop:download-finished',{handle,state});
  };
  // No will-download event if the link click was prevented.
  const timer=setTimeout(()=>finish('cancelled'),30000);
  timer.unref();
  owner.pending.set(url,{timer,finish,attached:false});
  return handle;
 }
 function attach(contents,item){
  const owner=owners.get(contents);
  const entry=owner?.pending.get(item.getURL());
  if(!entry||entry.attached)return;
  clearTimeout(entry.timer);
  entry.attached=true;
  item.once('done',(_event,state)=>entry.finish(state,state==='completed'?item.getSavePath():null));
 }
 async function reveal(contents,handle){
  const owner=owners.get(contents);
  const file=owner?.saved.get(handle);
  if(!file)return false;
  try{
   if((await stat(file)).isFile()&&owners.get(contents)===owner&&!contents.isDestroyed()){
    showItemInFolder(file);
    return true;
   }
  }catch{}
  owner.saved.delete(handle);
  return false;
 }
 return {watch,attach,reveal,forget};
}
module.exports={downloadHistory};
