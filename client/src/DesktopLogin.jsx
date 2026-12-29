import React,{useEffect,useRef,useState} from 'react';
import {API,request,messageId} from './api';
import {qrSvgPath} from './qr-code.mjs';
import {useAppearance} from './Appearance.jsx';
import {themeVariantPatch} from './appearance.mjs';
import Dialog from './Dialog';
import {Icon} from './ui';
import {version} from '../package.json';
import {desktopDefaults,desktopPhone,loginCountries,loginSecret,splitDesktopNumber} from './desktop-login.mjs';
import VolnaCoast from './VolnaCoast';
import './desktop-login.css';
const words={ru:{settings:'Настройки',welcome:'Волна для Windows',intro:'Отсканируйте QR-код с телефона или войдите по номеру, чтобы продолжить общение.',begin:'Начать общение',back:'Назад',scan:'Сканируйте с телефона',steps:['Запустите Волну на телефоне','Откройте Настройки → Безопасность → Сканировать QR','Сканируйте этот код для авторизации'],byPhone:'Вход по номеру телефона',byQr:'Быстрый вход по QR-коду',phone:'Ваш номер телефона',phoneHint:'Проверьте код страны и введите свой номер телефона.',country:'Страна',codeCountry:'Код страны',number:'Номер телефона',next:'Продолжить',code:'Код входа',codeHint:'Проверьте чат «Волна — служебные уведомления» на устройстве, где вы уже вошли в Волну.',codeWarning:'Код нужен только для входа в Волну на этом компьютере. Никому его не сообщайте.',change:'Изменить номер',resend:'Запросить новый код',expired:'Код больше не действует. Запросите новый.',badPhone:'Введите номер с кодом страны, например +7 900 123-45-67.',badCode:'Введите шесть цифр из служебного сообщения.',qrWait:'Готовим QR-код…',qrFailed:'Не удалось получить QR-код',network:'Проверьте подключение и повторите попытку.',qrExpired:'Время действия QR-кода истекло',qrRejected:'Вход отклонён на телефоне',qrScanned:'Подтвердите вход на телефоне',qrRefresh:'Обновить QR-код',help:'Если вы ещё не вошли в Волну, сначала войдите или зарегистрируйтесь в приложении на телефоне.',continue:'Завершаем вход…',tryAgain:'Повторить вход',language:'Язык входа',connection:'Тип подключения',systemConnection:'Системные настройки',autoUpdate:'Обновлять автоматически',beta:'Устанавливать бета-версии',check:'Проверить наличие обновлений',tray:'Показывать иконку в трее',mono:'Использовать монохромную иконку',taskbar:'Показывать иконку на панели задач',frame:'Системная рамка окна',frameHint:'Изменение рамки применяется после перезапуска приложения.',restart:'Перезапустить приложение',scale:'Масштаб по умолчанию',accent:'Использовать системный цвет акцентов',about:'О Волне',themes:['Классика','Дневная','Цветная','Ночная'],valid:'Код действует ещё',seconds:'с',version:'Версия'},en:{settings:'Settings',welcome:'Volna for Windows',intro:'Scan a QR code with your phone or sign in with your phone number to continue your conversations.',begin:'Start messaging',back:'Back',scan:'Scan from your phone',steps:['Open Volna on your phone','Go to Settings → Security → Scan QR','Scan this code to sign in'],byPhone:'Log in using your phone number',byQr:'Quick log in using QR code',phone:'Your phone number',phoneHint:'Confirm your country code and enter your phone number.',country:'Country',codeCountry:'Country code',number:'Phone number',next:'Continue',code:'Login code',codeHint:'Check “Volna — service notifications” on a device where you are already signed in.',codeWarning:'This code is only for logging in to Volna on this computer. Never share it.',change:'Change number',resend:'Request a new code',expired:'This code has expired. Request a new one.',badPhone:'Enter a phone number with a country code, such as +7 900 123-45-67.',badCode:'Enter the six digits from the service message.',qrWait:'Preparing QR code…',qrFailed:'Could not load QR code',network:'Check your connection and try again.',qrExpired:'QR code expired',qrRejected:'Login declined on your phone',qrScanned:'Confirm login on your phone',qrRefresh:'Refresh QR code',help:'If you are not signed in to Volna yet, sign in or register on your phone first.',continue:'Completing login…',tryAgain:'Try logging in again',language:'Login language',connection:'Connection',systemConnection:'System settings',autoUpdate:'Update automatically',beta:'Install beta versions',check:'Check for updates',tray:'Show tray icon',mono:'Use monochrome tray icon',taskbar:'Show taskbar icon',frame:'Use system window frame',frameHint:'Restart the app to apply the window frame change.',restart:'Restart application',scale:'Default scale',accent:'Use system accent colour',about:'About Volna',themes:['Classic','Day','Tinted','Night'],valid:'Code expires in',seconds:'s',version:'Version'}};
export default function DesktopLogin(props){return props.appearance?<DesktopLoginView {...props}/>:<StandaloneLogin {...props}/>;}
function StandaloneLogin(props){const [appearance,onAppearance]=useAppearance();return <DesktopLoginView {...props} appearance={appearance} onAppearance={onAppearance}/>;}
const loginRequest=(path,data,signal)=>request('/auth/'+path,'',data,AbortSignal.any([signal,AbortSignal.timeout(20000)]));
const loginError=(e,t)=>e.status&&e.message?e.message:t.network;
function DesktopLoginView({onSession,appearance,onAppearance,accountChoices}){
 const bridge=window.volnaDesktop,[prefs,setPrefs]=useState(desktopDefaults),[page,setPage]=useState('welcome'),[settings,setSettings]=useState(false),[error,setError]=useState(''),[busy,setBusy]=useState(false),[qr,setQr]=useState(null),[qrStatus,setQrStatus]=useState('pending'),[qrAttempt,setQrAttempt]=useState(0),[country,setCountry]=useState('RU'),[prefix,setPrefix]=useState('7'),[number,setNumber]=useState(''),[code,setCode]=useState(''),[challenge,setChallenge]=useState(null),[tick,setTick]=useState(Date.now()),[issued,setIssued]=useState(false),[requestRetry,setRequestRetry]=useState(null);
 const [preferencesError,setPreferencesError]=useState(''),[qrRetryAt,setQrRetryAt]=useState(0);
 const preferenceVersion=useRef(0);
 const t=words[prefs.language]||words.ru,active=useRef(true),controller=useRef(null),current=useRef(null),received=useRef(null),pendingRequest=useRef(null),sequence=useRef(0);
 useEffect(()=>{active.current=true;const version=++preferenceVersion.current;bridge?.preferences?.().then(value=>{if(active.current&&version===preferenceVersion.current)setPrefs({...desktopDefaults,...value});}).catch(()=>{});return()=>{active.current=false;controller.current?.abort();const value=current.current;if(value)request('/auth/desktop/cancel','',{challenge_id:value.challenge_id,client_secret:value.secret}).catch(()=>{});};},[]);

 useEffect(()=>{const timer=setInterval(()=>setTick(Date.now()),1000);return()=>clearInterval(timer);},[]);
 const finish=async value=>{
  received.current=value;current.current=null;setIssued(true);setBusy(true);setError('');
  try{await onSession(value);}
  catch(e){if(active.current&&received.current===value){setError(e.message||t.tryAgain);setBusy(false);}}
 };
 useEffect(()=>{
  if(page!=='qr')return;
  const abort=new AbortController(),{signal}=abort;
  let timer;
  setQr(null);setQrStatus('pending');setError('');
  if(qrRetryAt>Date.now()){setQrStatus('error');return;}
  async function start(){
   try{
    const value=await loginRequest('qr/request',{platform:'windows'},signal);
    if(signal.aborted)return;
    const deadline=Date.now()+value.expires_in*1000;
    setQr({...value,deadline});setTick(Date.now());
    async function poll(){
     if(signal.aborted)return;
     if(Date.now()>=deadline){setQrStatus('expired');setError('');return;}
     try{
      const result=await loginRequest('qr/poll',{id:value.id,poll_token:value.poll_token},signal);
      if(signal.aborted)return;
      setError('');setQrStatus(result.status);
      if(result.token){await finish(result);return;}
      if(['used','expired','rejected'].includes(result.status))return;
      timer=setTimeout(poll,result.status==='scanned'?400:1000);
     }catch(e){
      if(signal.aborted)return;
      if(e.status===404||e.status===410){setQrStatus('expired');setError('');return;}
      setError(loginError(e,t));
      timer=setTimeout(poll,e.status===429?e.retryAfterMs||60000:3000);
     }
    }
    await poll();
   }catch(e){
    if(signal.aborted)return;
    setQrStatus('error');setError(loginError(e,t));
    if(e.status===429)setQrRetryAt(Date.now()+(e.retryAfterMs||60000));
   }
  }
  start();
  return()=>{abort.abort();clearTimeout(timer);};
 },[page,qrAttempt,onSession]);
 const refreshQr=()=>{if(Date.now()>=qrRetryAt)setQrAttempt(x=>x+1);};
 const openSettings=()=>{setPreferencesError('');setSettings(true);};
 const closeSettings=()=>{setPreferencesError('');setSettings(false);};
 const update=async patch=>{
  const version=++preferenceVersion.current;
  setPreferencesError('');
  try{const value=await bridge.setPreferences(patch);if(active.current&&version===preferenceVersion.current)setPrefs({...desktopDefaults,...value});}
  catch(e){if(active.current&&version===preferenceVersion.current)setPreferencesError(e.message);}
 };
 const navigate=target=>{
  sequence.current++;controller.current?.abort();controller.current=null;
  setBusy(false);setError('');setPreferencesError('');pendingRequest.current=null;
  if(current.current&&target!=='code'){
   const value=current.current;
   request('/auth/desktop/cancel','',{challenge_id:value.challenge_id,client_secret:value.secret}).catch(()=>{});
  }
  current.current=null;setChallenge(null);setCode('');
  received.current=null;setIssued(false);setPage(target);
 };
 const changeNumber=e=>{
  const next=splitDesktopNumber(e.target.value,country);
  if(next.country){setCountry(next.country);setPrefix(next.prefix);}
  setNumber(next.number);setError('');
 };
 const phone=React.useMemo(()=>{
  try{return desktopPhone(prefix,number);}catch{return '';}
 },[prefix,number]);
 const requestRetryAt=requestRetry?.phone===phone?requestRetry.until:0;
 async function sendCode(e){
  e?.preventDefault();
  if(busy||Date.now()<requestRetryAt)return;
  if(!phone){setError(t.badPhone);return;}
  const serial=++sequence.current,abort=new AbortController();
  controller.current?.abort();controller.current=abort;setBusy(true);setError('');
  // A retry after a lost response must retrieve the original challenge.
  const pending=pendingRequest.current?.phone===phone?pendingRequest.current:{phone,secret:loginSecret(),requestId:messageId()};
  pendingRequest.current=pending;
  const {secret,requestId}=pending;
  try{
   const value=await loginRequest('desktop/request',{phone,client_secret:secret,request_id:requestId},abort.signal);
   if(!active.current||serial!==sequence.current)return;
   const now=Date.now();
   const item={...value,secret,phone,deadline:now+value.expires_in*1000,resendAt:now+Math.max(0,value.resend_available_at-value.server_time)};
   pendingRequest.current=null;current.current=item;setChallenge(item);setTick(now);setCode('');setPage('code');
  }catch(e){
   if(abort.signal.aborted||!active.current||serial!==sequence.current)return;
   setError(loginError(e,t));
   if(e.status===410)pendingRequest.current=null;
   if(e.status===429){
    const until=Date.now()+(e.retryAfterMs||60000);
    setRequestRetry({phone,until});setChallenge(old=>old?{...old,resendAt:until}:old);
   }
  }finally{if(active.current&&serial===sequence.current)setBusy(false);}
 }
 async function verify(e){
  e.preventDefault();
  if(busy)return;
  if(received.current){await finish(received.current);return;}
  if(!challenge||Date.now()>=challenge.deadline){setTick(Date.now());setError('');return;}
  if(!/^\d{6}$/.test(code)){setError(t.badCode);return;}
  const value=current.current;
  if(!value)return;
  const serial=++sequence.current,abort=new AbortController();
  controller.current=abort;setBusy(true);setError('');
  try{
   const result=await loginRequest('desktop/verify',{challenge_id:value.challenge_id,client_secret:value.secret,code},abort.signal);
   if(active.current&&serial===sequence.current)await finish(result);
  }catch(e){
   if(abort.signal.aborted||!active.current||serial!==sequence.current)return;
   setError(loginError(e,t));
   if(e.status===410||e.code==='ATTEMPTS_EXCEEDED'||e.code==='CHALLENGE_UNAVAILABLE')setChallenge(old=>old?{...old,deadline:0}:old);
  }finally{if(active.current&&serial===sequence.current)setBusy(false);}
 }
 const remaining=challenge?Math.max(0,Math.ceil((challenge.deadline-tick)/1000)):0,resend=challenge?Math.max(0,Math.ceil((challenge.resendAt-tick)/1000)):0;
 const validQr=qr&&qr.deadline>tick&&!issued&&!['expired','rejected','used'].includes(qrStatus);
 const canRefreshQr=!validQr&&!issued&&(!!qr||qrStatus==='error');
 const qrMessage=issued?t.continue:qrStatus==='error'?t.qrFailed:qrStatus==='rejected'?t.qrRejected:qr?t.qrExpired:t.qrWait;
 const qrHint=validQr?(qrStatus==='scanned'?t.qrScanned:`${Math.ceil((qr.deadline-tick)/1000)} ${t.seconds}`):qrRetryAt>tick?`${Math.ceil((qrRetryAt-tick)/1000)} ${t.seconds}`:'';

 return <><main className={'desktop-login desktop-login-'+page}>
 <div className="desktop-login-art"><VolnaCoast/></div>
 <div className="desktop-login-pane">
  <header className="desktop-login-nav">
   {page!=='welcome'?<button type="button" className="icon-button" aria-label={t.back} onClick={()=>navigate(page==='code'?'phone':'welcome')}><Icon name="back"/></button>:<span/>}
   <button type="button" className="login-link" onClick={openSettings}><Icon name="settings"/>{t.settings}</button>
  </header>
  <div className="desktop-login-body">
   {page==='welcome'&&<section className="desktop-welcome-content">
    <img className="desktop-login-logo" src="./icons/icon-192.png" width="82" height="82" alt=""/>
    <h1>{t.welcome}</h1>
    <p>{t.intro}</p>
    <button className="login-primary" title={t.byQr} onClick={()=>navigate('qr')}>
     <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinejoin="round"><path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 13v5h3v3m1-8v2h3m-1 3v3h2M6 6h1v1H6zm11 0h1v1h-1zM6 17h1v1H6z"/></svg>
     {t.begin}
    </button>
    <button type="button" className="login-secondary" onClick={()=>navigate('phone')}><Icon name="phone"/>{t.byPhone}</button>
    <button className="login-link language-link" onClick={()=>update({language:prefs.language==='ru'?'en':'ru'})}>{prefs.language==='ru'?'Continue in English':'Продолжить на русском'}</button>
   </section>}
 {page==='qr'?<section className="desktop-qr-content"><div className="desktop-qr-code">{validQr?<svg viewBox="0 0 45 45" role="img" aria-label="QR-код входа VLN" shapeRendering="crispEdges"><rect width="45" height="45" fill="white"/><path d={qrSvgPath(qr.qr_text)} fill="#101820"/></svg>:<p role="status">{qrMessage}</p>}</div><h1>{t.scan}</h1><ol>{t.steps.map(step=><li key={step}>{step}</li>)}</ol><p role="status" className="login-status">{qrHint}</p>{canRefreshQr&&<button className="login-link" disabled={qrRetryAt>tick} onClick={refreshQr}>{t.qrRefresh}</button>}<button className="login-link" onClick={()=>navigate('phone')}>{t.byPhone}</button>{issued&&!busy&&<button className="login-primary" onClick={()=>finish(received.current)}>{t.tryAgain}</button>}</section>:null}
 {page==='phone'?<form className="desktop-phone-content" onSubmit={sendCode}><h1>{t.phone}</h1><p>{t.phoneHint}</p><label className="login-country"><span className="sr-only">{t.country}</span><select aria-label={t.country} disabled={busy} value={country} onChange={e=>{const id=e.target.value;setCountry(id);setError('');if(id!=='other')setPrefix(loginCountries.find(x=>x[0]===id)[1]);}}>{loginCountries.map(([id])=><option key={id} value={id}>{new Intl.DisplayNames([prefs.language],{type:'region'}).of(id)}</option>)}<option value="other">{prefs.language==='ru'?'Другая страна':'Other country'}</option></select></label><div className="login-phone-fields"><label><span className="sr-only">{t.codeCountry}</span><input aria-label={t.codeCountry} disabled={busy} inputMode="tel" value={'+'+prefix} maxLength={5} onChange={e=>{setCountry('other');setError('');setPrefix(e.target.value.replace(/\D/g,''));}}/></label><label><span className="sr-only">{t.number}</span><input autoFocus aria-label={t.number} disabled={busy} inputMode="tel" autoComplete="tel-national" placeholder="___ ___ ____" value={number} maxLength={22} onChange={changeNumber}/></label></div><button className="login-primary" disabled={busy||requestRetryAt>tick}>{busy?t.continue:requestRetryAt>tick?`${t.next} · ${Math.ceil((requestRetryAt-tick)/1000)} ${t.seconds}`:t.next}</button><button type="button" className="login-link language-link" onClick={()=>update({language:prefs.language==='ru'?'en':'ru'})}>{prefs.language==='ru'?'Continue in English':'Продолжить на русском'}</button><button type="button" className="login-link" onClick={()=>navigate('qr')}>{t.byQr}</button><small className="login-help">{t.help}</small></form>:null}
 {page==='code'?<form className="desktop-code-content" onSubmit={verify}><div className="login-code-mark" aria-hidden="true"><Icon name="chat"/></div><h1>{challenge?.phone}</h1><button type="button" className="login-link" onClick={()=>navigate('phone')}>{t.change}</button><p>{t.codeHint}</p><label><span className="sr-only">{t.code}</span><input key={challenge?.challenge_id} autoFocus aria-label={t.code} className="login-code-input" autoComplete="one-time-code" inputMode="numeric" maxLength={6} placeholder="000000" value={code} disabled={issued||remaining===0} onChange={e=>{setError('');setCode(e.target.value.replace(/\D/g,'').slice(0,6));}} onPaste={e=>{const digits=e.clipboardData.getData('text').replace(/[\s-]/g,'');if(/^\d{6}$/.test(digits)){e.preventDefault();setError('');setCode(digits);}}}/></label><p className="login-code-warning">{t.codeWarning}</p><button className="login-primary" disabled={busy||!issued&&remaining===0}>{busy?t.continue:issued?t.tryAgain:t.next}</button><p role="status" className="login-status">{issued?'':remaining?`${t.valid} ${Math.floor(remaining/60)}:${String(remaining%60).padStart(2,'0')}`:t.expired}</p><button type="button" className="login-link" disabled={busy||resend>0||issued} onClick={sendCode}>{t.resend}{resend>0?` · ${resend} ${t.seconds}`:''}</button></form>:null}
 {(error||preferencesError)&&!settings&&<p role="alert" className="desktop-login-error">{error||preferencesError}</p>}{accountChoices&&<div className="desktop-login-accounts">{accountChoices}</div>}
  </div>
 </div>
 </main>{settings&&<DesktopLoginSettings preferencesError={preferencesError} t={t} prefs={prefs} update={update} appearance={appearance} onAppearance={onAppearance} onClose={closeSettings} bridge={bridge}/>}</>;
}
function DesktopLoginSettings({preferencesError,t,prefs,update,appearance,onAppearance,onClose,bridge}){
 const [state,setState]=useState(null),[error,setError]=useState(''),[pending,setPending]=useState(false);useEffect(()=>{let active=true;bridge.updateState?.().then(value=>{if(active)setState(value);}).catch(()=>{});const stop=bridge.onUpdate?.(value=>setState(value));return()=>{active=false;stop?.();};},[]);
 const toggle=(label,key,disabled=false)=><label className="login-setting-row" key={key}><span>{label}</span><input type="checkbox" role="switch" checked={!!prefs[key]} disabled={disabled} onChange={e=>update({[key]:e.target.checked})}/></label>;
 const run=async action=>{setError('');setPending(true);try{const value=await action();if(value?.status)setState(value);}catch(e){setError(e.message);}finally{setPending(false);}};
 return <Dialog title={t.settings} closeLabel={prefs.language==='ru'?'Закрыть Настройки':'Close settings'} onClose={onClose} className="desktop-login-settings"><section><label className="login-setting-row"><span>{t.language}</span><select aria-label={t.language} value={prefs.language} onChange={e=>update({language:e.target.value})}><option value="ru">Русский</option><option value="en">English</option></select></label><button className="login-setting-row" onClick={()=>run(()=>bridge.connectionSettings())}><span>{t.connection}</span><small>{t.systemConnection}</small></button></section><section>{toggle(t.autoUpdate,'autoUpdate')}<small className="login-setting-version">{t.version} {prefs.version||version}</small>{toggle(t.beta,'beta')}<button className="login-setting-row" disabled={pending} onClick={()=>run(()=>bridge.checkUpdates())}>{t.check}</button>{state?.message&&<p className="login-settings-status" role="status">{state.message}{state.status==='downloading'?` ${Math.round(state.percent||0)}%`:''}</p>}{state?.status==='ready'&&<button className="login-primary" onClick={()=>run(()=>bridge.update())}>{prefs.language==='ru'?'Установить обновление':'Install update'}</button>}</section><section>{toggle(t.tray,'tray')}{toggle(t.mono,'monochrome',!prefs.tray)}{toggle(t.taskbar,'taskbar')}{toggle(t.frame,'systemFrame')}<small className="login-setting-version">{t.frameHint}</small><button className="login-link login-restart" onClick={()=>run(()=>bridge.restart())}>{t.restart}</button></section><section>{toggle(t.scale,'systemScale')}<label className="login-scale"><input aria-label={prefs.language==='ru'?'Масштаб интерфейса':'Interface scale'} type="range" min="75" max="200" step="5" value={Math.round((prefs.systemScale?1:prefs.scale)*100)} onChange={e=>update({systemScale:false,scale:Number(e.target.value)/100})}/><span>{Math.round((prefs.systemScale?1:prefs.scale)*100)}%</span></label><div className="login-theme-cards">{['day','light','tinted','night'].map((id,i)=><button type="button" aria-label={t.themes[i]} aria-pressed={appearance.themeVariant===id} className={'login-theme-card theme-'+id} key={id} onClick={()=>onAppearance(themeVariantPatch(id))}><span className="login-theme-preview"><i/><i/><b/></span><span>{t.themes[i]}</span></button>)}</div><div className="login-accent-colors">{['#5288c1','#4bb4d9','#52875b','#ae6389','#bb8754','#9279b8','#c75b52','#768b9d','#a58a4a'].map(color=><button key={color} type="button" aria-label={color} aria-pressed={appearance.accent===color} style={{background:color}} onClick={()=>{update({systemAccent:false});onAppearance({accent:color});}}/>)}<input type="color" aria-label={prefs.language==='ru'?'Другой цвет акцента':'Custom accent colour'} value={appearance.accent} onChange={e=>{update({systemAccent:false});onAppearance({accent:e.target.value});}}/></div>{toggle(t.accent,'systemAccent')}</section><section><a href={API+'/'} target="_blank" rel="noopener noreferrer">{t.about}</a></section>{(error||preferencesError)&&<p role="alert" className="desktop-login-error">{error||preferencesError}</p>}</Dialog>;
}
