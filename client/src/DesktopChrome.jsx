import React,{useEffect,useLayoutEffect,useState} from 'react';
import {notificationUnreadCount} from './desktop-notifications.mjs';

// The native title and our draggable overlay must agree, including after logout.
export function useWindowTitle({chats,chat,token,desktopNotifications}){
 const bridge=window.volnaDesktop,windows=bridge?.platform==='win32';
 const [prefs,setPrefs]=useState(null);
 useEffect(()=>{
  if(!windows)return;
  let live=true;
  const sync=value=>{if(live)setPrefs(value);};
  bridge.preferences?.().then(sync).catch(()=>{});
  const unsubscribe=bridge.onPreferences?.(sync);
  return()=>{live=false;unsubscribe?.();};
 },[bridge,windows]);
 useLayoutEffect(()=>{
  if(!windows){
   const count=chats.reduce((sum,c)=>sum+(!c.archived&&!c.parent_id?Number(c.unread||0):0),0);
   document.title=!token&&!bridge&&location.pathname==='/'?'Volna — мессенджер':count?'('+count+') VLN':'VLN';
   return;
  }
  const count=token&&prefs?.showUnreadTitle!==false?notificationUnreadCount(chats.filter(c=>!c.archived),desktopNotifications):0;
  const name=token&&prefs?.showChatTitle&&chat?.name?chat.name.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,128):'';
  document.title=(count?'('+count+') ':'')+(name?name+' — ':'')+'Волна';
 },[windows,bridge,token,chats,chat?.name,prefs,desktopNotifications]);
 useLayoutEffect(()=>()=>{if(windows)document.title='Волна';},[windows]);
}
export default function DesktopChrome(){
 const [title,setTitle]=useState('Волна');
 const bridge=window.volnaDesktop,overlay=bridge?.windowFrame==='overlay';
 useEffect(()=>{
  if(!overlay)return;
  const root=document.documentElement;
  const sync=()=>bridge.setWindowTheme?.(root.dataset.theme==='light'?'light':'dark')?.catch(()=>{});
  sync();const observer=new MutationObserver(sync);observer.observe(root,{attributes:true,attributeFilter:['data-theme']});
  const track=()=>setTitle(document.title||'Волна');
  const current=new MutationObserver(track);
  current.observe(document.querySelector('title')||document.head,{childList:true,subtree:true,characterData:true});
  track();
  return()=>{observer.disconnect();current.disconnect();};
 },[bridge,overlay]);
 return overlay?<div className="desktop-titlebar" aria-hidden="true"><img src="./icons/icon-192.png" alt=""/><span>{title}</span></div>:null;
}
