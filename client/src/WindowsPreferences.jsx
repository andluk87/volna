import React,{createContext,useContext,useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Icon,Avatar} from './ui';
import Dialog from './Dialog';
import {ProfileContext} from './Profile';
import CallPrivacy from './CallPrivacy';
import {DesktopUpdateSettings} from './Desktop';
import {messageId,request} from './api';
import {themeVariantPatch} from './appearance.mjs';

const Preferences=createContext(null);
const normalize=text=>text.trim().toLocaleLowerCase('ru').replaceAll('ё','е');
const extraIcons={
 account:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0M15.5 9.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M5.5 19a7 5 0 0 1 13 0',
 lock:'M6 10h12q2 0 2 2v7q0 2-2 2H6q-2 0-2-2v-7q0-2 2-2ZM7 10V7a5 5 0 0 1 10 0v3M12 14v3',
 sliders:'M3 5h4m4 0h10M3 12h10m4 0h4M3 19h4m4 0h10M7 3v4M17 10v4M7 17v4',
 battery:'M3 6h15q2 0 2 2v8q0 2-2 2H3q-2 0-2-2V8q0-2 2-2ZM23 10v4M11 8l-3 5h5l-3 4',
 dots:'M12 5v.1M12 12v.1M12 19v.1'
};
function Glyph({name}){
 if(!extraIcons[name])return <Icon name={name}/>;
 return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={name==='dots'?3.5:1.55} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={extraIcons[name]}/></svg>;
}

