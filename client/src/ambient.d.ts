/// <reference types="vite/client" />

import type { notificationDefaults } from '../electron/notification-settings.mjs'

type ChatTarget = { chatId: number; accountId: number }
type CallTarget = ChatTarget & { video: boolean }
type Subscription<T> = (listener: (value: T) => void) => () => void

interface DesktopSession {
  user: { id: number; name?: string; username?: string }
  token: string
  refresh_token: string
  expires: number
}

interface DesktopAccounts {
  selected: number | null
  accounts: DesktopSession[]
}

interface DesktopUpdateState {
  status: 'idle' | 'unsupported' | 'checking' | 'current' | 'available' | 'downloading' | 'ready' | 'installing' | 'error'
  currentVersion: string
  version: string
  percent: number
  message: string
  manual: boolean
  idleInstall: boolean
  deferred?: boolean
  noticeRevision?: number
}

// The renderer only has access to the IPC methods exposed by electron/preload.cjs.
interface VolnaDesktop {
  readonly platform: string
  readonly secondary: boolean
  readonly windowFrame: 'overlay' | 'native'
  setWindowTheme(theme: 'light' | 'dark'): Promise<boolean>
  mediaFullscreen(enabled: boolean): Promise<boolean>
  savePhoto(file: { bytes: ArrayBuffer | ArrayBufferView; mime: string; name: string; reveal?: boolean }): Promise<{ saved: boolean }>
  takeInvite(): Promise<string | null>
  consumeInvite(code: string): Promise<boolean>
  onInvite: Subscription<string>
  editorFocus(focused: boolean): Promise<void>
  onEditorCommand: Subscription<'undo' | 'redo'>
  onFormat: Subscription<'bold' | 'italic' | 'underline' | 'strike' | 'inline' | 'code' | 'spoiler' | 'quote' | 'link'>
  onShortcut: Subscription<'search' | 'chat-search' | 'settings' | 'previous-chat' | 'next-chat'>
  openChatWindow(target: ChatTarget): Promise<boolean>
  onOpenChat: Subscription<ChatTarget>
  startCall(target: CallTarget): Promise<boolean>
  onStartCall: Subscription<CallTarget>
  callState(state: { active: boolean; incoming?: boolean; id?: string; name?: string }): Promise<void>
  onShowCall(listener: () => void): () => void
  soundSettings(): Promise<void>
  notificationSettings(): Promise<void>
  notificationStatus(): Promise<{ supported: boolean; systemEnabled: boolean | null }>
  setNotificationPreferences(settings: typeof notificationDefaults): Promise<boolean>
  testNotificationSound(volume: number): Promise<boolean>
  notifyMessage(message: ChatTarget & { title: string; body: string; silent?: boolean }): Promise<boolean>
  unreadCount(count: number): Promise<boolean>
  transferState(active: boolean): Promise<boolean>
  setIdleInstall(enabled: boolean): Promise<DesktopUpdateState>
  updateState(): Promise<DesktopUpdateState>
  checkUpdates(): Promise<DesktopUpdateState>
  update(): Promise<DesktopUpdateState>
  deferUpdate(): Promise<DesktopUpdateState>
  onUpdate: Subscription<DesktopUpdateState>
  refreshSession(request: { accountId: number; token: string }): Promise<{ status: number; session?: DesktopSession }>
  saveAccounts(value: DesktopAccounts & { removed?: number[] }): Promise<boolean>
  loadAccounts(): Promise<DesktopAccounts | null>
  saveSession(refresh: string): Promise<boolean>
  loadSession(): Promise<string | null>
  clearSession(): Promise<boolean>
  sessionDiagnostic(value: {
    accountId: number
    event: 'renderer-401' | 'renderer-reuse' | 'renderer-removed' | 'renderer-retry-limit' | 'renderer-logout'
  }): Promise<boolean>
  openSessionLog(): Promise<boolean>
}

declare global {
  // JSX uses children for nested content. React consumes key before invoking
  // a function component, so it isn't part of each component's own props.
  namespace JSX {
    interface ElementChildrenAttribute { children: unknown }
    interface IntrinsicAttributes { key?: string | number | bigint }
  }

  interface ViteTypeOptions {
    strictImportMetaEnv: unknown
  }

  interface ImportMetaEnv {
    readonly VITE_API_URL?: string
  }

  interface Window {
    readonly volnaDesktop?: VolnaDesktop
    __VOLNA_APP_READY__?: boolean
    webkitAudioContext?: typeof AudioContext
    showSaveFilePicker?(options?: {
      suggestedName?: string
      startIn?: FileSystemHandle | 'desktop' | 'documents' | 'downloads' | 'music' | 'pictures' | 'videos'
      types?: { description?: string; accept: Record<string, string | string[]> }[]
      excludeAcceptAllOption?: boolean
      id?: string
    }): Promise<FileSystemFileHandle>
  }

  interface Navigator {
    readonly standalone?: boolean
    readonly contacts?: {
      select(properties: ('name' | 'tel')[], options?: { multiple?: boolean }): Promise<{ name?: string[]; tel?: string[] }[]>
    }
  }

  interface MediaDevices {
    selectAudioOutput?(options?: { deviceId?: string }): Promise<MediaDeviceInfo>
  }

  interface WindowEventMap {
    'volna-call-state': CustomEvent<{ accountId: number; active: boolean }>
    'volna-audio-play': CustomEvent<HTMLAudioElement | null>
    'volna-voice-speed': CustomEvent<number>
    'volna-account-removed': CustomEvent<number>
  }
}
