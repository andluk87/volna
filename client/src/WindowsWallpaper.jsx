import React,{useEffect,useRef,useState} from 'react';
import {API} from './api';
import {chatWallpaper} from './background.mjs';
import Dialog from './Dialog';
import './windows-wallpaper.css';

const swatches=['#0e1621','#142532','#1f3048','#142e2a','#282443','#3a2a3b','#473531','#28292e',
 '#dfe9dc','#dce7f0','#e6d9f0','#f1dfe6','#f4e2ce','#d9e8df','#b9d5c7','#c2d1e9'];
const background=(color,src,shade=0)=>{
 const layer='rgba(0,0,0,'+shade/100+')';
 return {backgroundColor:color||'#0e1621',backgroundImage:src?'linear-gradient('+layer+','+layer+'),url("'+src+'")':'none',
  backgroundSize:'cover',backgroundPosition:'center',backgroundRepeat:'no-repeat'};
};

export function useChatWallpaper(owner,active){
 const key=owner&&active?JSON.stringify([API,owner,active]):null;
 const [current,setCurrent]=useState(null);
 useEffect(()=>{
  if(!key){setCurrent(null);return;}
  let live=true;
  chatWallpaper(key).then(value=>{if(live)setCurrent({key,value});}).catch(()=>{});
  return()=>{live=false;};
 },[key]);
 const value=current?.key===key?current.value:null;
 const src=useObjectURL(value?.image);
 return {
  style:value?background(value.color,src,value.shade):{},
  value,
  async save(next){
   await chatWallpaper(key,next);
   setCurrent({key,value:next});
  }
 };
}
function useObjectURL(blob){
 const [saved,setSaved]=useState(null);
 useEffect(()=>{
  if(!blob){setSaved(null);return;}
  const url=URL.createObjectURL(blob);
  setSaved({blob,url});
  return()=>URL.revokeObjectURL(url);
 },[blob]);
 return saved?.blob===blob?saved?.url:null;
}

export default function WindowsWallpaper({wallpaper,onClose}){
 const start=wallpaper.value;
 const [color,setColor]=useState(start?.color||swatches[0]),[shade,setShade]=useState(start?.shade??18);
 const [file,setFile]=useState(start?.image||null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const src=useObjectURL(file),pick=useRef(null);
 async function select(image){
  if(!image)return;
  setError('');setBusy(true);
  try{
   if(!['image/jpeg','image/webp','image/png'].includes(image.type)||image.size>5*1024*1024)
    throw Error('Выберите JPEG, PNG или WebP до 5 МБ');
   const decoded=await createImageBitmap(image);
   decoded.close();
   setFile(image);
  }catch(e){setError(e instanceof DOMException?'Не удалось открыть изображение':e.message);}
  finally{setBusy(false);}
 }
 function choose(value){setColor(value);setFile(null);setError('');}
 async function save(next){
  if(busy)return;
  setBusy(true);
  try{await wallpaper.save(next);onClose();}
  catch{setError('Не удалось сохранить обои на этом компьютере');setBusy(false);}
 }
 return <Dialog title="Установить обои" className="windows-wallpaper" onClose={()=>{if(!busy)onClose();}}>
  <section className="paper-preview" style={background(color,src,shade)} aria-label="Предпросмотр обоев">
   <span>Как выглядит чат?</span><span>Вот так!</span>
  </section>
  <div className="paper-colors">{swatches.map(s=>
   <button key={s} type="button" disabled={busy} style={{background:s}} aria-label={'Цвет '+s} aria-pressed={!file&&s===color} onClick={()=>choose(s)}/>)}</div>
  <div className="paper-choices">
   <label>Свой цвет <input type="color" disabled={busy} value={color} onChange={e=>choose(e.target.value)}/></label>
   <input type="file" hidden ref={pick} accept="image/jpeg,image/png,image/webp" aria-label="Файл обоев" onChange={e=>{select(e.target.files[0]);e.target.value='';}}/>
   <button type="button" disabled={busy} onClick={()=>pick.current.click()}>Выбрать фото</button>
  </div>
  {file&&<label className="paper-shade">Затемнение <input type="range" min="0" max="90" value={shade} disabled={busy} onChange={e=>setShade(e.target.valueAsNumber)}/>{shade}%</label>}
  <p>Только для этого чата на вашем компьютере. Собеседник сохранит свой фон.</p>
  {error&&<p role="alert">{error}</p>}
  <footer>
   {start&&<button type="button" disabled={busy} onClick={()=>save(null)}>Сбросить</button>}
   <button type="button" disabled={busy} onClick={onClose}>Отмена</button>
   <button type="button" disabled={busy} onClick={()=>save({color,image:file,shade})}>Применить</button>
  </footer>
 </Dialog>;
}
