import { createDesktopClient, type DesktopCore } from './desktop-client'
import type { components } from '../../shared/generated/api'

export type PlatformPermission = NotificationPermission | 'unsupported'

export interface NotificationTarget {
  conversationId: string
  accountId?: string
}

export interface PlatformAlert {
  title: string
  body: string
  icon: string
  silent: boolean
  target?: NotificationTarget
}

type Unlisten = () => void
type Activate = (target: NotificationTarget) => void

interface PlatformNotifications {
  supported: boolean
  webPush: boolean
  requiresHomeScreen: boolean
  testMode: 'open' | 'push'
  getPermission(): Promise<PlatformPermission>
  requestPermission(): Promise<PlatformPermission>
  onPermissionChange(callback: Unlisten): Unlisten
  show(alert: PlatformAlert): Promise<void>
  onActivate(callback: Activate): Unlisten
  onPushSubscriptionChange(callback: Unlisten): Unlisten
}

interface DesktopBridge {
  core: DesktopCore
  event: {
    listen<T>(event: string, callback: (event: { payload: T }) => void): Promise<Unlisten>
  }
  window: {
    getCurrentWindow(): DesktopWindow
  }
}

type TitleBar = 'macos' | 'windows' | 'linux'
export type ResizeEdge =
  'North' | 'NorthEast' | 'East' | 'SouthEast' | 'South' | 'SouthWest' | 'West' | 'NorthWest'

interface DesktopWindow {
  startDragging(): Promise<void>
  minimize(): Promise<void>
  toggleMaximize(): Promise<void>
  close(): Promise<void>
  isMaximized(): Promise<boolean>
  isFullscreen(): Promise<boolean>
  startResizeDragging(direction: ResizeEdge): Promise<void>
}

type ClientWindow = Window &
  typeof globalThis & {
    __IRCordDesktop?: {
      titleBar: TitleBar
      serverOrigin?: string
      version?: string
      canCheckForUpdates?: boolean
      supportsSpeechService?: boolean
      supportsBrowserSignIn?: boolean
      supportsPasskeyUnlock?: boolean
      supportsPasskeyTurnOn?: boolean
    }
    __TAURI__?: DesktopBridge
  }

function webNotifications(window: ClientWindow): PlatformNotifications {
  const { navigator } = window
  const serviceWorker = navigator.serviceWorker
  const supported = typeof window.Notification !== 'undefined'
  const activation = new Set<Activate>()

  return {
    supported,
    webPush: !!serviceWorker && 'PushManager' in window,
    requiresHomeScreen:
      /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1),
    testMode: 'push',
    async getPermission() {
      return supported ? window.Notification.permission : 'unsupported'
    },
    async requestPermission() {
      return supported ? window.Notification.requestPermission() : 'unsupported'
    },
    onPermissionChange(callback) {
      let disposed = false
      let status: PermissionStatus | undefined
      void navigator.permissions
        ?.query({ name: 'notifications' })
        .then((permission) => {
          if (disposed) return
          status = permission
          status.addEventListener('change', callback)
        })
        .catch(() => {})
      return () => {
        disposed = true
        status?.removeEventListener('change', callback)
      }
    },
    async show({ title, body, icon, silent, target }) {
      const options = { body, icon, silent, tag: target?.conversationId }
      let notification: Notification
      try {
        notification = new window.Notification(title, options)
      } catch {
        // Android browsers use a service worker to display notifications and open the thread.
        const registration = await serviceWorker?.ready
        await registration?.showNotification(title, { ...options, data: target }).catch(() => {})
        return
      }
      notification.onclick = () => {
        if (target) for (const callback of activation) callback(target)
        notification.close()
      }
    },
    onActivate(callback) {
      const listener = ({ data }: MessageEvent) => {
        if (data?.type === 'open-conversation') callback(data)
      }
      activation.add(callback)
      serviceWorker?.addEventListener('message', listener)
      return () => {
        activation.delete(callback)
        serviceWorker?.removeEventListener('message', listener)
      }
    },
    onPushSubscriptionChange(callback) {
      const listener = ({ data }: MessageEvent) => {
        if (data?.type === 'push-subscription-changed') callback()
      }
      serviceWorker?.addEventListener('message', listener)
      return () => serviceWorker?.removeEventListener('message', listener)
    },
  }
}

function desktopNotifications(bridge: DesktopBridge): PlatformNotifications {
  const permission = (command: string) =>
    bridge.core.invoke<PlatformPermission>(command).catch(() => 'unsupported' as const)
  const noListener = () => () => {}
  return {
    supported: true,
    webPush: false,
    requiresHomeScreen: false,
    testMode: 'open',
    getPermission: () => permission('notification_permission'),
    requestPermission: () => permission('request_notification_permission'),
    onPermissionChange: noListener, // The store refreshes on returning to the window.
    show: ({ title, body, silent, target }) =>
      bridge.core.invoke('show_notification', { title, body, silent, target }),
    onActivate(callback) {
      let disposed = false
      let unlisten: Unlisten | undefined
      void bridge.event
        .listen<NotificationTarget>('ircord-notification-activated', ({ payload }) => {
          if (!disposed) callback(payload)
        })
        .then((stop) => {
          if (disposed) stop()
          else unlisten = stop
        })
        .catch(() => {})
      return () => {
        disposed = true
        unlisten?.()
      }
    },
    onPushSubscriptionChange: noListener,
  }
}

