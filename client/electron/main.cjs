const {desktopPreferences,startupItem,launchInTray}=require('./desktop-preferences.cjs');
const {monochromeTray}=require('./monochrome-tray.cjs');
const {createSessionLog}=require('./session-log.cjs');
const {photoPayload}=require('./photo-files.cjs');
const {downloadHistory}=require('./download-history.cjs');
const {mediaFullscreen}=require('./media-fullscreen.cjs');
const {windowChromeOptions,applyWindowChrome,applyWindowZoom}=require('./window-chrome.cjs');
const {mediaPermissions}=require('./media-permissions.cjs');
const {app,BrowserWindow,protocol,net,session,dialog,ipcMain,shell,Tray,Menu,Notification,desktopCapturer,safeStorage,screen,powerMonitor,nativeImage,nativeTheme,systemPreferences}=require('electron');
const {unreadOverlay}=require('./unread-overlay.cjs');
const {systemFocusState}=require('./focus-assist.cjs');
const {notificationState}=require('./notification-state.cjs');
const {createNotificationWindow}=require('./notification-window.cjs');
const {ignoredSpelling}=require('./ignored-spelling.cjs');
const path=require('node:path'),fs=require('node:fs'),{pathToFileURL}=require('node:url');
const {invitationCode,trustedRenderer,externalURL,validateConfig,rendererFile}=require('./desktop-core.cjs');
const {windowGeometry,fitWindow,watchDisplays,readWindowState,trackWindowState,showWindowWhenReady,trackWindowLifetime,interceptDeferredUpdate,desktopShortcut}=require('./window-state.cjs');
const {createUpdates}=require('./updates.cjs');const {createSessionStore,createSessionRefresh}=require('./session-store.cjs');const {pickScreen}=require('./screen-picker.cjs');
// Preserve the existing profile, permissions and session when the display name changes.
app.setPath('userData',path.join(app.getPath('appData'),'Volna'));
app.setName('VLN');
protocol.registerSchemesAsPrivileged([{scheme:'app',privileges:{standard:true,secure:true,supportFetchAPI:true,stream:true}}]);
app.commandLine.appendSwitch('autoplay-policy','no-user-gesture-required');
const overlayWindows=new WeakSet();let preferenceStore,desktopSettings;
let publishPreferences=()=>{};
const documents=downloadHistory({showItemInFolder:file=>shell.showItemInFolder(file)});
const appWindows=new Set(),editorFocus=new WeakMap(),transfers=new Set();
let messageToasts,pendingInvite=null,desktopReady=false;
function openInvitation(url){const code=invitationCode(url,config?.apiBase);if(!code)return false;pendingInvite=code;if(desktopReady){show();if(!win.webContents.isLoading())win.webContents.send('desktop:invite',code);}return true;}

