function database(){return new Promise((resolve,reject)=>{const r=indexedDB.open('volna.preferences',1);r.onupgradeneeded=()=>r.result.createObjectStore('appearance');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});}
export async function wallpaperBlob(){const db=await database();try{return await new Promise((resolve,reject)=>{const r=db.transaction('appearance').objectStore('appearance').get('wallpaper');r.onsuccess=()=>resolve(r.result||null);r.onerror=()=>reject(r.error);});}finally{db.close();}}
export async function saveWallpaper(file){if(file&&!['image/jpeg','image/png','image/webp'].includes(file.type))throw Error('Выберите JPEG, PNG или WebP');if(file?.size>5*1024*1024)throw Error('Обои: не более 5 МБ');const db=await database();try{await new Promise((resolve,reject)=>{const tx=db.transaction('appearance','readwrite'),s=tx.objectStore('appearance');if(file)s.put(file,'wallpaper');else s.delete('wallpaper');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}finally{db.close();}window.dispatchEvent(new Event('volna-wallpaper'));}

// Chat overrides are local to this installation. The existing generic
// "wallpaper" key and event still drive the appearance settings for all chats.
export async function chatWallpaper(key,value){
 const db=await database();
 try{
  return await new Promise((resolve,reject)=>{
   const reading=value===undefined,tx=db.transaction('appearance',reading?'readonly':'readwrite');
   const store=tx.objectStore('appearance'),id='chat:'+key;
   const op=reading?store.get(id):value===null?store.delete(id):store.put(value,id);
   tx.oncomplete=()=>resolve(reading?op.result??null:value);
   tx.onabort=()=>reject(tx.error||Error('Не удалось сохранить обои'));
  });
 }finally{db.close();}
}
