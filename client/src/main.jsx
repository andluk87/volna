import useCloudDraft from './useCloudDraft';
import {merge,changedHistory,applyHistoryChanges} from './message-sync.mjs';
import {maxFileBytes,maxFileMiB} from './file-limits.mjs';
import {focusTarget} from './focus-target.js';
import {memberCount} from './count-labels.mjs';


import {PhotoActionsContext} from './photo-actions';
import {isStandaloneEmojiMessage} from '../../shared/emoji-text.mjs';
import WindowsVoiceBar from './WindowsVoiceBar';
import DesktopChrome,{useWindowTitle} from './DesktopChrome';
import DesktopChatSearch from './DesktopChatSearch';
import {DesktopDropTarget,DesktopShortcuts,InfoToggle} from './DesktopTools';
import ComposerEmojiButton from './ComposerEmojiButton';
import MessageSelectionBar from './MessageSelectionBar';
import useDesktopNotificationSettings from './useDesktopNotificationSettings';
import {notificationUnreadCount,syncDesktopNotificationSettings} from './desktop-notifications.mjs';
import AccountCalls from './AccountCalls';
import useCloudAppearance from './useCloudAppearance';
import SiteHome from './SiteHome';
import {presenceLabel} from './presence.mjs';
import {preparePhoto} from './prepare-photo.mjs';
import useColumnLayout from './useColumnLayout';
import usePopupMenus from './usePopupMenus';
import MessageMenu from './MessageMenu';
import {version as APP_VERSION} from '../package.json';
import React,{useState,useRef,useEffect,useLayoutEffect,useCallback,useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import {API,request,events,messageId,uploadFile} from './api';
import {clipboardFiles} from './clipboard-files.mjs';
import {seedVoiceBlob} from './api';
import {uploadWindowsAlbum} from './windows-album-upload.mjs';
import {asChatFile,postChatAttachments} from './chat-attachment-mode.mjs';
import {stageWindowsPhotos,confirmWindowsPhotos,watchWindowsMedia} from './windows-media-loader';
import {Avatar,Icon} from './ui';
import Attachment from './Attachment';
import MusicPlayer from './MusicPlayer';
import {music} from './music-player.mjs';
import {PendingMessage,LocalAttachment} from './UploadCards';
import {CreateCommunity,JoinCommunity,ManageCommunity} from './Communities';
import './style.css';
import {AppDownloads} from './Desktop';
import useAccountNotifications from './useAccountNotifications';
import {JoinFolder} from './FolderShare';
import {notifyDesktopMessage} from './desktop-notifications.mjs';
import InstallApp from './InstallApp';
import Profile from './Profile';

import EmojiEditor from './EmojiEditor';
import EditorMenu from './EditorMenu';
import {formatSelection,formattingOptions} from './message-format.mjs';
import {replaceText,reconcileEntities,deleteGrapheme,snapSelection,boundaries} from '../../shared/emoji-text.mjs';
import {clearEmojiCache} from './EmojiAsset';
import './emoji-engine.css';

import Calls from './Calls';
import BotCommandMenu from './BotCommandMenu';
import CallHistory,{CallBubble} from './CallHistory';
import CallSettings from './CallSettings';
import useMessageSelection from './useMessageSelection';
import Notifications from './Notifications';
import NotificationStartup from './NotificationStartup';
import RecordingBar from './RecordingBar';
import useDrafts from './useDrafts';
import {savePending,removeStoredPending,restorePending,onPendingRemoved} from './outgoing.mjs';
import useMessageSearch from './useMessageSearch';
import {emptyDraft as blank,originalDraft,editDraft} from './drafts.mjs';
import Appearance,{useAppearance} from './Appearance.jsx';
import Dialog from './Dialog';
import Topics from './Topics';
import ForumNavigation,{useForumInfo} from './ForumNavigation';


import usePresence from './usePresence';
import SendOptions,{ScheduledMessages} from './SendOptions';
import ScheduleDialog from './ScheduleDialog';
import PublicProfile from './PublicProfile';
import PhoneQrLogin from './PhoneQrLogin';
import {restoreSession,saveSession,clearStoredSession,onSessionChange,onAccountsChange,accountSessions,selectAccount} from './session.mjs';
import {reactions,groupMessages,useMessageGestures} from './message-ui';
import MessageText from './MessageText';
import MediaGroup from './MediaGroup';
import MessageReactions from './MessageReactions';
import {albumCellStyle} from './media-album.mjs';
import './media-album.css';
import './appearance.css';
import './message-format.css';
import Sidebar from './Sidebar';
import {cachedContactBook,refreshContactBook,contactNames} from './contact-sync.mjs';
import MessageMeta from './MessageMeta';
import PollMessage from './PollMessage';


import ChecklistMessage from './ChecklistMessage';
import './attachment-menu.css';

import DataSettings from './DataSettings';
import {adjacentMessage,dateLabel,sameLocalDay} from './chat-layout.mjs';
import './web-layout.css';
import './web-k-fonts.css';
import './web-k.css';
import './web-k-appearance.css';
import PinBanner from './PinBanner';
import './pins.css';
import './emoji-dock.css';
import './main-menu.css';
import './windows-desktop.css';
import './column-layout.css';
import './message-layout.css';
import './windows-polish.css';
import DesktopWelcome from './DesktopWelcome';
import './windows-workspace.css';
import './windows-conversation.css';
import './windows-shell.css';
import './windows-thread.css';
import './windows-preferences.css';
import WindowsScrollDate from './WindowsScrollDate';
import WindowsSendDialog from './WindowsSendDialog';
import {useChatWallpaper} from './WindowsWallpaper';
import WindowsChatActions from './WindowsChatActions';
import {clearDownloadHistory} from './WindowsDocument';
import WindowsAlbumOrder,{WindowsMediaEditMenu} from './WindowsAlbumOrder';
import {windowsSelection} from './windows-send.mjs';
import './telegram-emoji.css';
if(window.volnaDesktop)document.documentElement.dataset.desktop='true';
if(window.volnaDesktop?.windowFrame==='overlay')document.documentElement.dataset.windowFrame='overlay';
import {formatTime} from './appearance.mjs';
import DemoLogin from './DemoLogin';
import {DEMO_TOKEN,demoUser,resetDemo} from './demo-api.mjs';
import deferredPanel from './deferredPanel';
const ReplyQuoteDialog=deferredPanel(()=>import('./ReplyQuoteDialog'));
const PhotoViewer=deferredPanel(()=>import('./PhotoViewer'));
const EmojiPicker=deferredPanel(()=>import('./EmojiPicker'));
const PhotoEditor=deferredPanel(()=>import('./PhotoEditor'));
const GroupSettings=deferredPanel(()=>import('./GroupSettings'));
const DateJump=deferredPanel(()=>import('./DateJump'));
const InfoPanel=deferredPanel(()=>import('./InfoPanel'));
const PollDialog=deferredPanel(()=>import('./PollDialog'));
const ChecklistDialog=deferredPanel(()=>import('./ChecklistDialog'));
const clock=formatTime;
const reactionSet=['👍','❤️','😂','🔥','🎉','😢'];
function App({demo=false}){
 const columns=useColumnLayout();usePopupMenus();
 useEffect(()=>{window.__VOLNA_APP_READY__=true;const viewport=window.visualViewport;const resize=()=>{document.documentElement.style.setProperty('--app-height',innerWidth<768&&viewport?viewport.height+'px':'100dvh');};resize();viewport?.addEventListener('resize',resize);window.addEventListener('resize',resize);return()=>{viewport?.removeEventListener('resize',resize);window.removeEventListener('resize',resize);};},[]);
 const [appearance,setAppearance,localAppearanceSaveError]=useAppearance(),[appearanceOpen,setAppearanceOpen]=useState(false),[reactionPeople,setReactionPeople]=useState(null),[dragging,setDragging]=useState(false);
 const gestures=useMessageGestures();
 const [pollOpen,setPollOpen]=useState(false),[checklistOpen,setChecklistOpen]=useState(false);
 const [notice,setNotice]=useState('');
 const [quoteEditor,setQuoteEditor]=useState(null);
 const [editorMenu,setEditorMenu]=useState(null),[formatDialog,setFormatDialog]=useState(null),[formatOption,setFormatOption]=useState(''),[formatError,setFormatError]=useState('');
 const [callsOpen,setCallsOpen]=useState(false),[callSettingsOpen,setCallSettingsOpen]=useState(false),[chatCalls,setChatCalls]=useState([]),[pinsOpen,setPinsOpen]=useState(false),[unpinAll,setUnpinAll]=useState(false),[unpinBusy,setUnpinBusy]=useState(false);
 const wideDesktop=columns.layout.dockEmoji;const [emojiDock,setEmojiDock]=useState(true);
 const [infoOpen,setInfoOpen]=useState(false),[dataOpen,setDataOpen]=useState(false),[atBottom,setAtBottom]=useState(true);
 const nearBottom=useRef(true);
 const desktop=!!window.volnaDesktop;
 const windowsMedia=window.volnaDesktop?.platform==='win32';
 const [shortcutsOpen,setShortcutsOpen]=useState(false);
 const [ctrlEnter,setCtrlEnter]=useState(()=>{try{return desktop&&localStorage.getItem('volna.windows.ctrlEnter')==='1';}catch{return false;}});
 const [returnTo,setReturnTo]=useState(null);
 const [unreadStart,setUnreadStart]=useState(null);
 const jumpRequest=useRef(0);
 function toggleSendMode(value){
  setCtrlEnter(value);
  try{localStorage.setItem('volna.windows.ctrlEnter',value?'1':'0');}
  catch{setNotice('Настройка действует до перезапуска');}
 }
 const [notificationSettings,setNotificationSettings]=useState(false);
 const pendingEmojiPack=useRef(new URLSearchParams(location.search).get('emoji_pack'));
 const pendingProfile=useRef(new URLSearchParams(location.search).get("profile"));
 const pendingAccount=useRef(Number(new URLSearchParams(location.search).get('account'))||null);
 const pendingChat=useRef(Number(new URLSearchParams(location.search).get('chat'))||null);
 const [emojiOpen,setEmojiOpen]=useState(false),[formatOpen,setFormatOpen]=useState(false),[photo,setPhoto]=useState(null);
 const calls=useRef(null),photoInput=useRef(null),mixedInput=useRef(null),musicInput=useRef(null),composerInput=useRef(null),selection=useRef([0,0]);
 const [profileId,setProfileId]=useState(null),[profileRevision,setProfileRevision]=useState(0);
 const [searchRequest,setSearchRequest]=useState(0);
 const [pendingDesktopCall,setPendingDesktopCall]=useState(null),[contactsRequest,setContactsRequest]=useState(0);
 const [accounts,setAccounts]=useState(accountSessions),[addingAccount,setAddingAccount]=useState(false);
 useEffect(()=>onAccountsChange(rows=>{
  setAccounts(rows);
  // Drop queued data on logout, but keep retries when another saved account is selected.
  setOutbox(items=>items.filter(item=>rows.some(row=>row.user.id===item.owner)));
 }),[]);
 useEffect(()=>{const removed=e=>{if(e.detail===userRef.current)clearSession();};window.addEventListener('volna-account-removed',removed);return()=>window.removeEventListener('volna-account-removed',removed);},[]);
 const [token,setToken]=useState(''),[me,setMe]=useState(null),[restoring,setRestoring]=useState(true);
 usePresence(token,!demo&&!addingAccount);
 const [restoreError,setRestoreError]=useState(''),[restoreAttempt,setRestoreAttempt]=useState(0);
 const [cloudAppearanceSaveError,setCloudAppearanceSaveError]=useState(false);
 const appearanceSaveError=localAppearanceSaveError||cloudAppearanceSaveError;
 const displayedApp=useRef(false);
 const cloudAppearanceReady=useCloudAppearance(demo?'':token,me?.id,appearance,setAppearance,setCloudAppearanceSaveError);
 useEffect(()=>demo?undefined:onSessionChange(result=>{if(userRef.current&&userRef.current!==result.user.id){closeActive();setChats([]);setMessages([]);setProfileId(null);setQuery('');setPeople([]);setPrivateNames(new Map());setForward(null);setDeleting(null);setNotice('');setCommunityModal(null);setTopicsGroup(null);setInfoOpen(false);setNotificationSettings(false);setDataOpen(false);setAppearanceOpen(false);clearEmojiCache();}setToken(result.token);setMe(result.user);}),[demo]);
 const acceptAddedSession=useCallback(async result=>{await saveSession(result);setAddingAccount(false);},[]);
 const acceptSession=useCallback(async result=>{await saveSession(result);setToken(result.token);setMe(result.user);},[]);
 useEffect(()=>{if(demo){setRestoring(false);return;}let live=true,timer;setRestoreError('');restoreSession().then(result=>{if(live){if(result){setToken(result.token);setMe(result.user);}setRestoring(false);}}).catch(()=>{if(live){setRestoreError('Не удалось восстановить подключение. Сохранённые аккаунты остаются на устройстве.');timer=setTimeout(()=>setRestoreAttempt(value=>value+1),3000);}});const online=()=>setRestoreAttempt(value=>value+1);window.addEventListener('online',online);return()=>{live=false;clearTimeout(timer);window.removeEventListener('online',online);};},[demo,restoreAttempt]);
 const accountUnread=useAccountNotifications(accounts,me?.id);
 const userRef=useRef(null);userRef.current=me?.id;
 useEffect(()=>token&&me?.id?watchWindowsMedia(token,me.id):undefined,[token,me?.id]);
 const desktopNotifications=useDesktopNotificationSettings();
 useEffect(()=>{syncDesktopNotificationSettings()?.catch(()=>{});},[]);
 const [callOverlay,setCallOverlay]=useState(false);
 useEffect(()=>{const check=()=>setCallOverlay(!!document.querySelector('.call-panel:not(.call-minimized)'));window.addEventListener('volna-call-visibility',check);return()=>window.removeEventListener('volna-call-visibility',check);},[]);
 const [outbox,setOutbox]=useState([]),[selectedIds,setSelectedIds]=useState(new Set());
 useEffect(()=>{
  const owner=me?.id;
  if(!owner||demo)return;
  let live=true;
  restorePending(owner).then(rows=>{
   if(!live||owner!==userRef.current)return;
   setOutbox(items=>{
    const ids=new Set(items.filter(item=>item.owner===owner).map(item=>item.clientId));
    return [...rows.filter(row=>!ids.has(row.clientId)),...items];
   });
  }).catch(()=>{if(live)setError('Не удалось открыть сохранённые сообщения. Проверьте доступ к хранилищу.');});
  return()=>{live=false;};
 },[me?.id,demo]);
 useEffect(()=>onPendingRemoved(({owner,key})=>{
  setOutbox(items=>items.filter(item=>item.owner!==owner||key&&item.clientId!==key));
 }),[]);
 const [busy,setBusy]=useState(false),[error,setError]=useState(''),[chats,setChats]=useState([]),[active,setActive]=useState(null),[messages,setMessages]=useState([]),[pins,setPins]=useState([]),[jumpTarget,setJumpTarget]=useState(null);
 const [openingChat,setOpeningChat]=useState(false);
 const [query,setQuery]=useState(''),[chatFilter,setChatFilter]=useState('all'),[people,setPeople]=useState([]),[online,setOnline]=useState(false),[loading,setLoading]=useState(false),[older,setOlder]=useState(false);
 useLayoutEffect(()=>{
  if(!openingChat||loading)return;
  const el=list.current,divider=el?.querySelector('.unread-divider');
  if(el)el.scrollTop=divider?el.scrollTop+divider.getBoundingClientRect().top-el.getBoundingClientRect().top-42:el.scrollHeight;
  nearBottom.current=!el||el.scrollHeight-el.scrollTop-el.clientHeight<5;
  setAtBottom(nearBottom.current);setOpeningChat(false);
 },[openingChat,loading,messages]);
 useLayoutEffect(()=>{const el=list.current,content=el?.querySelector('.messages-content');if(!el||!content)return;const observer=new ResizeObserver(()=>{
  if(desktop&&!historyWindow.current&&!openingChat&&el.scrollHeight<=el.clientHeight+1)nearBottom.current=true;
  if(desktop)el.parentElement.style.setProperty('--messages-bottom',(el.offsetTop+el.offsetHeight)+'px');
  if(nearBottom.current){el.scrollTop=el.scrollHeight;setAtBottom(true);}});observer.observe(content);observer.observe(el);return()=>observer.disconnect();},[active,desktop,openingChat]);
 const [drafts,setDrafts,clearSavedDrafts,draftStorageFailed,draftsReady]=useDrafts(me?.id);
 const [privateNames,setPrivateNames]=useState(new Map());
 useEffect(()=>{if(!me?.id||!token||demo)return;let live=true;const apply=book=>{if(live)setPrivateNames(contactNames(book));};apply(cachedContactBook(me.id));const sync=()=>refreshContactBook(token,me.id).then(apply).catch(e=>apply(e.contactBook||cachedContactBook(me.id)));sync();const timer=setInterval(sync,15000);window.addEventListener('online',sync);window.addEventListener('volna-contacts-updated',sync);return()=>{live=false;clearInterval(timer);window.removeEventListener('online',sync);window.removeEventListener('volna-contacts-updated',sync);};},[token,me?.id,demo]);
 useEffect(()=>{setChats(old=>old.map(c=>c.kind==='direct'?{...c,name:privateNames.get(c.peer_id)||c.profile_name||c.name}:c));},[privateNames]);
 const [musicBusy,setMusicBusy]=useState(false);
 useEffect(()=>music.subscribe(()=>setMusicBusy(!!music.snapshot().track)),[]);
 const failedDrafts=useRef(new WeakMap());
 const [uploading,setUploading]=useState(false),[recording,setRecording]=useState(false),[recordSeconds,setRecordSeconds]=useState(0);
 useEffect(()=>{window.volnaDesktop?.transferState?.(uploading||recording||busy||musicBusy).catch(()=>{});return()=>{window.volnaDesktop?.transferState?.(false).catch(()=>{});};},[uploading,recording,busy,musicBusy]);
 useEffect(()=>()=>uploadControl.current?.abort('account-change'),[me?.id]);
 useEffect(()=>()=>{music.close();clearDownloadHistory();},[me?.id]);
 useEffect(()=>{const tracks=messages.filter(m=>m.attachment?.mime?.startsWith('audio/')&&!m.attachment.name.startsWith('Голосовое-')&&!m.deleted_at).map(m=>({id:m.id,messageId:m.id,file:m.attachment,token,name:m.attachment.name.replace(/\.[^.]+$/,'')}));music.setQueue(tracks);},[messages,token]);
 const [mediaPreview,setMediaPreview]=useState(null);
 const [panel,setPanel]=useState(null),[search,setSearch]=useState(''),[forward,setForward]=useState(null),[deleting,setDeleting]=useState(null),[focused,setFocused]=useState(null);
 const [historyAction,setHistoryAction]=useState(null);
 const [folderInvite,setFolderInvite]=useState(()=>new URLSearchParams(location.search).get('folder_invite')||'');
 const [initialInvite,setInitialInvite]=useState(()=>new URLSearchParams(window.location.search).get('invite')||'');
 const [sendOptions,setSendOptions]=useState(null),[scheduledOpen,setScheduledOpen]=useState(false),[scheduledRevision,setScheduledRevision]=useState(0),[scheduleDraft,setScheduleDraft]=useState(false);
 const attachmentHover=useRef(null);useEffect(()=>()=>clearTimeout(attachmentHover.current),[]);
 const [,presenceTick]=useState(0);useEffect(()=>{const timer=setInterval(()=>{if(!document.hidden)presenceTick(v=>v+1);},5000);return()=>clearInterval(timer);},[]);
 const [topicsGroup,setTopicsGroup]=useState(null),[topicsRevision,setTopicsRevision]=useState(0),[forumAll,setForumAll]=useState(false),[forumListOpen,setForumListOpen]=useState(true),[calendar,setCalendar]=useState(null);const forumFeed=useRef(false),historyWindow=useRef(false),historyEnd=useRef(0);const [newer,setNewer]=useState(false);
 const [communityModal,setCommunityModal]=useState(()=>initialInvite?'join':null),[communityRevision,setCommunityRevision]=useState(0);
 useEffect(()=>{const desktop=window.volnaDesktop;if(!desktop||desktop.secondary)return;let live=true,received=false;const receive=code=>{if(!live||typeof code!=='string'||!/^[a-f0-9]{48}$/.test(code))return;received=true;setInitialInvite(code);setCommunityModal('join');desktop.consumeInvite?.(code).catch(()=>{});};const stop=desktop.onInvite?.(receive);desktop.takeInvite?.().then(code=>{if(!received)receive(code);}).catch(()=>{});return()=>{live=false;stop?.();};},[]);


 useEffect(()=>{const open=event=>{const anchor=event.target.closest?.('a[href]');if(!anchor||event.defaultPrevented||event.button>0)return;try{const url=new URL(anchor.href),base=new URL(API||location.origin);const values=url.searchParams.getAll('invite');if(url.protocol!=='https:'&&url.origin!==location.origin||url.origin!==base.origin||url.username||url.password||url.pathname!=='/app'||url.hash||values.length!==1||!/^[a-f0-9]{48}$/.test(values[0]))return;event.preventDefault();setInitialInvite(values[0]);setCommunityModal('join');}catch{}};document.addEventListener('click',open,true);return()=>document.removeEventListener('click',open,true);},[]);
 const activeRef=useRef(null),bottom=useRef(null),list=useRef(null),handlers=useRef({}),fileInput=useRef(null),recorder=useRef(null),recordingPress=useRef(null),recordingRequest=useRef(0),recordingState=useRef(null),recordStartedAt=useRef(0),readRef=useRef(''),epoch=useRef(0),uploadControl=useRef(null);
 useEffect(()=>{if(token&&/^[a-f0-9]{32}$/.test(pendingEmojiPack.current||''))setEmojiOpen(true);},[token,active]);
 const wallpaper=useChatWallpaper(windowsMedia&&me?.id,active);
 const draft=drafts[active]||blank(),chat=chats.find(c=>c.id===active);
 const cloudDraftNotice=useCloudDraft({owner:me?.id,token,chat:active,ready:draftsReady&&!demo&&!addingAccount&&!!chat&&chat.can_send!==0,draft,setDrafts});
 const confirmingFiles=windowsMedia&&!!draft.file?.windowsMode;
 useEffect(()=>setQuoteEditor(null),[active,token]);
 const displayMessages=pinsOpen?pins:messages;
 const messageIndex=new Map(displayMessages.map((m,i)=>[m.id,i])),imageGallery=messages.filter(row=>!row.deleted_at&&row.attachment?.mime.match(/^(image|video)\//)&&!row.expression).map(row=>({...row.attachment,message:row}));
 const isCommunity=chat&&['group','channel'].includes(chat.kind),moderator=isCommunity&&['owner','admin'].includes(chat.role),canSend=chat?.can_send!==0;
 const forumRoot=chat?.kind==='group'?(chat.parent_id||chat.id):null,forumInfo=useForumInfo(forumRoot,token,topicsRevision+communityRevision),forumGroup=chats.find(c=>c.id===forumRoot);
 useEffect(()=>setForumListOpen(true),[forumRoot]);

 useEffect(()=>{setPinsOpen(false);setChatCalls([]);if(!token||demo||!chat||chat.kind!=='direct')return;let alive=true,running=false;const refresh=async()=>{if(running)return;running=true;try{const rows=await request('/calls/history?chat_id='+active,token);if(alive){setChatCalls(rows.filter(c=>c.ended));if(!document.hidden){const ids=rows.filter(c=>c.ended&&c.incoming).map(c=>c.id);if(ids.length)await request('/calls/read',token,{chat_id:active,call_ids:ids});}}}catch{}finally{running=false;}};refresh();window.addEventListener('volna-call-history-updated',refresh);const timer=setInterval(refresh,5000);return()=>{alive=false;clearInterval(timer);window.removeEventListener('volna-call-history-updated',refresh);};},[active,token,chat?.kind,demo]);
 async function repeatCall(record){try{let c=chats.find(c=>c.id===record.chat_id);if(!c)c=await request('/chats',token,{user_id:record.peer.id});setCallsOpen(false);startCall(c,!!record.video);}catch(e){handleError(e);}}
 function startCall(c,video){cancelRecording();if(window.volnaDesktop?.secondary)window.volnaDesktop.startCall({chatId:c.id,accountId:me.id,video:!!video}).catch(e=>setError(e.message));else calls.current?.start(c,video);}
 useEffect(()=>{if(window.volnaDesktop?.secondary)return;return window.volnaDesktop?.onStartCall?.(async value=>{if(calls.current?.isBusy()){setError('Сначала завершите текущий звонок');return;}try{if(value.accountId!==userRef.current)await selectAccount(value.accountId);setPendingDesktopCall(value);}catch(e){setError(e.message);}});},[]);
 useEffect(()=>{if(!pendingDesktopCall||pendingDesktopCall.accountId!==me?.id)return;const c=chats.find(c=>c.id===pendingDesktopCall.chatId);if(c){setPendingDesktopCall(null);calls.current?.start(c,pendingDesktopCall.video);}},[pendingDesktopCall,me?.id,token,chats]);
 const changeDraft=(patch,id=activeRef.current)=>setDrafts(all=>{const old=patch.edit===null?originalDraft(all[id]):all[id]||blank(),mapped=typeof patch.text==='string'&&!Object.hasOwn(patch,'entities')?reconcileEntities(old.text,patch.text,old.entities||[]):{};return {...all,[id]:{...old,...mapped,...patch}};});
 function cancelRecording(){recordingRequest.current++;recordingPress.current=null;if(recordingState.current)recordingState.current.cancelled=true;if(recorder.current&&recorder.current.state!=='inactive')recorder.current.stop();recorder.current?.stream.getTracks().forEach(t=>t.stop());recorder.current=null;setRecording(false);}
 const clearSession=useCallback(()=>{clearEmojiCache();setMediaPreview(null);setAppearanceOpen(false);setReactionPeople(null);setDragging(false);setNotificationSettings(false);setPhoto(null);setEmojiOpen(false);setPollOpen(false);setChecklistOpen(false);setProfileId(null);clearStoredSession();setToken('');setMe(null);setChats([]);setMessages([]);setSelectedIds(new Set());setActive(null);activeRef.current=null;epoch.current++;clearSavedDrafts();setPins([]);setPanel(null);setForward(null);setDeleting(null);setFocused(null);setJumpTarget(null);setQuery('');setChatFilter('all');setPeople([]);uploadControl.current?.abort();cancelRecording();setCommunityModal(null);setTopicsGroup(null);setInfoOpen(false);setDataOpen(false);},[clearSavedDrafts]);
 const handleError=useCallback(e=>{if(e.name==='AbortError')return;if(e.status===401)clearSession();setError(e.message||'Ошибка соединения');},[clearSession]);
 const chatPreferences=useRef([]);chatPreferences.current=chats;
 const refreshChats=useCallback(async()=>{const owner=me?.id;const rows=await request('/chats',token);if(owner!==userRef.current)return rows;setChats(rows);if(activeRef.current&&!rows.some(c=>c.id===activeRef.current)){handlers.current.closeActive();}return rows;},[token,me?.id]);
 useEffect(()=>window.volnaDesktop?.onOpenChat(async value=>{const id=typeof value==='number'?value:value.chatId,account=typeof value==='object'?value.accountId:null;if(!Number.isSafeInteger(id))return;if(account&&account!==userRef.current&&calls.current?.isBusy()){setError('Завершите звонок перед переключением аккаунта');return;}pendingChat.current=id;pendingAccount.current=account;try{if(account&&account!==userRef.current)await selectAccount(account);else if(token)await refreshChats();}catch(e){setError(e.message);}}),[token,refreshChats]);
 function closeActive(){setReturnTo(null);setUnreadStart(null);setPinsOpen(false);setEmojiOpen(false);setSearch('');setScheduledOpen(false);setScheduleDraft(false);setMediaPreview(null);setSelectedIds(new Set());setInfoOpen(false);cancelRecording();activeRef.current=null;epoch.current++;setActive(null);forumFeed.current=false;setForumAll(false);setMessages([]);setPins([]);setPanel(null);setFocused(null);setJumpTarget(null);setForward(null);setDeleting(null);setCommunityModal(null);}
 function showHistory(id,rows,anchor,keepSearch=false){
  const index=rows.findIndex(row=>row.id===anchor);
  if(activeRef.current!==id||index<0)return false;
  // Both the calendar and /messages?around return up to 25 rows on each side,
  // with the anchor included in the first half. Never splice in a distant tail.
  historyEnd.current=rows.at(-1).id;
  historyWindow.current=rows.length-index-1>=25;
  setNewer(historyWindow.current);setOlder(index>=24);
  nearBottom.current=false;setAtBottom(false);setOpeningChat(false);
  setPinsOpen(false);if(!keepSearch)setPanel(null);setFocused(null);setSelectedIds(new Set());
  setMessages(rows);setJumpTarget({id:anchor,chat:id});
  return true;
 }
 async function refreshMessages(id=activeRef.current,{initial=false,anchor=null,firstUnread=null}={}){
  if(!id)return;
  const version=epoch.current;
  const cursor=anchor?'around='+anchor:historyWindow.current?'before='+(historyEnd.current+1):'';
  const [rows,pinned]=await Promise.all([
   request(`/chats/${id}/messages?${forumFeed.current?'forum=1&':''}${cursor}`,token),
   request(`/chats/${id}/pins`,token)
  ]);
  if(activeRef.current!==id||version!==epoch.current)return;
  setPins(pinned);
  if(anchor){showHistory(id,rows,anchor);return;}
  // Own and deleted messages fill history pages but do not count as unread.
  // Never expose or mark the tail as read until we know the boundary is visible.
  if(firstUnread&&rows.length===50&&rows[0].id>firstUnread){
   const around=await request('/chats/'+id+'/messages?around='+firstUnread,token);
   if(version===epoch.current)showHistory(id,around,firstUnread);
   return;
  }
  const previousEnd=messages.at(-1)?.id;
  // A full page without overlap after reconnect is a new window. Appending it
  // would strand the intervening messages behind our old pagination cursor.
  if(!initial&&!cursor&&previousEnd&&rows.length===50&&rows[0].id>previousEnd){
   epoch.current++;setLoading(false);setOlder(true);setJumpTarget(null);
   setMessages(current=>merge(rows,current.filter(m=>m.id>rows.at(-1).id)));
  }else{
   setMessages(current=>merge(current,rows));
   if(initial)setOlder(rows.length===50);
  }
  if(rows.length&&!forumFeed.current)request(`/chats/${id}/delivered`,token,{message_id:rows.at(-1).id}).catch(handleError);
 }
 const mediaSync=useRef(null);
 // A reconnect only reloads one history page. Revalidate media from older
 // pages too, without downloading any thumbnails or replacing message text.
 async function refreshMediaState(signal){
  if(!desktop||!activeRef.current)return;
  const run=mediaSync.current={touched:new Set()},revision=epoch.current,chat=activeRef.current;
  const groups=new Map();
  for(const row of [focused,mediaPreview?.file?.message,...(mediaPreview?.gallery||[]).map(f=>f.message),...pins,...messages]){
   if(!row?.chat_id||!row.id||row.deleted_at||row.expression||!(/^(image|video)\//.test(row.attachment?.mime)))continue;
   if(!groups.has(row.chat_id))groups.set(row.chat_id,new Map());
   groups.get(row.chat_id).set(row.id,row);
  }
  const stale=()=>signal.aborted||revision!==epoch.current||chat!==activeRef.current||mediaSync.current!==run;
  for(const [id,byId] of groups){
   const ids=[...byId.keys()];
   for(let start=0;start<ids.length;start+=1000){
    if(stale())return;
    const batch=ids.slice(start,start+1000);
    const data=await request('/chats/'+id+'/media-state',token,{message_ids:batch},signal).catch(()=>null);
    if(stale())return;
    if(!Array.isArray(data)||!data.every(s=>Number.isSafeInteger(s?.id)&&[0,1].includes(s.media_spoiler)))continue;
    const state=new Map(data.map(row=>[row.id,row])),updates=new Map();
    for(const mid of batch){
     if(run.touched.has(mid))continue;
     const m=byId.get(mid),next=state.get(mid);
     if(next&&next.media_spoiler===m.media_spoiler&&next.album_order===m.album_order)continue;
     const message=next?{...m,...next}:{...m,deleted_at:'removed',attachment:null};
     updates.set(mid,message);
     window.dispatchEvent(new CustomEvent('volna-media-event',{detail:{type:'message-update',message}}));
    }
    if(!updates.size)continue;
    const patch=m=>{
     const update=updates.get(m?.id);
     if(!update||run.touched.has(m.id))return m;
     if(update.deleted_at)return null;
     return {...m,media_spoiler:update.media_spoiler,album_order:update.album_order};
    };
    const apply=rows=>rows.map(patch).filter(Boolean);
    setMessages(apply);setPins(apply);setFocused(patch);
    setMediaPreview(value=>{
     const original=value?.file?.message,update=updates.get(original?.id||value?.file?.messageId);
     if(!update||run.touched.has(update.id))return value;
     return update.deleted_at||update.media_spoiler&&!original?.media_spoiler?null:value;
    });
   }
  }
 }
 const historySync=useRef(0);
 async function refreshHistoryState(signal){
  if(!activeRef.current||!messages.length)return;
  const serial=++historySync.current,version=epoch.current,chat=activeRef.current,forum=forumFeed.current;
  const stale=()=>signal.aborted||serial!==historySync.current||version!==epoch.current||chat!==activeRef.current;
  const delta=await changedHistory([...messages,...pins,focused],(id,versions)=>
   request('/chats/'+id+'/changes',token,{versions},signal),stale).catch(()=>null);
  if(!delta||stale()||!delta.removed.size&&!delta.updates.size)return;
  setMessages(rows=>applyHistoryChanges(rows,delta,false,forum));
  setPins(rows=>applyHistoryChanges(rows,delta,true));
  setFocused(row=>row?applyHistoryChanges([row],delta,false,forum)[0]||null:null);
 }
 handlers.current={refreshMessages,refreshChats,handleError,closeActive,refreshMediaState,refreshHistoryState};
 useEffect(()=>{
  if(!jumpTarget||jumpTarget.chat!==active)return;
  const element=document.getElementById('message-'+jumpTarget.id);if(!element)return;
  nearBottom.current=false;setAtBottom(false);
  const frame=requestAnimationFrame(()=>{element.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'});element.classList.add('message-jump-highlight');
   const el=list.current;
   if(desktop&&el&&!historyWindow.current&&el.scrollHeight<=el.clientHeight+1){
    nearBottom.current=true;setAtBottom(true);
   }});
  const timer=setTimeout(()=>setJumpTarget(current=>current===jumpTarget?null:current),1800);
  return()=>{cancelAnimationFrame(frame);clearTimeout(timer);element.classList.remove('message-jump-highlight');};
 },[jumpTarget,active]);

 useEffect(()=>{if(chat&&chat.can_send===0&&recording)cancelRecording();},[chat?.can_send,recording]);
 useEffect(()=>{
  if(!active||loading||busy||recording||!canSend)return;
  let frame;
  const focusComposer=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{
   const input=composerInput.current,focused=document.activeElement;
   if(!input||document.hidden||document.querySelector('[role="dialog"],.modal,.details-panel,.desktop-chat-search,.sidebar-page,.app-menu[open],.message-actions[open]'))return;
   if(window.getSelection()?.isCollapsed===false)return;
   if(focused!==input&&focused?.matches('input,textarea,[contenteditable="true"]'))return;
   input.focus({preventScroll:true});
  });};
  const clicked=e=>{if(e.target.closest('.conversation')&&!e.target.closest('input,textarea,[contenteditable="true"],summary,button,a,[data-message-id],.message-text'))focusComposer();};
  focusComposer();document.addEventListener('click',clicked,true);window.addEventListener('focus',focusComposer);
  return()=>{cancelAnimationFrame(frame);document.removeEventListener('click',clicked,true);window.removeEventListener('focus',focusComposer);};
 },[active,loading,busy,recording,canSend,emojiOpen,pollOpen,checklistOpen,draft.edit?.id]);
 useEffect(()=>{
  if(!active||!nearBottom.current)return;
  const frame=requestAnimationFrame(()=>{if(list.current)list.current.scrollTop=list.current.scrollHeight;});
  return()=>cancelAnimationFrame(frame);
 },[emojiOpen,active]);
 useEffect(()=>{const input=composerInput.current;if(input){input.style.height='auto';input.style.height=Math.min(150,Math.max(36,input.scrollHeight))+'px';}},[draft.text,active,appearance.size]);
 useEffect(()=>{if(!notice)return;const t=setTimeout(()=>setNotice(''),2200);return()=>clearTimeout(t);},[notice]);
 useWindowTitle({chats,chat,token,desktopNotifications});
 useEffect(()=>{if(!token)return;const controller=new AbortController();request('/me',token,undefined,controller.signal).then(user=>{setMe(user);}).catch(handleError);return()=>controller.abort();},[token,handleError]);
 useEffect(()=>{if(!token)return;const controller=new AbortController();
 const sync=()=>{handlers.current.refreshHistoryState(controller.signal);handlers.current.refreshMediaState(controller.signal);handlers.current.refreshChats().catch(handleError);handlers.current.refreshMessages().catch(handleError);};
  const owner=userRef.current;
  events(token,controller.signal,event=>{if(controller.signal.aborted||owner!==userRef.current)return;
   if(event.message){
    const m=event.message;
    mediaSync.current?.touched.add(m.id);
    if(m.deleted_at||m.media_spoiler)setMediaPreview(v=>v&&(v.file.message?.id||v.file.messageId)===m.id&&
     (m.deleted_at||!v.file.message?.media_spoiler)?null:v);
   }
   window.dispatchEvent(new CustomEvent('volna-media-event',{detail:event}));if(event.type==='stories'||event.type==='story-seen'||event.type==='draft')return;if(event.type==='emoji_pack.updated'){window.dispatchEvent(new Event('volna-emoji-packs-updated'));return;}if(event.type==='emoji_asset.unavailable'){clearEmojiCache();handlers.current.refreshMessages().catch(handleError);return;}if(event.type==='scheduled'){setScheduledRevision(v=>v+1);return;}if(event.type==='folders-update'){window.dispatchEvent(new Event('volna-folders-updated'));return;}if(event.call_history)window.dispatchEvent(new Event('volna-call-history-updated'));if(event.type==='history-cleared'){if(forumFeed.current)setMessages(rows=>rows.filter(m=>m.chat_id!==event.chat_id));if(event.chat_id===activeRef.current){if(event.deleted)handlers.current.closeActive();else{epoch.current++;historyWindow.current=false;setNewer(false);setOlder(false);setLoading(false);setJumpTarget(null);setMessages([]);setPins([]);handlers.current.refreshMessages().catch(handleError);}}window.dispatchEvent(new Event('volna-call-history-updated'));}if(event.type==='contacts'){window.dispatchEvent(new Event('volna-contacts-updated'));}if(event.type==='ready'){sync();request('/me',token).then(setMe).catch(handleError);return;}if(event.type==='profile'){setProfileRevision(v=>v+1);request('/me',token).then(setMe).catch(handleError);}if(event.type==='removed'&&forumFeed.current)setMessages(rows=>rows.filter(m=>m.chat_id!==event.chat_id));if(event.type==='removed'&&event.chat_id===activeRef.current){handlers.current.closeActive();setError('Доступ к сообществу закрыт');}if(event.type==='message'&&userRef.current&&event.message.sender_id!==userRef.current){request(`/chats/${event.message.chat_id}/delivered`,token,{message_id:event.message.id}).catch(handleError);if(event.notify!==false&&!chatPreferences.current.find(c=>c.id===event.message.chat_id)?.muted)notifyDesktopMessage({...event.message,silent:event.silent?1:event.message.silent},userRef.current,{chat:chatPreferences.current.find(c=>c.id===event.message.chat_id)});if(!window.volnaDesktop&&event.notify!==false&&document.visibilityState==='visible'){const preview=event.message.text||event.message.attachment?.name||'Новое вложение';setNotice(`${event.message.sender_name||'Новое сообщение'}: ${preview}`.slice(0,120));}}if(event.type==='message-update'&&event.reaction?.active&&event.reaction.user_id!==userRef.current&&event.message?.sender_id===userRef.current&&event.notify!==false)notifyDesktopMessage({...event.message,text:event.reaction.emoji+' на ваше сообщение'},userRef.current,{reaction:true,chat:chatPreferences.current.find(c=>c.id===event.message.chat_id)});if(['message','read'].includes(event.type))setTopicsRevision(v=>v+1);if(event.type==='topics'){setTopicsRevision(v=>v+1);if(forumFeed.current&&event.topic_event==='topic.deleted')setMessages(rows=>rows.filter(m=>m.chat_id!==event.topic_id));}if(event.type==='community')setCommunityRevision(v=>v+1);handlers.current.refreshChats().catch(handleError);
   if(historyWindow.current&&event.message?.id>historyEnd.current){
    if(event.type==='message-update'&&event.message.chat_id===activeRef.current)handlers.current.refreshMessages().catch(handleError);
    return;
   }
   if(!['message','message-update'].includes(event.type))return;
   const {message}=event,forum=forumFeed.current;
   if((forum?message.group_id:message.chat_id)!==activeRef.current)return;
   setMessages(current=>{
    const rows=current.map(m=>m.reply?.id===message.id?{...m,reply:{...m.reply,
     text:message.deleted_at?'Сообщение удалено':m.reply.quote?m.reply.text:message.text||'Вложение',
     quote:message.deleted_at?null:m.reply.quote,deleted:!!message.deleted_at}}:m);
    // Deleted posts are absent from the combined feed, so merging a fresh
    // page alone would keep both deleted text and stale edits on older pages.
    if(forum&&message.deleted_at)return rows.filter(m=>m.id!==message.id);
    return event.type==='message'||rows.some(m=>m.id===message.id)?merge(rows,[message]):rows;
   });
   setFocused(current=>current?.id===message.id?(forum&&message.deleted_at?null:message):current);
   if(event.type==='message'){
    if(desktop&&!nearBottom.current&&!forum&&message.sender_id!==owner&&!message.deleted_at)setUnreadStart(current=>current??message.id);
    if(nearBottom.current)requestAnimationFrame(()=>bottom.current?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'}));
   }else handlers.current.refreshMessages().catch(handleError);
 },value=>{if(!controller.signal.aborted)setOnline(value);},clearSession);
 const focus=()=>{if(!document.hidden)sync();};document.addEventListener('visibilitychange',focus);
 return()=>{controller.abort();document.removeEventListener('visibilitychange',focus);};},[token,handleError,clearSession]);
 useEffect(()=>{if(!token||query.trim().length<2){setPeople([]);return;}const controller=new AbortController();const timer=setTimeout(()=>request('/users?q='+encodeURIComponent(query.trim()),token,undefined,controller.signal).then(setPeople).catch(handleError),250);return()=>{clearTimeout(timer);controller.abort();};},[query,token,handleError]);
 useEffect(()=>{const last=messages.at(-1);if(scheduledOpen||pinsOpen||newer||loading||forumAll||!active||!last||document.hidden||!atBottom||callOverlay)return;const key=active+':'+last.id;if(readRef.current===key)return;readRef.current=key;request(`/chats/${active}/read`,token,{message_id:last.id}).catch(e=>{readRef.current='';handleError(e);});},[messages,active,token,handleError,atBottom,callOverlay,forumAll,scheduledOpen,pinsOpen,newer,loading]);
 const {rows:results,more:searchMore,busy:searchBusy,error:searchError,loadMore:moreSearch}=useMessageSearch(token,panel==='search'&&active?search:'',{chat:active,forum:forumAll,saved:desktop&&!!chat?.saved});
 const {rows:globalResults,more:globalMore,busy:globalBusy,error:globalError,loadMore:moreGlobalSearch}=useMessageSearch(token,query);
 useEffect(()=>{if(!recording)return;const timer=setInterval(()=>setRecordSeconds(v=>v+1),1000);return()=>clearInterval(timer);},[recording]);
 useEffect(()=>{if(recordSeconds>=120&&recording)finishRecording(recordingPress.current);},[recordSeconds,recording]);
 useEffect(()=>{if(!token||!me||!pendingChat.current||pendingAccount.current&&pendingAccount.current!==me.id)return;const id=pendingChat.current;if(chats.some(c=>c.id===id)){pendingChat.current=null;select(id);history.replaceState(null,'',location.pathname);}},[token,me,chats]);
 useEffect(()=>{const open=async e=>{if(e.data?.type!=='volna-open-chat'||!Number.isSafeInteger(e.data.chat_id))return;const account=e.data.account_id;if(account&&account!==userRef.current&&calls.current?.isBusy()){setError('Завершите звонок перед переключением аккаунта');return;}pendingChat.current=e.data.chat_id;pendingAccount.current=account;try{if(account&&account!==userRef.current)await selectAccount(account);else if(token)await refreshChats();}catch(e){setError(e.message);}};navigator.serviceWorker?.addEventListener('message',open);return()=>navigator.serviceWorker?.removeEventListener('message',open);},[token,refreshChats,handleError]);
 useEffect(()=>{if(!active||!token||!navigator.serviceWorker)return;navigator.serviceWorker.getRegistration().then(r=>r?.getNotifications({tag:me?.id+':chat-'+active})).then(list=>list?.forEach(n=>n.close())).catch(()=>{});},[active,messages,token]);

 useEffect(()=>{if(!token||!pendingProfile.current)return;const controller=new AbortController();request('/public/users/'+encodeURIComponent(pendingProfile.current),token,undefined,controller.signal).then(user=>{setProfileId(user.id);pendingProfile.current=null;}).catch(handleError);return()=>controller.abort();},[token,handleError]);
 function openSearchResult(m){setQuery('');return select(m.chat_id,{anchor:m.id});}
 function openChatSearch(){
  if(!activeRef.current)return;
  if(desktop){setInfoOpen(false);setEmojiOpen(false);}
  setPanel('search');
  requestAnimationFrame(()=>focusTarget('[aria-label="Текст поиска"]'));
 }
 function closeChatSearch(){
  jumpRequest.current++;setPanel(null);
  requestAnimationFrame(()=>composerInput.current?.focus({preventScroll:true}));
 }
 useEffect(()=>{
  const key=e=>{
   if(e.defaultPrevented||e.isComposing||document.querySelector('[role="dialog"]:not(.info-panel)'))return;
   const ctrl=e.ctrlKey||e.metaKey;
   if(e.key==='Escape'){
    if(emojiOpen)setEmojiOpen(false);
    else if(infoOpen)setInfoOpen(false);
    else if(panel)closeChatSearch();
    else if(pinsOpen)setPinsOpen(false);
    else if(formatOpen)setFormatOpen(false);
    else if(selectedIds.size)setSelectedIds(new Set());
    else if(draft.edit)changeDraft({edit:null});
    else if(draft.reply)changeDraft({reply:null});
    else if(desktop&&activeRef.current&&!recording&&!document.querySelector('.search-sidebar,.sidebar-page,.app-menu[open],.message-actions[open]'))handlers.current.closeActive();
    else return;
    e.preventDefault();
   }else if(ctrl&&!e.altKey){
    if(e.key.toLowerCase()==='k'||desktop&&e.code==='KeyK'){
     e.preventDefault();
     if(desktop){
      if(activeRef.current&&window.matchMedia('(max-width:760px)').matches)handlers.current.closeActive();
      setPanel(null);setInfoOpen(false);setSearchRequest(n=>n+1);
     }
     else focusTarget('.sidebar .search input');
    }else if((e.key.toLowerCase()==='f'||desktop&&e.code==='KeyF')&&activeRef.current){
     e.preventDefault();openChatSearch();
    }else if(desktop&&e.code==='Slash'&&token){
     e.preventDefault();setShortcutsOpen(true);
    }
   }
  };
  document.addEventListener('keydown',key);
  return()=>document.removeEventListener('keydown',key);
 },[desktop,token,emojiOpen,infoOpen,panel,pinsOpen,formatOpen,selectedIds.size,draft.edit,draft.reply,recording]);
 async function select(id,options={}){
  setReturnTo(null);setDragging(false);
  const version=++epoch.current;
  const opening=desktop&&options.resumeUnread&&!options.anchor&&!options.forum?chats.find(c=>c.id===id):null;
  const unread=opening?.first_unread_id||null;
  setUnreadStart(unread);
  setScheduledOpen(false);setScheduleDraft(false);historyWindow.current=false;setNewer(false);setOlder(false);
  forumFeed.current=options.forum===true;setForumAll(forumFeed.current);setCalendar(null);setMediaPreview(null);
  setOpeningChat(true);setSelectedIds(new Set());setInfoOpen(false);setPinsOpen(false);
  nearBottom.current=!options.anchor&&!unread;setAtBottom(nearBottom.current);
  setPhoto(null);setEmojiOpen(false);setPollOpen(false);setChecklistOpen(false);cancelRecording();
  activeRef.current=id;setActive(id);setMessages([]);setPins([]);setPanel(null);setFocused(null);setJumpTarget(null);
  setSearch('');setError('');setLoading(true);readRef.current='';
  try{
   // For long unread runs go directly to the boundary. For short runs prefer a full latest page.
   const resume=unread&&opening.unread>24;
   try{await refreshMessages(id,{initial:true,anchor:resume?unread:options.anchor,firstUnread:unread});}
   catch(e){
    if(!unread||e.status!==404||version!==epoch.current)throw e;
    setUnreadStart(null);
    await refreshMessages(id,{initial:true});
   }
  }catch(e){if(version===epoch.current)handleError(e);}
  finally{if(version===epoch.current)setLoading(false);}
 }
 function latest(){
  setReturnTo(null);setUnreadStart(null);
  if(historyWindow.current)return select(activeRef.current,{forum:forumFeed.current});
  nearBottom.current=true;setAtBottom(true);setJumpTarget(null);
  bottom.current?.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 }
 function showSent(id,sent){
  if(activeRef.current!==id)return;
  if(historyWindow.current){latest();return;}
  setMessages(rows=>merge(rows,Array.isArray(sent)?sent:[sent]));
  requestAnimationFrame(()=>{if(activeRef.current===id&&!historyWindow.current)latest();});
 }
 async function updateChatPreference(chat,patch){try{await request(`/chats/${chat.id}/preferences`,token,patch);document.querySelectorAll('.chat-actions[open]').forEach(menu=>{menu.removeAttribute('open');});await refreshChats();return true;}catch(e){handleError(e);return false;}}
 async function startChat(user){try{const result=await request('/chats',token,{user_id:user.id});await refreshChats();setQuery('');select(result.id);}catch(e){handleError(e);}}
 async function saved(){try{const result=await request('/saved',token,{});await refreshChats();select(result.id);}catch(e){handleError(e);}}
 const restoreDemo=()=>{resetDemo();closeActive();refreshChats().catch(handleError);setDataOpen(false);setNotice('Демо-данные восстановлены');};
 async function logout(){if(demo){setOutbox([]);setToken('');setMe(null);setActive(null);activeRef.current=null;setChats([]);setMessages([]);return;}try{await request('/logout',token,{});clearSession();}catch(e){handleError(e);}}
 useEffect(()=>{if(scheduledOpen&&draft.edit)changeDraft({edit:null});},[scheduledOpen,active]);
 async function sendBotCommand(command){
  const id=activeRef.current;
  if(!id||busy||recording||uploading||scheduledOpen||!canSend)return false;
  await dispatchSend(id,{...blank(),text:command});
  return true;
 }
 async function send(e){e.preventDefault();if(confirmingFiles)return;if(scheduledOpen){if(!draft.text.trim()&&!draft.file)return;setScheduleDraft(true);return;}await dispatchSend(active,draft);}
 async function removePending(owner,clientId){
  try{await removeStoredPending(owner,clientId);}
  catch{if(userRef.current===owner)setError('Не удалось очистить локальную очередь. Проверьте доступ к хранилищу.');}
  setOutbox(items=>items.filter(item=>item.owner!==owner||item.clientId!==clientId));
 }
 function discardUploads(files){
  for(const file of files)if(file.uploaded)request(`/uploads/${file.uploaded.id}/discard`,token,{}).catch(()=>{});
 }
 function cancelPending(pending){
  if(pending.state==='sending'){uploadControl.current?.abort();return;}
  discardUploads([pending.snapshot.file,...(pending.snapshot.files||[])].filter(Boolean));
  return removePending(pending.owner,pending.clientId);
 }
 async function dispatchSend(id,snapshot,options={},retry=null,sourceDraft=snapshot){
  if(snapshot.file?.windowsMode)return;
  if(!id||(!canSend&&!options.forwards)||busy||uploading||recording||(!snapshot.text.trim()&&!snapshot.file&&!snapshot.edit&&!options.expression_id))return;
  setBusy(true);setError('');
  // A full device can leave the original text in the editor. Pressing
  // Send again must reuse the id of that exact snapshot, too.
  retry??=outbox.find(item=>item.owner===userRef.current&&item.chat_id===id&&(item.snapshot===snapshot||failedDrafts.current.get(item.snapshot)===sourceDraft));
  if(retry){
   options=retry.options;
   sourceDraft=failedDrafts.current.get(retry.snapshot)||sourceDraft;
   snapshot=retry.snapshot;
  }
  const owner=userRef.current,clientId=retry?.clientId||messageId();
  const files=[snapshot.file,...(snapshot.files||[])].filter(Boolean);
  const controller=files.some(f=>f.raw)?new AbortController():null;
  if(controller){uploadControl.current=controller;setUploading(true);}
  const patch=changes=>setOutbox(items=>items.map(item=>item.owner===owner&&item.clientId===clientId?{...item,...changes}:item));
  const progress=value=>patch({progress:value});
  const pending={clientId,chat_id:id,owner,snapshot,options,created:retry?.created||Date.now(),state:'sending',progress:{index:0,sent:0,total:files[0]?.size||0}};
  let persistent=true;
  async function persist(clearDraft=false){
   try{await savePending(pending,clearDraft,sourceDraft);}
   catch{persistent=false;}
  }
  try{
   if(!snapshot.edit){
    // Commit the original id and files before the first network request. A
    // restart at any later stage offers an explicit, idempotent retry.
    setOutbox(items=>[...items.filter(item=>item.owner!==owner||item.clientId!==clientId),pending]);
    // The durable draft contains original files, the outbox gets the prepared copies.
    await persist(drafts[id]===sourceDraft);
    if(!persistent&&sourceDraft!==snapshot)failedDrafts.current.set(snapshot,sourceDraft);
    if(persistent&&owner===userRef.current){
     setDrafts(all=>all[id]===sourceDraft?{...all,[id]:blank()}:all);
     requestAnimationFrame(()=>{if(activeRef.current===id){bottom.current?.scrollIntoView();composerInput.current?.focus({preventScroll:true});}});
    }
   }
   for(let attempt=0;;attempt++){
    controller?.signal.throwIfAborted();
    if(owner!==userRef.current){patch({state:'error',error:'Отправка приостановлена при смене аккаунта.'});return;}
    let changed=false;
    if(windowsMedia&&files.length>1&&controller){
     try{
      await uploadWindowsAlbum(files,controller.signal,(raw,update)=>uploadFile(raw,token,controller.signal,update),progress);
      changed=true;
     }catch(error){
      if(!controller.signal.aborted&&owner===userRef.current&&files.some(f=>f.uploaded))await persist();
      throw error;
     }
    }else for(let index=0;index<files.length;index++){
     const file=files[index];
     if(file.raw&&!file.uploaded){
      progress({index,sent:0,total:file.size});
      file.uploaded=await uploadFile(file.raw,token,controller.signal,(sent,total)=>{
       if(!controller.signal.aborted)progress({index,sent,total});
      });
      changed=true;
     }
     controller?.signal.throwIfAborted();
     if(owner!==userRef.current){patch({state:'error',error:'Отправка приостановлена при смене аккаунта.'});return;}
     if(snapshot.voice&&file.raw&&file.uploaded)seedVoiceBlob(file.uploaded.id,token,file.raw);
    }
    // A lost response must retry with the exact same server attachment ids.
    if(changed)await persist();
    controller?.signal.throwIfAborted();
    if(owner!==userRef.current){patch({state:'error',error:'Отправка приостановлена при смене аккаунта.'});return;}
    if(controller){progress({committing:true});uploadControl.current=null;}
    const attachments=files.map(f=>f.uploaded||f);
    const payload={...options,text:snapshot.text,emoji_entities:(snapshot.entities||[]).map(({id,start,length})=>({id,start,length})),
     reply_to:snapshot.reply?.id||null,reply_quote:snapshot.reply?.quote||null,client_id:clientId,
     ...(attachments.length>1?{attachment_ids:attachments.map(f=>f.id)}:{attachment_id:attachments[0]?.id||null})};
    const scheduled=options.schedule_at||options.when_online;
    let message;
    const unstage=windowsMedia&&!scheduled&&files.length?stageWindowsPhotos(files,token):null;
    try{
     if(options.forwards){
      message=[];
      // A retry can recover a partially acknowledged selection. The server
      // deduplicates each forwarded message with its original id.
      for(const row of options.forwards){
       if(owner!==userRef.current)throw Error('Смена аккаунта');
       message.push(await request('/messages/'+row.id+'/forward',token,{chat_id:id,client_id:row.clientId}));
      }
     }else if(snapshot.edit)message=await request(`/messages/${snapshot.edit.id}/edit`,token,{text:snapshot.text,emoji_entities:payload.emoji_entities});
     else message=await postChatAttachments(attachments,payload,scheduled,(route,item)=>{
      if(owner!==userRef.current)throw Error('Смена аккаунта');
      return request(`/chats/${id}/${route}`,token,item);
     });
     if(unstage&&owner===userRef.current)confirmWindowsPhotos(token,message);
    }catch(error){
     // Only an explicit expiry means the original upload was not consumed.
     // Network failures, moderation and access errors never trigger a reupload.
     if(attempt||error.code!=='UPLOAD_EXPIRED'||!files.length||!files.every(f=>f.raw))throw error;
     for(const file of files.slice(error.expiredFileIndex??0))delete file.uploaded;
     uploadControl.current=controller;
     continue;
    }finally{unstage?.();}
    if(!snapshot.edit)await removePending(owner,clientId);
    if(owner!==userRef.current)return;
    if(!persistent)setDrafts(all=>all[id]===sourceDraft?{...all,[id]:blank()}:all);
    if(scheduled){
     setScheduledRevision(v=>v+1);setNotice('Сообщение запланировано');
     if(activeRef.current===id)setScheduledOpen(true);
     return;
    }
    if(snapshot.edit){
     setDrafts(all=>all[id]===snapshot?{...all,[id]:originalDraft(snapshot)}:all);
     if(activeRef.current===id)setMessages(rows=>rows.map(m=>m.id===message.id?message:m));
    }else showSent(id,message);
    refreshChats().catch(handleError);
    return;
   }
  }catch(e){
   if(controller?.signal.reason==='account-change'){
    patch({state:'error',error:'Отправка приостановлена при смене аккаунта.'});
   }else if(controller?.signal.aborted){
    discardUploads(files);
    await removePending(owner,clientId);
   }else if(owner===userRef.current&&(snapshot.edit||e.status===401)){
    handleError(e);
   }else if(!snapshot.edit){
    const reason=e.status?e.message:'Сбой соединения. Проверьте сеть и повторите отправку.';
    patch({state:'error',error:reason+(persistent?'':' Сообщение доступно только до закрытия приложения. Не удалось сохранить его на устройстве.')});
   }
  }finally{
   if(uploadControl.current===controller)uploadControl.current=null;
   setUploading(false);setBusy(false);
  }
 }
 // Apply the selection with the editor update. A later frame can overwrite a
 // fresh click or a new selection, especially when returning from the link dialog.
 const restoreFormatSelection=useRef(null);
 useLayoutEffect(()=>{
  const restore=restoreFormatSelection.current;
  if(!restore)return;
  restoreFormatSelection.current=null;
  const input=composerInput.current;
  if(!input||restore.chat!==active||restore.input!==input)return;
  input.focus({preventScroll:true});
  input.setSelectionRange(...restore.selection);
 });
 function closeFormat(chat,range){
  restoreFormatSelection.current={chat,selection:range,input:composerInput.current};
  setFormatDialog(null);
  setFormatError('');
 }
 function formatText(kind,option){
  if(['link','code'].includes(kind)&&option===undefined){setFormatError('');setFormatOption(kind==='link'?'https://':'js');setFormatDialog({kind,chat:active,selection:[...selection.current]});return;}
  try{
   const [start,end]=snapSelection(draft.text,...selection.current);
   const result=formatSelection(draft.text,draft.entities||[],start,end,kind,option);
   changeDraft({text:result.text,entities:result.entities});
   selection.current=result.selection;
   closeFormat(active,result.selection);
  }catch(e){if(formatDialog)setFormatError(e.message);else setError(e.message);}
 }
 useEffect(()=>window.volnaDesktop?.onFormat?.(kind=>{if(document.querySelector('[role="dialog"]:not(.info-panel)')||!activeRef.current||!canSend)return;formatText(kind);}),[draft,active,canSend]);
 async function attach(file,id=activeRef.current,optimizePhoto=false){if(!file||!id||uploadControl.current)return;const owner=userRef.current;setError('');try{const prepared=optimizePhoto?await preparePhoto(file):file;if(prepared.size>maxFileBytes)throw Error('Максимальный размер файла — '+maxFileMiB+' МБ');if(owner!==userRef.current)return;changeDraft({file:{id:'local-'+messageId(),name:prepared.name,mime:prepared.type||'application/octet-stream',size:prepared.size,raw:prepared},files:[],edit:null},id);}catch(e){handleError(e);}}
 async function attachMany(input,optimizePhotos=false,asFiles=false){
  const files=Array.from(input||[]),id=activeRef.current;
  if(!files.length||!id||!canSend||busy||recording||uploadControl.current||draft.edit)return;
  if(draft.file){setError('Сначала отправьте или уберите текущее вложение');return;}
  if(windowsMedia){
   try{
    const selected=windowsSelection(files,[],optimizePhotos&&!asFiles);
    setError('');setEmojiOpen(false);setFormatOpen(false);
    changeDraft({file:selected[0],files:selected.slice(1),edit:null},id);
   }catch(e){setError(e.message);}
   return;
  }
  if(files.length>10){setError('Можно отправить до 10 вложений');return;}
  for(const file of files){
   const limit=maxFileMiB;
   if(file.size>limit*1024*1024){setError('Слишком большой файл «'+file.name+'». Максимум '+limit+' МБ');return;}
  }
  if(files.length>1&&files.some(f=>!f.type.match(/^(image|video)\//))){setError('Вместе можно отправить только фото и видео. Другие файлы прикрепляйте отдельно.');return;}
  const owner=userRef.current;
  const prepare=file=>asFiles?asChatFile(file):optimizePhotos&&file.type.startsWith('image/')?preparePhoto(file):file;
  setError('');
  try{
   const prepared=await Promise.all(files.map(prepare));
   if(owner!==userRef.current)return;
   if(prepared.some(file=>file.size>maxFileBytes))throw Error('Максимальный размер файла после обработки — '+maxFileMiB+' МБ');
   const local=prepared.map(file=>({id:'local-'+messageId(),name:file.name,mime:file.type||'application/octet-stream',size:file.size,raw:file}));
   changeDraft({file:local[0],files:local.slice(1),edit:null},id);
  }catch(e){if(owner===userRef.current)handleError(e);}
 }
 async function removeAttachment(file){const id=active;try{file.raw&&!file.uploaded?null:await request(`/uploads/${file.uploaded?.id||file.id}/discard`,token,{});setDrafts(all=>{const d=all[id]||blank(),remaining=[d.file,...(d.files||[])].filter(f=>f&&f.id!==file.id);return {...all,[id]:{...d,file:remaining[0]||null,files:remaining.slice(1)}};});}catch(e){handleError(e);}}
 async function copyMessage(message){try{const text=message.text||message.attachment?.name||'',entities=(message.emoji_entities||[]).map(({id,start,length})=>({id,start,length})),mime='web application/x-volna-emoji+json';if(entities.length&&typeof ClipboardItem==='function'&&ClipboardItem.supports?.(mime)){try{await navigator.clipboard.write([new ClipboardItem({'text/plain':new Blob([text],{type:'text/plain'}),[mime]:new Blob([JSON.stringify({version:1,text,entities})],{type:'application/x-volna-emoji+json'})})]);}catch{await navigator.clipboard.writeText(text);}}else await navigator.clipboard.writeText(text);setNotice('Скопировано');}catch{setFocused(message);setError('Автокопирование недоступно. Выделите текст сообщения и скопируйте вручную.');}}
 function sendRecordedVoice(file,id){
  if(!id||activeRef.current!==id)return;
  const attachment={id:messageId(),raw:file,name:file.name,mime:file.type,size:file.size};
  if(scheduledOpen){changeDraft({file:attachment,files:[],edit:null},id);setScheduleDraft(true);return;}
  const reply=drafts[id]?.reply||null;
  if(reply)setDrafts(all=>all[id]?.reply===reply?{...all,[id]:{...all[id],reply:null}}:all);
  dispatchSend(id,{...blank(),voice:true,file:attachment,reply});
 }
 async function startRecording(press){if(uploading||busy||!press)return;if(calls.current?.isBusy()){recordingPress.current=null;setError('Завершите звонок перед записью голосового');return;}if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){recordingPress.current=null;setError('Для записи голоса откройте мессенджер по HTTPS и разрешите микрофон.');return;}
 music.pause();
 if(windowsMedia)window.dispatchEvent(new CustomEvent('volna-audio-play',{detail:null}));
 const id=press.chatId,requestId=++recordingRequest.current;let stream,state;try{stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:{ideal:1},sampleRate:{ideal:48000},echoCancellation:true,noiseSuppression:true,autoGainControl:true}});if(recordingRequest.current!==requestId||activeRef.current!==id||press.cancelled){stream.getTracks().forEach(t=>t.stop());return;}const type=['audio/webm;codecs=opus','audio/mp4;codecs=mp4a.40.2','audio/webm','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));const rec=new MediaRecorder(stream,{...(type?{mimeType:type}:{}),audioBitsPerSecond:type?.includes('opus')?64000:96000}),chunks=[];state={rec,cancelled:false};recordingState.current=state;recordStartedAt.current=performance.now();recorder.current=rec;
  rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};rec.onerror=()=>{state.cancelled=true;stream.getTracks().forEach(t=>t.stop());if(recorder.current===rec)recorder.current=null;if(recordingState.current===state)recordingState.current=null;recordingPress.current=null;setRecording(false);setError('Не удалось записать голос');};
  rec.onstop=()=>{stream.getTracks().forEach(t=>t.stop());if(recorder.current===rec)recorder.current=null;if(recordingState.current===state)recordingState.current=null;if(recordingPress.current===press)recordingPress.current=null;setRecording(false);if(!state.cancelled&&chunks.length){const mime=rec.mimeType.split(';')[0],file=new File(chunks,'Голосовое-'+Date.now()+(mime.includes('mp4')?'.m4a':'.webm'),{type:mime});sendRecordedVoice(file,id);}};
  rec.start();setRecordSeconds(0);setRecording(true);press.starting=false;if(press.stopRequested)finishRecording(press);
 }catch(e){stream?.getTracks().forEach(t=>t.stop());if(recordingRequest.current===requestId){if(state){state.cancelled=true;if(recordingState.current===state)recordingState.current=null;}recorder.current=null;recordingPress.current=null;setRecording(false);setError('Нет доступа к микрофону: '+(e.message||'проверьте разрешение'));}}}
 function finishRecording(press){if(!press||press.completed||press.cancelled)return;if(!recorder.current||recorder.current.state==='inactive'){press.stopRequested=true;return;}if(recordingState.current?.rec!==recorder.current)return;press.completed=true;if(performance.now()-recordStartedAt.current<250){recordingState.current.cancelled=true;setError('Запись слишком короткая');}recorder.current.stop();}
 function toggleRecording(){if(busy||uploading)return;if(recordingPress.current){finishRecording(recordingPress.current);return;}const press={chatId:activeRef.current,cancelled:false,completed:false,starting:true,stopRequested:false};recordingPress.current=press;startRecording(press);}
 async function action(message,name,data){try{const updated=await request(`/messages/${message.id}/${name}`,token,data);if(activeRef.current===message.chat_id){setMessages(current=>current.map(m=>m.id===updated.id?updated:m));if(name==='pin')composerInput.current?.focus({preventScroll:true});if(name==='pin')setPins(current=>data.pinned?[updated,...current.filter(m=>m.id!==updated.id)]:current.filter(m=>m.id!==updated.id));}if(name==='pin'||name==='delete')await refreshMessages();await refreshChats();}catch(e){handleError(e);}}
 async function saveMessage(message){
  if(busy||uploading||recording)return;
  const owner=userRef.current;
  try{
   const target=chats.find(c=>c.saved)||await request('/saved',token,{});
   if(owner!==userRef.current)return;
   await dispatchSend(target.id,{...blank(),text:'В избранное'},{forwards:[{id:message.id,clientId:messageId()}]});
  }catch(e){if(owner===userRef.current)handleError(e);}
 }
 async function forwardTo(id){
  if(!forward||busy||uploading||recording)return;
  const forwards=(forward.messages||[forward]).map(item=>({id:item.message.id,clientId:item.clientId}));
  setForward(null);setSelectedIds(new Set());
  await dispatchSend(id,{...blank(),text:'Пересылка · '+forwards.length},{forwards});
 }
 const prependPosition=useRef(null);
 useLayoutEffect(()=>{
  const previous=prependPosition.current;
  if(!previous)return;
  prependPosition.current=null;
  if(previous.version!==epoch.current||previous.list!==list.current)return;
  previous.list.scrollTop=previous.top+previous.list.scrollHeight-previous.height;
 },[messages]);
 async function loadPage(direction){
  const id=active,version=epoch.current,prepend=direction==='before';
  const cursor=prepend?messages[0]?.id:historyEnd.current;
  if(!id||!cursor||loading)return;
  setJumpTarget(null);
  const listElement=list.current,oldHeight=listElement.scrollHeight,oldTop=listElement.scrollTop;
  setLoading(true);
  try{
   const rows=await request(`/chats/${id}/messages?${direction}=${cursor}${forumFeed.current?'&forum=1':''}`,token);
   if(version!==epoch.current)return;
   // Measure on response, after any scrolling or image loads that occurred in flight.
   if(windowsMedia&&prepend&&list.current===listElement)
    prependPosition.current={version,list:listElement,top:listElement.scrollTop,height:listElement.scrollHeight};
   setMessages(current=>merge(current,rows));
   if(prepend){
    setOlder(rows.length===50);
    if(!windowsMedia)requestAnimationFrame(()=>{
     if(version===epoch.current&&list.current===listElement)listElement.scrollTop=oldTop+listElement.scrollHeight-oldHeight;
    });
   }else{
    if(rows.length)historyEnd.current=rows.at(-1).id;
    historyWindow.current=rows.length===50;setNewer(historyWindow.current);
   }
  }catch(e){if(version===epoch.current)handleError(e);}
  finally{if(version===epoch.current)setLoading(false);}
 }
 async function jump(message,keepSearch=false){
  const id=activeRef.current,version=epoch.current,serial=++jumpRequest.current;
  if(!id)return false;
  try{
   const current=await request('/messages/'+message.id,token);
   if(current.chat_id!==id||epoch.current!==version||serial!==jumpRequest.current)return false;
   if(!pinsOpen&&document.getElementById('message-'+current.id)){
    nearBottom.current=false;setAtBottom(false);if(!keepSearch)setPanel(null);setFocused(null);
    setMessages(previous=>merge(previous,[current]));setJumpTarget({id:current.id,chat:id});
    return true;
   }
   if(forumFeed.current){await select(id,{anchor:current.id});return true;}
   const rows=await request(`/chats/${id}/messages?around=${current.id}`,token);
   if(version!==epoch.current||serial!==jumpRequest.current)return false;
   epoch.current++;setLoading(false);
   return showHistory(id,rows,current.id,keepSearch);
  }catch(e){if(epoch.current===version&&serial===jumpRequest.current)handleError(e);return false;}
 }
 async function showReply(reply,source){
  if(reply.can_jump===false)return;
  if(reply.chat_id&&reply.chat_id!==activeRef.current)return select(reply.chat_id,{anchor:reply.id});
  if(await jump(reply)&&desktop&&source&&source.chat_id===activeRef.current)setReturnTo(source.id);
 }
 function quote(message,fragment=null){if(message.chat_id!==active)select(message.chat_id);changeDraft({reply:{...message,quote:fragment},edit:null},message.chat_id);focusTarget('.composer [role="textbox"]');}
 function edit(message){if(message.chat_id!==active)select(message.chat_id);setDrafts(all=>({...all,[message.chat_id]:editDraft(all[message.chat_id],message)}));focusTarget('.composer [role="textbox"]');}
 async function editReply(reply,id){
  if(reply.text!==undefined){setQuoteEditor({message:reply,chat:id});return;}
  try{
   const current=await request('/messages/'+reply.id,token);
   if(activeRef.current===id)setQuoteEditor({message:{...current,quote:reply.quote},chat:id});
  }catch(e){handleError(e);}
 }
 async function sendExpression(item){if(scheduledOpen){setNotice('Стикеры и GIF отправляются из обычной переписки. Здесь можно запланировать текст, фото, видео, файл или голосовое.');return;}const id=activeRef.current;if(!id||!canSend||busy||recording)return;setEmojiOpen(false);
  const reply=draft.reply;
  await dispatchSend(id,{...blank(),reply},{expression_id:item.id});
  if(reply&&userRef.current===me.id)setDrafts(all=>all[id]?.reply===reply?{...all,[id]:{...all[id],reply:null}}:all);
 }
 function insertEmoji(value,item){const [start,end]=selection.current,result=replaceText(draft.text,draft.entities||[],start,end,value,item?[{...item,start:0,length:value.length}]:[]);if(result.text.length>4000)return;changeDraft({text:result.text,entities:result.entities});selection.current=[result.caret,result.caret];requestAnimationFrame(()=>{composerInput.current?.focus();composerInput.current?.setSelectionRange(result.caret,result.caret);});}
 function eraseEmoji(){const [start,end]=selection.current,result=deleteGrapheme(draft.text,draft.entities||[],start,end,'backward');if(!result)return;changeDraft({text:result.text,entities:result.entities});selection.current=[result.caret,result.caret];requestAnimationFrame(()=>{composerInput.current?.focus();composerInput.current?.setSelectionRange(result.caret,result.caret);});}
 function pickEmoji(emoji){insertEmoji(emoji);}
 function pickCustomEmoji(item){insertEmoji(item.fallback_unicode||item.fallback,item);}
 function composerKey(e){
  if(e.nativeEvent.isComposing||e.altKey)return;
  if(desktop&&!e.shiftKey){
   const ctrl=e.ctrlKey||e.metaKey;
   if(e.key==='Enter'&&(ctrl||!ctrlEnter)){
    e.preventDefault();if(!e.repeat)send(e);return;
   }
   if(e.key==='Enter'&&ctrlEnter)return;
   if(ctrl&&e.key==='End'){e.preventDefault();latest();return;}
   if(ctrl&&['ArrowUp','ArrowDown'].includes(e.key)&&!draft.edit&&!forumAll&&!scheduledOpen){
    const rows=displayMessages.filter(m=>!m.deleted_at),direction=e.key==='ArrowUp'?-1:1;
    const index=draft.reply?rows.findIndex(m=>m.id===draft.reply.id):rows.length;
    const target=rows[index+direction];
    e.preventDefault();
    if(target){
     quote(target);
     document.getElementById('message-'+target.id)?.scrollIntoView({block:'nearest'});
    }else if(direction===1&&draft.reply)changeDraft({reply:null});
    return;
   }
  }
  if(e.key==='ArrowUp'&&!e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!draft.text&&!draft.file&&!draft.edit&&!draft.reply){const last=[...messages].reverse().find(m=>m.sender_id===me?.id&&!m.deleted_at&&!m.poll&&!m.checklist&&!m.expression);if(last){e.preventDefault();edit(last);return;}}if(e.ctrlKey||e.metaKey){const key=desktop&&/^Key[BIUK]$/.test(e.code)?e.code.slice(-1).toLowerCase():e.key.toLowerCase();
  if(desktop&&key==='k'&&e.currentTarget.selectionStart===e.currentTarget.selectionEnd)return;
  const kind={b:'bold',i:'italic',u:'underline',k:'link'}[key];if(kind){e.preventDefault();selection.current=[e.currentTarget.selectionStart,e.currentTarget.selectionEnd];formatText(kind);}return;}if(['Backspace','Delete'].includes(e.key)){const input=e.currentTarget,result=deleteGrapheme(draft.text,draft.entities||[],input.selectionStart,input.selectionEnd,e.key==='Backspace'?'backward':'forward');if(result){e.preventDefault();changeDraft({text:result.text,entities:result.entities});selection.current=[result.caret,result.caret];requestAnimationFrame(()=>input.setSelectionRange(result.caret,result.caret));}}else if(e.key==='Enter'&&!e.shiftKey&&window.matchMedia('(hover: hover) and (pointer: fine)').matches){e.preventDefault();send(e);}}
 function copyDraft(e){const [a,b]=snapSelection(draft.text,e.currentTarget.selectionStart,e.currentTarget.selectionEnd);if(a===b)return;e.preventDefault();const text=draft.text.slice(a,b),entities=(draft.entities||[]).filter(x=>x.start>=a&&x.start+x.length<=b).map(({id,start,length})=>({id,start:start-a,length}));e.clipboardData.setData('text/plain',text);try{e.clipboardData.setData('application/x-volna-emoji+json',JSON.stringify({version:1,text,entities}));}catch{}if(e.type==='cut'){const r=replaceText(draft.text,draft.entities||[],a,b,'');selection.current=[r.caret,r.caret];changeDraft({text:r.text,entities:r.entities});}}
 function pasteDraft(e){const files=clipboardFiles(e.clipboardData);if(files.length){e.preventDefault();if(!active||!canSend)return;if(busy||uploading||recording){setError('Дождитесь завершения текущей отправки или записи');return;}if(draft.edit){setError('Сначала завершите редактирование сообщения');return;}if(draft.file||photo){setError('Сначала отправьте или уберите текущее вложение');return;}const supported=file=>/^image\/(png|jpeg|webp)$/.test(file.type);if(!windowsMedia&&files.length===1&&supported(files[0])){if(files[0].size>maxFileBytes)setError('Максимальный размер фото — '+maxFileMiB+' МБ');else{setError('');setPhoto({file:files[0],chat:active});}}else attachMany(files,files.every(supported));return;}try{const data=JSON.parse(e.clipboardData.getData('application/x-volna-emoji+json'));if(data.version!==1||typeof data.text!=='string'||data.text.length>4000||!Array.isArray(data.entities)||data.entities.length>100)return;const edges=boundaries(data.text),entities=data.entities.filter(x=>/^[a-f0-9]{32}$/.test(x.id)&&Number.isSafeInteger(x.start)&&Number.isSafeInteger(x.length)&&x.length>0&&edges.has(x.start)&&edges.has(x.start+x.length));const r=replaceText(draft.text,draft.entities||[],e.currentTarget.selectionStart,e.currentTarget.selectionEnd,data.text,entities);if(r.text.length>4000)return;e.preventDefault();changeDraft({text:r.text,entities:r.entities});selection.current=[r.caret,r.caret];}catch{}}

 useEffect(()=>window.volnaDesktop?.onShortcut?.(shortcut=>{
  if(document.querySelector('[role="dialog"]:not(.info-panel)'))return;
  if(shortcut==='search'&&activeRef.current&&window.matchMedia('(max-width:760px)').matches&&!document.querySelector('[role="dialog"]'))handlers.current.closeActive();
  if(shortcut==='search'){setPanel(null);setInfoOpen(false);}
  if(shortcut==='chat-search')openChatSearch();
 }),[chats]);
 useEffect(()=>{const count=notificationUnreadCount(chats.filter(c=>!c.archived),desktopNotifications);window.volnaDesktop?.unreadCount?.(count).catch(()=>{});},[chats,desktopNotifications]);
 useEffect(()=>{
  if(desktop&&atBottom&&!loading&&!openingChat&&!newer&&!pinsOpen&&!returnTo)setUnreadStart(null);
 },[desktop,atBottom,loading,openingChat,newer,pinsOpen,returnTo]);
 const timeline=useMemo(()=>[...groupMessages(displayMessages),...(!pinsOpen?chatCalls.filter(c=>(!older||!messages.length||c.created>=Date.parse(messages[0].created_at))&&(!newer||!messages.length||c.created<=Date.parse(messages.at(-1).created_at))).map(c=>[{id:'call-'+c.id,created_at:new Date(c.created).toISOString(),call:c}]):[])].sort((a,b)=>Date.parse(a[0].created_at)-Date.parse(b[0].created_at)),[displayMessages,chatCalls,pinsOpen,older,newer]);
 function dropMode(e){
  if(!desktop)return 'default';
  const items=Array.from(e.dataTransfer.items).filter(item=>item.kind==='file');
  if(!items.length||!items.every(item=>/^image\/(jpeg|png|webp)$/.test(item.type)))return 'file';
  const rect=e.currentTarget.getBoundingClientRect();
  return e.clientY<rect.top+rect.height/2?'original':'photo';
 }
 function dragFiles(e){
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  if(!chat||!canSend||recording||busy||uploading||draft.edit||pinsOpen||confirmingFiles){e.dataTransfer.dropEffect='none';return;}
  e.dataTransfer.dropEffect='copy';setDragging(dropMode(e));
 }
 function dropFiles(e){
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();setDragging(false);
  if(!chat||!canSend||pinsOpen)return;
  const mode=dropMode(e);
  attachMany(e.dataTransfer.files,mode==='photo'||mode==='default',mode==='file'||mode==='original');
 }
 function quickReply(e){
  if(!desktop||!canSend||draft.edit||pinsOpen||forumAll||selectedIds.size||scheduledOpen||recording)return;
  if(e.target.closest('button,a,details,video,audio,.message-text,.media-album,.reactions')||!window.getSelection()?.isCollapsed)return;
  const row=e.target.closest('.message-row')?.querySelector('article[data-message-id]');
  const message=row&&messages[messageIndex.get(Number(row.dataset.messageId))];
  if(message&&!message.deleted_at)quote(message);
 }
 const mouseSelection=useMessageSelection(displayMessages,selectedIds,setSelectedIds);
 const messageHistory=useMemo(()=>(timeline.map((group,groupIndex)=>group[0].call?<React.Fragment key={group[0].id}>{(groupIndex===0||!sameLocalDay(group[0].created_at,timeline[groupIndex-1][0].created_at))&&<button type="button" className="date-divider" aria-label={'Перейти к дате '+dateLabel(group[0].created_at)} onClick={()=>setCalendar(group[0].created_at)}>{dateLabel(group[0].created_at)}</button>}<CallBubble call={group[0].call} onCall={repeatCall}/></React.Fragment>:<React.Fragment key={group.length>1?'album-'+group[0].chat_id+'-'+group[0].album_id:group[0].id}>{forumAll&&(groupIndex===0||group[0].chat_id!==timeline[groupIndex-1][0].chat_id)&&<div className="forum-topic-divider"><button onClick={()=>select(group[0].chat_id)}>{group[0].topic_name||'Общие вопросы'} ›</button></div>}{unreadStart&&!pinsOpen&&group.some(m=>m.id===unreadStart&&!m.deleted_at)&&<div className="unread-divider">Непрочитанные сообщения</div>}<MediaGroup group={group} own={group[0].sender_id===me?.id} date={(groupIndex===0||!sameLocalDay(group[0].created_at,timeline[groupIndex-1][0].created_at))&&<button type="button" className="date-divider" aria-label={'Перейти к дате '+dateLabel(group[0].created_at)} onClick={()=>setCalendar(group[0].created_at)}>{dateLabel(group[0].created_at)}</button>} meta={<MessageMeta message={group.at(-1)} own={group.at(-1).sender_id===me?.id} chat={chat} timeFormat={appearance.timeFormat}/>} header={group.length>1&&(isCommunity&&group[0].sender_id!==me?.id||group[0].forwarded_name||group[0].reply)?<>{isCommunity&&group[0].sender_id!==me?.id&&<div className="sender-name">{chat.kind==='channel'?chat.name:group[0].sender_name}</div>}{group[0].forwarded_name&&<div className="forward-label">Переслано от {group[0].forwarded_name}</div>}{group[0].reply&&<button className="reply-quote" disabled={group[0].reply.can_jump===false} onClick={()=>showReply(group[0].reply,group[0])}><strong>{group[0].reply.name}</strong><span>{group[0].reply.text}</span></button>}</>:null} captions={group.length>1?group.filter(m=>m.text||m.reactions?.length).map(m=><div className="album-caption" data-message-id={m.id} key={m.id} {...gestures}><MessageMenu saved={!!chat?.saved} token={token} message={m} quickReactions={reactionSet} allowedReactions={chat?.allowed_reactions??null} meId={me?.id} canSend={forumAll?!!chats.find(c=>c.id===m.chat_id)?.can_send:canSend} canManage={!isCommunity||moderator} canDelete={m.sender_id===me?.id||moderator} onReact={emoji=>action(m,'react',{emoji,active:!m.reactions.some(r=>r.emoji===emoji&&r.user_id===me?.id)})} onSelect={()=>setSelectedIds(new Set([m.id]))} onCopy={()=>copyMessage(m)} onReply={fragment=>quote(m,fragment)} onQuote={()=>setQuoteEditor({message:m,chat:m.chat_id})} onForward={()=>setForward({message:m,clientId:messageId()})} onSave={()=>saveMessage(m)} onPin={()=>action(m,'pin',{pinned:!m.pinned})} onEdit={()=>edit(m)} onDelete={()=>setDeleting(m)}/><MessageText text={m.text} entities={m.emoji_entities||[]} token={token}/>{m.reactions?.length>0&&<MessageReactions onTag={windowsMedia&&chat?.saved?emoji=>{setSearch('тег:'+emoji+' ');openChatSearch();}:undefined} message={m} meId={me?.id} token={token} onReact={(m,emoji,active)=>action(m,'react',{emoji,active})} onPeople={(id,emoji)=>setReactionPeople({id,emoji})}/>}</div>):[]}>{group.map((m,albumIndex)=><React.Fragment key={m.id}><div style={group.length>1?albumCellStyle(group.length,albumIndex):undefined} className={'message-row '+(m.sender_id===me?.id?'outgoing-row':'incoming-row')}><article {...gestures} tabIndex={0} id={'message-'+m.id} data-message-id={m.id} className={'message '+(m.sender_id===me?.id?'outgoing':'incoming')+(m.deleted_at?' deleted':'')+(m.expression?' expression-bubble':'')+(isStandaloneEmojiMessage(m)?' emoji-only-message':'')+(selectedIds.has(m.id)?' message-selected':'')+(adjacentMessage(displayMessages[messageIndex.get(m.id)-1],m)?' joined-message':'')+(adjacentMessage(m,displayMessages[messageIndex.get(m.id)+1])?' group-continues':' group-end')+(!m.deleted_at&&(m.attachment?.mime.startsWith('image/')||m.attachment?.mime.startsWith('video/'))?' media-photo'+(!m.text?' photo-only':''):'')+(!m.deleted_at&&m.attachment?.mime.startsWith('audio/')?' media-voice':'')}>

 {!m.deleted_at&&<MessageMenu saved={!!chat?.saved} token={token} message={m} quickReactions={reactionSet} allowedReactions={chat?.allowed_reactions??null} meId={me?.id} canSend={forumAll?!!chats.find(c=>c.id===m.chat_id)?.can_send:canSend} canManage={!isCommunity||moderator} canDelete={m.sender_id===me?.id||moderator}
 onReact={emoji=>action(m,'react',{emoji,active:!m.reactions.some(r=>r.emoji===emoji&&r.user_id===me?.id)})}
 onSelect={()=>setSelectedIds(ids=>{const next=new Set(ids);if(next.has(m.id))next.delete(m.id);else next.add(m.id);return next;})}
 onCopy={()=>copyMessage(m)} onReply={fragment=>quote(m,fragment)} onQuote={()=>setQuoteEditor({message:m,chat:m.chat_id})} onForward={()=>setForward({message:m,clientId:messageId()})}
 onSave={()=>saveMessage(m)} onPin={()=>action(m,'pin',{pinned:!m.pinned})} onEdit={()=>edit(m)} onDelete={()=>setDeleting(m)}/>}
 {group.length===1&&(appearance.avatars||isCommunity)&&m.sender_id!==me?.id&&!m.deleted_at&&!adjacentMessage(m,displayMessages[messageIndex.get(m.id)+1])&&<span className="message-avatar"><Avatar name={m.sender_name} id={m.sender_id}/></span>}
 {group.length===1&&isCommunity&&!m.deleted_at&&!adjacentMessage(displayMessages[messageIndex.get(m.id)-1],m)&&<div className="sender-name">{chat.kind==='channel'?chat.name:m.sender_name}</div>}
 {forumAll&&!m.deleted_at&&<button className="forum-message-topic" onClick={()=>select(m.chat_id)}>{m.topic_name||'Общие вопросы'} ›</button>}{m.effect&&appearance.animations&&!appearance.powerSaving&&Date.now()-Date.parse(m.created_at)<15000&&<span key={m.id+'effect'} className="message-effect" aria-hidden="true">{m.effect}</span>}{m.deleted_at?<div className="message-text">Сообщение удалено</div>:<>{group.length===1&&m.forwarded_name&&<div className="forward-label">Переслано от {m.forwarded_name}</div>}{group.length===1&&m.reply&&<button className="reply-quote" disabled={m.reply.can_jump===false} onClick={()=>showReply(m.reply,m)}><strong>{m.reply.name}</strong><span>{m.reply.text}</span></button>}{m.attachment&&<Attachment key={m.attachment.id} file={m.attachment} spoiler={m.media_spoiler} token={token} messageId={m.id} expressionKind={m.expression?.kind} gallery={imageGallery}/>}{m.checklist&&<ChecklistMessage checklist={m.checklist} canCheck={canSend} onCheck={(item,done)=>action(m,'check',{item,done})}/>} {m.poll&&<PollMessage poll={m.poll} userId={me?.id} onVote={option=>action(m,'vote',{option})}/>}{group.length===1&&!(windowsMedia&&m.attachment&&!m.text)&&<MessageText animateEmoji={appearance.animations&&!appearance.powerSaving} largeEmoji={isStandaloneEmojiMessage(m)} text={m.poll||m.checklist?'':m.text} entities={m.emoji_entities||[]} token={token} meta={m.text&&!m.reactions?.length?<MessageMeta message={m} own={m.sender_id===me?.id} chat={chat} timeFormat={appearance.timeFormat}/>:null}/>} {group.length===1&&m.reactions?.length>0&&<div className="message-footer"><MessageReactions onTag={windowsMedia&&chat?.saved?emoji=>{setSearch('тег:'+emoji+' ');openChatSearch();}:undefined} message={m} meId={me?.id} token={token} onReact={(m,emoji,active)=>action(m,'react',{emoji,active})} onPeople={(id,emoji)=>setReactionPeople({id,emoji})}/><MessageMeta message={m} own={m.sender_id===me?.id} chat={chat} timeFormat={appearance.timeFormat}/></div>}</>}
 {group.length===1&&(!m.text||m.deleted_at)&&!m.reactions?.length&&<MessageMeta message={m} own={m.sender_id===me?.id} chat={chat} timeFormat={appearance.timeFormat}/>}</article>{selectedIds.size>0&&!m.deleted_at&&<button className="message-select" aria-label="Выбрать сообщение" aria-pressed={selectedIds.has(m.id)} onClick={()=>setSelectedIds(ids=>{const next=new Set(ids);if(next.has(m.id))next.delete(m.id);else next.add(m.id);return next;})}><Icon name="check"/></button>}</div></React.Fragment>)}</MediaGroup></React.Fragment>)),[timeline,unreadStart,pinsOpen,me?.id,chat?.peer_read,chat?.saved,chat?.peer_delivered,chat?.allowed_reactions,chat?.kind,chat?.name,active,token,appearance.avatars,appearance.timeFormat,appearance.animations,appearance.powerSaving,isCommunity,moderator,canSend,selectedIds,forumAll,chats]);
 if(token&&!restoring&&cloudAppearanceReady)displayedApp.current=true;
 if(restoring||(!displayedApp.current&&!cloudAppearanceReady&&!cloudAppearanceSaveError))return <main className="auth"><section><p>Подключаемся к VLN…</p>{restoreError&&<><p role="status">{restoreError}</p><button onClick={()=>setRestoreAttempt(value=>value+1)}>Повторить подключение</button></>}</section></main>;
 if(!token&&demo)return <DemoLogin onEnter={user=>{setToken(DEMO_TOKEN);setMe(user);}}/>;
 if(!token&&!window.volnaDesktop&&location.pathname==='/')return <SiteHome><PhoneQrLogin onSession={acceptSession} appearance={appearance} onAppearance={setAppearance}/></SiteHome>;
 if(!token){const choices=accounts.length>0?<section className="account-login-choices"><p>Другие аккаунты на этом устройстве</p>{accounts.map(s=><button key={s.user.id} onClick={()=>selectAccount(s.user.id).catch(e=>setError(e.message))}>{s.user.name}</button>)}</section>:null;return <><PhoneQrLogin onSession={acceptSession} appearance={appearance} onAppearance={setAppearance} accountChoices={window.volnaDesktop?choices:null}/>{!window.volnaDesktop&&choices}</>;}
 const myOutbox=outbox.filter(item=>item.owner===me.id);
 const failedChats=new Set(myOutbox.filter(item=>item.state==='error').map(item=>item.chat_id));
 const chatOutbox=myOutbox.filter(item=>item.chat_id===active);
 const pendingRow=item=><PendingMessage key={item.clientId} pending={item} token={token} busy={busy}
  onCancel={()=>cancelPending(item)} onRetry={()=>dispatchSend(item.chat_id,item.snapshot,item.options,item)}/>;
 const pendingMessages=chatOutbox.map(pendingRow);
 const scheduledPending=chatOutbox.filter(item=>item.options.schedule_at||item.options.when_online).map(pendingRow);
 const photoActions={open:(file,gallery,previewUrl,rect)=>{const selected=gallery.find(f=>(f.message?.id||f.messageId)===file.messageId),album=!file.viewerHistory&&selected?.message?.album_id;setMediaPreview({viewerSession:messageId(),file:{...file,...(selected?.message?{message:selected.message}:{}),...(album?{viewerAlbum:album}:{})},gallery:gallery.filter(f=>(!album||f.message?.album_id===album)&&(!f.message?.media_spoiler||f.message?.id===file.messageId)),previewUrl,rect});},mediaPage:async(file,options,signal)=>{const m=file.message||messages.find(m=>m.id===file.messageId)||await request('/messages/'+file.messageId,token,undefined,signal);if(options.albumId){const rows=await request(`/chats/${m.chat_id}/media?album_id=${encodeURIComponent(options.albumId)}`,token,undefined,signal);return {items:rows.map(message=>({mediaId:'m'+message.id,message})),hasMoreBefore:false,hasMoreAfter:false,beforeCursor:null,afterCursor:null};}const q=new URLSearchParams({type:'photo_video',direction:options.direction,limit:'40'});if(options.cursor)q.set('cursor',options.cursor);else q.set('anchorMediaId','m'+m.id);return request(`/chats/${m.chat_id}/media?${q}`,token,undefined,signal);},onUnavailable:()=>{},canReply:canSend,canDelete:file=>{const m=file.message||messages.find(m=>m.attachment?.id===file.id);return !!m&&(m.sender_id===me?.id||moderator);},onAction:async(action,file)=>{const m=file.message||messages.find(m=>m.attachment?.id===file.id)||await request('/messages/'+file.messageId,token);if(action==='show'){if(activeRef.current!==m.chat_id)await select(m.chat_id);await jump(m);}if(action==='reply')quote(m);if(action==='forward')setForward({message:m,clientId:messageId()});if(action==='delete'){const updated=await request(`/messages/${m.id}/delete`,token,{});setMessages(rows=>merge(rows,[updated]));window.dispatchEvent(new CustomEvent('volna-media-event',{detail:{type:'message-update',message:updated}}));}},onEditedReady:file=>attach(file),createSticker:async(file,title,draft)=>{draft.uploaded ||=await uploadFile(file,token);await request('/expressions/packs',token,{title,kind:'sticker',public:false,client_id:draft.clientId,items:[{attachment_id:draft.uploaded.id,label:title,keywords:[],fallback:'✨'}]});}};
 return <PhotoActionsContext.Provider value={photoActions}><main style={columns.style} data-info-docked={columns.layout.dockInfo} className={'app '+(active?'chat-open':'')+(infoOpen&&chat?' info-open':'')+(wideDesktop&&emojiDock&&emojiOpen&&!infoOpen?' desktop-emoji-docked':'')}>
 {desktop&&shortcutsOpen&&<DesktopShortcuts ctrlEnter={ctrlEnter} onCtrlEnter={toggleSendMode} onClose={()=>setShortcutsOpen(false)}/>}
 {desktop&&panel==='search'&&chat&&<DesktopChatSearch key={'chat-search-'+chat.id} chat={chat} token={token} query={search} me={me} timeFormat={appearance.timeFormat}
  onQuery={value=>{jumpRequest.current++;setSearch(value);}} results={results} busy={searchBusy} error={searchError} more={searchMore} onMore={moreSearch}
  onClose={closeChatSearch} onCalendar={()=>setCalendar(messages.at(-1)?.created_at||new Date().toISOString())}
  onJump={m=>{setReturnTo(null);if(forumAll)openSearchResult(m);else jump(m,!columns.layout.mobile);}}/>}
 <Sidebar onRailChange={columns.setRail} searchRequest={searchRequest} failedChats={failedChats} onRepeatCall={repeatCall} onProfileSaved={user=>{setMe(user);refreshChats().catch(handleError);}} contactsRequest={contactsRequest} accounts={accounts.map(s=>({...s.user,unread:accountUnread[s.user.id]}))} onAddAccount={()=>{if(calls.current?.isBusy()){setError('Сначала завершите звонок');return;}setAddingAccount(true);}} onSelectAccount={async id=>{if(calls.current?.isBusy()){setError('Сначала завершите звонок');return;}try{await selectAccount(id);}catch(e){handleError(e);}}} onCalls={()=>setCallsOpen(true)} onCallSettings={()=>setCallSettingsOpen(true)} onContactCall={async(person,video)=>{try{const c=await request('/chats',token,{user_id:person.id});await refreshChats();startCall(c,video);}catch(e){handleError(e);}}} chats={chats} active={active} query={query} setQuery={setQuery} filter={chatFilter} setFilter={setChatFilter} people={people} searchMessages={globalResults} searchBusy={globalBusy} searchError={globalError} searchMore={globalMore} onSearchMore={moreGlobalSearch} onSearchResult={openSearchResult} drafts={drafts} me={me} token={token} online={online} version={APP_VERSION} onSelect={async id=>{setForumListOpen(true);await select(id,{resumeUnread:true});}} onOpenWindow={window.volnaDesktop?.openChatWindow?chat=>window.volnaDesktop.openChatWindow({chatId:chat.id,accountId:me.id}).catch(e=>setError(e.message)):undefined} onPreference={updateChatPreference} onHistory={(chat,action)=>setHistoryAction({chat,action})} onStart={startChat} onProfile={setProfileId} onAppearance={()=>setAppearanceOpen(true)} onNotifications={()=>setNotificationSettings(true)} onCreate={kind=>setCommunityModal(kind==='channel'?'create-channel':'create-group')} onJoin={()=>setCommunityModal('join')} onSaved={saved} onLogout={logout} onResetDemo={restoreDemo} demo={demo} appearance={appearance} onAppearanceChange={setAppearance} appearanceSaveError={appearanceSaveError} onTheme={()=>setAppearance({theme:document.documentElement.dataset.theme==='dark'?'light':'dark'})}/>
 {columns.layout.showDivider&&<div className={'column-resize '+(columns.resizing?'resizing':'')} style={{left:`calc(${columns.layout.sidebar}px + ${columns.layout.gutter*1.5}px)`}} {...columns.separator}/>}
 <section className={'conversation '+(dragging?'dragging ':'')+(selectedIds.size?'selecting-messages':'')} onDragOver={dragFiles} onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))setDragging(false);}} onDrop={dropFiles}>
 {dragging&&(desktop?<DesktopDropTarget images={dragging!=='file'} asFile={dragging!=='photo'}/>:<div className="drop-hint"><Icon name="clip"/>Отпустите файлы, чтобы прикрепить</div>)}{error&&<div className="error global-error" role="alert">{error}<button aria-label="Закрыть ошибку" onClick={()=>setError('')}>×</button></div>}<MusicPlayer/>{windowsMedia&&chat&&<WindowsVoiceBar key={active} messages={messages}/>}{chat?<><header className="conversation-head"><button className="icon-button back" aria-label="Назад к чатам" onClick={closeActive}><Icon name="back"/></button><button className="chat-header-person" data-saved={desktop&&!!chat.saved||undefined} aria-label="Информация о чате" aria-expanded={infoOpen} title={chat.name} onClick={()=>{if(desktop)setEmojiOpen(false);setInfoOpen(v=>!v);}}><Avatar name={chat.saved?'☆':chat.name} id={chat.peer_id||chat.id} src={chat.avatar_url} token={token}/><span><strong>{chat.name}{desktop&&!!chat.muted&&<Icon name="bellOff"/>}</strong>{!(windowsMedia&&chat.saved)&&<small className={!isCommunity&&!chat.saved&&chat.peer_online?'peer-online':''}>{isCommunity?(chat.kind==='channel'?'Канал':'Группа')+' · '+memberCount(chat.member_count):chat.saved?'Всё важное под рукой':desktop&&chat.is_bot?'бот':presenceLabel(chat.peer_online,chat.peer_last_seen)}</small>}</span></button>{!isCommunity&&!chat.saved&&(!desktop||!chat.is_bot)&&<button className="icon-button" aria-label="Позвонить" title="Позвонить" disabled={recording} onClick={()=>demo?setNotice('Звонки доступны после входа в действующую VLN'):startCall(chat,false)}><Icon name="phone"/></button>}<button className="icon-button header-search" aria-label="Поиск в переписке" title="Поиск в переписке (Ctrl+F)" aria-expanded={panel==='search'} onClick={()=>panel==='search'?closeChatSearch():openChatSearch()}><Icon name="search"/></button>
 {desktop&&<InfoToggle open={infoOpen} onClick={()=>{setEmojiOpen(false);setInfoOpen(v=>!v);}}/>}<details className="app-menu chat-header-menu"><summary aria-label="Действия с чатом" title="Действия с чатом"><Icon name="more"/></summary><div className="app-menu-content"><button onClick={e=>{e.currentTarget.closest('details').open=false;setInfoOpen(true);}}><Icon name="group"/>Информация о чате</button>{isCommunity&&<button onClick={e=>{e.currentTarget.closest('details').open=false;setCommunityModal('manage');}}><Icon name="settings"/>{chat.kind==='group'?'Управление группой':'Участники и настройки'}</button>}{chat.kind==='group'&&<button onClick={e=>{e.currentTarget.closest('details').open=false;setTopicsGroup(chats.find(c=>c.id===(chat.parent_id||chat.id)));}}><Icon name="chat"/>Темы</button>}<button onClick={e=>{e.currentTarget.closest('details').open=false;setScheduledOpen(true);}}><Icon name="clock"/>Отложенные сообщения</button><button onClick={e=>{e.currentTarget.closest('details').open=false;updateChatPreference(chat,{muted:!chat.muted});}}><Icon name={chat.muted?'bell':'bellOff'}/>{chat.muted?'Включить уведомления':'Отключить уведомления'}</button><button onClick={e=>{e.currentTarget.closest('details').open=false;updateChatPreference(chat,{pinned:!chat.pinned});}}><Icon name="pin"/>{chat.pinned?'Открепить чат':'Закрепить чат'}</button><button onClick={e=>{e.currentTarget.closest('details').open=false;updateChatPreference(chat,{archived:!chat.archived});}}><Icon name="archive"/>{chat.archived?'Вернуть из архива':'В архив'}</button>
 {desktop&&<>
 <button onClick={e=>{e.currentTarget.closest('details').open=false;setCalendar(messages.at(-1)?.created_at||new Date().toISOString());}}><Icon name="calendar"/>Перейти к дате</button>
 <button onClick={e=>{e.currentTarget.closest('details').open=false;setShortcutsOpen(true);}}><Icon name="settings"/>Сочетания клавиш</button>
 </>}
 {windowsMedia&&<WindowsChatActions wallpaper={wallpaper} me={demo?null:me} key={me.id+':'+chat.id} chat={chat} chats={chats} drafts={drafts} token={token}
  onSelect={id=>{setForumListOpen(true);select(id);}} onHistory={setHistoryAction}
  canPost={canSend&&!busy&&!uploading&&!recording&&!draft.edit&&!draft.file&&!scheduledOpen&&!pinsOpen}
  onPoll={()=>setPollOpen(true)} onList={()=>setChecklistOpen(true)}/>}
 </div></details></header>

 {selectedIds.size>0&&<MessageSelectionBar count={selectedIds.size} canDelete={messages.filter(m=>selectedIds.has(m.id)).every(m=>m.sender_id===me?.id||moderator)} onForward={()=>setForward({messages:messages.filter(m=>selectedIds.has(m.id)).map(m=>({message:m,clientId:messageId()}))})} onDelete={()=>setDeleting({selection:messages.filter(m=>selectedIds.has(m.id))})} onCancel={()=>setSelectedIds(new Set())}/>}
 {chat.kind==='group'&&<ForumNavigation onCreate={()=>setTopicsGroup({...forumGroup,createTopic:true})} info={forumInfo} group={forumGroup} active={active} all={forumAll} open={forumListOpen} onBack={()=>setForumListOpen(false)} onSelect={id=>select(id)} onAll={()=>select(forumRoot,{forum:true})} onManage={()=>setTopicsGroup(forumGroup)} onSettings={()=>setCommunityModal('manage')}/>}
 {pinsOpen&&<header className="desktop-pins-head"><button className="icon-button" aria-label="Вернуться к переписке" onClick={()=>setPinsOpen(false)}><Icon name="back"/></button><strong>Закреплённые сообщения · {pins.length}</strong></header>}
 {!pinsOpen&&<PinBanner key={'pin-'+active} pins={pins} onJump={jump} onUnpin={message=>action(message,'pin',{pinned:false})} onList={window.volnaDesktop?()=>setPinsOpen(true):undefined}/>}
 {!desktop&&panel==='search'&&<section className="details-panel"><header><strong>Поиск в переписке</strong><button aria-label="Закрыть панель" onClick={()=>setPanel(null)}>×</button></header>{panel==='search'&&<input autoFocus aria-label="Текст поиска" placeholder="Текст или имя файла" value={search} onChange={e=>setSearch(e.target.value)}/>}<div className="result-list">{results.map(m=><button key={m.id} onClick={()=>forumAll?openSearchResult(m):jump(m)}><span>{m.text||m.attachment?.name||'Вложение'}</span><small>{new Date(m.created_at).toLocaleDateString('ru-RU')} · {clock(m.created_at,appearance.timeFormat)}</small></button>)}{searchError&&<p className="error" role="alert">{searchError}</p>}{!searchError&&!results.length&&<p>{searchBusy?'Поиск…':search.trim()?'Ничего не найдено':'Введите текст для поиска'}</p>}{panel==='search'&&searchMore&&<button disabled={searchBusy} onClick={moreSearch}>Ещё результаты</button>}</div></section>}
 <div className="messages" onDoubleClick={quickReply} onWheel={e=>{
  if(!desktop||pinsOpen||loading||openingChat||e.ctrlKey||e.target.closest('pre,video,.message-menu'))return;
  const el=e.currentTarget;
  if(older&&e.deltaY<0&&el.scrollTop<100)loadPage('before');
  if(newer&&e.deltaY>0&&el.scrollHeight-el.scrollTop-el.clientHeight<100)loadPage('after');
 }} style={{...wallpaper.style,visibility:openingChat?'hidden':undefined}} {...mouseSelection} ref={list} onScroll={()=>{const el=list.current;nearBottom.current=!newer&&el.scrollHeight-el.scrollTop-el.clientHeight<100;setAtBottom(nearBottom.current);}}><div className={'messages-content '+(appearance.avatars||isCommunity?'with-message-avatars':'')}>{!pinsOpen&&older&&<button className="load-more" onClick={()=>loadPage('before')} disabled={loading}>Более ранние сообщения</button>}{loading&&!messages.length&&<p className="history-note">Загрузка…</p>}{!loading&&!displayMessages.length&&!chatCalls.length&&<div className="hello"><span><Icon name="chat"/></span><h2>{chat.saved?'Сохраните важное':chat.kind==='channel'?'Здесь появятся публикации':'Напишите первым'}</h2><p>{chat.saved?'Заметки, файлы и сообщения — в одном месте.':'Иногда достаточно простого «привет».'}</p></div>}
 {messageHistory}{!pinsOpen&&newer&&<button className="load-more" onClick={()=>loadPage('after')} disabled={loading}>Более новые сообщения</button>}{!pinsOpen&&!scheduledOpen&&pendingMessages}<div ref={bottom}/></div></div>
 {windowsMedia&&<WindowsScrollDate key={'scroll-day-'+active} list={list}/>}
 {!pinsOpen&&(newer||!atBottom||returnTo)&&<button className="jump-bottom" aria-label={returnTo?'Вернуться к ответу':'К последним сообщениям'} title={returnTo?'Вернуться к ответу':'К последним сообщениям'} onClick={()=>{
  if(returnTo){jump({id:returnTo});setReturnTo(null);}else latest();
 }}><Icon name={returnTo?'reply':'down'}/>{desktop&&!returnTo&&chat.unread>0&&<span className="jump-count">{chat.unread>999?'999+':chat.unread}</span>}</button>}
 {confirmingFiles&&!pinsOpen&&canSend&&<WindowsSendDialog key={me.id+':'+active} draft={draft}
  scheduled={scheduledOpen} saved={!!chat.saved} direct={chat.kind==='direct'&&!chat.saved} ctrlEnter={ctrlEnter}
  disabled={busy||uploading||recording} storageFailed={draftStorageFailed} onChange={patch=>changeDraft(patch,active)}
  onSend={(prepared,options)=>{if(activeRef.current===active&&userRef.current===me.id)dispatchSend(active,prepared,options,null,draft);}}/>}
 {pinsOpen?<button className="desktop-unpin-all" disabled={!pins.length||unpinBusy||(isCommunity&&!moderator)} onClick={()=>setUnpinAll(true)}>Открепить сообщения · {pins.length}</button>:canSend?<>{!confirmingFiles&&(draft.reply||draft.edit||draft.file||uploading)&&<div className="draft-context">{draft.reply&&<div><button className="reply-context-edit" aria-label="Изменить цитату" onClick={()=>editReply(draft.reply,active)}><strong>{draft.reply.quote?'Ответ на цитату ':'Ответ '}{draft.reply.sender_name}</strong><span>{draft.reply.quote?.text||draft.reply.text||draft.reply.attachment?.name||'Исходное сообщение'}</span></button><button aria-label="Отменить ответ" onClick={()=>changeDraft({reply:null})}>×</button></div>}{draft.edit&&(windowsMedia?<WindowsAlbumOrder key={draft.edit.id} message={draft.edit} messages={messages} token={token}
  onCancel={()=>changeDraft({edit:null})}/>: <div><strong>Редактирование</strong><span>{draft.edit.text||'Подпись к файлу'}</span><button aria-label="Отменить редактирование" onClick={()=>changeDraft({edit:null})}>×</button></div>)}{draft.file&&<div className="draft-files">{[draft.file,...(draft.files||[])].map(file=><div className="draft-file" key={file.id}>{file.raw?<LocalAttachment file={file}/>:<Attachment file={file} token={token}/>}<span>{file.name}</span><button disabled={uploading||busy} aria-label={'Убрать вложение '+file.name} onClick={()=>removeAttachment(file)}><Icon name="close"/></button></div>)}</div>}</div>}
  {cloudDraftNotice}
  {formatOpen&&<div className="format-toolbar" role="toolbar" aria-label="Форматирование сообщения">{formattingOptions.map(([kind,title,label])=><button type="button" key={kind} title={title} aria-label={title} onMouseDown={e=>e.preventDefault()} onClick={()=>formatText(kind)}>{label}</button>)}<small>Выделите текст или вставьте заготовку</small></div>}<form className="composer" onSubmit={send}>
 {windowsMedia&&<input hidden type="file" multiple ref={mixedInput} aria-label="Выбрать вложения" onChange={e=>{attachMany(e.target.files,true);e.target.value='';}}/>}
 <input hidden type="file" accept="audio/*" ref={musicInput} aria-label="Выбрать музыку" onChange={e=>{const file=e.target.files[0];if(file){if(!file.type.startsWith('audio/'))setError('Выберите аудиофайл');else if(windowsMedia)attachMany([file]);else attach(file);}e.target.value='';}}/><input hidden type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4,video/webm" ref={photoInput} aria-label="Выбрать фото" onChange={e=>{const selected=Array.from(e.target.files);const f=selected[0];if(windowsMedia||selected.length>1||f?.type.startsWith('video/'))attachMany(selected,true);else if(f){if(f.size>maxFileBytes)setError('Максимальный размер фото — '+maxFileMiB+' МБ');else setPhoto({file:f,chat:active});}e.target.value='';}}/><div className="composer-surface">{!scheduledOpen&&chat?.kind==='direct'&&<BotCommandMenu key={me.id+':'+active} chatId={active} token={token} disabled={busy||uploading||recording} onCommand={sendBotCommand}/>}<ComposerEmojiButton key={active} expanded={emojiOpen} disabled={busy||recording} renderPicker={close=><EmojiPicker userId={me?.id} token={token} onPick={pickEmoji} onCustomPick={pickCustomEmoji} onExpression={sendExpression} onBackspace={eraseEmoji} onClose={close}/>} onPick={pickEmoji} onToggle={()=>{if(window.volnaDesktop){setEmojiDock(true);setInfoOpen(false);}setEmojiOpen(v=>!v);}}/><input hidden type="file" multiple ref={fileInput} aria-label="Выбрать файл" onChange={e=>{attachMany(e.target.files,false,true);e.target.value='';}}/>{recording?<RecordingBar stream={recorder.current?.stream} seconds={recordSeconds} onCancel={cancelRecording}/>:<EmojiEditor key={me.id+':'+active+':'+(draft.edit?.id||'new')} token={token} entities={draft.entities||[]} selection={selection} ref={composerInput} onSelect={e=>{selection.current=[e.target.selectionStart,e.target.selectionEnd];}} aria-label="Сообщение" placeholder={draft.edit?'Изменить сообщение…':window.volnaDesktop?'Сообщение…':'Сообщение'} value={draft.text} maxLength={4000} disabled={busy&&!!draft.edit} onChange={e=>{changeDraft({text:e.target.value,...(e.entities?{entities:e.entities}:{})});}} onCopy={copyDraft} onCut={copyDraft} onPaste={pasteDraft} onKeyDown={composerKey} spellCheck onContextMenu={e=>{selection.current=[e.currentTarget.selectionStart,e.currentTarget.selectionEnd];if(window.volnaDesktop?.onFormat)return;e.preventDefault();setEditorMenu({x:e.clientX,y:e.clientY});}}/>}{windowsMedia&&draft.edit&&!draft.edit.expression&&/^(image|video)\//.test(draft.edit.attachment?.mime)?
 <WindowsMediaEditMenu key={draft.edit.id} message={messages.find(m=>m.id===draft.edit.id)||draft.edit}
  token={token} disabled={busy||uploading} onError={setError} onSaved={(rows,notice)=>{
   if(activeRef.current!==draft.edit.chat_id||me.id!==userRef.current)return;
   for(const row of rows)mediaSync.current?.touched.add(row.id);
   setMessages(current=>merge(current,rows));
   if(draft.text===(draft.edit.text||'')&&JSON.stringify(draft.entities||[])===JSON.stringify(draft.edit.emoji_entities||[]))changeDraft({edit:null});
   setNotice(notice||'Порядок вложений изменён');
  }}/>:<details className="app-menu attach-menu" key={'attachments:'+active}
 onPointerEnter={e=>{
  if(e.pointerType!=='mouse'||!matchMedia('(hover: hover) and (pointer: fine)').matches)return;
  clearTimeout(attachmentHover.current);
  const menu=e.currentTarget;
  if(!menu.open){menu.dataset.hover='true';menu.open=true;}
 }}
 onPointerLeave={e=>{
  const menu=e.currentTarget;
  if(e.pointerType!=='mouse'||!menu.dataset.hover)return;
  clearTimeout(attachmentHover.current);
  attachmentHover.current=setTimeout(()=>{if(menu.dataset.hover)menu.removeAttribute('open');},180);
 }}
 onToggle={e=>{if(!e.currentTarget.open)delete e.currentTarget.dataset.hover;}}>
 <summary aria-label="Прикрепить вложение" onClick={e=>{
  const menu=e.currentTarget.parentElement;
  if(windowsMedia&&e.detail>0&&!draft.edit&&!draft.file&&!busy&&!recording&&!uploading){
   e.preventDefault();delete menu.dataset.hover;menu.open=false;mixedInput.current.click();return;
  }
  if(menu.open&&menu.dataset.hover){e.preventDefault();delete menu.dataset.hover;}
 }}><Icon name="clip"/></summary><div className="app-menu-content"><button type="button" disabled={confirmingFiles||busy||uploading||recording||!!draft.edit||!!draft.file} onClick={e=>{e.currentTarget.closest('details').open=false;photoInput.current.click();}}><Icon name="photo"/>Фото или видео</button><button type="button" disabled={confirmingFiles||busy||uploading||recording||!!draft.edit||!!draft.file} onClick={e=>{e.currentTarget.closest('details').open=false;fileInput.current.click();}}><Icon name="clip"/>Файл</button><button type="button" disabled={confirmingFiles||busy||uploading||recording||!!draft.edit||!!draft.file} onClick={e=>{e.currentTarget.closest('details').open=false;musicInput.current.click();}}><Icon name="music"/>Музыка</button><button type="button" disabled={scheduledOpen||busy||recording||uploading||!!draft.edit||!!draft.file} onClick={e=>{e.currentTarget.closest('details').open=false;setPollOpen(true);}}><Icon name="poll"/>Опрос</button><button type="button" disabled={scheduledOpen||busy||recording||uploading||!!draft.edit||!!draft.file} onClick={e=>{e.currentTarget.closest('details').open=false;setChecklistOpen(true);}}><Icon name="check"/>Список</button><button type="button" disabled={busy||recording} onClick={e=>{e.currentTarget.closest("details").open=false;setFormatOpen(v=>!v);}}><Icon name="edit"/>Форматирование текста</button></div></details>}</div>{(!draft.text.trim()&&!draft.file&&!draft.edit||recording)&&<button type="button" className={'icon-button mic-button '+(recording?'recording-active':'')} aria-label={recording?'Нажмите, чтобы отправить голосовое':'Нажмите, чтобы начать запись голосового'} aria-pressed={recording} disabled={confirmingFiles||busy||uploading||!!draft.file||!!draft.edit} onClick={toggleRecording}><Icon name="mic"/></button>}{!recording&&(!!draft.text.trim()||!!draft.file||!!draft.edit)&&<button className="send-button" onContextMenu={e=>{if(draft.edit)return;e.preventDefault();setSendOptions({x:e.clientX,y:e.clientY});}} onMouseDown={e=>e.preventDefault()} aria-label={draft.edit?'Сохранить изменения':'Отправить сообщение'} disabled={confirmingFiles||busy||uploading||recording||(!draft.text.trim()&&!draft.file&&!draft.edit)}><Icon name={draft.edit?'check':'send'}/></button>}{emojiOpen&&<EmojiPicker docked={wideDesktop&&emojiDock&&!infoOpen} onDock={wideDesktop&&!infoOpen?()=>setEmojiDock(v=>!v):undefined} onBackspace={eraseEmoji} userId={me?.id} token={token} initialPack={pendingEmojiPack.current} onExpression={sendExpression} onCustomPick={pickCustomEmoji} onPick={pickEmoji} onClose={()=>setEmojiOpen(false)}/>}</form><div className="composer-hint">{recording?'Запись голосового · нажмите микрофон ещё раз для отправки':draftStorageFailed?'Черновик не удалось сохранить на устройстве':draft.text.length>3500?`${draft.text.length} / 4000`:''}</div></>:<div className="channel-readonly"><strong>{chat.topic_closed?'Подтема закрыта':chat.kind==='channel'?'Вы подписаны на канал':'Обсуждение доступно для чтения'}</strong><span>{chat.topic_closed?'История остаётся доступной. Управление — в списке подтем.':'Публикации доступны владельцу и администраторам'}</span></div>}
 </>:window.volnaDesktop?<DesktopWelcome onSearch={()=>setSearchRequest(n=>n+1)} onContacts={()=>setContactsRequest(n=>n+1)}/>:<div className="welcome"><span className="welcome-pill">Выберите чат, чтобы начать общение</span></div>}</section>
 {infoOpen&&chat&&<InfoPanel key={'chat-info-'+chat.id} onCall={desktop&&!recording&&!demo?startCall:undefined} onSearch={desktop?openChatSearch:undefined} docked={columns.layout.dockInfo} chat={chat} token={token} revision={profileRevision+communityRevision} onClose={()=>setInfoOpen(false)} onProfile={setProfileId} onManage={()=>{setInfoOpen(false);setCommunityModal('manage');}} onPreference={updateChatPreference} onJump={m=>{setInfoOpen(false);jump(m);}}/>}
 {callsOpen&&<CallHistory onNewCall={()=>{setCallsOpen(false);setContactsRequest(v=>v+1);}} token={token} onClose={()=>setCallsOpen(false)} onCall={repeatCall} onSettings={()=>{setCallsOpen(false);setCallSettingsOpen(true);}}/>}
 {callSettingsOpen&&<CallSettings token={token} onClose={()=>setCallSettingsOpen(false)}/>}
 {unpinAll&&<Dialog title="Открепить все сообщения?" onClose={()=>{if(!unpinBusy)setUnpinAll(false);}}><p>Переписка сохранится; сообщения исчезнут из закреплённых.</p><button disabled={unpinBusy} onClick={()=>setUnpinAll(false)}>Отмена</button><button className="danger" disabled={unpinBusy} onClick={async()=>{setUnpinBusy(true);try{for(const m of pins)await request(`/messages/${m.id}/pin`,token,{pinned:false});setPins([]);setUnpinAll(false);setPinsOpen(false);}catch(e){handleError(e);setPins(await request(`/chats/${active}/pins`,token).catch(()=>pins));}finally{setUnpinBusy(false);}}}>Открепить</button></Dialog>}
 {pollOpen&&<PollDialog busy={busy} onClose={()=>setPollOpen(false)} onSend={poll=>{if(!active||!canSend||busy||uploading||recording)return;setPollOpen(false);return dispatchSend(active,{...blank(),text:poll.question},{poll});}}/>}
 {checklistOpen&&<ChecklistDialog busy={busy} onClose={()=>setChecklistOpen(false)} onSend={checklist=>{if(!active||!canSend||busy||uploading||recording)return;setChecklistOpen(false);return dispatchSend(active,{...blank(),text:checklist.title},{checklist});}}/>}
 {dataOpen&&<DataSettings me={me} demo={demo} onReset={restoreDemo} onClose={()=>setDataOpen(false)}/>}
 {demo&&<span className="demo-banner">Демо · только локальные данные</span>}
 {notice&&<div className="toast" role="status">{notice}</div>}
 {topicsGroup&&<Topics group={topicsGroup} token={token} revision={topicsRevision} onClose={()=>setTopicsGroup(null)} onChanged={refreshChats} onSelect={async(id,message)=>{setTopicsGroup(null);await select(id,{anchor:message?.id});}}/>}
 {appearanceOpen&&<Appearance settings={appearance} onChange={setAppearance} saveError={appearanceSaveError} onClose={()=>setAppearanceOpen(false)}/>}
 {reactionPeople&&<Dialog title="Реакции" onClose={()=>setReactionPeople(null)}><div className="reaction-users">{(messages.find(m=>m.id===reactionPeople.id)?.reactions||[]).filter(r=>r.emoji===reactionPeople.emoji).map(r=><div key={r.user_id}><Avatar id={r.user_id} name={r.name||'Пользователь'}/><span>{r.name||'Пользователь'}</span>{r.emoji}</div>)}</div><button className="secondary" onClick={()=>{const m=messages.find(m=>m.id===reactionPeople.id);if(m)action(m,'react',{emoji:reactionPeople.emoji,active:!m.reactions.some(r=>r.emoji===reactionPeople.emoji&&r.user_id===me?.id)});setReactionPeople(null);}}>Поставить / убрать мою реакцию</button></Dialog>}
 {editorMenu&&<EditorMenu position={editorMenu} input={composerInput.current} onClose={()=>setEditorMenu(null)} onFormat={formatText}/>}
 {formatDialog&&<Dialog title={formatDialog.kind==='link'?'Гиперссылка':'Блок кода'} onClose={()=>closeFormat(formatDialog.chat,formatDialog.selection)}><form onSubmit={e=>{e.preventDefault();if(active!==formatDialog.chat){setFormatDialog(null);return;}selection.current=formatDialog.selection;formatText(formatDialog.kind,formatOption);}}><label>{formatDialog.kind==='link'?'Адрес ссылки':'Язык кода'}<input autoFocus aria-label={formatDialog.kind==='link'?'Адрес ссылки':'Язык кода'} value={formatOption} onChange={e=>setFormatOption(e.target.value)} maxLength={formatDialog.kind==='link'?2048:20}/></label>{formatError&&<p role="alert">{formatError}</p>}<p>{formatDialog.kind==='code'?'Например: js, python, json, sql. Можно оставить пустым.':'Используйте полный адрес http:// или https://'}</p><footer><button type="submit" className="primary">Применить</button></footer></form></Dialog>}
 {!demo&&token&&<NotificationStartup key={token} token={token} onConfigure={()=>setNotificationSettings(true)}/>}
 {notificationSettings&&<Notifications token={token} onClose={()=>setNotificationSettings(false)}/>}
 {!demo&&!window.volnaDesktop?.secondary&&<AccountCalls accounts={accounts.some(a=>a.user.id===me?.id)?accounts:[...accounts,{token,user:me}]} selected={me?.id} selectedRef={calls} onError={setError} onBeforeCall={cancelRecording}/>}
 {photo&&<PhotoEditor file={photo.file} onClose={()=>setPhoto(null)} chatMode onReady={(file,asFile)=>{attach(asFile?asChatFile(file):file,photo.chat);setPhoto(null);}}/>}
 {profileId&&me&&<Profile key={profileId} id={profileId} me={me} token={token} revision={profileRevision} onClose={()=>setProfileId(null)} onSaved={user=>{setMe(user);refreshChats().catch(handleError);}}/>}
 {addingAccount&&<Dialog title="Добавить аккаунт" className={window.volnaDesktop?"desktop-add-account":""} onClose={()=>setAddingAccount(false)}><PhoneQrLogin onSession={acceptAddedSession} appearance={appearance} onAppearance={setAppearance}/></Dialog>}
 {historyAction&&<Dialog title={historyAction.action==='delete-chat'?'Удалить чат?':'Очистить историю?'} onClose={()=>{if(!busy)setHistoryAction(null);}}><p>Сообщения и записи звонков в этом чате исчезнут только у вас. История собеседников сохранится.{historyAction.action==='delete-chat'?' Чат появится снова при новом сообщении. Вы останетесь участником группы или канала.':''}</p><button disabled={busy} onClick={()=>setHistoryAction(null)}>Отмена</button><button className="danger" disabled={busy} onClick={async()=>{setBusy(true);try{await request(`/chats/${historyAction.chat.id}/${historyAction.action}`,token,{});if(activeRef.current===historyAction.chat.id){if(historyAction.action==='delete-chat')closeActive();else{setMessages([]);setPins([]);await refreshMessages();}}await refreshChats();setHistoryAction(null);window.dispatchEvent(new Event('volna-call-history-updated'));}catch(e){handleError(e);}finally{setBusy(false);}}}>{historyAction.action==='delete-chat'?'Удалить у меня':'Очистить у меня'}</button></Dialog>}
 {folderInvite&&token&&<JoinFolder invite={folderInvite} token={token} onClose={()=>setFolderInvite('')} onJoined={async()=>{await refreshChats();setFolderInvite('');window.history.replaceState(null,'',location.pathname);}}/>}
 {communityModal?.startsWith('create')&&<CreateCommunity initialKind={communityModal==='create-channel'?'channel':'group'} token={token} onClose={()=>setCommunityModal(null)} onCreated={async id=>{await refreshChats();setCommunityModal(null);setQuery('');await select(id);}}/>}
 {communityModal==='join'&&<JoinCommunity key={initialInvite} token={token} initial={initialInvite} onClose={()=>setCommunityModal(null)} onJoined={async id=>{await refreshChats();setCommunityModal(null);window.history.replaceState(null,'',window.location.pathname);setQuery('');await select(id);}}/>}
 {communityModal==='manage'&&isCommunity&&me&&(chat.kind==='group'&&['owner','admin'].includes(chat.role)?<GroupSettings token={token} chat={forumGroup||chat} me={me} onClose={()=>setCommunityModal(null)} onChanged={async()=>{await refreshChats();setCommunityRevision(v=>v+1);setTopicsRevision(v=>v+1);}} onLeft={async()=>{closeActive();await refreshChats();}}/>:<ManageCommunity token={token} chat={forumGroup||chat} me={me} revision={communityRevision} onClose={()=>setCommunityModal(null)} onChanged={refreshChats} onLeft={async()=>{closeActive();await refreshChats();}}/>)}
 {sendOptions&&<SendOptions point={sendOptions} direct={chat?.kind==='direct'&&!chat.saved} onClose={()=>setSendOptions(null)} onSend={options=>dispatchSend(active,draft,options)}/>}
 {scheduleDraft&&<ScheduleDialog onClose={()=>setScheduleDraft(false)} onConfirm={async options=>{setScheduleDraft(false);await dispatchSend(active,draft,options);}}/>}
 {scheduledOpen&&chat&&<ScheduledMessages pending={scheduledPending} chat={active} token={token} revision={scheduledRevision} onClose={()=>setScheduledOpen(false)}/>}
 {calendar&&chat&&<DateJump chat={active} token={token} initial={calendar} forum={forumAll} onClose={()=>setCalendar(null)} onJump={result=>{
  if(activeRef.current!==active)return;
  epoch.current++;setLoading(false);showHistory(active,result.messages,result.anchor_id);
 }}/>}
 {forward&&<div className="modal-backdrop"><section role="dialog" aria-modal="true" aria-label="Переслать сообщение" className="modal"><header><h2>Переслать сообщение</h2><button aria-label="Закрыть пересылку" onClick={()=>setForward(null)}>×</button></header><p>{forward.messages?'Сообщений: '+forward.messages.length:forward.message.text||forward.message.attachment?.name}</p><div className="forward-targets">{chats.filter(c=>c.can_send!==0).map(c=><button key={c.id} disabled={busy} onClick={()=>forwardTo(c.id)}><Avatar name={c.saved?'☆':c.name} id={c.peer_id} src={c.avatar_url} token={token}/>{c.name}</button>)}</div></section></div>}
 {quoteEditor&&<ReplyQuoteDialog key={quoteEditor.message.id} message={quoteEditor.message} initial={quoteEditor.message.quote} chats={chats} onClose={()=>setQuoteEditor(null)} onApply={fragment=>{if(active!==quoteEditor.chat)select(quoteEditor.chat);setDrafts(all=>({...all,[quoteEditor.chat]:{...originalDraft(all[quoteEditor.chat]),reply:{...quoteEditor.message,quote:fragment},edit:null}}));setQuoteEditor(null);composerInput.current?.focus();}} onRemove={()=>{setDrafts(all=>({...all,[quoteEditor.chat]:{...(all[quoteEditor.chat]||blank()),reply:null}}));setQuoteEditor(null);}} onShow={async()=>{const m=quoteEditor.message;setQuoteEditor(null);if(m.chat_id!==activeRef.current)await select(m.chat_id,{anchor:m.id});else await jump(m);}} onMove={async(id,fragment)=>{const origin=quoteEditor;setDrafts(all=>({...all,[origin.chat]:{...(all[origin.chat]||blank()),reply:null},[id]:{...originalDraft(all[id]),reply:{...origin.message,quote:fragment},edit:null}}));setQuoteEditor(null);await select(id);}}/>}
 {focused&&<div className="modal-backdrop"><section role="dialog" aria-modal="true" aria-label="Просмотр сообщения" className="modal"><header><h2>Сообщение</h2><button aria-label="Закрыть просмотр" onClick={()=>setFocused(null)}>×</button></header><small>{new Date(focused.created_at).toLocaleString('ru-RU')}</small><p>{focused.deleted_at?'Сообщение удалено':focused.text}</p>{focused.attachment&&<Attachment spoiler={focused.media_spoiler} messageId={focused.id} gallery={[{...focused.attachment,message:focused}]} file={focused.attachment} token={token}/>}<footer>{!focused.deleted_at&&canSend&&<button onClick={()=>{quote(focused);setFocused(null);}}><Icon name="reply"/>Ответить</button>}</footer></section></div>}
 {deleting&&<div className="modal-backdrop"><section role="dialog" aria-modal="true" aria-label="Удалить сообщение" className="modal"><h2>Удалить сообщение у всех?</h2><p>Вместо него останется отметка об удалении. Пересланные копии сохранятся.</p><footer><button onClick={()=>setDeleting(null)}>Отмена</button><button className="danger" onClick={async()=>{const targets=deleting.selection||[deleting];for(const m of targets)await action(m,'delete',{});setSelectedIds(new Set());setDeleting(null);}}>Удалить</button></footer></section></div>}
 {mediaPreview&&<PhotoViewer key={mediaPreview.viewerSession} {...mediaPreview} token={token} onClose={()=>setMediaPreview(value=>value===mediaPreview?null:value)}/>}
 </main></PhotoActionsContext.Provider>;
}
function Entry(){if(import.meta.env.DEV&&new URLSearchParams(location.search).get('demo')==='1')return <App demo/>;const path=location.pathname.match(/^\/([a-zA-Z0-9_]{4,32})$/);return path&&path[1]!=='app'?<PublicProfile username={path[1]}/>:<App/>;}
createRoot(document.getElementById('root')).render(<><DesktopChrome/><Entry/></>);
