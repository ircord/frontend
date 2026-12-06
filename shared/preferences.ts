// Display preferences that follow the account: event display,
// network icons, embed loading, keyboard shortcuts and conversation-list order.
// Shared by the Nitro route (validation) and the browser. Notification rules belong to the
// backend (shared/notifications.ts); device-specific choices stay in the browser.

import { emptySpeechService, sanitizeSpeechService, type SpeechService } from './speech-service'
import { sanitizeShortcuts, type ShortcutOverrides } from './utils/shortcuts'
import { sanitizeSidebarOrder, type SidebarOrder } from './utils/sidebar-order'

export interface ClientPreferences {
  /** Startup choice follows the account; the last viewed conversation stays on this device. */
  startup: { mode: 'last' | 'channel'; channelId: string | null }
  /** Join, part, quit, nick and channel status changes: shown, collapsed into one line, or hidden. */
  events: 'show' | 'collapse' | 'hide'
  /** Custom network icons as small image data URLs. */
  networkIcons: Record<string, string>
  /**
   * Channels you create on the IRCord network are registered to your account with ChanServ.
   * The backend reads this from the stored document.
   */
  registerChannels: boolean
  /** Require a click before loading third-party players and widgets. */
  askBeforeEmbeds: boolean
  /** Private opt-in for NSFW links and media on every server. */
  showNsfw: boolean
  /** Earlier per-server opt-ins, still honoured; switching NSFW off clears them. */
  nsfwNetworks: Record<string, boolean>
  /**
   * Read-aloud's speech service: address, model and voice only. Its API key is kept per device
   * and never stored here. The page's Content-Security-Policy allows this service's origin.
   */
  speech: SpeechService
  /** Keyboard shortcuts you changed; every other action keeps its default keys. */
  shortcuts: ShortcutOverrides
  /** Conversation-list sections you put in your own order (see utils/sidebar-order.ts). */
  sidebarOrder: SidebarOrder
  /** You dismissed or opened the one-time notice about the server's channel guide. */
  channelGuideSeen: boolean
  /**
   * Stored filters of each server-wide view (links, later gallery and news): its channel tags
   * and its Include NSFW switch. The channel selection is not stored.
   */
  contentViews: Record<string, ContentView>
}
export interface ContentView {
  channelTags: string[]
  includeNsfw: boolean
}
export interface StoredPreferences {
  preferences: ClientPreferences | null
  updatedAt: string | null
}

export const defaultPreferences: ClientPreferences = {
  startup: { mode: 'channel', channelId: null },
  events: 'collapse',
  networkIcons: {},
  registerChannels: true,
  askBeforeEmbeds: false,
  showNsfw: false,
  nsfwNetworks: {},
  speech: emptySpeechService,
  shortcuts: {},
  sidebarOrder: {},
  channelGuideSeen: false,
  contentViews: {},
}
/** A view's filters when none are stored: every channel tag, NSFW left out. */
export const defaultContentView: ContentView = { channelTags: [], includeNsfw: false }
const objectId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/
const channelTagId = /^[a-z0-9][a-z0-9-]{0,23}$/
const reservedTag = (id: string) =>
  ['nsfw', 'sfw', 'all', 'none'].includes(id) || id.startsWith('nsfw-')

/** Like the backend: up to 20 views, each with up to 8 distinct, well-formed tag IDs. */
export function sanitizeContentViews(input: unknown): Record<string, ContentView> {
  const entries = input && typeof input === 'object' ? Object.entries(input) : []
  return Object.fromEntries(
    entries
      .filter(([view]) => objectId.test(view))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .slice(0, 20)
      .map(([view, raw]) => {
        const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
        const tags = Array.isArray(v.channelTags) ? v.channelTags : []
        const channelTags = [
          ...new Set(
            tags.filter(
              (id): id is string =>
                typeof id === 'string' && channelTagId.test(id) && !reservedTag(id),
            ),
          ),
        ].slice(0, 8)
        return [view, { channelTags, includeNsfw: v.includeNsfw === true }]
      }),
  )
}
const validId = (id: string) => id.length > 0 && id.length <= 120
export const maxIconBytes = 64 * 1024

export function sanitizePreferences(input: unknown): ClientPreferences {
  const v = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const startup = (v.startup && typeof v.startup === 'object' ? v.startup : {}) as Record<
    string,
    unknown
  >
  const record = (value: unknown) =>
    value && typeof value === 'object' ? Object.entries(value) : []
  return {
    startup: {
      mode: startup.mode === 'last' ? 'last' : 'channel',
      channelId:
        typeof startup.channelId === 'string' && validId(startup.channelId)
          ? startup.channelId
          : null,
    },
    events: v.events === 'show' || v.events === 'hide' ? v.events : 'collapse',
    networkIcons: Object.fromEntries(
      record(v.networkIcons)
        .filter(
          ([id, url]) =>
            validId(id) &&
            typeof url === 'string' &&
            url.length <= maxIconBytes &&
            /^data:image\/(png|jpeg|webp);base64,[\w+/=]+$/.test(url),
        )
        .slice(0, 30),
    ),
    registerChannels: v.registerChannels !== false,
    askBeforeEmbeds: v.askBeforeEmbeds === true,
    showNsfw: v.showNsfw === true,
    nsfwNetworks: Object.fromEntries(
      record(v.nsfwNetworks)
        .filter(
          ([id, enabled]) => /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/.test(id) && enabled === true,
        )
        .slice(0, 100),
    ),
    speech: sanitizeSpeechService(v.speech),
    shortcuts: sanitizeShortcuts(v.shortcuts),
    sidebarOrder: sanitizeSidebarOrder(v.sidebarOrder),
    channelGuideSeen: v.channelGuideSeen === true,
    contentViews: sanitizeContentViews(v.contentViews),
  }
}
