import {useEffect} from 'react';
import {messageMenuContains} from './message-popup.mjs';
const selector='details.app-menu[open],details.chat-actions[open],details.message-actions[open],details.attach-menu[open]';
export default function usePopupMenus(){
 useEffect(()=>{
  const outside=e=>{for(const menu of document.querySelectorAll(selector))if(!messageMenuContains(menu,e.target))menu.removeAttribute('open');};
  const escape=e=>{if(e.key!=='Escape')return;const menus=[...document.querySelectorAll(selector)];if(!menus.length)return;e.preventDefault();e.stopPropagation();const last=menus.at(-1);for(const menu of menus)menu.removeAttribute('open');last.querySelector('summary')?.focus();};
  document.addEventListener('pointerdown',outside,true);document.addEventListener('contextmenu',outside,true);document.addEventListener('keydown',escape,true);
  return()=>{document.removeEventListener('pointerdown',outside,true);document.removeEventListener('contextmenu',outside,true);document.removeEventListener('keydown',escape,true);};
 },[]);
}
