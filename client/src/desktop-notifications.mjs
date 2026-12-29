import {normalizeNotificationSettings,notificationAllowed,notificationUnreadCount} from '../electron/notification-settings.mjs';
export {notificationUnreadCount};
const key='volna.desktop.notifications';
export function desktopNotificationSettings(){try{return normalizeNotificationSettings(JSON.parse(localStorage.getItem(key)||'{}'));}catch{return normalizeNotificationSettings();}}
export async function saveDesktopNotificationSettings(value){const settings=normalizeNotificationSettings(value);await window.volnaDesktop?.setNotificationPreferences?.(settings);localStorage.setItem(key,JSON.stringify(settings));window.dispatchEvent(new Event('volna-desktop-notifications-changed'));return settings;}
export function syncDesktopNotificationSettings(){return window.volnaDesktop?.setNotificationPreferences?.(desktopNotificationSettings());}
/**
 * @param {{chat_id:number, silent?:number, group_name?:string, topic_id?:number,
 *   topic_name?:string, sender_name?:string, text?:string, attachment?:{name:string}}} m
 * @param {number} accountId
 * @param {{selected?:number, chat?:{kind?:string,muted?:boolean|number}, reaction?:boolean}} [options]
 */
export function notifyDesktopMessage(m,accountId,{selected=accountId,chat,reaction=false}={}){const s=desktopNotificationSettings();if(!notificationAllowed(s,{accountId,selected,kind:chat?.kind||(m.group_name?'group':'direct'),muted:!!chat?.muted,reaction}))return;if(s.enabled||s.sound||s.trayFlash)window.volnaDesktop?.notifyMessage({chatId:m.chat_id,accountId,silent:m.silent===1,title:s.showName?(m.topic_id?m.group_name+' › '+m.topic_name:m.sender_name||'VLN'):'VLN',body:s.showText?m.text||m.attachment?.name||'Новое вложение':reaction?'Новая реакция':'Новое сообщение'}).catch(()=>{});}
