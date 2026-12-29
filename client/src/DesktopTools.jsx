import React from 'react';
import Dialog from './Dialog';
import {Icon} from './ui';

export function DesktopShortcuts({onClose,ctrlEnter,onCtrlEnter}){
 const shortcuts=[
  ['Поиск в переписке','Ctrl + F'],['Поиск чатов','Ctrl + K'],['Предыдущий или следующий чат','Alt + ↑ / ↓'],
  ['Ответить на сообщение','Ctrl + ↑ / ↓'],['Изменить своё последнее сообщение','↑'],
  ['К последним сообщениям','Ctrl + End'],['Новая строка','Shift + Enter'],
  ['Жирный текст','Ctrl + B'],['Курсив','Ctrl + I'],['Подчёркнутый текст','Ctrl + U'],
  ['Закрыть панель или чат','Esc'],['Настройки','Ctrl + ,'],['Сочетания клавиш','Ctrl + /']
 ];
 return <Dialog title="Сочетания клавиш" className="desktop-shortcuts" onClose={onClose}>
  <fieldset><legend>Отправка сообщения</legend>
   {[false,true].map(value=><label key={String(value)}><input type="radio" name="send-mode" checked={value===ctrlEnter} onChange={()=>onCtrlEnter(value)}/>{value?'Ctrl + Enter':'Enter'}</label>)}
  </fieldset>
  <dl>{shortcuts.map(([name,keys])=><div key={name}><dt>{name}</dt><dd><kbd>{keys}</kbd></dd></div>)}</dl>
 </Dialog>;
}

export function DesktopDropTarget({images,asFile}){
 return <div className="desktop-drop" aria-hidden="true">
  <div className={asFile?'active':''}><Icon name="clip"/><strong>Отправить файлом</strong><span>В исходном качестве</span></div>
  {images&&<div className={!asFile?'active':''}><Icon name="photo"/><strong>Отправить как фото</strong><span>С оптимизацией размера</span></div>}
 </div>;
}

export function InfoToggle({open,onClick}){
 return <button type="button" className="icon-button desktop-info-toggle" aria-label="Боковая панель чата" title={open?'Закрыть сведения':'Открыть сведения'} aria-expanded={open} onClick={onClick}>
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"><rect x="2.5" y="4" width="19" height="16" rx="2"/><path d="M15 5v14"/>{open&&<path d="M16 5h4v14h-4z" fill="currentColor" stroke="none"/>}</svg>
 </button>;
}
