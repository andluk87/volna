const fs=require('node:fs');
const defaults={language:'ru',autoUpdate:true,beta:false,tray:true,monochrome:false,taskbar:true,systemFrame:false,systemAccent:false,showChatTitle:false,showUnreadTitle:true,startMinimized:false,systemScale:true,scale:1};
function normalizeDesktopPreferences(value={}){const v=value&&typeof value==='object'?value:{},result={...defaults};for(const key of ['autoUpdate','beta','tray','monochrome','taskbar','systemFrame','systemAccent','systemScale','showChatTitle','showUnreadTitle','startMinimized'])if(typeof v[key]==='boolean')result[key]=v[key];if(['ru','en'].includes(v.language))result.language=v.language;if(Number.isFinite(v.scale))result.scale=Math.round(Math.min(2,Math.max(.75,v.scale))*100)/100;if(!result.tray)result.startMinimized=false;if(!result.tray&&!result.taskbar)result.taskbar=true;return result;}
function desktopPreferences(file){let value;try{value=normalizeDesktopPreferences(JSON.parse(fs.readFileSync(file,'utf8')));}catch{value={...defaults};}return {get:()=>({...value}),set(patch){const next=normalizeDesktopPreferences({...value,...patch});const temp=file+'.tmp';fs.writeFileSync(temp,JSON.stringify(next),{mode:0o600});fs.renameSync(temp,file);value=next;return {...value};}};}
// The OS is the source of truth. Changing a different preference must never
// recreate a login item that the user disabled in Windows.
const startupFlag='--volna-autostart';
function startupItem(app,platform,executable){
 const available=app.isPackaged&&platform==='win32';
 const options={path:executable,args:[startupFlag]};
 function read(){
  if(!available)return {startupAvailable:false,autoStart:false};
  const item=app.getLoginItemSettings(options);
  const blocked=item.launchItems?.some(entry=>entry.name==='dev.volna.messenger'&&entry.enabled===false);
  return {startupAvailable:true,autoStart:item.openAtLogin&&!blocked,startupBlocked:!!blocked};
 }
 function set(value){
  if(!available||typeof value!=='boolean')throw Error('Invalid startup preference');
  app.setLoginItemSettings({...options,name:'dev.volna.messenger',openAtLogin:value});
  const result=read();
  if(result.autoStart!==value&&!result.startupBlocked)throw Error('Could not update login item');
  return result;
 }
 return {read,set};
}
function launchInTray(settings,argv,invite){
 return settings.tray&&settings.startMinimized&&argv.includes(startupFlag)&&!invite;
}
module.exports={startupItem,launchInTray,defaults,normalizeDesktopPreferences,desktopPreferences};