function Section({title,children}){
 return <section className="wp-section">{title&&<h3>{title}</h3>}{children}</section>;
}
function Check({name,label,disabled=false}){
 const {prefs,save,saving}=useContext(Preferences);
 if(!prefs)return null;
 return <label className="wp-choice"><input type="checkbox" checked={!!prefs[name]} disabled={saving||disabled} onChange={event=>save({[name]:event.target.checked})}/>{label}</label>;
}
function Scale(){
 const {prefs,save,saving}=useContext(Preferences);
 const [value,setValue]=useState(null);
 if(!prefs)return null;
 const percentage=value??Math.round((prefs.systemScale?1:prefs.scale)*100);
 function commit(){
  if(value!==null)save({scale:value/100});
  setValue(null);
 }
 return <Section><Check name="systemScale" label="Масштаб по умолчанию"/>
   <label className="wp-zoom"><input type="range" min="75" max="200" step="5" aria-label="Масштаб интерфейса" disabled={saving||prefs.systemScale} value={percentage} onChange={event=>setValue(+event.target.value)} onPointerUp={commit} onKeyUp={commit} onBlur={commit} onPointerCancel={()=>setValue(null)}/><output>{percentage}%</output></label>
 </Section>;
}
function Advanced({onData}){
 const {prefs,report}=useContext(Preferences);
 const bridge=window.volnaDesktop;
 const restartNeeded=prefs&&bridge.windowFrame&&prefs.systemFrame!==(bridge.windowFrame==='native');
 return <>
  {prefs&&<>
   <Section title="Данные и память">
    {bridge.connectionSettings&&<button className="wp-navigation" onClick={()=>bridge.connectionSettings().catch(()=>report('Не удалось открыть параметры Windows.'))}><Glyph name="sliders"/>Тип соединения<small>Прокси Windows</small></button>}
    <button className="wp-navigation" onClick={onData}><Glyph name="archive"/>Управление памятью устройства</button>
    {bridge.openDownloads&&<button className="wp-navigation" onClick={()=>bridge.openDownloads().catch(()=>report('Не удалось открыть папку загрузок.'))}><Glyph name="folder"/>Загрузки</button>}
   </Section>
   <Section title="Название окна">
    <Check name="showChatTitle" label="Показывать название чата"/>
    <Check name="showUnreadTitle" label="Счётчик непрочитанных сообщений"/>
    <Check name="systemFrame" label="Системная рамка окна"/>
    {restartNeeded&&<><p>Рамка изменится при следующем запуске Волны.</p>{bridge.restart&&<button className="wp-link" onClick={()=>bridge.restart().catch(()=>report('Завершите звонок и дождитесь окончания передачи файлов.'))}>Перезапустить Волну</button>}</>}
   </Section>
   <Section title="Интеграция в систему">
    <Check name="tray" label="Показывать иконку в трее"/>
    <Check name="taskbar" label="Показывать иконку на панели задач" disabled={!prefs.tray}/>
    <Check name="monochrome" label="Использовать монохромную иконку" disabled={!prefs.tray}/>
    {prefs.startupAvailable&&<>
     <Check name="autoStart" label="Запускать Волну при запуске системы" disabled={prefs.startupBlocked}/>
     {prefs.startupBlocked&&<p>Автозапуск отключён в параметрах Windows. Включите Волну в разделе «Приложения → Автозагрузка».</p>}
     <Check name="startMinimized" label="Запускать в свёрнутом виде" disabled={!prefs.tray||!prefs.autoStart}/>
     <p>Сворачивать в трей можно при автозапуске с Windows. При обычном запуске окно откроется сразу.</p>
    </>}
   </Section>
   {typeof prefs.spellcheck==='boolean'&&<Section title="Проверка орфографии">
    <Check name="spellcheck" label="Системная проверка орфографии"/>
   </Section>}
   <Section title="Обновления приложения">
    <Check name="autoUpdate" label="Автоматически проверять обновления"/>
    <Check name="beta" label="Получать бета-версии"/>
   </Section>
  </>}
  <DesktopUpdateSettings/>
  {!prefs&&bridge.connectionSettings&&<Section title="Подключение"><button className="wp-link" onClick={()=>bridge.connectionSettings().catch(()=>report('Не удалось открыть параметры Windows.'))}>Настроить прокси в Windows</button></Section>}
 </>;
}
function Privacy({token}){
 const [settings,setSettings]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[revision,setRevision]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();
  request('/contacts/book',token,undefined,controller.signal).then(result=>{
   setSettings({discovery:result.discovery,presence:result.presence});
   setError('');
  }).catch(e=>{if(e.name!=='AbortError')setError(e.message);});
  return()=>controller.abort();
 },[token,revision]);
 async function update(key,value){
  setBusy(true);
  try{
   await request('/contacts/settings',token,{[key]:value,request_id:messageId()});
   setSettings({...settings,[key]:value});
   setError('');
   window.dispatchEvent(new Event('volna-contacts-updated'));
  }catch(e){setError(e.message);}
  finally{setBusy(false);}
 }
 return <>
  <Section title="Кто может видеть мои данные">
   {settings?[['discovery','Кто может найти меня по номеру'],['presence','Кто видит меня в сети']].map(([key,title])=>
    <label key={key} className="wp-select">{title}
     <select aria-label={title} value={settings[key]||'everyone'} disabled={busy} onChange={event=>update(key,event.target.value)}>
      <option value="everyone">Все</option><option value="contacts">Мои контакты</option><option value="nobody">Никто</option>
     </select>
    </label>):!error&&<p role="status">Загрузка…</p>}
   {error&&<p role="alert">{error} <button className="wp-link" onClick={()=>setRevision(n=>n+1)}>Обновить</button></p>}
  </Section>
  <Section><CallPrivacy token={token}/></Section>
 </>;
}