let win,tray,quitting=false,config,updates,sessionRefresh,activeCall=false,lastIncoming='',callNotification,spellingDictionary,selectedAccountId=null;
const show=()=>{if(!win||win.isDestroyed())createWindow();if(win.isMinimized())win.restore();win.show();win.focus();win.flashFrame(false);};
const desktopZoom=()=>desktopSettings?.systemScale===false?desktopSettings.scale:1;
function createWindow(chatId=null,accountId=null,startInTray=false){
 const secondary=chatId!==null;
 const stateFile=path.join(app.getPath('userData'),'window-state.json'),saved=readWindowState(stateFile);
 const window=new BrowserWindow({...windowGeometry(saved,screen),...(desktopSettings?.systemFrame?{}:windowChromeOptions(process.platform,desktopZoom())),title:'VLN',backgroundColor:'#17212b',autoHideMenuBar:true,show:false,icon:path.join(app.getAppPath(),'dist/icons/icon-192.png'),webPreferences:{preload:path.join(__dirname,'preload.cjs'),nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false,spellcheck:true,additionalArguments:[...(secondary?['--volna-chat-window']:[]),...(desktopSettings?.systemFrame?['--volna-system-frame']:[])]}});
 const contents=window.webContents;
 if(!desktopSettings?.systemFrame&&process.platform==='win32')overlayWindows.add(window);
 window.setSkipTaskbar(desktopSettings?.taskbar===false);
 contents.setZoomFactor(desktopZoom());
 contents.on('did-finish-load',()=>contents.setZoomFactor(desktopZoom()));
 if(!secondary){win=window;trackWindowState(window,stateFile);}
 trackWindowLifetime(window,{main:win,windows:appWindows,hasTray:()=>!!tray,isQuitting:()=>quitting,quit:()=>app.quit()});
 window.on('closed',()=>{transfers.delete(contents);documents.forget(contents);});
 contents.on('did-navigate',()=>documents.forget(contents));
 contents.on('render-process-gone',()=>documents.forget(contents));
 for(const event of ['restore','unmaximize','leave-full-screen'])window.on(event,()=>fitWindow(window,screen));
 window.on('focus',()=>window.flashFrame(false));
 if(!startInTray)showWindowWhenReady(window,!secondary&&saved.maximized===true);
 else if(saved.maximized)window.once('show',()=>window.maximize());
 window.webContents.on('before-input-event',(event,input)=>{const shortcut=desktopShortcut(input);if(!shortcut||editorFocus.get(window.webContents)&&shortcut==='search')return;event.preventDefault();if(shortcut==='close')window.close();else window.webContents.send('desktop:shortcut',shortcut);});const external=url=>{if(openInvitation(url))return;const target=externalURL(url);if(target)shell.openExternal(target).catch(()=>{});};
 window.webContents.on('context-menu',(_event,params)=>{
  if(!params.isEditable||!trustedRenderer(window.webContents.getURL()))return;
  const editingComposer=editorFocus.get(window.webContents),flags=params.editFlags||{},formatting=[['bold','Жирный','CmdOrCtrl+B'],['italic','Курсив','CmdOrCtrl+I'],['underline','Подчёркнутый','CmdOrCtrl+U'],['strike','Зачёркнутый'],['inline','Моноширинный'],['code','Блок кода'],['spoiler','Спойлер'],['quote','Цитата'],['link','Гиперссылка','CmdOrCtrl+K']].map(([kind,label,accelerator])=>({label,accelerator,registerAccelerator:false,click:()=>window.webContents.send('desktop:format',kind)}));
  const spelling=(params.dictionarySuggestions||[]).slice(0,8).map(word=>({label:word,click:()=>window.webContents.replaceMisspelling(word)}));
  if(params.misspelledWord)spelling.unshift({label:'Добавить в словарь',click:()=>spellingDictionary.add(params.misspelledWord)},{label:'Игнорировать слово',click:()=>{if(!spellingDictionary.ignore(params.misspelledWord))dialog.showMessageBox(window,{type:'info',message:'Системный словарь не поддерживает временное исключение этого слова.'});}},{type:'separator'});
  spelling.push({label:'Проверять орфографию',type:'checkbox',checked:window.webContents.session.isSpellCheckerEnabled(),click:item=>{window.webContents.session.setSpellCheckerEnabled(item.checked);publishPreferences();}});
  const menu=Menu.buildFromTemplate([(editingComposer?{label:'Отменить',accelerator:'CmdOrCtrl+Z',registerAccelerator:false,click:()=>window.webContents.send('desktop:editor-command','undo')}:{label:'Отменить',role:'undo',enabled:flags.canUndo}),(editingComposer?{label:'Повторить',accelerator:'CmdOrCtrl+Y',registerAccelerator:false,click:()=>window.webContents.send('desktop:editor-command','redo')}:{label:'Повторить',role:'redo',enabled:flags.canRedo}),{type:'separator'},{label:'Вырезать',role:'cut',enabled:flags.canCut},{label:'Копировать',role:'copy',enabled:flags.canCopy},{label:'Вставить',role:'paste',enabled:flags.canPaste},{label:'Удалить',role:'delete',enabled:flags.canDelete},{type:'separator'},{label:'Форматирование',enabled:editingComposer,submenu:formatting},{type:'separator'},{label:'Выбрать всё',role:'selectAll',enabled:flags.canSelectAll},{label:'Проверка орфографии',submenu:spelling}]);menu.popup({window:window});
 });
 window.webContents.setWindowOpenHandler(({url})=>{external(url);return {action:'deny'};});window.webContents.on('will-navigate',(event,url)=>{event.preventDefault();external(url);});
 window.loadURL('app://volna/index.html'+(secondary?'?chat='+chatId+'&account='+accountId:''));
 return window;
}

