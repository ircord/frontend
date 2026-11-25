import createClient from 'openapi-fetch'
import type { components, paths } from '../generated/api'

type Schema = components['schemas']
/** What an upload is for; `message` files may be stored on the network's file host. */
export type UploadUse = NonNullable<
  NonNullable<paths['/api/v1/uploads']['post']['parameters']['query']>['use']
>
/** The purpose callers send for a file attached to a chat message. */
export const MESSAGE_UPLOAD: UploadUse = 'message'
export type Body<P extends keyof paths, M extends keyof paths[P]> = paths[P][M] extends {
  requestBody: { content: { 'application/json': infer T } }
}
  ? T
  : never
type Result<T> = Promise<{ data?: T; error?: unknown; response: Response }>
type Transform = <T>(value: T) => T
export interface ClientOptions {
  headers?: HeadersInit
  fetch?: (request: Request) => Promise<Response>
  transform?: Transform
  memberId?: (id: string) => string
  onUnauthorized?: () => void
}

export type ApiErrorCode =
  | 'operation-id-conflict'
  | 'delivery-uncertain'
  | 'operation-busy'
  | 'connection-unavailable'
  | 'resource-conflict'

const apiErrorCodes: Record<string, ApiErrorCode> = {
  'urn:ircord:problem:operation-id-conflict': 'operation-id-conflict',
  'urn:ircord:problem:delivery-uncertain': 'delivery-uncertain',
  'urn:ircord:problem:operation-busy': 'operation-busy',
  'urn:ircord:problem:connection-unavailable': 'connection-unavailable',
  'urn:ircord:problem:resource-conflict': 'resource-conflict',
}

export class ApiError extends Error {
  readonly status: number
  readonly statusCode: number
  readonly code?: ApiErrorCode
  readonly problemType?: string
  readonly data: { title?: string; detail?: string; statusMessage?: string; data?: unknown }
  constructor(response: Response, problem: unknown) {
    const value = problem && typeof problem === 'object' ? problem : {}
    const problemType = 'type' in value && typeof value.type === 'string' ? value.type : undefined
    const code =
      problemType !== undefined && Object.hasOwn(apiErrorCodes, problemType)
        ? apiErrorCodes[problemType]
        : undefined
    const data = {
      title: 'title' in value && typeof value.title === 'string' ? value.title : undefined,
      detail: 'detail' in value && typeof value.detail === 'string' ? value.detail : undefined,
      statusMessage:
        'statusMessage' in value && typeof value.statusMessage === 'string'
          ? value.statusMessage
          : undefined,
      ...('data' in value && { data: value.data }),
    }
    super(data.detail ?? data.statusMessage ?? data.title ?? `Request failed (${response.status}).`)
    this.name = 'ApiError'
    this.status = response.status
    this.statusCode = response.status
    this.code = code
    this.problemType = code === undefined ? undefined : problemType
    this.data = data
  }
}

