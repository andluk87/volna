import React,{useEffect,useState} from 'react';
import {fileBlob} from './api';
import {webKIcons} from './web-k-icons.mjs';
export function Icon({name,...props}) { if(webKIcons[name])return <svg {...props} aria-hidden="true" viewBox="0 0 24 24" fill="none" dangerouslySetInnerHTML={{__html:webKIcons[name]}}/>; const paths={calendar:'M4 5h16v16H4Z M4 10h16 M8 2v6 M16 2v6',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 6v6l4 2',callIncoming:'M18 6 6 18 M6 9v9h9',callOutgoing:'M6 18 18 6 M9 6h9v9',folder:'M3 6h7l2 2h9v12H3Z M3 6V4h7l2 2',bookmark:'M6 3h12v18l-6-4-6 4Z',camera:'M3 6h12v12H3Z M15 10l6-4v12l-6-4',music:'M5 4v16 M12 2v20 M19 7v10',poll:'M4 3h16a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1 M8 16v-5 M12 16V7 M16 16v-7',backspace:'M8 5h13v14H8L2 12Z M12 9l6 6 M18 9l-6 6',history:'M12 5v7l4 2 M3 10a9 9 0 1 1 1 7 M3 3v7h7',nature:'M12 21V9 M3 3c14-2 19 3 18 12C9 19 3 13 3 3Z',food:'M4 3v6a3 3 0 0 0 6 0V3 M7 3v19 M20 3c-6 3-6 10 0 10V3 M20 13v9',travel:'M3 21h18 M5 21V9l7-6 7 6v12 M9 21v-7h6v7',sport:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M3 12h18 M12 3v18 M5 5c9 1 9 13 14 14 M19 5C10 6 10 18 5 19',idea:'M8 17h8 M9 21h6 M8 14a7 7 0 1 1 8 0v3H8Z',heart:'M12 21 3 12C-3 4 7-1 12 6 17-1 27 4 21 12Z',flag:'M5 22V3 M5 3c5-5 9 5 14 0v11c-5 5-9-5-14 0',menu:'M4 6h16 M4 12h16 M4 18h16',down:'m6 9 6 6 6-6',bellOff:'M3 3l18 18 M5 17h12 M7 7v7l-2 3 M17 13V9a5 5 0 0 0-6-5 M10 21h4',close:'M6 6l12 12 M6 18 18 6',settings:'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M10 15v6',copy:'M8 8h12v13H8Z M16 8V3H3v13h5',reply:'m9 4-7 6 7 6 M2 10h10a8 8 0 0 1 8 8',forward:'m15 4 7 6-7 6 M22 10H12a8 8 0 0 0-8 8',edit:'m4 16 12-12 4 4-12 12H4Z M13 7l4 4',pin:'M8 3h8l-1 6 4 4H5l4-4Z M12 13v8',trash:'M3 6h18 M9 6V3h6v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7',archive:'M3 3h18v5H3Z M5 8v13h14V8 M9 12h6',group:'M8 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M1 21v-2a6 6 0 0 1 12 0v2 M17 5a4 4 0 0 1 0 8 M17 15a6 6 0 0 1 6 6',channel:'M3 9h4l13-5v16L7 15H3Z M7 15l2 6h4l-2-5',bell:'M5 17h14l-2-3V9a5 5 0 0 0-10 0v5Z M10 21h4',speaker:'M3 9h4l5-5v16l-5-5H3Z M16 8a6 6 0 0 1 0 8 M19 5a10 10 0 0 1 0 14',phone:'M5 3h4l2 5-3 2a16 16 0 0 0 6 6l2-3 5 2v4a2 2 0 0 1-2 2C10 21 3 14 3 5a2 2 0 0 1 2-2Z',photo:'M3 3h18v18H3Z M3 17l5-5 4 4 4-6 5 7 M8 7h.01',smile:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M8 9h.01 M16 9h.01 M8 14a4 4 0 0 0 8 0',play:'m8 4 12 8-12 8Z',pause:'M8 4v16 M16 4v16',clip:'M8 13 15 6a3 3 0 0 1 4 4L9 20a5 5 0 0 1-7-7L13 2 M6 15 16 5',mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0Z M5 10v2a7 7 0 0 0 14 0v-2 M12 19v3 M8 22h8',more:'M4 12h1 M11 12h1 M18 12h1',star:'m12 3 3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1Z',send:'M22 2 9 15 M22 2 15 22 9 15 2 9Z',search:'m21 21-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',back:'m15 18-6-6 6-6',logout:'M9 5H4v14h5 M10 12h12 m-5-5 5 5-5 5',chat:'M21 11a9 9 0 0 1-9 9H3l1-5a9 9 0 1 1 17-4',plus:'M12 5v14 M5 12h14',check:'m4 12 5 5L20 6',moon:'M20 15A9 9 0 0 1 9 3a9 9 0 1 0 11 12',micOff:'M3 3l18 18 M9 9v3a3 3 0 0 0 5.1 2.1 M15 9V5a3 3 0 0 0-5.8-1 M5 10v2a7 7 0 0 0 11.9 4.9 M19 10v2a7 7 0 0 1-.5 2.6 M12 19v3 M8 22h8',minimize:'M5 12h14',screen:'M3 4h18v13H3Z M8 21h8 M12 17v4 M7 9l3 3 2-2 4 4'};return <svg {...props} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>; }
// On Windows a visible chat can share its photo with the shortcuts, the
// title and the profile. Hold one protected blob only while it is displayed.
const liveAvatars=new Map();
function subscribeAvatar(src,token,show){
 const key=window.volnaDesktop?token+'|'+src:Symbol();
 let entry=liveAvatars.get(key);
 if(!entry){
  const controller=new AbortController();
  entry={controller,listeners:new Set(),url:null};
  liveAvatars.set(key,entry);
  fileBlob(src.split('/').at(-1),token,controller.signal).then(blob=>{
   if(controller.signal.aborted)return;
   entry.url=URL.createObjectURL(blob);
   for(const listener of entry.listeners)listener({src,token,url:entry.url});
  }).catch(()=>{if(liveAvatars.get(key)===entry)liveAvatars.delete(key);});
 }
 entry.listeners.add(show);
 if(entry.url)show({src,token,url:entry.url});
 return ()=>{
  entry.listeners.delete(show);
  if(entry.listeners.size)return;
  if(liveAvatars.get(key)===entry)liveAvatars.delete(key);
  entry.controller.abort();
  if(entry.url)URL.revokeObjectURL(entry.url);
 };
}

export function Avatar({name='',id=0,src,token}) {
 const [image,setImage]=useState(null),protectedFile=/^\/api\/files\/[a-f0-9]{48}$/.test(src||'');
 useEffect(()=>{
  setImage(null);if(!protectedFile||!token)return;
  return subscribeAvatar(src,token,setImage);
 },[src,token,protectedFile]);
 const shown=protectedFile?(image?.src===src&&image.token===token?image.url:null):src;
 return <span className={'avatar tone'+(Math.abs(id)%5)}>{name==='☆'?<Icon name="bookmark"/>:name.trim().split(/\s+/).filter(p=>/[\p{L}\p{N}]/u.test(p[0])).slice(0,2).map(p=>p[0]).join('').toUpperCase()}{shown&&<img key={shown} src={shown} alt="" loading="lazy" referrerPolicy="no-referrer" onError={e=>{e.currentTarget.style.display='none';}}/>}</span>;
}
