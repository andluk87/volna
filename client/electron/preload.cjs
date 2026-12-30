const {contextBridge,ipcRenderer}=require('electron');
const listen=(channel,callback)=>{const fn=(_event,value)=>callback(value);ipcRenderer.on(channel,fn);return()=>ipcRenderer.removeListener(channel,fn);};
contextBridge.exposeInMainWorld('volnaDesktop',{
 mediaFullscreen:value=>ipcRenderer.invoke('desktop:media-fullscreen',value),
 takeInvite:()=>ipcRenderer.invoke('desktop:take-invite'),consumeInvite:code=>ipcRenderer.invoke('desktop:consume-invite',code),onInvite:callback=>listen('desktop:invite',callback),
 sessionDiagnostic:value=>ipcRenderer.invoke('desktop:session-diagnostic',value),openSessionLog:()=>ipcRenderer.invoke('desktop:session-log'),
 savePhoto:value=>ipcRenderer.invoke('desktop:save-photo',value),
 systemAccent:()=>ipcRenderer.invoke('desktop:system-accent'),onSystemAccent:callback=>listen('desktop:accent',callback),
 watchDownload:url=>ipcRenderer.invoke('desktop:watch-download',url),
 onDownloadFinished:callback=>listen('desktop:download-finished',callback),
 revealDownload:handle=>ipcRenderer.invoke('desktop:reveal-download',handle),
 onPreferences:callback=>listen('desktop:preferences-changed',callback),openDownloads:()=>ipcRenderer.invoke('desktop:open-downloads'),
 preferences:()=>ipcRenderer.invoke('desktop:preferences'),setPreferences:value=>ipcRenderer.invoke('desktop:set-preferences',value),connectionSettings:()=>ipcRenderer.invoke('desktop:connection-settings'),restart:()=>ipcRenderer.invoke('desktop:restart'),
 windowFrame:process.platform==='win32'&&!process.argv.includes('--volna-system-frame')?'overlay':'native',setWindowTheme:theme=>ipcRenderer.invoke('desktop:window-theme',theme),
 setNotificationPreferences:value=>ipcRenderer.invoke('desktop:notification-preferences',value),testNotificationSound:volume=>ipcRenderer.invoke('desktop:notification-sound',volume),
 secondary:process.argv.includes('--volna-chat-window'),openChatWindow:value=>ipcRenderer.invoke('desktop:open-window',value),startCall:value=>ipcRenderer.invoke('desktop:start-call',value),onStartCall:callback=>listen('desktop:start-call',callback),soundSettings:()=>ipcRenderer.invoke('desktop:sound-settings'),notificationStatus:()=>ipcRenderer.invoke('desktop:notification-status'),notificationSettings:()=>ipcRenderer.invoke('desktop:notification-settings'),
 editorFocus:value=>ipcRenderer.invoke('desktop:editor-focus',value),onEditorCommand:callback=>listen('desktop:editor-command',callback),onFormat:callback=>listen('desktop:format',callback),platform:process.platform,unreadCount:value=>ipcRenderer.invoke('desktop:unread',value),onShortcut:callback=>listen('desktop:shortcut',callback),
 transferState:value=>ipcRenderer.invoke('desktop:transfer',value),setIdleInstall:value=>ipcRenderer.invoke('desktop:idle-update',value),updateState:()=>ipcRenderer.invoke('desktop:update-state'),checkUpdates:()=>ipcRenderer.invoke('desktop:check-update'),update:()=>ipcRenderer.invoke('desktop:update'),deferUpdate:()=>ipcRenderer.invoke('desktop:defer-update'),
 refreshSession:value=>ipcRenderer.invoke('desktop:refresh-session',value),saveAccounts:value=>ipcRenderer.invoke('desktop:save-accounts',value),loadAccounts:()=>ipcRenderer.invoke('desktop:load-accounts'),saveSession:value=>ipcRenderer.invoke('desktop:save-session',value),loadSession:()=>ipcRenderer.invoke('desktop:load-session'),clearSession:()=>ipcRenderer.invoke('desktop:clear-session'),notifyMessage:value=>ipcRenderer.invoke('desktop:notify',value),callState:value=>ipcRenderer.invoke('desktop:call',value),
 onUpdate:callback=>listen('desktop:update-state',callback),onOpenChat:callback=>listen('desktop:open-chat',callback),onShowCall:callback=>listen('desktop:show-call',callback)
});