/** Inputs, path/query parameters and outputs are inferred from Go's OpenAPI. */
export function createIRCordClient(apiBase: string, options: ClientOptions = {}) {
  const client = createClient<paths>({
    baseUrl: apiBase.replace(/\/api\/v1\/?$/, ''),
    credentials: 'include',
    headers: options.headers,
    fetch: options.fetch,
  })
  const response = async <T>(pending: Result<T>, publicRead = false) => {
    const result = await pending
    if (!result.response.ok) {
      if (!publicRead && result.response.status === 401 && !result.response.url.includes('/auth/'))
        options.onUnauthorized?.()
      throw new ApiError(result.response, result.error)
    }
    return result
  }
  const read = async <T>(pending: Result<T>, publicRead = false): Promise<T> => {
    const result = await response(pending, publicRead)
    if (result.data === undefined) throw new Error('The server returned an empty response.')
    return options.transform ? options.transform(result.data) : result.data
  }
  const empty = async (pending: Result<unknown>): Promise<void> => {
    await response(pending)
  }
  return {
    session: (signal?: AbortSignal) => read(client.GET('/api/v1/auth/session', { signal })),
    registration: () => read(client.GET('/api/v1/auth/registration')),
    signup: (body: Schema['SignupCredentials']) =>
      read(client.POST('/api/v1/auth/signup', { body })),
    login: (body: Schema['Credentials']) => read(client.POST('/api/v1/auth/login', { body })),
    checkUsername: (name: string, registrationKey?: string) =>
      read(
        client.GET('/api/v1/auth/username', {
          params: {
            query: { name },
            header: registrationKey ? { 'X-Registration-Key': registrationKey } : {},
          },
        }),
      ),
    changePassword: (body: Schema['PasswordChange']) =>
      empty(client.POST('/api/v1/auth/password', { body })),
    passkeySignInOptions: () => read(client.POST('/api/v1/auth/passkeys/sign-in/options')),
    passkeySignIn: (body: Schema['PasskeyAssertion']) =>
      read(client.POST('/api/v1/auth/passkeys/sign-in', { body })),
    passkeys: () => read(client.GET('/api/v1/auth/passkeys')),
    passkeyRegistrationOptions: (body: Schema['PasskeyProof']) =>
      read(client.POST('/api/v1/auth/passkeys/registration/options', { body })),
    addPasskey: (body: Schema['PasskeyRegistration']) =>
      read(client.POST('/api/v1/auth/passkeys', { body })),
    renamePasskey: (id: string, name: string) =>
      read(
        client.PATCH('/api/v1/auth/passkeys/{id}', { params: { path: { id } }, body: { name } }),
      ),
    removePasskey: (id: string) =>
      empty(client.DELETE('/api/v1/auth/passkeys/{id}', { params: { path: { id } } })),
    passkeyConfirmationOptions: () =>
      read(client.POST('/api/v1/auth/passkeys/confirmation/options')),
    confirmPasskey: (body: Schema['PasskeyAssertion']) =>
      read(client.POST('/api/v1/auth/passkeys/confirmation', { body })),
    confirmHandoff: (id: string) =>
      read(
        client.GET('/api/v1/auth/passkeys/confirmation-handoffs/{id}', {
          params: { path: { id } },
        }),
      ),
    completeConfirmHandoff: (id: string, body: Schema['ConfirmHandoffCompletion']) =>
      read(
        client.POST('/api/v1/auth/passkeys/confirmation-handoffs/{id}/complete', {
          params: { path: { id } },
          body,
        }),
      ),
    startHandoff: (body: Schema['HandoffStart']) =>
      read(client.POST('/api/v1/auth/handoff', { body })),
    completeOnboarding: () => empty(client.POST('/api/v1/auth/onboarding/complete')),
    logout: () => empty(client.POST('/api/v1/auth/logout')),
    listVoiceRooms: () => read(client.GET('/api/v1/voice/rooms')),
    createVoiceRoom: (body: Schema['RoomSettings']) =>
      read(client.POST('/api/v1/voice/rooms', { body })),
    updateVoiceRoom: (id: string, body: Schema['RoomSettings']) =>
      read(client.PATCH('/api/v1/voice/rooms/{id}', { params: { path: { id } }, body })),
    deleteVoiceRoom: (id: string) =>
      empty(client.DELETE('/api/v1/voice/rooms/{id}', { params: { path: { id } } })),
    joinVoiceRoom: (id: string, echo = false) =>
      read(
        client.POST('/api/v1/voice/rooms/{id}/join', {
          params: { path: { id }, query: echo ? { echo } : undefined },
        }),
      ),
    leaveVoiceRoom: (id: string) =>
      empty(client.DELETE('/api/v1/voice/sessions/{id}', { params: { path: { id } } })),
    appAppearance: () => read(client.GET('/api/v1/app/appearance')),
    saveAppAppearance: (settings: Schema['Appearance']) =>
      read(client.PUT('/api/v1/app/appearance', { body: { settings } })),
    appPreferences: () => read(client.GET('/api/v1/app/preferences')),
    saveAppPreferences: (preferences: Schema['ClientPreferences']) =>
      read(client.PUT('/api/v1/app/preferences', { body: { preferences } })),
    appLibrary: () => read(client.GET('/api/v1/app/library')),
    updateAppLibrary: (body: Schema['LibraryPatch']) =>
      read(client.PATCH('/api/v1/app/library', { body })),
    saveAppGif: (body: Body<'/api/v1/app/library/gifs', 'post'>) =>
      read(client.POST('/api/v1/app/library/gifs', { body })),
    deleteAppGif: (id: string) =>
      read(client.DELETE('/api/v1/app/library/gifs/{id}', { params: { path: { id } } })),
    appEmojiCatalog: () => read(client.GET('/api/v1/app/emoji/catalog'), true),
    appThemes: () => read(client.GET('/api/v1/app/themes')),
    saveAppTheme: (id: string, body: Body<'/api/v1/app/themes/{id}', 'put'>) =>
      read(client.PUT('/api/v1/app/themes/{id}', { params: { path: { id } }, body })),
    deleteAppTheme: (id: string) =>
      read(client.DELETE('/api/v1/app/themes/{id}', { params: { path: { id } } })),
    setAppThemeCss: (customCss: boolean) =>
      read(client.PATCH('/api/v1/app/themes', { body: { customCss } })),
    deleteAccount: (body: Schema['AccountDeletion']) =>
      empty(client.DELETE('/api/v1/auth/account', { body })),
    devices: () => read(client.GET('/api/v1/auth/devices')),
    saveDeviceNotifications: (
      id: string,
      body: Body<'/api/v1/auth/devices/{id}/notifications', 'put'>,
    ) =>
      read(
        client.PUT('/api/v1/auth/devices/{id}/notifications', { params: { path: { id } }, body }),
      ),
    signOutDevice: (id: string) =>
      empty(client.DELETE('/api/v1/auth/devices/{id}', { params: { path: { id } } })),
    // Administration (server owners only; #165)
    administrationAccess: () => read(client.GET('/api/v1/administration/access')),
    administrationStatus: () => read(client.GET('/api/v1/administration/status')),
    administrationDatabase: (signal?: AbortSignal) =>
      read(client.GET('/api/v1/administration/database', { signal })),
    administrationUsers: (
      query: { query?: string; offset?: number; limit?: number } = {},
      signal?: AbortSignal,
    ) => read(client.GET('/api/v1/administration/users', { params: { query }, signal })),
    administrationIdentities: (query: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/administration/identities', { params: { query: { query } }, signal }),
      ),
    people: (
      query: NonNullable<paths['/api/v1/people']['get']['parameters']['query']>,
      signal?: AbortSignal,
    ) => read(client.GET('/api/v1/people', { params: { query }, signal })),
    whois: (networkId: string, nick: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/networks/{id}/whois', {
          params: { path: { id: networkId }, query: { nick } },
          signal,
        }),
      ),
    ctcp: (networkId: string, nick: string, command: 'VERSION' | 'TIME' | 'PING') =>
      read(
        client.POST('/api/v1/networks/{id}/ctcp', {
          params: { path: { id: networkId } },
          body: { nick, command },
        }),
      ),
    grantOwner: (account: string, reason?: string) =>
      read(client.POST('/api/v1/administration/owners', { body: { account, reason } })),
    revokeOwner: (account: string, reason?: string) =>
      read(
        client.DELETE('/api/v1/administration/owners/{account}', {
          params: { path: { account }, query: { reason } },
        }),
      ),
    administrationEmoji: () => read(client.GET('/api/v1/administration/emoji')),
    saveEmojiManagement: (body: Schema['EmojiManagementUpdate']) =>
      read(client.PUT('/api/v1/administration/emoji', { body })),
    administrationEncryption: () => read(client.GET('/api/v1/administration/encryption')),
    saveEncryptionSetting: (body: Schema['EncryptionSettingUpdate']) =>
      read(client.PUT('/api/v1/administration/encryption', { body })),
    administrationAudit: (limit = 30) =>
      read(client.GET('/api/v1/administration/audit', { params: { query: { limit } } })),
    // Channel tags: owners add, rename and remove their own; built-in tags are fixed.
    administrationChannelTags: () => read(client.GET('/api/v1/administration/channel-tags')),
    addChannelTag: (body: Schema['AdminChannelTagCreate']) =>
      read(client.POST('/api/v1/administration/channel-tags', { body })),
    renameChannelTag: (id: string, name: string) =>
      read(
        client.PATCH('/api/v1/administration/channel-tags/{id}', {
          params: { path: { id } },
          body: { name },
        }),
      ),
    removeChannelTag: (id: string) =>
      read(client.DELETE('/api/v1/administration/channel-tags/{id}', { params: { path: { id } } })),
    // Channel guide (#258)
    administrationChannelGuide: () => read(client.GET('/api/v1/administration/channel-guide')),
    saveChannelGuide: (body: Schema['AdminChannelGuideInput']) =>
      read(client.PUT('/api/v1/administration/channel-guide', { body })),
    guideDirectory: (query: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/administration/channel-guide/channels', {
          params: { query: { query } },
          signal,
        }),
      ),
    declineGuideRequest: (channel: string) =>
      empty(
        client.DELETE('/api/v1/administration/channel-guide/requests/{channel}', {
          params: { path: { channel: channel.replace(/^#/, '') } },
        }),
      ),
    channelGuide: (networkId: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/networks/{id}/channel-guide', {
          params: { path: { id: networkId } },
          signal,
        }),
      ),
    joinFromGuide: (networkId: string, channels: string[]) =>
      read(
        client.POST('/api/v1/networks/{id}/channel-guide/join', {
          params: { path: { id: networkId } },
          body: { channels },
        }),
      ),
    guideListing: (conversationId: string) =>
      read(
        client.GET('/api/v1/conversations/{id}/channel-guide', {
          params: { path: { id: conversationId } },
        }),
      ),
    requestGuideListing: (conversationId: string, body: Schema['ChannelGuideRequestInput']) =>
      read(
        client.PUT('/api/v1/conversations/{id}/channel-guide', {
          params: { path: { id: conversationId } },
          body,
        }),
      ),
    withdrawGuideListing: (conversationId: string) =>
      read(
        client.DELETE('/api/v1/conversations/{id}/channel-guide', {
          params: { path: { id: conversationId } },
        }),
      ),
    rejectInvitation: (id: string) =>
      empty(client.DELETE('/api/v1/invitations/{id}', { params: { path: { id } } })),
    acceptInvitation: (id: string) =>
      read(client.POST('/api/v1/invitations/{id}/accept', { params: { path: { id } } })),
    createParty: (body: Body<'/api/v1/parties', 'post'>) =>
      read(client.POST('/api/v1/parties', { body })),
    convertParty: (id: string) =>
      read(client.POST('/api/v1/parties/{id}/convert', { params: { path: { id } } })),
    updateParty: (id: string, body: Body<'/api/v1/parties/{id}', 'patch'>) =>
      read(client.PATCH('/api/v1/parties/{id}', { params: { path: { id } }, body })),
    inviteParty: (id: string, servicesAccount: string) =>
      read(
        client.POST('/api/v1/parties/{id}/invitations', {
          params: { path: { id } },
          body: { servicesAccount },
        }),
      ),
    leaveParty: (id: string) =>
      read(client.POST('/api/v1/parties/{id}/leave', { params: { path: { id } } })),
    removePartyMember: (id: string, memberId: string) =>
      read(
        client.DELETE('/api/v1/parties/{id}/members/{memberId}', {
          params: { path: { id, memberId } },
        }),
      ),
    transferParty: (id: string, memberId: string) =>
      read(
        client.POST('/api/v1/parties/{id}/owner', {
          params: { path: { id } },
          body: { memberId },
        }),
      ),
    bootstrap: (signal?: AbortSignal) => read(client.GET('/api/v1/bootstrap', { signal })),
    offlineSnapshot: (before?: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/offline/snapshot', {
          params: { query: { before, limit: 500 } },
          signal,
        }),
      ),
    offlinePinned: (items: { conversationId: string; messageId: string }[], signal?: AbortSignal) =>
      read(client.POST('/api/v1/offline/pinned', { body: { items }, signal })),
    replay: (after: number, signal?: AbortSignal) =>
      read(client.GET('/api/v1/events/replay', { params: { query: { after } }, signal })),
    messages: (
      id: string,
      query: { before?: string; around?: string; limit?: number } = {},
      signal?: AbortSignal,
    ) =>
      read(
        client.GET('/api/v1/conversations/{id}/messages', {
          params: { path: { id }, query },
          signal,
        }),
      ),
    /** Your stored copy of a linked message, by its ID or its shared ID. */
    locateMessage: (messageId: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/messages/{messageId}', {
          params: { path: { messageId } },
          signal,
        }),
      ),
    search: (
      query: NonNullable<paths['/api/v1/search']['get']['parameters']['query']>,
      signal?: AbortSignal,
    ) =>
      read(
        client.GET('/api/v1/search', {
          params: {
            query: {
              ...query,
              from: query.from?.map((id) => options.memberId?.(id) ?? id),
              mentions: query.mentions?.map((id) => options.memberId?.(id) ?? id),
            },
          },
          signal,
        }),
      ),
    savedMessages: (
      query: { cursor?: string; q?: string; limit?: number } = {},
      signal?: AbortSignal,
    ) => read(client.GET('/api/v1/saved-messages', { params: { query }, signal })),
    links: (
      query: NonNullable<paths['/api/v1/links']['get']['parameters']['query']> = {},
      signal?: AbortSignal,
    ) => read(client.GET('/api/v1/links', { params: { query }, signal })),
    channelTags: (signal?: AbortSignal) => read(client.GET('/api/v1/channel-tags', { signal })),
    savedMessageIds: () => read(client.GET('/api/v1/saved-message-ids')),
    saveMessage: (messageId: string, conversationId: string) =>
      read(
        client.PUT('/api/v1/saved-messages/{messageId}', {
          params: { path: { messageId } },
          body: { conversationId },
        }),
      ),
    unsaveMessage: (messageId: string) =>
      empty(
        client.DELETE('/api/v1/saved-messages/{messageId}', { params: { path: { messageId } } }),
      ),
    inbox: (
      query: NonNullable<paths['/api/v1/inbox']['get']['parameters']['query']> = {},
      signal?: AbortSignal,
    ) => read(client.GET('/api/v1/inbox', { params: { query }, signal })),
    inboxSummary: (signal?: AbortSignal) => read(client.GET('/api/v1/inbox/summary', { signal })),
    dismissInbox: (messageId: string) =>
      empty(client.PUT('/api/v1/inbox/{messageId}/dismissed', { params: { path: { messageId } } })),
    restoreInbox: (messageId: string) =>
      empty(
        client.DELETE('/api/v1/inbox/{messageId}/dismissed', { params: { path: { messageId } } }),
      ),
    serverLog: (id: string, query: { before?: string; limit?: number } = {}) =>
      read(client.GET('/api/v1/networks/{id}/server-log', { params: { path: { id }, query } })),
    channels: (id: string, q: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/networks/{id}/channels', {
          params: { path: { id }, query: { q, limit: 50 } },
          signal,
        }),
      ),
    channelAvailability: (id: string, name: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/networks/{id}/channels/availability', {
          params: { path: { id }, query: { name } },
          signal,
        }),
      ),
    createChannel: (id: string, body: Body<'/api/v1/networks/{id}/channels', 'post'>) =>
      read(client.POST('/api/v1/networks/{id}/channels', { params: { path: { id } }, body })),
    modeList: (id: string, mode: string) =>
      read(
        client.GET('/api/v1/conversations/{id}/lists/{mode}', { params: { path: { id, mode } } }),
      ),
    channelRegistration: (id: string) =>
      read(client.GET('/api/v1/conversations/{id}/registration', { params: { path: { id } } })),
    registerChannel: (id: string) =>
      read(client.POST('/api/v1/conversations/{id}/registration', { params: { path: { id } } })),
    unregisterChannel: (id: string) =>
      empty(client.DELETE('/api/v1/conversations/{id}/registration', { params: { path: { id } } })),
    channelAccess: (id: string) =>
      read(client.GET('/api/v1/conversations/{id}/access', { params: { path: { id } } })),
    setChannelAccess: (
      id: string,
      account: string,
      mode: Body<'/api/v1/conversations/{id}/access/{account}', 'put'>['mode'],
    ) =>
      read(
        client.PUT('/api/v1/conversations/{id}/access/{account}', {
          params: { path: { id, account } },
          body: { mode },
        }),
      ),
    removeChannelAccess: (id: string, account: string) =>
      read(
        client.DELETE('/api/v1/conversations/{id}/access/{account}', {
          params: { path: { id, account } },
        }),
      ),
    transferChannel: (id: string, account: string) =>
      read(
        client.POST('/api/v1/conversations/{id}/transfer', {
          params: { path: { id } },
          body: { account },
        }),
      ),
    createConversation: (body: Body<'/api/v1/conversations', 'post'>) =>
      read(client.POST('/api/v1/conversations', { body })),
    updateConversation: (id: string, body: Body<'/api/v1/conversations/{id}', 'patch'>) =>
      read(client.PATCH('/api/v1/conversations/{id}', { params: { path: { id } }, body })),
    updateChannelSettings: (
      id: string,
      body: Body<'/api/v1/conversations/{id}/channel-settings', 'put'>,
    ) =>
      read(
        client.PUT('/api/v1/conversations/{id}/channel-settings', {
          params: { path: { id } },
          body,
        }),
      ),
    leaveConversation: (id: string, reason?: string) =>
      empty(
        client.DELETE('/api/v1/conversations/{id}', {
          params: { path: { id }, query: { reason } },
        }),
      ),
    sendMessage: (
      id: string,
      body: Body<'/api/v1/conversations/{id}/messages', 'post'>,
      signal?: AbortSignal,
    ) =>
      read(
        client.POST('/api/v1/conversations/{id}/messages', {
          params: { path: { id } },
          body,
          signal,
        }),
      ),
    command: (clientId: string, signal?: AbortSignal) =>
      read(client.GET('/api/v1/commands/{clientId}', { params: { path: { clientId } }, signal })),
    outbox: (query: { after?: string; afterId?: string } = {}, signal?: AbortSignal) =>
      read(client.GET('/api/v1/outbox', { params: { query }, signal })),
    retrySend: (clientId: string, acceptDuplicate = false) =>
      read(
        client.POST('/api/v1/commands/{clientId}/retry', {
          params: { path: { clientId } },
          body: { acceptDuplicate },
        }),
      ),
    checkSend: (clientId: string) =>
      read(client.POST('/api/v1/commands/{clientId}/check', { params: { path: { clientId } } })),
    discardSend: (clientId: string) =>
      empty(client.DELETE('/api/v1/commands/{clientId}', { params: { path: { clientId } } })),
    react: (id: string, body: Body<'/api/v1/conversations/{id}/reactions', 'post'>) =>
      read(client.POST('/api/v1/conversations/{id}/reactions', { params: { path: { id } }, body })),
    attract: (id: string) =>
      read(client.POST('/api/v1/conversations/{id}/attract', { params: { path: { id } } })),
    redact: (id: string, messageId: string, query?: { reason?: string; deleteFiles?: boolean }) =>
      read(
        client.DELETE('/api/v1/conversations/{id}/messages/{messageId}', {
          params: { path: { id, messageId }, query },
        }),
      ),
    recentMessages: (id: string, memberId: string, range: '1h' | '24h' | '7d') =>
      read(
        client.GET('/api/v1/conversations/{id}/members/{memberId}/recent-messages', {
          params: { path: { id, memberId }, query: { range } },
        }),
      ),
    deleteRecentMessages: (
      id: string,
      memberId: string,
      body: Body<'/api/v1/conversations/{id}/members/{memberId}/recent-messages/deletion', 'post'>,
    ) =>
      read(
        client.POST('/api/v1/conversations/{id}/members/{memberId}/recent-messages/deletion', {
          params: { path: { id, memberId } },
          body,
        }),
      ),
    setMemberBot: (networkId: string, memberId: string, bot: boolean) =>
      read(
        client.PUT('/api/v1/networks/{id}/members/{memberId}/bot', {
          params: { path: { id: networkId, memberId } },
          body: { bot },
        }),
      ),
    // Bots a person manages from their own account (ircord/issues#239).
    bots: () => read(client.GET('/api/v1/bots')),
    linkBot: (body: Schema['BotLink']) => read(client.POST('/api/v1/bots', { body })),
    botProfile: (botId: string) =>
      read(client.GET('/api/v1/bots/{botId}/profile', { params: { path: { botId } } })),
    updateBotProfile: (botId: string, body: Schema['ProfileUpdate']) =>
      read(client.PATCH('/api/v1/bots/{botId}/profile', { params: { path: { botId } }, body })),
    setBotPassword: (botId: string, body: Schema['BotPasswordChange']) =>
      read(client.POST('/api/v1/bots/{botId}/password', { params: { path: { botId } }, body })),
    botActivity: (botId: string, limit = 50) =>
      read(
        client.GET('/api/v1/bots/{botId}/activity', {
          params: { path: { botId }, query: { limit } },
        }),
      ),
    offerBot: (botId: string, body: Schema['BotHandover']) =>
      read(client.POST('/api/v1/bots/{botId}/handover', { params: { path: { botId } }, body })),
    cancelBotOffer: (botId: string) =>
      empty(client.DELETE('/api/v1/bots/{botId}/handover', { params: { path: { botId } } })),
    releaseBot: (botId: string) =>
      empty(client.DELETE('/api/v1/bots/{botId}/owner', { params: { path: { botId } } })),
    deleteBot: (botId: string, body: Schema['BotDeletion']) =>
      empty(client.DELETE('/api/v1/bots/{botId}', { params: { path: { botId } }, body })),
    uploadForBot: (botId: string, file: File, networkId: string) => {
      const form = new FormData()
      form.append('file', file)
      return read(
        client.POST('/api/v1/bots/{botId}/uploads', {
          params: { path: { botId }, query: { networkId } },
          body: { file },
          bodySerializer: () => form,
        }),
      )
    },
    botOffers: () => read(client.GET('/api/v1/bot-offers')),
    acceptBotOffer: (botId: string) =>
      read(client.POST('/api/v1/bot-offers/{botId}/accept', { params: { path: { botId } } })),
    declineBotOffer: (botId: string) =>
      empty(client.DELETE('/api/v1/bot-offers/{botId}', { params: { path: { botId } } })),
    administrationBots: () => read(client.GET('/api/v1/administration/bots')),
    administrationAssignBotOwner: (body: Schema['BotAssignment']) =>
      read(client.POST('/api/v1/administration/bots', { body })),
    administrationRemoveBotOwner: (botId: string, reason?: string) =>
      empty(
        client.DELETE('/api/v1/administration/bots/{botId}/owner', {
          params: { path: { botId }, query: { reason } },
        }),
      ),
    recentMessagesDeletion: (jobId: string) =>
      read(
        client.GET('/api/v1/recent-messages-deletions/{jobId}', { params: { path: { jobId } } }),
      ),
    resolveMessageLink: (
      id: string,
      messageId: string,
      url: string,
      widget = false,
      signal?: AbortSignal,
    ) =>
      read(
        client.POST('/api/v1/conversations/{id}/messages/{messageId}/link-media', {
          params: { path: { id, messageId } },
          body: { url, widget },
          signal,
        }),
      ),
    edit: (id: string, messageId: string, text: string) =>
      read(
        client.PATCH('/api/v1/conversations/{id}/messages/{messageId}', {
          params: { path: { id, messageId } },
          body: { text },
        }),
      ),
    networkPresets: (signal?: AbortSignal) =>
      read(client.GET('/api/v1/networks/presets', { signal })),
    checkNetwork: (body: Body<'/api/v1/networks/check', 'post'>, signal?: AbortSignal) =>
      read(client.POST('/api/v1/networks/check', { body, signal })),
    createNetwork: (body: Schema['NetworkConfig']) =>
      read(client.POST('/api/v1/networks', { body })),
    updateNetwork: (id: string, body: Schema['NetworkUpdate']) =>
      read(client.PATCH('/api/v1/networks/{id}', { params: { path: { id } }, body })),
    deleteNetwork: (id: string) =>
      empty(client.DELETE('/api/v1/networks/{id}', { params: { path: { id } } })),
    updateSelf: (id: string, body: Schema['SelfUpdate']) =>
      read(client.PATCH('/api/v1/networks/{id}/self', { params: { path: { id } }, body })),
    raw: (id: string, body: Body<'/api/v1/networks/{id}/commands', 'post'>) =>
      read(client.POST('/api/v1/networks/{id}/commands', { params: { path: { id } }, body })),
    networkProfile: (id: string, signal?: AbortSignal) =>
      read(client.GET('/api/v1/networks/{id}/profile', { params: { path: { id } }, signal })),
    updateNetworkProfile: (id: string, body: Schema['ProfileUpdate']) =>
      read(client.PATCH('/api/v1/networks/{id}/profile', { params: { path: { id } }, body })),
    profile: (body: Schema['ProfileUpdate']) => read(client.PATCH('/api/v1/profile', { body })),
    notificationSettings: () => read(client.GET('/api/v1/notifications/settings')),
    saveNotifications: (body: Schema['Settings']) =>
      read(client.PUT('/api/v1/notifications/settings', { body })),
    pushKey: () => read(client.GET('/api/v1/push/key')),
    subscribePush: (body: Body<'/api/v1/push/subscriptions', 'post'>) =>
      empty(client.POST('/api/v1/push/subscriptions', { body })),
    unsubscribePush: (endpoint: string) =>
      empty(client.DELETE('/api/v1/push/subscriptions', { body: { endpoint } })),
    testPush: () => empty(client.POST('/api/v1/push/test')),
    /** keepalive lets the last report of a closing page still reach the server. */
    reportActivity: (body: Schema['Report'], keepalive = false) =>
      empty(client.POST('/api/v1/activity', { body, keepalive })),
    fileProvider: (id: string, use?: UploadUse) =>
      read(
        client.GET('/api/v1/networks/{id}/uploads', {
          params: { path: { id }, query: use ? { use } : {} },
        }),
      ),
    deleteUpload: (id: string) =>
      empty(client.DELETE('/api/v1/uploads/{id}', { params: { path: { id } } })),
    upload: (
      file: File,
      networkId: string,
      onProgress?: (progress: number) => void,
      signal?: AbortSignal,
      /** `message` marks a file attached to a chat message, which a server may host on the network. */
      use?: UploadUse,
    ) => {
      const form = new FormData()
      form.append('file', file)
      return read(
        client.POST('/api/v1/uploads', {
          params: { query: { networkId, ...(use && { use }) } },
          body: { file },
          bodySerializer: () => form,
          fetch: onProgress
            ? options.fetch
              ? async (request) => {
                  const response = await options.fetch!(request)
                  if (response.ok) onProgress(1)
                  return response
                }
              : uploadFetch(form, onProgress)
            : undefined,
          signal,
        }),
      )
    },
    // End-to-end encryption (experimental, ircord/issues#19). Byte fields are base64 strings.
    e2eeOwnDirectory: (signal?: AbortSignal) =>
      read(client.GET('/api/v1/e2ee/identity', { signal })),
    e2eePublishIdentity: (identityKey: string, reset = false) =>
      read(client.PUT('/api/v1/e2ee/identity', { body: { identityKey, ...(reset && { reset }) } })),
    e2eePutDevice: (deviceId: string, body: Body<'/api/v1/e2ee/devices/{deviceId}', 'put'>) =>
      empty(
        client.PUT('/api/v1/e2ee/devices/{deviceId}', { params: { path: { deviceId } }, body }),
      ),
    e2eeDeleteDevice: (deviceId: string) =>
      empty(client.DELETE('/api/v1/e2ee/devices/{deviceId}', { params: { path: { deviceId } } })),
    e2eeAddKeyPackages: (deviceId: string, keyPackages: string[]) =>
      read(
        client.POST('/api/v1/e2ee/devices/{deviceId}/key-packages', {
          params: { path: { deviceId } },
          body: { keyPackages },
        }),
      ),
    e2eeAccount: (account: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/e2ee/accounts/{account}', { params: { path: { account } }, signal }),
      ),
    e2eeClaim: (account: string) =>
      read(
        client.POST('/api/v1/e2ee/accounts/{account}/key-packages/claim', {
          params: { path: { account } },
        }),
      ),
    e2eeCreateGroup: (body: Body<'/api/v1/e2ee/groups', 'post'>) =>
      read(client.POST('/api/v1/e2ee/groups', { body })),
    e2eeGroup: (groupId: string) =>
      read(client.GET('/api/v1/e2ee/groups/{groupId}', { params: { path: { groupId } } })),
    e2eePostCommit: (
      groupId: string,
      body: Body<'/api/v1/e2ee/groups/{groupId}/commits', 'post'>,
    ) =>
      read(
        client.POST('/api/v1/e2ee/groups/{groupId}/commits', {
          params: { path: { groupId } },
          body,
        }),
      ),
    e2eeCommits: (groupId: string, from: number) =>
      read(
        client.GET('/api/v1/e2ee/groups/{groupId}/commits', {
          params: { path: { groupId }, query: { from, limit: 100 } },
        }),
      ),
    e2eeWelcomes: (deviceId: string) =>
      read(
        client.GET('/api/v1/e2ee/devices/{deviceId}/welcomes', { params: { path: { deviceId } } }),
      ),
    e2eeDeleteWelcome: (id: number) =>
      empty(client.DELETE('/api/v1/e2ee/welcomes/{id}', { params: { path: { id } } })),
    e2eeConversation: (id: string, signal?: AbortSignal) =>
      read(client.GET('/api/v1/e2ee/conversations/{id}', { params: { path: { id } }, signal })),
    e2eeBindConversation: (id: string, body: Body<'/api/v1/e2ee/conversations/{id}', 'put'>) =>
      read(client.PUT('/api/v1/e2ee/conversations/{id}', { params: { path: { id } }, body })),
    e2eeTurnOff: (id: string, groupId: string) =>
      read(
        client.DELETE('/api/v1/e2ee/conversations/{id}', {
          params: { path: { id }, query: { groupId } },
        }),
      ),
    e2eePutDeviceList: (list: string, counter: number) =>
      read(client.PUT('/api/v1/e2ee/device-list', { body: { list, counter } })),
    // Adding a device with a passkey (ircord/issues#236): wraps of the identity key and the
    // account record, both sealed by the client.
    e2eePasskeyWraps: () => read(client.GET('/api/v1/e2ee/passkey-wraps')),
    e2eePasskeyWrap: (passkeyId: string) =>
      read(
        client.GET('/api/v1/e2ee/passkey-wraps/{passkeyId}', { params: { path: { passkeyId } } }),
      ),
    e2eePutPasskeyWrap: (passkeyId: string, body: { generation: number; wrap: string }) =>
      empty(
        client.PUT('/api/v1/e2ee/passkey-wraps/{passkeyId}', {
          params: { path: { passkeyId } },
          body,
        }),
      ),
    e2eeDeletePasskeyWrap: (passkeyId: string) =>
      empty(
        client.DELETE('/api/v1/e2ee/passkey-wraps/{passkeyId}', {
          params: { path: { passkeyId } },
        }),
      ),
    // Turning a passkey on from a desktop app (docs/wire.md 12.5.1 in ircord/e2ee): the app creates
    // a hand-off; the page in the browser takes its secret with an assertion of that passkey.
    e2eeCreatePasskeyHandoff: (passkeyId: string) =>
      read(client.POST('/api/v1/e2ee/passkey-handoffs', { body: { passkeyId } })),
    e2eePasskeyHandoffChallenge: (handoffId: string) =>
      read(
        client.POST('/api/v1/e2ee/passkey-handoffs/{handoffId}/challenge', {
          params: { path: { handoffId } },
        }),
      ),
    e2eeTakePasskeyHandoff: (handoffId: string, body: Schema['PasskeyAssertion']) =>
      read(
        client.POST('/api/v1/e2ee/passkey-handoffs/{handoffId}/take', {
          params: { path: { handoffId } },
          body,
        }),
      ),
    e2eeRecord: () => read(client.GET('/api/v1/e2ee/record')),
    e2eePutRecord: (body: { generation: number; counter: number; record: string }) =>
      read(client.PUT('/api/v1/e2ee/record', { body })),
    // Encrypted chats carried over IRC (phase 2): direct chats with anyone on the home network
    // and groups. Group IDs here are base64url; the core names them in hex.
    e2eeChats: () => read(client.GET('/api/v1/e2ee/chats')),
    e2eeCreateChat: (body: Body<'/api/v1/e2ee/chats', 'post'>) =>
      read(client.POST('/api/v1/e2ee/chats', { body })),
    e2eeJoinChat: (groupId: string) =>
      read(client.POST('/api/v1/e2ee/chats/{groupId}/join', { params: { path: { groupId } } })),
    e2eeDeclineChat: (groupId: string) =>
      empty(client.POST('/api/v1/e2ee/chats/{groupId}/decline', { params: { path: { groupId } } })),
    e2eeLeaveChat: (groupId: string, close = false) =>
      empty(
        client.DELETE('/api/v1/e2ee/chats/{groupId}', {
          params: { path: { groupId }, ...(close && { query: { close } }) },
        }),
      ),
    e2eePostChatCommit: (
      groupId: string,
      body: Body<'/api/v1/e2ee/chats/{groupId}/commits', 'post'>,
    ) =>
      read(
        client.POST('/api/v1/e2ee/chats/{groupId}/commits', {
          params: { path: { groupId } },
          body,
        }),
      ),
    e2eeChatCommits: (groupId: string, from: number) =>
      read(
        client.GET('/api/v1/e2ee/chats/{groupId}/commits', {
          params: { path: { groupId }, query: { from, limit: 100 } },
        }),
      ),
    e2eeChatWelcomes: (deviceId: string) =>
      read(
        client.GET('/api/v1/e2ee/devices/{deviceId}/chat-welcomes', {
          params: { path: { deviceId } },
        }),
      ),
    e2eeDeleteChatWelcome: (id: number) =>
      empty(client.DELETE('/api/v1/e2ee/chat-welcomes/{id}', { params: { path: { id } } })),
    e2eeRequestRejoin: (
      groupId: string,
      body: Body<'/api/v1/e2ee/chats/{groupId}/rejoin', 'post'>,
    ) =>
      empty(
        client.POST('/api/v1/e2ee/chats/{groupId}/rejoin', { params: { path: { groupId } }, body }),
      ),
    e2eeRejoins: (groupId: string) =>
      read(client.GET('/api/v1/e2ee/chats/{groupId}/rejoins', { params: { path: { groupId } } })),
    e2eeDeleteRejoin: (id: number) =>
      empty(client.DELETE('/api/v1/e2ee/rejoins/{id}', { params: { path: { id } } })),
    e2eeRelay: (body: Body<'/api/v1/e2ee/approvals', 'post'>) =>
      read(client.POST('/api/v1/e2ee/approvals', { body })),
    e2eeApprovals: (deviceId: string) =>
      read(
        client.GET('/api/v1/e2ee/devices/{deviceId}/approvals', { params: { path: { deviceId } } }),
      ),
    e2eeDeleteApproval: (id: number) =>
      empty(client.DELETE('/api/v1/e2ee/approvals/{id}', { params: { path: { id } } })),
    connection: (id: string, signal?: AbortSignal) =>
      read(client.GET('/api/v1/networks/{id}/connection', { params: { path: { id } }, signal })),
    ping: (signal?: AbortSignal) => read(client.GET('/api/v1/ping', { signal })),
    connectionLatency: (id: string, signal?: AbortSignal) =>
      read(
        client.GET('/api/v1/networks/{id}/connection/latency', {
          params: { path: { id } },
          signal,
        }),
      ),
    trace: (id: string, query: { before?: string; limit?: number } = {}) =>
      read(
        client.GET('/api/v1/networks/{id}/connection/trace', { params: { path: { id }, query } }),
      ),
    emotes: () => read(client.GET('/api/v1/emotes')),
    discoverEmotes: (
      query: NonNullable<paths['/api/v1/emotes/discover']['get']['parameters']['query']>,
      signal?: AbortSignal,
    ) => read(client.GET('/api/v1/emotes/discover', { params: { query }, signal })),
    importEmote: (body: Schema['EmoteImport']) =>
      read(client.POST('/api/v1/emotes/imports', { body })),
    uploadEmote: (fields: {
      file: Blob
      still?: Blob
      shortcode: string
      aliases?: string
      creator?: string
    }) => {
      const form = new FormData()
      for (const [name, value] of Object.entries(fields))
        if (value !== undefined) form.append(name, value)
      return read(
        client.POST('/api/v1/emotes', { body: fields as never, bodySerializer: () => form }),
      )
    },
    updateEmote: (id: string, body: Schema['EmotePatch']) =>
      read(client.PATCH('/api/v1/emotes/{id}', { params: { path: { id } }, body })),
    deleteEmote: (id: string) =>
      empty(client.DELETE('/api/v1/emotes/{id}', { params: { path: { id } } })),
    hashFieldScores: () => read(client.GET('/api/v1/hash-field/scores')),
    submitHashFieldScore: (body: Body<'/api/v1/hash-field/scores', 'post'>) =>
      read(client.POST('/api/v1/hash-field/scores', { body })),
  }
}