export function FolderBarSettings(){
 const context=useContext(Preferences);
 if(!context?.onFolderBarChange)return null;
 return <>
 {context.onFolderTagsChange&&<Section>
  <label className="wp-switch">Теги для чатов<input type="checkbox" role="switch" checked={context.folderTags} onChange={event=>context.onFolderTagsChange(event.target.checked)}/></label>
  <p className="wp-help">Названия папок рядом с каждым чатом в списке.</p>
 </Section>}
 <Section title="Расположение вкладок">
  {[['side','Слева от чатов'],['top','Над чатами']].map(([position,label])=>
   <label className="wp-choice" key={position}><input type="radio" name="desktop-folders" checked={context.folderBar===position} onChange={()=>context.onFolderBarChange(position)}/>{label}</label>)}
  {context.onFolderStyleChange&&<>
   <h3>Отображение вкладок</h3>
   {[['auto','По умолчанию'],['labels','Только названия'],['both','Названия и значки'],['icons','Только значки']].map(([value,label])=>
    <label key={value} className="wp-choice"><input type="radio" name="desktop-folder-style" checked={context.folderStyle===value} onChange={()=>context.onFolderStyleChange(value)}/>{label}</label>)}
  </>}
 </Section>
 </>;
}

const variants=[['day','Классика','#9fdf93','#fff'],['light','Дневная','#81cae8','#e0f6ff'],['tinted','Цветная','#485a64','#62accf'],['night','Ночная','#34444e','#66808c']];
const accents=['#3390ec','#57bed9','#4f8747','#c5598a','#b37b44','#9174c3','#b64d4d','#7888a3','#a08d4a'];
export function WindowsThemes({settings,onChange}){
 const {prefs}=useContext(Preferences)||{};
 const system=settings.theme==='system';
 const selected=system?(document.documentElement.dataset.theme==='dark'?'tinted':'light'):settings.themeVariant;
 function choose(id){
  const patch=themeVariantPatch(id);
  if(id==='tinted')patch.backgroundColor='#0e1621';
  if(prefs?.systemAccent)delete patch.accent;
  onChange(patch);
 }
 return <>
  <Section title="Темы">
   <div className="wp-themes" aria-label="Готовые темы">{variants.map(([id,label,paper,bubble])=>
    <button key={id} type="button" aria-pressed={selected===id} onClick={()=>choose(id)}>
     <span style={{'--preview-paper':paper,'--preview-bubble':bubble}}><i/><i/><b/></span>{label}
    </button>)}</div>
   <div className="wp-swatches" aria-label="Акцентный цвет">
    {accents.map(accent=><button key={accent} type="button" aria-label={'Цвет '+accent} title={accent} aria-pressed={settings.accent===accent} disabled={prefs?.systemAccent} onClick={()=>onChange({accent})} style={{'--swatch':accent}}/>)}
    <label title="Свой цвет"><input type="color" aria-label="Свой акцентный цвет" value={settings.accent} disabled={prefs?.systemAccent} onChange={event=>onChange({accent:event.target.value})}/></label>
   </div>
   <Check name="systemAccent" label="Системный цвет акцентов"/>
  </Section>
  <Section title="Настройки темы">
   <label className="wp-select">Смена темы на ночную<select aria-label="Смена темы на ночную" value={settings.theme} onChange={event=>onChange({theme:event.target.value})}>
    <option value="system">Системная</option><option value="light">Светлая</option><option value="dark">Тёмная</option>
   </select></label>
   <label className="wp-select">Семейство шрифтов<select aria-label="Шрифт" value={settings.font} onChange={event=>onChange({font:event.target.value})}>
    <option value="system">По умолчанию</option><option value="neutral">Arial</option><option value="compact">Tahoma</option>
   </select></label>
  </Section>
 </>;
}

export default function WindowsPreferences(props){
 if(window.volnaDesktop?.platform!=='win32'){
  return <Dialog title="Настройки" className="desktop-settings-dialog" onClose={props.onClose}>{props.children}</Dialog>;
 }
 return <SettingsWindow {...props}/>;
}

