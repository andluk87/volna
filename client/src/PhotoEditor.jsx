import {maxFileBytes,maxFileMiB} from './file-limits.mjs';
import Dialog from './Dialog';
import {isAnimatedPhoto,preparePhoto,windowsPhotos} from './prepare-photo.mjs';
import {WINDOWS_PHOTO_EDGE} from './windows-photo.mjs';
import React,{useEffect,useState} from 'react';

export default function PhotoEditor({file,onReady,onClose,chatMode=false}){
 const windows=windowsPhotos();
 const [url,setUrl]=useState(''),[compressed,setCompressed]=useState(true),[rotation,setRotation]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [animated,setAnimated]=useState(false),[inspecting,setInspecting]=useState(windows);
 useEffect(()=>{
  let active=true,preview;
  setInspecting(windows);setUrl('');setRotation(0);setError('');
  async function load(){
   try{
    const animation=windows&&await isAnimatedPhoto(file);
    if(!active)return;
    setAnimated(animation);setCompressed(!animation);
    preview=URL.createObjectURL(file);setUrl(preview);
   }catch(e){
    if(active){setAnimated(false);setCompressed(false);setError(e.message||'Не удалось прочитать фото');}
   }finally{if(active)setInspecting(false);}
  }
  load();
  return()=>{active=false;if(preview)URL.revokeObjectURL(preview);};
 },[file,windows]);
 async function prepare(){
  setBusy(true);setError('');
  try{
   if(!compressed){
    if(file.size>maxFileBytes)throw Error('Оригинал больше '+maxFileMiB+' МБ');
    if(chatMode&&!animated)onReady(file,true);else onReady(file);
    return;
   }
   onReady(await preparePhoto(file,rotation));
  }catch(e){setError(e.message||'Фото не поддерживается. Можно отправить оригинал файлом.');}
  finally{setBusy(false);}
 }
 const angle=compressed?rotation:0;
 const description=animated?'Анимация отправится в исходном виде. Метаданные сохранятся.':
  !compressed&&chatMode?'Оригинал отправится файлом. Получатель скачает его по нажатию.':
  !compressed?'Оригинал без изменений. Метаданные и качество сохраняются.':
  windows?'Исходные метаданные удаляются. Прозрачный фон сохраняется.':
  'JPEG без исходных метаданных. Прозрачность заменяется белым фоном.';
 return <Dialog title="Подготовка фото" heading="Отправить фото" closeLabel="Закрыть подготовку фото" className="photo-editor" onClose={()=>{if(!busy)onClose();}}>
  <div className="photo-stage" style={windows?{containerType:'inline-size'}:undefined}>{url&&<img src={url} alt="Предпросмотр фото" decoding={windows?'async':undefined}
   style={{transform:`rotate(${angle}deg)`,...(windows&&angle%180?{maxWidth:'250px',maxHeight:'90cqw'}:{})}}/>}</div>
  {inspecting?<p role="status">Подготовка предпросмотра…</p>:<>
   {!animated&&url&&<label><input type="checkbox" checked={compressed} disabled={busy} onChange={e=>setCompressed(e.target.checked)}/> Оптимизировать для чата (до {windows?WINDOWS_PHOTO_EDGE:1600} px)</label>}
   <p>{description}</p>
   {compressed&&<button disabled={busy} onClick={()=>setRotation(v=>(v+90)%360)}>Повернуть на 90°</button>}
  </>}
  {error&&<p className="error" role="alert">{error}</p>}
  <button className="primary" disabled={busy||inspecting} onClick={prepare}>{busy?'Обработка…':'Добавить к сообщению'}</button>
 </Dialog>;
}