/** Why an upload stopped before the server answered; the app words it for the person. */
export class UploadError extends Error {
  readonly reason: 'interrupted' | 'stalled'
  constructor(reason: 'interrupted' | 'stalled') {
    super(
      reason === 'stalled' ? 'The upload stopped making progress.' : 'The upload was interrupted.',
    )
    this.name = 'UploadError'
    this.reason = reason
  }
}

/**
 * The browser gives up on an upload after this long without progress, however long the whole
 * upload takes. The backend still limits the time to read one request (90 seconds).
 */
const UPLOAD_STALL_MS = 60_000
/**
 * Once every byte is sent, the browser waits this long for the answer. A message file the
 * server passes on to the network's file host is sent a second time before it answers. The
 * frontend server closes an idle request after 255 seconds at most (`server/entry.bun.ts`),
 * so this stays just above that and a slow relay ends with the server's own message.
 */
const UPLOAD_ANSWER_MS = 270_000

function uploadFetch(form: FormData, progress: (value: number) => void) {
  return (request: Request): Promise<Response> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open(request.method, request.url)
      xhr.withCredentials = true
      request.headers.forEach((value, name) => {
        if (name.toLowerCase() !== 'content-type') xhr.setRequestHeader(name, value)
      })
      let stalled = false
      let timer: ReturnType<typeof setTimeout> | undefined
      // Progress, and the server starting to answer, each restart the wait. After the last byte
      // the wait is longer, because the server may pass the file on before it answers.
      const wait = (ms = UPLOAD_STALL_MS) => {
        clearTimeout(timer)
        timer = setTimeout(() => {
          stalled = true
          xhr.abort()
        }, ms)
      }
      const abort = () => xhr.abort()
      request.signal.addEventListener('abort', abort, { once: true })
      xhr.onloadend = () => {
        clearTimeout(timer)
        request.signal.removeEventListener('abort', abort)
      }
      xhr.upload.onprogress = (event) => {
        wait()
        if (event.lengthComputable) progress(event.loaded / event.total)
      }
      xhr.upload.onload = () => wait(UPLOAD_ANSWER_MS)
      xhr.onreadystatechange = () => {
        if (xhr.readyState === XMLHttpRequest.HEADERS_RECEIVED) wait()
      }
      xhr.onerror = () => reject(new UploadError('interrupted'))
      xhr.onabort = () =>
        reject(
          stalled
            ? new UploadError('stalled')
            : new DOMException('Upload cancelled.', 'AbortError'),
        )
      xhr.onload = () =>
        resolve(
          new Response(xhr.responseText, {
            status: xhr.status,
            headers: {
              'Content-Type': xhr.getResponseHeader('Content-Type') ?? 'application/json',
            },
          }),
        )
      if (request.signal.aborted) return reject(new DOMException('Upload cancelled.', 'AbortError'))
      wait()
      xhr.send(form)
    })
}