function ipc(channel,fn){ipcMain.handle(channel,(event,...args)=>{if(![...appWindows].some(window=>!window.isDestroyed()&&event.sender===window.webContents)||event.senderFrame!==event.sender.mainFrame||!trustedRenderer(event.senderFrame?.url))throw Error('Untrusted desktop request');return fn(...args,event);});}
if(!app.requestSingleInstanceLock())app.quit();else{
 app.on('second-instance',(_event,argv)=>{for(const arg of argv)openInvitation(arg);if(desktopReady)show();});
 app.on('open-url',(event,url)=>{event.preventDefault();openInvitation(url);});

 app.whenReady().then(async()=>{
  preferenceStore=desktopPreferences(path.join(app.getPath('userData'),'desktop-settings.json'));desktopSettings=preferenceStore.get();
  const sessionLog=createSessionLog({directory:path.join(app.getPath('userData'),'logs'),version:app.getVersion()});sessionLog.write('app-start');
  config=validateConfig(JSON.parse(fs.readFileSync(path.join(__dirname,'config.json'),'utf8')));
  if(app.isPackaged)app.setAsDefaultProtocolClient('volna');
  for(const arg of process.argv)if(invitationCode(arg,config.apiBase))pendingInvite=invitationCode(arg,config.apiBase);
  ipc('desktop:take-invite',(event)=>event.sender===win?.webContents?pendingInvite:null);
  ipc('desktop:consume-invite',(code,event)=>{if(event.sender!==win?.webContents)return false;if(pendingInvite===code)pendingInvite=null;return true;});app.setAppUserModelId('dev.volna.messenger');
  const root=path.join(app.getAppPath(),'dist');protocol.handle('app',request=>{const file=rendererFile(root,request.url);return file?net.fetch(pathToFileURL(file).toString()):new Response('Not found',{status:404});});
  const mediaConsent=mediaPermissions(path.join(app.getPath('userData'),'media-permissions.json'));
  let microphoneAllowed=mediaConsent.has('audio'),cameraAllowed=mediaConsent.has('video');
  session.defaultSession.setPermissionCheckHandler((_contents,permission,origin,details)=>trustedRenderer(origin)&&(['notifications','display-capture','clipboard-sanitized-write'].includes(permission)||permission==='media'&&(details.mediaType==='audio'&&microphoneAllowed||details.mediaType==='video'&&cameraAllowed)));
  session.defaultSession.setPermissionRequestHandler(async(contents,permission,callback,details)=>{
   if(!trustedRenderer(details.requestingUrl))return callback(false);if(['notifications','display-capture','clipboard-sanitized-write'].includes(permission))return callback(true);
   if(permission!=='media'||!details.mediaTypes?.length||details.mediaTypes.some(type=>!['audio','video'].includes(type)))return callback(false);const audio=details.mediaTypes.includes('audio'),video=details.mediaTypes.includes('video');if((!audio||microphoneAllowed)&&(!video||cameraAllowed))return callback(true);
   try{const result=await dialog.showMessageBox(BrowserWindow.fromWebContents(contents),{type:'question',title:video?'Камера и микрофон':'Микрофон',message:video?'Разрешить камеру для видеозвонка?':'Разрешить микрофон для голосовых сообщений и звонков?',buttons:['Разрешить','Отмена'],defaultId:0,cancelId:1});const allowed=result.response===0;if(allowed){if(audio){microphoneAllowed=true;mediaConsent.grant('audio');}if(video){cameraAllowed=true;mediaConsent.grant('video');}}callback(allowed);}catch{callback(false);}
  });
  session.defaultSession.setDisplayMediaRequestHandler(async(request,callback)=>{
   if(!request.frame||request.frame!==win?.webContents.mainFrame||!trustedRenderer(request.securityOrigin)||!request.userGesture||!request.videoRequested)return callback({});
   try{const sources=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:320,height:180},fetchWindowIcons:true}),selected=await pickScreen(win,sources);if(!request.frame.isDestroyed()&&selected)callback({video:selected});else callback({});}catch{callback({});}
  });
  spellingDictionary=ignoredSpelling(session.defaultSession,path.join(app.getPath('userData'),'ignored-spelling.json'));
  Menu.setApplicationMenu(null);watchDisplays(screen,appWindows);
  createWindow(null,null,launchInTray(desktopSettings,process.argv,pendingInvite));
  desktopReady=true;
  const syncTray=()=>{if(!desktopSettings.tray){tray?.destroy();tray=undefined;return;}const icon=desktopSettings.monochrome?nativeImage.createFromBuffer(monochromeTray(nativeTheme.shouldUseDarkColorsForSystemIntegratedUI??nativeTheme.shouldUseDarkColors)):path.join(root,'icons/icon-192.png');if(tray){tray.setImage(icon);return;}tray=new Tray(icon);tray.setToolTip('VLN');tray.setContextMenu(Menu.buildFromTemplate([{label:'Открыть VLN',click:show},{label:'Проверить обновления',click:()=>{show();updates.check(true);}},{label:'Журнал авторизации',click:()=>{sessionLog.write('log-open');shell.showItemInFolder(sessionLog.file);}},{type:'separator'},{label:'Выйти',click:()=>app.quit()}]));tray.on('double-click',show);};syncTray();nativeTheme.on('updated',syncTray);
  const idleFile=path.join(app.getPath('userData'),'update-settings.json');let idleInstall=false;try{idleInstall=JSON.parse(fs.readFileSync(idleFile,'utf8')).idleInstall===true;}catch{}
  const {autoUpdater}=require('electron-updater');updates=createUpdates({autoUpdate:desktopSettings.autoUpdate,idleInstall,idleSeconds:()=>powerMonitor.getSystemIdleTime(),saveIdleInstall:value=>{const temp=idleFile+'.tmp';fs.writeFileSync(temp,JSON.stringify({idleInstall:value}),{mode:0o600});fs.renameSync(temp,idleFile);},updater:autoUpdater,version:app.getVersion(),supported:app.isPackaged&&process.platform==='win32',publish:state=>{if(!win.isDestroyed())win.webContents.send('desktop:update-state',state);},inCall:()=>activeCall||transfers.size>0,isSessionBusy:()=>sessionRefresh?.pending()===true,install:()=>autoUpdater.quitAndInstall(true,true)});
  autoUpdater.allowPrerelease=desktopSettings.beta;
  const systemAccent=()=>{const color=systemPreferences.getAccentColor();if(!/^[a-f0-9]{8}$/i.test(color))throw Error('Не удалось определить системный цвет');return '#'+color.slice(0,6);};
  const publishAccent=()=>{if(!desktopSettings.systemAccent)return;try{const color=systemAccent();for(const window of appWindows)window.webContents.send('desktop:accent',color);}catch{}};
  systemPreferences.on('accent-color-changed',publishAccent);
  ipc('desktop:system-accent',systemAccent);
  const startup=startupItem(app,process.platform,process.execPath);
  const readPreferences=()=>{
   let item;
   try{item=startup.read();}catch{item={startupAvailable:false,autoStart:false};}
   return {...desktopSettings,...item,spellcheck:session.defaultSession.isSpellCheckerEnabled(),version:app.getVersion()};
  };
  publishPreferences=()=>{
   const value=readPreferences();
   for(const window of appWindows)if(!window.isDestroyed())window.webContents.send('desktop:preferences-changed',value);
   return value;
  };
  ipc('desktop:preferences',readPreferences);
  ipc('desktop:set-preferences',(patch,event)=>{
   if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('Invalid preferences');
   if(patch.systemAccent===true)systemAccent();
   if('autoStart' in patch){
    startup.set(patch.autoStart);
   }else if('spellcheck' in patch){
    if(typeof patch.spellcheck!=='boolean')throw Error('Invalid spellcheck preference');
    session.defaultSession.setSpellCheckerEnabled(patch.spellcheck);
   }else{
    desktopSettings=preferenceStore.set(patch);
    updates.setAutoUpdate(desktopSettings.autoUpdate);
    autoUpdater.allowPrerelease=desktopSettings.beta;
    syncTray();
    publishAccent();
    for(const window of appWindows){
     window.setSkipTaskbar(!desktopSettings.taskbar);
     applyWindowZoom(window,desktopZoom(),overlayWindows.has(window));
    }
    if(!tray&&!win.isVisible()&&!win.isMinimized())show();
   }
   return publishPreferences();
  });
  session.defaultSession.on('will-download',(_event,item,contents)=>documents.attach(contents,item));
  ipc('desktop:watch-download',(url,event)=>documents.watch(event.sender,url));
  ipc('desktop:reveal-download',(handle,event)=>documents.reveal(event.sender,handle));
  ipc('desktop:open-downloads',async()=>{
   const failure=await shell.openPath(app.getPath('downloads'));
   if(failure)throw Error('Не удалось открыть папку загрузок');
  });
  ipc('desktop:connection-settings',()=>shell.openExternal('ms-settings:network-proxy'));
  ipc('desktop:restart',()=>{if(activeCall||transfers.size||sessionRefresh?.pending())throw Error('Завершите звонок и дождитесь сохранения сеанса');if(updates.snapshot().status==='ready'&&updates.snapshot().deferred)return updates.install();quitting=true;app.relaunch({args:process.argv.slice(1).filter(arg=>arg!=='--volna-autostart')});app.quit();return true;});
  ipc('desktop:media-fullscreen',(value,event)=>mediaFullscreen(BrowserWindow.fromWebContents(event.sender),value));
  ipc('desktop:save-photo',async(value,event)=>{const photo=photoPayload(value);const result=await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender),{title:'Сохранить фото',defaultPath:path.join(app.getPath('pictures'),photo.name)});if(result.canceled||!result.filePath)return {saved:false};await fs.promises.writeFile(result.filePath,photo.bytes);if(photo.reveal)shell.showItemInFolder(result.filePath);return {saved:true};});
  ipc('desktop:window-theme',(theme,event)=>{const window=BrowserWindow.fromWebContents(event.sender);if(!overlayWindows.has(window))return false;return applyWindowChrome(window,theme,process.platform,desktopZoom());});
  ipc('desktop:editor-focus',(value,event)=>{editorFocus.set(event.sender,value===true);});
  ipc('desktop:open-window',value=>{if(!Number.isSafeInteger(value?.chatId)||value.chatId<1||!Number.isSafeInteger(value.accountId)||value.accountId<1)throw Error('Invalid chat');createWindow(value.chatId,value.accountId);return true;});
  ipc('desktop:start-call',value=>{if(!Number.isSafeInteger(value?.chatId)||value.chatId<1||!Number.isSafeInteger(value.accountId)||value.accountId<1||typeof value.video!=='boolean')throw Error('Invalid call');show();win.webContents.send('desktop:start-call',value);return true;});
  ipc('desktop:unread',(count,event)=>{if(event.sender!==win.webContents)return false;if(!Number.isSafeInteger(count)||count<0||count>1000000)throw Error('Invalid unread count');app.setBadgeCount(count);if(process.platform==='win32'){const image=unreadOverlay(count);win.setOverlayIcon(image?nativeImage.createFromBuffer(image):null,count?'Непрочитанных: '+count:'');}tray?.setToolTip(count?'VLN · Непрочитанных: '+count:'VLN');return true;});
  ipc('desktop:transfer', (value,event)=>{if(value===true)transfers.add(event.sender);else transfers.delete(event.sender);return true;});ipc('desktop:idle-update',value=>updates.setIdleInstall(value));ipc('desktop:update-state',()=>updates.snapshot());ipc('desktop:check-update',()=>updates.check(true));ipc('desktop:update',()=>updates.update());ipc('desktop:defer-update',()=>updates.defer());
  const sessionFile=path.join(app.getPath('userData'),'phone-session.dat');
  const accountsFile=path.join(app.getPath('userData'),'accounts.dat');
  const sessionStore=createSessionStore({file:accountsFile,legacyFile:sessionFile,secure:safeStorage});
  sessionRefresh=createSessionRefresh({store:sessionStore,log:sessionLog.write,request:async(refresh,accountId)=>{
   const response=await net.fetch(config.apiBase+'/api/auth/refresh',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({refresh_token:refresh,account_id:accountId,select:false}),signal:AbortSignal.timeout(30000)});
   return {status:response.status,...(response.ok?{session:await response.json()}:{})};
  }});
  ipc('desktop:save-accounts',(value,event)=>{const saved=sessionStore.save(value,{secondary:event.sender!==win.webContents});for(const id of value.removed||[])sessionRefresh.forget(id);if(event.sender===win.webContents)selectedAccountId=saved.selected;return true;});
  ipc('desktop:load-accounts',()=>sessionStore.load());
  ipc('desktop:session-diagnostic',value=>{if(!['renderer-401','renderer-reuse','renderer-removed','renderer-retry-limit','renderer-logout'].includes(value?.event)||!Number.isSafeInteger(value.accountId)||value.accountId<1)return false;return sessionLog.write(value.event,{accountId:value.accountId});});
  ipc('desktop:session-log',()=>{sessionLog.write('log-open');shell.showItemInFolder(sessionLog.file);return true;});
  ipc('desktop:refresh-session',value=>sessionRefresh.refresh(value));
  ipc('desktop:save-session',refresh=>{if(typeof refresh!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(refresh))throw Error('Invalid session');if(!safeStorage.isEncryptionAvailable())throw Error('Secure storage unavailable');const temp=sessionFile+'.tmp';fs.writeFileSync(temp,safeStorage.encryptString(refresh),{mode:0o600});fs.renameSync(temp,sessionFile);return true;});
  ipc('desktop:load-session',()=>sessionStore.loadLegacy());
  ipc('desktop:clear-session',()=>{fs.rmSync(sessionFile,{force:true});return true;});
  ipc('desktop:notification-settings',()=>shell.openExternal('ms-settings:notifications'));
  ipc('desktop:sound-settings',()=>shell.openExternal('ms-settings:sound'));
  ipc('desktop:notification-status',()=>notificationState(process.platform,Notification.isSupported()));
  const {normalizeNotificationSettings}=await import('./notification-settings.mjs');
  const preferencesFile=path.join(app.getPath('userData'),'notification-preferences.json');
  let notificationPreferences;try{notificationPreferences=normalizeNotificationSettings(JSON.parse(fs.readFileSync(preferencesFile,'utf8')));}catch{notificationPreferences=normalizeNotificationSettings();}
  let lastSound=0;
  messageToasts=createNotificationWindow({BrowserWindow,screen,ipcMain,parent:()=>win,open:value=>{show();win.webContents.send('desktop:open-chat',{chatId:value.chatId,accountId:value.accountId});}});
  messageToasts.configure(notificationPreferences);
  ipc('desktop:notification-preferences',(value,event)=>{const previous=notificationPreferences;notificationPreferences=normalizeNotificationSettings(value);if(previous.showName!==notificationPreferences.showName||previous.showText!==notificationPreferences.showText||previous.useNative!==notificationPreferences.useNative)messageToasts.clear();fs.writeFileSync(preferencesFile,JSON.stringify(notificationPreferences));messageToasts.configure(notificationPreferences);if(!notificationPreferences.enabled)messageToasts.clear();return true;});
  ipc('desktop:notification-sound',(volume,event)=>{messageToasts.playSound(volume);return true;});
  ipc('desktop:notify',async(value,event)=>{if(event.sender!==win.webContents)return false;if(!value||!Number.isSafeInteger(value.chatId)||value.chatId<=0||!Number.isSafeInteger(value.accountId)||value.accountId<=0||(win.isFocused()&&value.accountId===selectedAccountId))return false;
   const settings=notificationPreferences;if(!settings.allAccounts&&value.accountId!==selectedAccountId)return false;if(settings.respectFocus&&await systemFocusState()===true)return false;
   if(settings.trayFlash)win.flashFrame(true);
   if(settings.enabled){if(settings.useNative&&Notification.isSupported()){const notification=new Notification({title:String(value.title||'VLN').slice(0,80),body:String(value.body||'Новое сообщение').slice(0,500),silent:true,icon:path.join(root,'icons/icon-192.png')});notification.on('click',()=>{show();win.webContents.send('desktop:open-chat',{chatId:value.chatId,accountId:value.accountId});});notification.show();}else messageToasts.push(value);}
   if(value.silent!==true&&settings.sound&&settings.volume>0&&Date.now()-lastSound>700){lastSound=Date.now();messageToasts.playSound(settings.volume);}return true;
  });
  ipc('desktop:call',(value,event)=>{if(event.sender!==win.webContents)return;activeCall=value?.active===true;if(!activeCall)lastIncoming='';if(!value?.incoming&&callNotification){callNotification.close();callNotification=undefined;win.flashFrame(false);}if(value?.incoming&&value.id!==lastIncoming&&typeof value.id==='string'){callNotification?.close();lastIncoming=value.id;if(win.isMinimized())win.restore();win.showInactive();win.flashFrame(true);const notification=new Notification({title:'Входящий звонок · VLN',body:String(value.name||'Собеседник').slice(0,80),timeoutType:'never',icon:path.join(root,'icons/icon-192.png')});callNotification=notification;notification.on('click',()=>{show();win.webContents.send('desktop:show-call');});notification.show();}});
  setInterval(()=>updates.tickIdle(),30_000).unref();setTimeout(()=>updates.check(),5_000).unref();setInterval(()=>updates.check(),6*60*60*1000).unref();
 }).catch(error=>{dialog.showErrorBox('VLN не запустилась',error.message);quitting=true;app.quit();});
}
app.on('before-quit',event=>{
 if(interceptDeferredUpdate(event,updates,show))return;
 quitting=true;
 messageToasts?.dispose();
 spellingDictionary?.clear();
});
app.on('window-all-closed',()=>{if(!tray&&!quitting)app.quit();});