/** The desktop shell's rejection of browser_sign_in when the person cancelled it. */
export const BROWSER_SIGN_IN_CANCELLED = 'The sign-in was cancelled.'

/** Whether a failed browser sign-in has something to show: a cancel does not. */
export const browserSignInFailure = (error: unknown) =>
  error === BROWSER_SIGN_IN_CANCELLED ? undefined : error

/** The desktop shell's rejection of passkey_unlock when the person cancelled it. */
export const PASSKEY_UNLOCK_CANCELLED = 'The unlock was cancelled.'

/** Whether a failed passkey unlock or turn-on was the person cancelling it, which shows nothing. */
export const passkeyUnlockCancelled = (error: unknown) => error === PASSKEY_UNLOCK_CANCELLED

export function createPlatform(window: ClientWindow) {
  const desktop = window.__IRCordDesktop
  const bridge = desktop && window.__TAURI__
  const titleBar = bridge ? desktop?.titleBar : undefined
  const serverOrigin = bridge ? desktop?.serverOrigin : undefined
  const windowControls = bridge?.window?.getCurrentWindow()
  const client = bridge && serverOrigin ? createDesktopClient(bridge.core, serverOrigin) : undefined
  return {
    kind: bridge ? ('tauri' as const) : ('web' as const),
    nativeDevice: !!bridge,
    titleBar,
    videoPreviewPreload: titleBar === 'macos' ? ('auto' as const) : ('metadata' as const),
    serverOrigin,
    desktopVersion: bridge ? desktop?.version : undefined,
    checkForUpdates: bridge && desktop?.canCheckForUpdates
      ? async () => {
          await bridge.core.invoke('check_for_updates')
        }
      : undefined,
    chooseServer: bridge
      ? async () => {
          await bridge.core.invoke('choose_server')
        }
      : undefined,
    /**
     * Sign in through the system browser, where passkeys work: the shell opens the server's
     * /desktop/sign-in page, waits on its loopback listener and exchanges the code. Resolves with
     * the account; the session cookie is stored natively, as after a password sign-in. Rejects
     * with a message to show, or with BROWSER_SIGN_IN_CANCELLED when the person cancels, in the
     * app or on the browser page; that one shows nothing.
     */
    browserSignIn: bridge && desktop?.supportsBrowserSignIn
      ? {
          start: () => bridge.core.invoke<components['schemas']['LoginResult']>('browser_sign_in'),
          cancel: async () => {
            await bridge.core.invoke('cancel_browser_sign_in')
          },
        }
      : undefined,
    /**
     * Ask a passkey for its secret through the system browser, to add this app to encrypted chats
     * (docs/desktop-sign-in.md): the shell opens the server's /desktop/unlock page with this app's
     * one-time public key, waits on its loopback listener and resolves with the sealed result,
     * which only the web code's worker can open. Rejects with PASSKEY_UNLOCK_CANCELLED when the
     * person cancels.
     */
    passkeyUnlock: bridge && desktop?.supportsPasskeyUnlock
      ? {
          start: async (unlock: string, rpId?: string) => {
            const result = await bridge.core.invoke<{ unlock: string }>('passkey_unlock', {
              unlock,
              ...(rpId && { rp: rpId }),
            })
            return result.unlock
          },
          cancel: async () => {
            await bridge.core.invoke('cancel_passkey_unlock')
          },
        }
      : undefined,
    /**
     * Let a passkey add devices to encrypted chats, from this app (docs/desktop-sign-in.md,
     * "Turning a passkey on from the app"): the same page and listener as passkeyUnlock, with the
     * hand-off that the web code created and the chosen passkey. The hand-off secret stays in the
     * web code and never reaches the shell; the address carries only the hand-off's ID. Needs
     * both supportsPasskeyUnlock and supportsPasskeyTurnOn. Resolves with the sealed result;
     * rejects with PASSKEY_UNLOCK_CANCELLED when the person cancels.
     */
    passkeyTurnOn: bridge && desktop?.supportsPasskeyUnlock && desktop.supportsPasskeyTurnOn
      ? {
          start: async (
            unlock: string,
            turnOn: { handoff: string; passkey: string },
            rpId?: string,
          ) => {
            const result = await bridge.core.invoke<{ unlock: string }>('passkey_unlock', {
              unlock,
              ...(rpId && { rp: rpId }),
              handoff: turnOn.handoff,
              passkey: turnOn.passkey,
            })
            return result.unlock
          },
          cancel: async () => {
            await bridge.core.invoke('cancel_passkey_unlock')
          },
        }
      : undefined,
    client,
    speechService: desktop?.supportsSpeechService ? client?.speech : undefined,
    windowControls,
    async copyText(text: string) {
      if (bridge) await bridge.core.invoke('plugin:clipboard-manager|write_text', { text })
      else await window.navigator.clipboard.writeText(text)
    },
    dragWindow(event: MouseEvent) {
      if (!windowControls || event.button !== 0 || event.defaultPrevented) return
      if (
        event.target instanceof Element &&
        event.target.closest(
          'button, a, input, select, textarea, [role="button"], [contenteditable], [data-no-window-drag]',
        )
      )
        return
      if (event.detail === 2) void windowControls.toggleMaximize().catch(() => {})
      else void windowControls.startDragging().catch(() => {})
    },
    notifications: bridge ? desktopNotifications(bridge) : webNotifications(window),
    async focus() {
      if (bridge) await bridge.core.invoke('focus_notification_window')
      else window.focus()
    },
  }
}
