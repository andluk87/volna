const fs=require('node:fs');
const defaults={width:1180,height:800},minimum={width:390,height:500};
function restoredBounds(value,displays){
 const areas=displays.map(display=>display.workArea||display).filter(a=>[a.x,a.y,a.width,a.height].every(Number.isFinite)&&a.width>0&&a.height>0);
 if(!areas.length)return {...defaults};
 const saved=value&&[value.x,value.y,value.width,value.height].every(Number.isFinite)&&value.width>0&&value.height>0?value:null;
 const overlap=a=>saved?Math.max(0,Math.min(saved.x+saved.width,a.x+a.width)-Math.max(saved.x,a.x))*Math.max(0,Math.min(saved.y+saved.height,a.y+a.height)-Math.max(saved.y,a.y)):0;
 const area=areas.reduce((best,a)=>overlap(a)>overlap(best)?a:best,areas[0]);
 const width=Math.min(area.width,Math.max(minimum.width,saved?.width||defaults.width)),height=Math.min(area.height,Math.max(minimum.height,saved?.height||defaults.height));
 const visible=saved&&overlap(area)>0;
 return {width:Math.round(width),height:Math.round(height),x:Math.round(visible?Math.max(area.x,Math.min(saved.x,area.x+area.width-width)):area.x+(area.width-width)/2),y:Math.round(visible?Math.max(area.y,Math.min(saved.y,area.y+area.height-height)):area.y+(area.height-height)/2)};
}
function windowGeometry(value,screen){
 // Electron returns work areas in device-independent pixels, even with mixed display scaling.
 const bounds=restoredBounds(value,[screen.getPrimaryDisplay(),...screen.getAllDisplays()]);
 return {...bounds,minWidth:Math.min(minimum.width,bounds.width),minHeight:Math.min(minimum.height,bounds.height)};
}
function screenPickerGeometry(parent,workArea){
 const width=900,height=650;
 const x=parent.x+(parent.width-width)/2,y=parent.y+(parent.height-height)/2;
 const bounds=restoredBounds({x,y,width,height},[workArea]);
 return {...bounds,minWidth:Math.min(520,bounds.width),minHeight:Math.min(400,bounds.height)};
}
function fitWindow(window,screen){
 if(window.isDestroyed()||window.isMinimized()||window.isMaximized()||window.isFullScreen())return;
 const current=window.getBounds(),{minWidth,minHeight,...bounds}=windowGeometry(current,screen);
 const [width,height]=window.getMinimumSize();
 if(width!==minWidth||height!==minHeight)window.setMinimumSize(minWidth,minHeight);
 if(Object.keys(bounds).some(key=>current[key]!==bounds[key]))window.setBounds(bounds);
}
function watchDisplays(screen,windows){
 const fit=()=>{for(const window of windows)fitWindow(window,screen);};
 screen.on('display-removed',fit);
 screen.on('display-metrics-changed',fit);
}
function readWindowState(file){
 try{
  const state=JSON.parse(fs.readFileSync(file,'utf8'));
  if(state&&typeof state==='object'&&!Array.isArray(state))return state;
 }catch{}
 return {};
}
function trackWindowState(win,file){
 let timer,maximized=win.isMaximized();
 const save=()=>{
  clearTimeout(timer);
  if(win.isDestroyed())return;
  try{
   // Windows can report isMaximized() as false while minimized.
   if(!win.isMinimized?.()&&!win.isFullScreen?.())maximized=win.isMaximized();
   const state={...win.getNormalBounds(),maximized},temp=file+'.tmp';
   fs.writeFileSync(temp,JSON.stringify(state));
   fs.renameSync(temp,file);
  }catch{}
 };
 const queue=()=>{clearTimeout(timer);timer=setTimeout(save,250);timer.unref?.();};
 win.on('maximize',()=>{maximized=true;queue();});
 win.on('unmaximize',()=>{maximized=false;queue();});
 for(const event of ['resize','move'])win.on(event,queue);
 win.on('close',save);
 win.on('closed',()=>clearTimeout(timer));
 return save;
}
function showWindowWhenReady(window,maximized){
 // maximize() also shows the native window. Wait until the renderer has painted.
 window.once('ready-to-show',()=>{
  if(maximized)window.maximize();
  window.show();
 });
}
function trackWindowLifetime(window,{main,windows,hasTray,isQuitting,quit}){
 windows.add(window);
 // Let Electron finish processing the close event before starting a full quit.
 const requestQuit=()=>setImmediate(()=>{if(!isQuitting())quit();});
 // The hidden notification host is also a BrowserWindow, so window-all-closed
 // cannot tell us when the last user-facing window has been closed.
 if(window===main)window.on('close',event=>{
  if(isQuitting())return;
  event.preventDefault();
  if(hasTray()||windows.size>1)window.hide();
  else requestQuit();
 });
 window.on('closed',()=>{
  windows.delete(window);
  if(window===main||isQuitting()||hasTray())return;
  if(windows.size===1&&windows.has(main)&&!main.isVisible()&&!main.isMinimized())requestQuit();
 });
}
function interceptDeferredUpdate(event,updates,show){
 const state=updates?.snapshot();
 if(state?.status!=='ready'||!state.deferred)return false;
 event.preventDefault();
 // A blocked update must not leave the main window inaccessible without a tray.
 if(!updates.install()||updates.snapshot().status==='error')show();
 return true;
}
function desktopShortcut(input){if(input.type!=='keyDown'||input.isAutoRepeat||input.meta)return null;const key=String(input.key).toLowerCase();
 if(input.control&&!input.alt){
  if(key==='k'||input.code==='KeyK')return 'search';
  if(key==='f'||input.code==='KeyF')return 'chat-search';
  if(key===','||input.code==='Comma')return 'settings';
  if(key==='w'||input.code==='KeyW')return 'close';
 }
 if(input.alt&&!input.control){if(key==='arrowup')return 'previous-chat';if(key==='arrowdown')return 'next-chat';}return null;}
module.exports={restoredBounds,windowGeometry,screenPickerGeometry,fitWindow,watchDisplays,readWindowState,
 trackWindowState,showWindowWhenReady,trackWindowLifetime,interceptDeferredUpdate,desktopShortcut};
