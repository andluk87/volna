import React from 'react';
import {Icon} from './ui';
import VolnaCoast from './VolnaCoast';

export default function DesktopWelcome({onSearch,onContacts}){
 return <section className="desktop-welcome" aria-label="Начало общения">
  <div className="desktop-welcome-island"><VolnaCoast compact/></div>
  <h1>Выберите чат</h1>
  <p>Откройте переписку слева или найдите собеседника.</p>
  <div className="desktop-welcome-actions">
   <button type="button" onClick={onSearch}><Icon name="search"/>Поиск<kbd>Ctrl K</kbd></button>
   <button type="button" onClick={onContacts}><Icon name="group"/>Контакты</button>
  </div>
 </section>;
}
