import React from 'react';
import {Icon} from './ui';

export default function DesktopWelcome({onSearch,onContacts}){
 return <section className="desktop-welcome" aria-label="Начало общения">
  <div className="welcome-prompt">
   <h1>Выберите, кому хотели бы написать</h1>
   <div className="desktop-welcome-actions">
    <button type="button" onClick={onSearch}><Icon name="search"/>Поиск<kbd>Ctrl K</kbd></button>
    <button type="button" onClick={onContacts}><Icon name="group"/>Контакты</button>
   </div>
  </div>
 </section>;
}