function SettingsWindow({screen,onClose,onBack,onPage,onAppearancePage,actions,me,token,onTheme,onLogout,demo,online,version,folderBar,onFolderBarChange,folderStyle="auto",onFolderStyleChange,folderTags=false,onFolderTagsChange,children}){
 const bridge=window.volnaDesktop;
 const [prefs,setPrefs]=useState(null),[saving,setSaving]=useState(false),[error,report]=useState('');
 const [section,setSection]=useState(''),[search,setSearch]=useState(false),[query,setQuery]=useState(''),[menu,setMenu]=useState(false);
 const [editProfile,setEditProfile]=useState(false);
 const scroll=useRef(null),lastPosition=useRef(0),frame=useRef(null),overflow=useRef(null);
 const home=screen==='settings'&&!section;
 useEffect(()=>{
  let live=true;
  if(bridge.preferences&&bridge.setPreferences)bridge.preferences().then(value=>{if(live)setPrefs(value);}).catch(()=>{if(live)report('Не удалось прочитать настройки Windows.');});
  const unsubscribe=bridge.onPreferences?.(value=>{if(live)setPrefs(value);});
  return()=>{live=false;unsubscribe?.();};
 },[bridge]);
 async function save(patch){
  setSaving(true);
  try{
   const next=await bridge.setPreferences(patch);
   setPrefs(next);
   report('');
  }catch{report('Не удалось сохранить настройки Windows.');}
  finally{setSaving(false);}
 }
 useLayoutEffect(()=>{
  if(!frame.current.contains(document.activeElement))frame.current.focus({preventScroll:true});
  if(home&&scroll.current)scroll.current.scrollTop=lastPosition.current;
 },[section,screen]);
 useEffect(()=>{
  if(!menu)return;
  const dismiss=event=>{if(!overflow.current?.contains(event.target))setMenu(false);};
  document.addEventListener('pointerdown',dismiss);
  document.addEventListener('focusin',dismiss);
  return()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('focusin',dismiss);};
 },[menu]);
 function back(){
  if(menu){setMenu(false);return;}
  if(section){setSection('');return;}
  if(!home){onBack();return;}
  if(search){setQuery('');setSearch(false);return;}
  onClose();
 }
 function keys(event){
  if(event.defaultPrevented||event.nativeEvent.isComposing||!event.currentTarget.contains(event.target))return;
  if(event.key==='Escape'){
   event.preventDefault();event.stopPropagation();back();
  }else if(home&&event.ctrlKey&&event.code==='KeyF'){
   event.preventDefault();event.stopPropagation();setMenu(false);setSearch(true);
  }
 }
 function open(id,edit=false){
  setEditProfile(id==='profile'&&edit);
  lastPosition.current=scroll.current?.scrollTop||0;
  setMenu(false);
  if(id==='advanced'||id==='privacy'){setSection(id);return;}
  if(id==='appearance'||id==='power'||id==='background'){
   onAppearancePage(id==='appearance'?'main':id);
   onPage('appearance');
  }else if(id==='settings-contacts'){
   actions.find(([icon])=>icon==='group')?.[2]();
  }else onPage(id);
 }
 const entries=[
  ['profile','account','Мой аккаунт','профиль имя фото номер редактировать'],
  ['notifications','bell','Уведомления и звуки','сообщения громкость счётчик расположение оповещения'],
  ['privacy','lock','Конфиденциальность','номер телефона видимость в сети блокировка доступ звонки'],
  ['appearance','chat','Настройки чатов','внешний вид размер текста шрифт оформление цвет тема время'],
  ['folders','folder','Папки чатов','вкладки слева сверху расположение только значки теги названия'],
  ['advanced','sliders','Продвинутые настройки','обновления окно название заголовок иконка трей панель задач подключение прокси запуск автозапуск автозагрузка система свёрнутом загрузки проверка орфографии'],
  ['sound','speaker','Звук и камера','микрофон устройства колонки наушники видео'],
  ['power','battery','Заряд батареи и анимация','энергосбережение'],
  ['data','archive','Данные и хранилище','очистить кэш кеш память файлы'],
  ['settings-contacts','group','Контакты и синхронизация','импорт телефонная книга'],
  ['calls','phone','Звонки','история вызовы'],
  ['background','appearance','Фон для чатов','обои картинка']
 ].filter(([id])=>id!=='advanced'||prefs||bridge.updateState||bridge.connectionSettings);
 const needle=normalize(query);
 const matches=entries.filter(([,,title,hints])=>normalize(title+' '+hints).includes(needle));
 const showScale=!needle||normalize('масштаб интерфейса по умолчанию').includes(needle);
 function row([id,icon,label]){
  return <button className="settings-row" key={id} onClick={()=>open(id)}><Glyph name={icon}/>{label}</button>;
 }
 const title=section==='advanced'?'Продвинутые настройки':section==='privacy'?'Конфиденциальность':'Настройки';
 return <Preferences.Provider value={{prefs,save,saving,report,folderBar,onFolderBarChange,folderStyle,onFolderStyleChange,folderTags,onFolderTagsChange}}>
  <Dialog title="Настройки" className="desktop-settings-dialog wp-dialog" onClose={onClose}>
   <div ref={frame} className="wp-frame" onKeyDown={keys} tabIndex={-1}>
    <div key={section||screen} className={'wp-panel '+(home?'wp-return':'wp-enter')}>
     {screen!=='settings'?<ProfileContext.Provider value={{editing:editProfile,online}}>{children}</ProfileContext.Provider>:
      <aside className="sidebar settings-sidebar" data-screen={section||screen}>
       <header className="sidebar-page-head wp-head">
        {(!home||search)&&<button className="icon-button" aria-label={home?'Закрыть поиск настроек':'Назад к настройкам'} onClick={back}><Glyph name="back"/></button>}
        {home&&search?<input autoFocus aria-label="Поиск по настройкам" value={query} placeholder="Поиск по настройкам" onChange={event=>{lastPosition.current=0;setQuery(event.target.value);}}/>:<h2>{title}</h2>}
        {home&&!search&&<>
         <button className="icon-button" aria-label="Поиск по настройкам" onClick={()=>setSearch(true)}><Glyph name="search"/></button>
         <div ref={overflow} className="wp-overflow">
          <button className="icon-button" aria-label="Действия с аккаунтом" aria-expanded={menu} onClick={()=>setMenu(!menu)}><Glyph name="dots"/></button>
          {menu&&<div className="wp-popup">
           <button onClick={()=>open('profile',true)}><Glyph name="edit"/>Редактировать профиль</button>
           <button onClick={()=>{setMenu(false);onTheme();}}><Glyph name="moon"/>Переключить тему</button>
           <button className="danger" onClick={()=>{setMenu(false);onLogout();}}><Glyph name="logout"/>{demo?'Выйти из демо':'Выйти'}</button>
          </div>}
         </div>
        </>}
       </header>
       <div ref={scroll} className="sidebar-page-scroll">
        {section==='privacy'?<Privacy key={me?.id} token={token}/>:section==='advanced'?<Advanced onData={()=>{setSection('');onPage('data');}}/>:<>
         {!search&&<button className="settings-account" onClick={()=>open('profile')}>
          <Avatar name={me?.name} id={me?.id} src={me?.avatar_url} token={token}/>
          <strong>{me?.name}</strong><small>{demo?'Демонстрация':online?'в сети':'Переподключение…'}</small>
          {me?.username&&<small>@{me.username}</small>}
         </button>}
         {matches.length>0&&<div className="wp-links">{matches.slice(0,9).map(row)}</div>}
         {showScale&&<Scale/>}
         {matches.length>9&&<div className="wp-links">{matches.slice(9).map(row)}</div>}
         {matches.length===0&&!(showScale&&prefs)&&<p className="wp-empty" role="status">Ничего не найдено</p>}
         {!search&&<p className="settings-version">Волна для Windows · {version}</p>}
        </>}
       </div>
      </aside>}
     <button className="icon-button wp-close" aria-label={home?'Назад к чатам':'Закрыть настройки'} title="Закрыть настройки" onClick={onClose}><Glyph name="close"/></button>
    </div>
    {error&&<button className="wp-error" onClick={()=>report('')}><span role="alert">{error}</span><Glyph name="close"/></button>}
   </div>
  </Dialog>
 </Preferences.Provider>;
}
