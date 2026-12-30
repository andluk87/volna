import React,{useContext,useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Capacitor} from '@capacitor/core';
import {fileBlob} from './api';
import {Icon} from './ui';
import {shareMedia} from './media';
import {PhotoActionsContext} from './photo-actions';
import {photoFile} from './photo-tools.mjs';
import PhotoDrawing from './PhotoDrawing';
import useChatMedia from './useChatMedia';
import MediaGestures from './MediaGestures';
import {mediaKey,mediaCache} from './media-repository.mjs';
import WindowsPhotoStage,{MediaProgress} from './WindowsPhotoStage';
import useWindowsGallery from './useWindowsGallery';
import './photo-viewer.css';
import './windows-photo-viewer.css';
function MediaThumbnail({file,token,selected,onSelect}){
 const [url,setUrl]=useState('');
 useEffect(()=>{const c=new AbortController();let object;const cached=mediaCache.get(file,token);(cached?Promise.resolve(cached):fileBlob(file.id,token,c.signal,file.message?.id||file.messageId)).then(blob=>{if(!c.signal.aborted){mediaCache.put(file,token,blob);object=URL.createObjectURL(blob);setUrl(object);}}).catch(()=>{});return()=>{c.abort();if(object)URL.revokeObjectURL(object);};},[mediaKey(file),token]);
 return <button className={selected?'selected':''} aria-label={'Открыть '+file.name} aria-pressed={selected} onClick={onSelect}>{url?<img src={url} alt=""/>:<span>Фото</span>}</button>;
}
export default function PhotoViewer({file,gallery=[],previewUrl='',rect,token,onClose}){
 const actions=useContext(PhotoActionsContext),repository=useChatMedia(file,gallery,token,actions),list=repository.items,index=repository.index,current=repository.current||file,currentKey=mediaKey(current),available=!!repository.current;
 const [loadedKey,setLoadedKey]=useState(mediaKey(file));
 const [url,setUrl]=useState(previewUrl),[webBlob,setBlob]=useState(null),[zoom,setZoom]=useState(1),[rotation,setRotation]=useState(0),[error,setError]=useState(''),[status,setStatus]=useState(''),[busy,setBusy]=useState(false),[menu,setMenu]=useState(false),[drawing,setDrawing]=useState(false),[dirty,setDirty]=useState(false),[discard,setDiscard]=useState(false),[sticker,setSticker]=useState(false),[title,setTitle]=useState('Стикер из фото'),[edits,setEdits]=useState(new Map()),[attempt,setAttempt]=useState(0),[panels,setPanels]=useState(true),[information,setInformation]=useState(false),[deleteConfirm,setDeleteConfirm]=useState(false);
 const desktop=window.volnaDesktop?.platform==='win32';
 const windows=useWindowsGallery(desktop,repository,token,attempt);
 const blob=desktop?windows.visible?.blob:webBlob;
 const blocked=desktop&&(information||deleteConfirm||sticker||discard);
 const loadingError=desktop&&windows.error;
 useEffect(()=>{document.documentElement.dataset.mediaViewer='true';window.volnaDesktop?.mediaFullscreen?.(true)?.catch(()=>{});return()=>{delete document.documentElement.dataset.mediaViewer;window.volnaDesktop?.mediaFullscreen?.(false)?.catch(()=>{});};},[]);
 const closing=useRef(false),close=useRef(null),root=useRef(null),editRef=useRef(edits),stickerDraft=useRef(null);editRef.current=edits;
 const edited=edits.get(currentKey),source=edited?.url||(desktop?
  windows.visible?.url||(!loadingError&&currentKey===mediaKey(file)&&current.id===file.id?previewUrl:''):
  loadedKey===currentKey?url:currentKey===mediaKey(file)?previewUrl:''),hasMessage=!current.viewerStandalone&&!!(current.message||current.messageId),video=current.mime?.startsWith('video/');
 const albumReady=desktop&&!!file.viewerAlbum&&list.length>1;
 const countKnown=repository.page?!repository.page.hasMoreBefore&&!repository.page.hasMoreAfter:albumReady;
 const canNavigate=!drawing&&!busy&&!blocked&&!closing.current&&(!repository.loading||!!repository.page||albumReady);
 function choose(next){
  if(!next||!canNavigate)return;
  repository.setKey(mediaKey(next));setMenu(false);setSticker(false);setPanels(true);
 }
 const step=delta=>choose(list[index+delta]);
 useEffect(()=>{
  if(!available)return;
  setLoadedKey(currentKey);setError('');setStatus('');setZoom(1);setRotation(0);setDrawing(false);setDirty(false);
  if(desktop){
   // A live deletion can replace the selected item while a confirmation is open.
   setMenu(false);setDeleteConfirm(false);setSticker(false);setInformation(false);setDiscard(false);
   return;
  }
  let object;const c=new AbortController(),cached=mediaCache.get(current,token);setBlob(cached||null);setUrl(cached?(object=URL.createObjectURL(cached)):currentKey===mediaKey(file)?previewUrl:'');
  if(!cached)fileBlob(current.id,token,c.signal,current.message?.id||current.messageId).then(data=>{if(c.signal.aborted)return;mediaCache.put(current,token,data);object=URL.createObjectURL(data);setBlob(data);setUrl(object);}).catch(e=>{if(e.name!=='AbortError'){if([401,403,404].includes(e.status)){mediaCache.clear(token);repository.remove(current.message?.id||current.messageId);}setError(e.message);}});
  return()=>{c.abort();if(object)URL.revokeObjectURL(object);};},[currentKey,token,attempt,available]);
 useEffect(()=>{if(desktop||!available)return;const controller=new AbortController();const neighbors=list.slice(Math.max(0,index-2),index+3).filter(f=>f.mime.startsWith('image/')&&f.size<=8*1024*1024&&mediaKey(f)!==currentKey&&!mediaCache.get(f,token));Promise.allSettled(neighbors.map(async f=>{const data=await fileBlob(f.id,token,controller.signal,f.message?.id||f.messageId);if(!controller.signal.aborted)mediaCache.put(f,token,data);}));return()=>controller.abort();},[currentKey,list.length,token,available]);
 useEffect(()=>{if(!available)mediaCache.clear(token);},[available,token]);
 useEffect(()=>{if(desktop)return;const picture=root.current?.querySelector('.media-transform img');if(!picture||!rect||matchMedia('(prefers-reduced-motion: reduce)').matches)return;let animation;const animate=()=>{const target=picture.getBoundingClientRect();if(target.width&&rect.width)animation=picture.animate([{transform:`translate(${rect.x+rect.width/2-target.x-target.width/2}px,${rect.y+rect.height/2-target.y-target.height/2}px) scale(${rect.width/target.width},${rect.height/target.height})`,opacity:.5},{transform:'none',opacity:1}],{duration:220,easing:'ease-out'});};if(picture.complete)animate();else picture.addEventListener('load',animate,{once:true});return()=>{picture.removeEventListener('load',animate);animation?.cancel();};},[]);
 useEffect(()=>{const before=document.activeElement;close.current?.focus();return()=>{before?.isConnected&&before.focus();for(const edit of editRef.current.values())URL.revokeObjectURL(edit.url);};},[]);
 const requestClose=()=>{if(busy||closing.current)return;if(drawing&&dirty){setDiscard(true);return;}const image=root.current?.querySelector('.media-transform img'),target=document.getElementById('message-'+(current.message?.id||current.messageId))?.querySelector('.image-open'),destination=target?.getBoundingClientRect();if(image&&(!desktop||zoom===1&&rotation%360===0)&&destination&&destination.top>=0&&destination.bottom<=innerHeight&&!matchMedia('(prefers-reduced-motion: reduce)').matches){closing.current=true;const from=image.getBoundingClientRect();image.animate([{transform:'none',opacity:1},{transform:`translate(${destination.x+destination.width/2-from.x-from.width/2}px,${destination.y+destination.height/2-from.y-from.height/2}px) scale(${destination.width/from.width},${destination.height/from.height})`,opacity:.4}],{duration:180,easing:'ease-in',fill:'forwards'}).finished.then(onClose,onClose);}else onClose();};
 useEffect(()=>{const key=e=>{
  if(desktop&&e.key==='Escape')e.stopPropagation();
  if(e.key==='Escape'){e.preventDefault();if(information)setInformation(false);else if(deleteConfirm)setDeleteConfirm(false);else if(sticker)setSticker(false);else if(menu)setMenu(false);else requestClose();}if(e.target.closest('input,textarea')||e.isComposing)return;
  if(desktop&&!video&&source&&!drawing&&!busy&&!blocked&&!e.altKey){
   if(['+','=','-','0'].includes(e.key)){
    e.preventDefault();setZoom(value=>e.key==='0'?1:Math.max(1,Math.min(4,value+(e.key==='-'?-.5:.5))));
    setPanels(true);return;
   }
  }
  if(e.key==='ArrowRight')step(1);if(e.key==='ArrowLeft')step(-1);if(e.key==='Tab'){
   if(desktop)setPanels(true);
   const area=(blocked&&root.current.querySelector('.photo-view-form'))||root.current;
   const nodes=[...area.querySelectorAll('button:not(:disabled),a[href],input,canvas')].filter(n=>n.getClientRects().length);const first=nodes[0],last=nodes.at(-1);if(blocked&&!area.contains(document.activeElement)){e.preventDefault();first?.focus();}else if(e.shiftKey&&document.activeElement===first){e.preventDefault();last?.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus();}}};window.addEventListener('keydown',key,desktop);return()=>window.removeEventListener('keydown',key,desktop);},[index,list,onClose,drawing,dirty,busy,menu,sticker,information,deleteConfirm,blocked,source,video,canNavigate,zoom,rotation]);
 async function currentFile({asSticker=false}={}){
  if(asSticker||rotation)return photoFile(source,(asSticker?'Стикер-':'Фото-')+current.name,{maxEdge:asSticker?512:2048,square:asSticker,rotation});
  if(edited)return edited.file;
  return new File([blob],current.name,{type:blob.type||current.mime||'image/jpeg'});
 }
 async function run(task){setBusy(true);setError('');setStatus('');setMenu(false);try{await task();}catch(e){if(e.name!=='AbortError')setError(e.message||'Не удалось выполнить действие');}finally{setBusy(false);}}
 async function save(){const image=await currentFile();if(window.volnaDesktop?.savePhoto){const result=await window.volnaDesktop.savePhoto({name:image.name,mime:image.type,bytes:await image.arrayBuffer()});if(result.saved)setStatus('Фото сохранено');}else if(window.showSaveFilePicker){const handle=await window.showSaveFilePicker({suggestedName:image.name,startIn:'pictures',types:[{description:'Изображение',accept:{[image.type]:['.'+image.name.split('.').at(-1)]}}]});const output=await handle.createWritable();await output.write(image);await output.close();setStatus('Фото сохранено');}else if(Capacitor.isNativePlatform()){const u=URL.createObjectURL(image);try{await shareMedia(u,{...current,name:image.name});}finally{URL.revokeObjectURL(u);}}else{const u=URL.createObjectURL(image),a=document.createElement('a');a.href=u;a.download=image.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),60000);setStatus('Фото скачано');}}
 async function share(){const image=await currentFile();if(navigator.share&&navigator.canShare?.({files:[image]})){await navigator.share({files:[image],title:image.name});}else if(window.volnaDesktop?.savePhoto){const result=await window.volnaDesktop.savePhoto({name:image.name,mime:image.type,bytes:await image.arrayBuffer(),reveal:true});if(result.saved)setStatus('Фото открыто в папке. Выберите «Поделиться» в меню файла.');}else if(Capacitor.isNativePlatform()){const u=URL.createObjectURL(image);try{await shareMedia(u,{...current,name:image.name});}finally{URL.revokeObjectURL(u);}}else{await save();setStatus('Системное меню обмена недоступно: фото сохранено для отправки.');}}
 async function messageAction(action){await actions?.onAction(action,current);onClose();}
 if(!available)return createPortal(<section ref={root} className="photo-lightbox" role="dialog" aria-modal="true" aria-label="Просмотр изображения"><button ref={close} onClick={onClose}>Закрыть изображение</button><p role="status">{repository.error||'Медиа удалено или недоступно'}</p><button onClick={repository.retry}>Повторить загрузку</button></section>,document.body);
 return createPortal(<section ref={root} data-media-id={currentKey} data-windows-gallery={desktop||undefined} className={"photo-lightbox media-fullscreen "+(!panels&&!drawing?"media-panels-hidden":"")} role="dialog" aria-modal="true" aria-label="Просмотр изображения">
 {desktop&&!drawing&&<div className="windows-media-filename" title={current.name}>{current.name}</div>}
 <header className="media-view-controls"><button aria-label="Уменьшить фото" title={desktop?"Уменьшить (−)":undefined} disabled={zoom===1||drawing||video||desktop&&!source} onClick={()=>setZoom(v=>Math.max(1,v-.5))}>−</button>
 {desktop&&!drawing&&!video&&<button className="windows-photo-zoom" aria-label="Сбросить масштаб" title="По размеру окна (0)" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>}
 <button aria-label="Увеличить фото" title={desktop?"Увеличить (+)":undefined} disabled={zoom===4||drawing||video||desktop&&!source} onClick={()=>setZoom(v=>Math.min(4,v+.5))}>+</button><button aria-label="Повернуть фото" title={desktop?"Повернуть":undefined} disabled={drawing||video||desktop&&!source} onClick={()=>setRotation(v=>v+90)}>↻</button><button ref={close} aria-label="Закрыть изображение" onClick={requestClose}><Icon name="close"/></button></header>
 {menu&&<div className="photo-actions" role="menu"><button role="menuitem" onClick={()=>{setInformation(true);setMenu(false);}}>Информация</button><button role="menuitem" disabled={!blob} onClick={()=>run(save)}>Сохранить в галерею</button><button role="menuitem" disabled={!blob} onClick={()=>run(share)}>Поделиться</button>{actions&&hasMessage&&<><button role="menuitem" onClick={()=>run(()=>messageAction('show'))}>Показать в чате</button><button role="menuitem" onClick={()=>run(()=>messageAction('forward'))}>{edited?'Переслать оригинал':'Переслать'}</button><button role="menuitem" disabled={!actions.canReply} onClick={()=>run(()=>messageAction('reply'))}>Ответить</button><button role="menuitem" disabled={!source||video||desktop&&!blob} onClick={()=>{setMenu(false);setSticker(true);}}>Создать стикер</button>{edited&&<button role="menuitem" disabled={!actions.canReply} onClick={()=>run(async()=>{await actions.onEditedReady(await currentFile());onClose();})}>Отправить рисунок</button>}{actions.canDelete(current)&&<button role="menuitem" className="danger" onClick={()=>{setMenu(false);setDeleteConfirm(true);}}>Удалить</button>}</>}{edited&&<button role="menuitem" onClick={()=>{const next=new Map(edits);URL.revokeObjectURL(next.get(currentKey).url);next.delete(currentKey);setEdits(next);setMenu(false);}}>Вернуть оригинал</button>}</div>}
 {drawing?<PhotoDrawing url={source} name={current.name} onDirty={setDirty} onCancel={()=>{if(dirty)setDiscard(true);else setDrawing(false);}} onApply={image=>{if([...edits.values()].reduce((n,item)=>n+item.file.size,0)+image.size>40*1024*1024){setError('Сохраните текущие рисунки перед созданием новых: достигнут лимит памяти редактора.');return;}const next=new Map(edits);const previous=next.get(currentKey);if(previous)URL.revokeObjectURL(previous.url);next.set(currentKey,{file:image,url:URL.createObjectURL(image)});setEdits(next);setDrawing(false);setDirty(false);setRotation(0);setStatus('Рисунок применён к копии. Сохраните, поделитесь или отправьте её.');}}/>:
 desktop&&!video?<WindowsPhotoStage key={currentKey} file={current} source={source} zoom={zoom} rotation={rotation} setZoom={setZoom}
  blocked={blocked||busy} error={loadingError} onStep={step} onClose={requestClose} onToggle={()=>setPanels(v=>!v)}
  onError={()=>{if(windows.visible&&!edited)windows.decodeFailed();}}/>:
 <MediaGestures key={currentKey} zoom={zoom} setZoom={setZoom} allowZoom={!video} onStep={step} onClose={requestClose} onToggle={()=>setPanels(v=>!v)} rotation={rotation}>{source?(video?<video key={currentKey} src={source} controls playsInline preload="metadata" aria-label={current.name} onError={()=>setError('Не удалось воспроизвести видео. Сохраните его для открытия в другом приложении.')}/>:<img draggable="false" src={source} alt={current.name}/>):desktop?(!loadingError&&<MediaProgress file={current}/>):<p role="status">Загрузка медиа…</p>}</MediaGestures>}
 {current.message?.text&&!drawing&&<p className="media-caption">{current.message.text}</p>}
 {repository.loading&&<p className="media-page-status" role="status">Загрузка соседних медиа…</p>}
 {repository.error&&<p role="alert">{repository.error}<button onClick={repository.retry}>Повторить загрузку списка</button></p>}

 {(loadingError||error)&&<p className="photo-view-error" role="alert">{loadingError||error}<button onClick={()=>setAttempt(v=>v+1)}>Повторить загрузку</button></p>}{status&&<p className="photo-view-status" role="status">{status}</p>}{busy&&<p role="status">Подготовка…</p>}
 {desktop&&!drawing&&list.length>1&&<nav className="media-thumbnails" aria-label="Изображения альбома">
  {list.slice(Math.max(0,index-2),index+3).map(item=>{
   const selected=mediaKey(item)===currentKey,thumb=windows.entry(item);
   return <button key={mediaKey(item)} className={selected?'selected':''} title={item.name} aria-label={'Открыть '+item.name}
    aria-pressed={selected} disabled={!canNavigate} onClick={()=>choose(item)}>
    {item.mime.startsWith('video/')?<Icon name="play"/>:thumb?<img decoding="async" src={thumb.url} alt=""/>:<Icon name="photo"/>}
   </button>;
  })}
 </nav>}
 {!desktop&&!drawing&&list.length>1&&<nav className="media-thumbnails" aria-label="Изображения альбома">{list.slice(Math.max(0,index-4),index+5).filter(item=>item.mime?.startsWith('image/')).map(item=><MediaThumbnail key={mediaKey(item)} file={item} token={token} selected={mediaKey(item)===currentKey} onSelect={()=>repository.setKey(mediaKey(item))}/>)}</nav>}
 {!drawing&&<><button className="media-arrow media-arrow-prev" aria-label="Предыдущее фото" disabled={index===0||busy||desktop&&!canNavigate} onClick={()=>step(-1)}>{desktop?<Icon name="back"/>:'‹'}</button><button className="media-arrow media-arrow-next" aria-label="Следующее фото" disabled={index===list.length-1||busy||desktop&&!canNavigate} onClick={()=>step(1)}>{desktop?<Icon name="back"/>:'›'}</button><footer className="media-view-footer"><div className="media-view-info"><span>{countKnown?`${index+1} / ${list.length}`:video?'Видео':'Фотография'}</span><span>{current.message?.sender_name||current.name}<time>{current.message?.created_at?' · '+new Date(current.message.created_at).toLocaleString('ru-RU'):''}</time></span></div><div className="media-view-actions"><button aria-label="Рисовать" title="Рисовать" disabled={!source||busy||video||desktop&&!blob} onClick={()=>{setZoom(1);setRotation(0);setDrawing(true);setDirty(false);}}><Icon name="edit"/></button><button aria-label="Переслать фото" title="Переслать" disabled={!actions||!hasMessage||busy} onClick={()=>run(()=>messageAction('forward'))}><Icon name="forward"/></button><button aria-label="Сохранить фото" title="Сохранить" disabled={!blob||busy} onClick={()=>run(save)}>{desktop?<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></svg>:<Icon name="download"/>}</button><button aria-label="Меню фото" title="Меню фото" aria-expanded={menu} disabled={busy} onClick={()=>setMenu(v=>!v)}><Icon name="more"/></button></div></footer></>}
 {sticker&&<div className="photo-view-form" role="dialog" aria-label="Создать стикер"><h2>Набор со стикером из фото</h2><label>Название набора<input maxLength={64} value={title} disabled={busy} onChange={e=>setTitle(e.target.value)}/></label><p>Стикер будет в вашем личном наборе.</p><button disabled={busy} onClick={()=>setSticker(false)}>Отмена</button><button disabled={busy||!title.trim()} onClick={()=>run(async()=>{const key=currentKey+'|'+edited?.file.lastModified+'|'+rotation+'|'+title;if(stickerDraft.current?.key!==key)stickerDraft.current={key,clientId:crypto.randomUUID()};await actions.createSticker(await currentFile({asSticker:true}),title.trim(),stickerDraft.current);setSticker(false);setStatus('Стикер добавлен в личный набор «'+title.trim()+'»');})}>Создать стикер</button></div>}
 {information&&<div className="photo-view-form" role="dialog" aria-label="Информация о медиа"><h2>Информация</h2><p>{current.name}</p><p>{current.message?.sender_name}</p><p>{current.message?.created_at?new Date(current.message.created_at).toLocaleString('ru-RU'):null}</p><p>{(current.size/1024/1024).toFixed(2)} МиБ · {current.mime}</p><button onClick={()=>setInformation(false)}>Закрыть информацию</button></div>}
 {deleteConfirm&&<div className="photo-view-form" role="alertdialog" aria-label="Удалить сообщение"><h2>Удалить сообщение у всех?</h2><button disabled={busy} onClick={()=>setDeleteConfirm(false)}>Отмена</button><button disabled={busy} onClick={()=>run(async()=>{await actions.onAction('delete',current);mediaCache.remove(current,token);repository.remove(current.message?.id||current.messageId);setDeleteConfirm(false);})}>Удалить</button></div>}
 {discard&&<div className="photo-view-form" role="alertdialog" aria-label="Отменить рисунок?"><p>Отменить несохранённый рисунок?</p><button onClick={()=>setDiscard(false)}>Продолжить рисовать</button><button onClick={()=>{setDiscard(false);setDrawing(false);setDirty(false);}}>Отменить рисунок</button></div>}
 </section>,document.body);
}
