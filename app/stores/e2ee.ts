import { acceptHMRUpdate, defineStore } from 'pinia'
import type { Conversation, Member, Message } from '../../shared/types/chat'
import { startBlockerFor, type StartBlocker } from '../../shared/e2ee/start'
import { eventChange, joinTurnsOn } from '../../shared/e2ee/state'
import {
  groupIdFromServer,
  groupIdToServer,
  groupOfChannel,
  LET_IN_OFFER,
  LET_IN_WAIT,
  type Attachment,
  type ConversationRecord,
  type E2eeStatus,
  type GroupEventRecord,
  type GroupView,
  type NoticeRecord,
  type Payload,
  type PlainRecord,
} from '../../shared/e2ee/types'
import {
  commitEvents,
  groupLock,
  groupView,
  isGroupAdmin,
  sameAccount,
  staleDevices,
  type AppliedCommit,
  type CoreSettings,
  type DeviceRef,
} from '../../shared/e2ee/group'
import {
  listOutcome,
  pickKeyPackages,
  type CheckedList,
  type ListOutcome,
} from '../../shared/e2ee/key-packages'
import {
  APPROVAL_MAILBOX,
  approvalQr,
  encryptedToTag,
  formatApprovalCode,
  fromBase64,
  messagePayload,
  newApprovalCode,
  newPayloadId,
  normalizeApprovalCode,
  openApprovalRequest,
  openHandover,
  parseApprovalQr,
  sealApprovalRequest,
  sameBytes,
  sealHandover,
  tagToEncrypted,
  toBase64,
  toBase64Url,
  toHex,
  type EncryptedField,
} from '../../shared/e2ee/codec'
import { presentMessage, type ConversationEffects, buildEffects } from '../../shared/e2ee/present'
import {
  devicesToLetIn,
  dueToLetIn,
  encodedCounter,
  letInDone,
  type LetInState,
  mergeRecord,
  nextDeviceList,
  deviceListInputs,
  noteFor,
  pendingApprovals,
  parseRecord,
  RECORD_MAX_BYTES,
  recordDevices,
  sameRecord,
  type AccountRecordJson,
  type AddedWith,
  type MarkChange,
  type RecordDevice,
} from '../../shared/e2ee/passkey'
import type { PasskeySecret } from '../../shared/webauthn'
import { E2eeClient, E2eeError, e2eeSupported } from '../utils/e2ee-client'
import { ApiError } from '../../shared/api/client'
import { askPasskeySecret, NoPasskeySecret } from '../utils/passkeys'
import { heldSecret, takeSecret } from '../utils/passkey-secret'

/** The phase of this device's encryption setup. */
export type E2eePhase =
  /** The server does not offer encryption, or this browser lacks what it needs. */
  | 'off'
  | 'unsupported'
  | 'starting'
  /** Waiting for the home network to report this account's name. */
  | 'waiting'
  /** Another device of the account holds the identity: this one needs approval. */
  | 'needs-approval'
  /** The account started fresh from another device; this device's keys no longer count. */
  | 'reset-elsewhere'
  /** Encryption for this account is set up on another IRCord server, which alone can read it. */
  | 'elsewhere'
  | 'ready'
  | 'failed'

export type { StartBlocker }

type Directory = Awaited<ReturnType<ReturnType<typeof apiClient>['e2eeOwnDirectory']>>
type WrapList = Awaited<ReturnType<ReturnType<typeof apiClient>['e2eePasskeyWraps']>>
/** A device of this account that another device added, until the person dismisses the notice. */
export interface DeviceNotice {
  deviceId: string
  label: string
  /** When the device was added, in milliseconds. */
  at: number
}
type Chat = Awaited<ReturnType<ReturnType<typeof apiClient>['e2eeChats']>>['items'][number]
type ChatChange = { groupId?: string; account?: string; reason: string }
type Change = { epoch: number; commit: Uint8Array; welcome?: Uint8Array; groupInfo?: Uint8Array }
type CoreConversation =
  | { kind: 'dm'; groupId: string; peer: string }
  | { kind: 'group'; groupId: string; settings: CoreSettings }
type Candidates = {
  accepted?:
    | { index: number; own: true; epoch: number }
    | { index: number; own: false; applied: AppliedCommit }
  rejected: { index: number; code: string; message: string }[]
}
/** Who changes an encrypted chat's members: the people it adds, removes or promotes. */
type ChatChangeMeta = {
  added?: string[]
  removed?: string[]
  admins?: string[]
  members?: string[]
}

/** Errors of the worker or storage, not of the object: what failed may work on the next try. */
const RETRYABLE = new Set(['storage', 'worker', 'stopped', 'error'])
/** How long an admin waits before removing a device an account's own list left out. */
const STALE_GRACE = 10 * 60_000

/** The largest encrypted group: 32 accounts (wire.md 7.4). */
export const GROUP_MAX_ACCOUNTS = 32

const KEY_PACKAGE_STOCK = 10
const KEY_PACKAGE_BATCH = 20
const SYNC_INTERVAL = 60_000

/** A readable browser and system name for the device list, such as "Firefox on Linux". */
function deviceLabel() {
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Browser'
  const system = /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
      ? 'iOS'
      : /Mac OS X/.test(ua)
        ? 'macOS'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Linux/.test(ua)
            ? 'Linux'
            : ''
  return `${browser}${system ? ` on ${system}` : ''} (web)`
}

/** The identity key inside a device certificate (wire.md 3.1): after the version and account. */
function certificateIdentity(certificate: Uint8Array) {
  const accountLength = certificate[1] ?? 0
  return certificate.subarray(2 + accountLength, 2 + accountLength + 32)
}

/** The device ID inside a certificate request (wire.md 3.2). */
function requestDevice(request: Uint8Array) {
  const accountLength = request[1] ?? 0
  return toHex(request.subarray(2 + accountLength, 2 + accountLength + 16))
}

const status404 = (error: unknown) => error instanceof ApiError && error.status === 404
const status409 = (error: unknown) => error instanceof ApiError && error.status === 409

/**
 * End-to-end encrypted direct messages (experimental, ircord/issues#19). The keys live in a worker
 * (app/workers/e2ee.worker.ts) that one tab per account runs; this store drives it: device setup
 * and approval, the group log, starting and turning off encryption, encrypting sends and
 * decrypting what arrives, and presenting decrypted messages to the timeline.
 */
export const useE2eeStore = defineStore('e2ee', () => {
  const chat = useChatStore()
  const auth = useAuthStore()
  const { $i18n } = useNuxtApp()
  const t = (key: string, values?: Record<string, unknown>) =>
    values ? $i18n.t(key, values) : $i18n.t(key)

  const phase = ref<E2eePhase>('off')
  const failure = ref('')
  const info = shallowRef<E2eeStatus>({ device: false })
  const directory = shallowRef<Directory>()
  const conversations = reactive<Record<string, ConversationRecord>>({})
  const notices = ref<NoticeRecord[]>([])
  /** Pinned identities this device knows: verified marks drive the lock's check. */
  const pins = reactive<Record<string, { verified: boolean }>>({})
  /** Decrypted (or self-sent) messages by ciphertext payload. */
  const plain = shallowReactive(new Map<string, PlainRecord>())
  /** Every stored record of conversations opened in this session, for edits and reactions. */
  const stored = shallowReactive(new Map<string, PlainRecord[]>())
  /** Ciphertexts this device could not read, with the reason shown in their place. */
  const failures = shallowReactive(new Map<string, string>())
  /** The conversation whose encryption panel is open. */
  const panel = ref('')
  /** Increases when messages this device could not read are worth trying again. */
  const retries = ref(0)
  /** Encrypted chats carried over IRC, as this account's server lists them, by group ID (hex). */
  const chats = reactive<Record<string, Chat>>({})
  /** Each encrypted group's members and settings, as MLS says, by group ID (hex). */
  const groups = reactive<Record<string, GroupView>>({})
  /** Timeline lines of encrypted groups, from the commits this device applied. */
  const groupEvents = shallowRef<GroupEventRecord[]>([])
  /** Groups this device lost step with: it asked to be let back in. */
  const fellOut = reactive<Record<string, 'asking' | 'failed'>>({})
  /** Accounts that said they left a group, by group ID: an admin's client removes them. */
  const leftGroup = reactive<Record<string, string[]>>({})
  /** The "New encrypted group" dialog is open. */
  const groupDialog = ref(false)
  /** The account's passkeys that can add devices, and their relying-party ID (ircord/issues#236). */
  const wraps = shallowRef<WrapList>()
  /** The account record as this device last opened it: how each device was added. */
  const accountRecord = shallowRef<AccountRecordJson>()
  /** Devices of this account that this device did not add, until the person dismisses them. */
  const deviceNotices = ref<DeviceNotice[]>([])
  /** This device was just added with a passkey: Settings says what happens next. */
  const addedWithPasskey = ref(false)
  /** The server's operator removed every passkey that could add devices: shown once. */
  const passkeysVanished = ref(false)
  let client: E2eeClient | undefined
  let syncTimer: ReturnType<typeof setInterval> | undefined
  let booted = false
  // Settles once boot has read this device's conversation records. History that is decrypted or
  // replayed before then would be judged against no record and could overwrite the stored one.
  let markLoaded = () => {}
  const loaded = new Promise<void>((resolve) => (markLoaded = resolve))

  const capability = computed(() => chat.data?.capabilities.encryption)
  const enabled = computed(() => !!capability.value)
  /** The server carries encrypted chats over IRC (phase 2): to other IRCord servers, and groups. */
  const acrossServers = computed(() => !!capability.value?.acrossServers)
  const groupsAvailable = computed(() => !!capability.value?.groups && acrossServers.value)
  /** The network where encryption works: the server's home network, when it passes the self-test. */
  const homeNetwork = computed(() => chat.data?.networks.find((n) => n.features.encryption))
  const account = computed(() => {
    const value = homeNetwork.value?.account
    return value && value !== '*' ? value : ''
  })
  const ready = computed(() => phase.value === 'ready')
  const call = <T>(method: string, ...args: unknown[]) => {
    if (!client)
      return Promise.reject(new E2eeError({ code: 'stopped', message: 'Encryption is off' }))
    return client.call<T>(method, ...args)
  }
  /** Multi-step operations run one at a time across tabs. */
  const flow = <T>(fn: () => Promise<T>) =>
    navigator.locks.request(`ircord-e2ee-flow:${auth.account?.id}`, fn) as Promise<T>

  // ---- Setup -----------------------------------------------------------------------------------

  async function boot() {
    if (booted || !enabled.value || !auth.account) return
    booted = true
    if (!e2eeSupported()) {
      phase.value = 'unsupported'
      return
    }
    phase.value = 'starting'
    try {
      client = new E2eeClient(auth.account.id)
      client.onChange((what) => void reload(what))
      info.value = await call<E2eeStatus>('open', auth.account.id)
      // The backend's limit for one payload, plus the "1.m." prefix the core counts.
      await client
        .configure('setTagBudget', Math.min(3840, (capability.value?.maxPayload ?? 3800) + 4))
        .catch(() => {})
      await reload('all')
      markLoaded()
      // Ask the browser not to clear this site's storage under pressure: it holds the keys.
      void navigator.storage?.persist?.().catch(() => false)
      await settle()
      syncTimer = setInterval(() => {
        if (!document.hidden && phase.value === 'ready') void sync()
      }, SYNC_INTERVAL)
    } catch (error) {
      phase.value = 'failed'
      failure.value = error instanceof Error ? error.message : String(error)
    } finally {
      markLoaded()
    }
  }

  async function reload(what: string) {
    if (what === 'all' || what === 'conversations') {
      const list = await call<ConversationRecord[]>('conversations')
      for (const id of Object.keys(conversations)) delete conversations[id]
      for (const record of list) conversations[record.conversationId] = record
      // Another tab may have started fresh: conversations it forgot follow the server again.
      if (what === 'all' && booted && phase.value !== 'starting') {
        serverChecked.clear()
        if (chat.activeId) void open(chat.activeId)
      }
    }
    if (what === 'all' || what === 'notices') notices.value = await call<NoticeRecord[]>('notices')
    if (what === 'all' || what === 'events')
      groupEvents.value = await call<GroupEventRecord[]>('groupEvents').catch(() => [])
    if (what === 'groups' && ready.value) await refreshGroupViews()
    if (what === 'all' || what === 'device') {
      info.value = await call<E2eeStatus>('status')
      if (what === 'device') await settle()
    }
  }

  /** Works out the phase from this device's keys and the account's key directory. */
  async function settle() {
    if (!account.value) {
      phase.value = 'waiting'
      return
    }
    const own = await apiClient().e2eeOwnDirectory()
    directory.value = own
    const status = info.value
    if (!status.device) {
      // One account, one identity: another IRCord server holds it, and this one refuses to set
      // up a second, which everyone would see as an identity change.
      if (!own.identity && own.elsewhere) {
        phase.value = 'elsewhere'
        return
      }
      if (!own.identity) {
        const elsewhere = await flow(async () => {
          // Another tab may have set up the account while this one waited for the lock.
          const again = await apiClient().e2eeOwnDirectory()
          if (again.identity) return false
          if (again.elsewhere) return true
          info.value = await call<E2eeStatus>('createAccount', account.value)
          try {
            await apiClient().e2eePublishIdentity(toBase64(info.value.identityKey!))
          } catch (error) {
            // The server found this account's keys on another IRCord server just now.
            if (!status409(error)) throw error
            info.value = await call<E2eeStatus>('dropDevice')
            return true
          }
          noteAddedWith('first')
          await registerDevice()
          // Settings offers, once, to let a passkey add devices (ircord/issues#236).
          offerPasskey(true)
          return false
        })
        if (elsewhere) {
          phase.value = 'elsewhere'
          return
        }
        client?.announce('device')
        return settle()
      }
      phase.value = 'needs-approval'
      void refreshWraps()
      return
    }
    if (!status.certified) {
      phase.value = 'needs-approval'
      void refreshWraps()
      return
    }
    // The first device's identity publish failed: publish it again.
    if (!own.identity && status.holdsIdentity && status.identityKey) {
      await apiClient().e2eePublishIdentity(toBase64(status.identityKey))
      return settle()
    }
    const identity = own.identity && fromBase64(own.identity.identityKey)
    if (!identity || !status.identityKey || !sameBytes(identity, status.identityKey)) {
      phase.value = 'reset-elsewhere'
      return
    }
    if (!own.devices.some((d) => d.deviceId === status.deviceId)) {
      // Missing from the directory: a device whose publish never completed publishes itself
      // again. One that was published was removed by another device, and stays out.
      const certificate = await call<Uint8Array | undefined>('certificate')
      const ours = certificate && sameBytes(certificateIdentity(certificate), identity)
      if (ours && !wasRegistered()) await registerDevice()
      else {
        phase.value = 'reset-elsewhere'
        return
      }
    }
    // What this device could not read before it was ready is tried again.
    if (phase.value !== 'ready') {
      failures.clear()
      retries.value++
    }
    phase.value = 'ready'
    noteNewDevices(own)
    await refreshGroups()
    await refreshGroupViews()
    await refreshPins()
    void refreshWraps().then(() => readRecord().catch(() => {}))
    void sync()
  }

  /** Publishes this device's certificate, its last-resort key package and a stock of others. */
  async function registerDevice() {
    const own = await apiClient().e2eeOwnDirectory()
    const certificate = await call<Uint8Array>('certificate')
    const lastResort = await call<Uint8Array>('lastResortKeyPackage')
    await apiClient().e2eePutDevice(info.value.deviceId!, {
      generation: own.identity?.generation ?? 1,
      certificate: toBase64(certificate),
      lastResort: toBase64(lastResort),
      label: deviceLabel(),
    })
    const packages = await call<Uint8Array[]>('keyPackages', KEY_PACKAGE_BATCH)
    await apiClient().e2eeAddKeyPackages(info.value.deviceId!, packages.map(toBase64))
    writeLocal(registeredKey(), info.value.deviceId!)
    directory.value = await apiClient().e2eeOwnDirectory()
    await publishDeviceList().catch(() => {})
  }

  /**
   * On a device that holds the identity key: signs the account's current devices and publishes
   * the list, so other people refuse a signed-out device that a server shows them again. The
   * counter only goes up; an unchanged list is not published again. Several devices hold the key,
   * so they converge (wire.md 3.3): signing records nothing, the device records a list only by
   * checking the one the server kept, and when the server refuses its list it reads the newest
   * one and signs again on top. A device that a list named and the newest one no longer names was
   * signed out, and signs nothing.
   *
   * The list follows the newest checked list, not the server's directory (nextDeviceList): a
   * server that lists a signed-out device again must not get it signed back in, because members
   * let every listed device into their conversations (wire.md 7.4.5).
   */
  async function publishDeviceList() {
    if (!acrossServers.value || !info.value.holdsIdentity || !info.value.certified) return
    const self = info.value.deviceId!
    for (let attempt = 0; attempt < 3; attempt++) {
      const own = await apiClient().e2eeOwnDirectory()
      const directoryIds = own.devices.map((d) => d.deviceId)
      // A list that does not check (an older one than this device saw, say) counts as none.
      const current = own.deviceList
        ? await call<{ devices: string[] }>(
            'checkDeviceList',
            fromBase64(own.deviceList.list),
          ).catch(() => undefined)
        : undefined
      if (current) noteChecked(current.devices)
      const ids = nextDeviceList(
        deviceListInputs({
          checked: current?.devices,
          directory: directoryIds,
          self,
          local: {
            sawList: sawList(),
            wasListed: wasListed(),
            wasRegistered: wasRegistered(),
            approved: approvedPending(),
          },
        }),
      )
      if (!ids) return
      if (current && [...current.devices].map(fold).sort().join() === ids.join()) return
      const list = await call<Uint8Array>('signDeviceList', ids)
      try {
        await apiClient().e2eePutDeviceList(toBase64(list), encodedCounter(list))
      } catch (error) {
        // Another device of the account signed the same counter first: start again on top of it.
        if (status409(error)) continue
        throw error
      }
      // The list just signed may name a device that a cached read did not.
      listsRead.delete(fold(account.value))
      const kept = (await apiClient().e2eeOwnDirectory()).deviceList
      if (kept)
        await call<{ devices: string[] }>('checkDeviceList', fromBase64(kept.list))
          .then((checked) => noteChecked(checked.devices))
          .catch(() => {})
      return
    }
  }
  const fold = (id: string) => id.toLowerCase()
  /** Whether a device list this device checked named it, so a newer one without it signed it out. */
  const listedKey = () => `ircord.${auth.account?.id}.e2ee-listed`
  const wasListed = () =>
    readLocal(listedKey(), (v) => (typeof v === 'string' ? v : '')) === info.value.deviceId
  /** Whether this device checked a list of its account, so a missing one is being withheld. */
  const seenKey = () => `ircord.${auth.account?.id}.e2ee-seen-list`
  const sawList = () =>
    readLocal(seenKey(), (v) => (typeof v === 'string' ? v : '')) === info.value.deviceId
  /**
   * Devices this device approved with a code that no checked list names yet, for a day at most,
   * kept for this device only (a fresh start makes another).
   */
  const approvedKey = () => `ircord.${auth.account?.id}.e2ee-approved`
  type Approval = { deviceId: string; at: number }
  const approvals = (named?: ReadonlySet<string>) =>
    pendingApprovals(
      noteFor<Approval[]>(
        readLocal(approvedKey(), (v) => v),
        info.value.deviceId,
        [],
      ),
      Date.now(),
      named,
    )
  const saveApprovals = (value: Approval[]) =>
    writeLocal(approvedKey(), { device: info.value.deviceId, value })
  const approvedPending = () => approvals().map((a) => a.deviceId)
  function noteChecked(devices: string[]) {
    const self = info.value.deviceId!
    writeLocal(seenKey(), self)
    const named = new Set(devices.map(fold))
    if (named.has(fold(self))) writeLocal(listedKey(), self)
    saveApprovals(approvals(named))
  }
  function noteApproved(deviceId: string) {
    saveApprovals([
      ...approvals().filter((a) => a.deviceId !== deviceId),
      { deviceId, at: Date.now() },
    ])
  }
  /** A removed device is no longer vouched for. */
  function forgetApproval(deviceId: string) {
    saveApprovals(approvals().filter((a) => fold(a.deviceId) !== fold(deviceId)))
  }
  /** Whether this device's directory entry was published once (so a missing one was removed). */
  const registeredKey = () => `ircord.${auth.account?.id}.e2ee-registered`
  const wasRegistered = () =>
    readLocal(registeredKey(), (v) => (typeof v === 'string' ? v : '')) === info.value.deviceId

  async function refreshPins() {
    const peers = new Set(Object.values(conversations).flatMap((c) => (c.peer ? [c.peer] : [])))
    for (const view of Object.values(groups))
      for (const m of view.members) if (!sameAccount(m.account, account.value)) peers.add(m.account)
    for (const peer of peers) {
      const pin = await call<{ verified: boolean } | undefined>('pin', peer).catch(() => undefined)
      if (pin) pins[peer] = { verified: pin.verified }
    }
  }

  // ---- The group log ---------------------------------------------------------------------------

  let syncing: Promise<void> | undefined
  /** Set when a sync is asked for while one runs: that run may have read too early. */
  let syncAgain = false
  /**
   * Joins groups from waiting Welcomes and applies new commits, one sync at a time. Asked for
   * during a run, it runs once more after it, so a commit that settled meanwhile is not left
   * for the next poll.
   */
  function sync(): Promise<void> {
    if (phase.value !== 'ready') return Promise.resolve()
    if (syncing) {
      syncAgain = true
      return syncing
    }
    syncing = flow(syncNow).finally(() => {
      syncing = undefined
      if (syncAgain) {
        syncAgain = false
        void sync()
      }
    })
    return syncing
  }

  async function syncNow() {
    const deviceId = info.value.deviceId!
    const welcomes = await apiClient().e2eeWelcomes(deviceId)
    for (const welcome of welcomes.items) {
      try {
        const joined = await call<{ groupId: string; peer: string }>(
          'joinDm',
          fromBase64(welcome.welcome),
        )
        await bindJoined(joined.groupId, joined.peer)
      } catch (error) {
        if (error instanceof E2eeError && error.code === 'identity-changed') {
          await noteIdentityChange(error)
          continue // Kept until the person acknowledges the new keys.
        }
      }
      await apiClient()
        .e2eeDeleteWelcome(welcome.id)
        .catch(() => {})
    }
    if (acrossServers.value) {
      await joinChatWelcomes(deviceId)
      await refreshChats()
    }
    const dms = await refreshGroups()
    await refreshGroupViews()
    for (const dm of dms) await (chats[dm.groupId] ? catchUpChat(dm.groupId) : catchUp(dm.groupId))
    for (const id of Object.keys(groups)) if (chats[id]) await catchUpChat(id)
    await reconcileChats()
    await letInListedDevices(dms)
    // Another device may have let a passkey add devices: the record then follows changes here.
    if (info.value.holdsIdentity) await refreshWraps()
    await removeSignedOutDevices([...dms, ...Object.keys(groups).map((groupId) => ({ groupId }))])
    await tendGroups()
    await topUp()
    await publishDeviceList().catch(() => {})
    // New epochs may make messages readable that failed before; a run that follows this one
    // reads newer commits first.
    if (retryAfterSync && !syncAgain) {
      retryAfterSync = false
      failures.clear()
      retries.value++
    }
  }

  // ---- Chats carried over IRC (phase 2) --------------------------------------------------------

  /** A group ID in the server's text form as the core names it, or '' when it is not one. */
  const serverGroup = (id: string | undefined) => {
    if (!id || !/^[A-Za-z0-9_-]{22}$/.test(id)) return ''
    return groupIdFromServer(id)
  }

  /** Reads the server's list of encrypted chats carried over IRC. */
  async function refreshChats() {
    if (!acrossServers.value) return
    const page = await apiClient()
      .e2eeChats()
      .catch(() => undefined)
    if (!page) return
    const next: Record<string, Chat> = {}
    for (const c of page.items) {
      const id = serverGroup(c.groupId)
      if (id) next[id] = c
    }
    for (const id of Object.keys(chats)) if (!next[id]) delete chats[id]
    Object.assign(chats, next)
  }

  /** Reads each group's members and settings from MLS. */
  async function refreshGroupViews() {
    const list = await call<CoreConversation[]>('coreConversations').catch(
      () => [] as CoreConversation[],
    )
    const seen = new Set<string>()
    for (const c of list) {
      if (c.kind !== 'group') continue
      seen.add(c.groupId)
      await refreshGroupView(c.groupId, c.settings)
    }
    for (const id of Object.keys(groups)) if (!seen.has(id)) delete groups[id]
    return list
  }
  async function refreshGroupView(groupId: string, settings?: CoreSettings) {
    try {
      const s = settings ?? (await call<CoreSettings>('groupSettings', groupId))
      groups[groupId] = groupView(groupId, s, await call<DeviceRef[]>('members', groupId))
    } catch {
      delete groups[groupId]
    }
    return groups[groupId]
  }

  async function recordEvents(records: GroupEventRecord[]) {
    if (!records.length) return
    await call('putGroupEvents', records)
    const ids = new Set(records.map((r) => r.id))
    groupEvents.value = [...groupEvents.value.filter((e) => !ids.has(e.id)), ...records]
    client?.announce('events')
  }

  /** Opens the Welcomes that arrived over IRC: invitations to groups, and direct chats. */
  async function joinChatWelcomes(deviceId: string) {
    const page = await apiClient()
      .e2eeChatWelcomes(deviceId)
      .catch(() => undefined)
    for (const w of page?.items ?? []) {
      const groupId = serverGroup(w.groupId)
      try {
        if (w.kind === 'group') {
          const joined = await call<{
            groupId: string
            inviter: DeviceRef
            identityChanges: { account: string; presented: Uint8Array }[]
            rejoined: boolean
          }>('joinGroup', fromBase64(w.welcome))
          for (const change of joined.identityChanges) await noteIdentityChange(change)
          delete fellOut[groupId]
          // Another device of this account added this one: to the group it started, or later.
          const own = sameAccount(joined.inviter.account, account.value)
          await recordEvents([
            {
              id: `${groupId}:welcome:${w.id}`,
              groupId,
              at: Date.parse(w.position.at) || Date.now(),
              kind: joined.rejoined ? 'joined' : own ? 'device-added' : 'added',
              by: joined.inviter.account,
              subject: account.value,
            },
          ])
        } else await call('joinDm', fromBase64(w.welcome))
      } catch (error) {
        if (error instanceof E2eeError && error.code === 'identity-changed') {
          await noteIdentityChange(error)
          continue // Kept until the person acknowledges the new keys.
        }
        // Storage or the worker failed: the Welcome stays for the next sync.
        if (!(error instanceof E2eeError) || RETRYABLE.has(error.code)) continue
        // Otherwise this device cannot open it: it is not among the devices added.
      }
      await apiClient()
        .e2eeDeleteChatWelcome(w.id)
        .catch(() => {})
    }
  }

  /**
   * Whether a conversation is the channel of exactly this group: a group's channel is named after
   * its ID, so a server cannot bind a group to another conversation, such as a direct one.
   */
  function groupChannelOf(conversationId: string, groupId: string) {
    const c = chat.conversationSettings(conversationId)
    return !!c && c.kind === 'channel' && !c.party && groupOfChannel(c.name) === groupId
  }

  /**
   * Whether a conversation is the direct one with `peer` on the home network, as the network
   * reports the person's account: the server's word alone does not bind a chat to it.
   */
  async function directWith(conversationId: string, peer: string) {
    const c = chat.data?.conversations.find((x) => x.id === conversationId)
    if (!c || !peer || !eligible(conversationId) || c.kind !== 'direct') return false
    return samePeer(await resolvePeer(c), peer)
  }

  /** Records an encrypted group for its channel, once the channel is this group's. */
  async function saveGroupRecord(conversationId: string, groupId: string, by?: string) {
    // The channel conversation appears once the server reports it.
    for (let i = 0; i < 40 && !chat.conversationSettings(conversationId); i++)
      await new Promise((resolve) => setTimeout(resolve, 250))
    const view = groups[groupId]
    if (!view || !groupChannelOf(conversationId, groupId)) return false
    const current = conversations[conversationId]
    if (current?.groupId === groupId && (current.title === view.title || !current.on)) return true
    await saveConversation({
      conversationId,
      groupId,
      peer: '',
      on: current?.groupId === groupId ? current.on : true,
      kind: 'group',
      transport: 'irc',
      title: view.title,
      by: current?.by ?? by,
      at: current?.at ?? Date.now(),
      ...(current?.groupId === groupId &&
        current.pending?.length && { pending: [...current.pending] }),
    })
    return true
  }

  /**
   * Records the chats carried over IRC that this device is in as encrypted conversations, and
   * joins direct chats it was invited to: as in phase 1, a direct chat needs no accepting. A
   * group waits for Join or Decline.
   */
  async function reconcileChats() {
    for (const [groupId, c] of Object.entries(chats)) {
      if (c.kind === 'group') {
        if (groups[groupId] && c.state === 'joined' && c.conversationId)
          await saveGroupRecord(c.conversationId, groupId, c.inviter)
        continue
      }
      // A direct chat counts only if MLS says its group is a DM with the chat's person, and the
      // conversation the server names is the direct one with that person.
      if (!samePeer(groupPeers[groupId], c.peer)) continue
      if (c.conversationId && !(await directWith(c.conversationId, c.peer ?? ''))) continue
      const existing = c.conversationId ? conversations[c.conversationId] : undefined
      if (existing?.groupId === groupId) continue
      // Both people started a chat at once: the one the account sorting first started wins on
      // both sides, unless this one replaces the other after someone started fresh.
      if (
        existing?.on &&
        existing.groupId !== groupId &&
        serverGroup(c.replaces) !== existing.groupId &&
        groupPeers[existing.groupId] &&
        (!c.inviter || c.inviter.toLowerCase() > (existing.by ?? '').toLowerCase())
      )
        continue
      let joined = c
      if (c.state === 'invited') {
        const answer = await apiClient()
          .e2eeJoinChat(c.groupId)
          .catch(() => undefined)
        if (!answer) continue
        chats[groupId] = joined = answer
      }
      if (!joined.conversationId || !(await directWith(joined.conversationId, c.peer ?? '')))
        continue
      const current = conversations[joined.conversationId]
      if (current?.groupId === groupId || !joinTurnsOn(current, groupId)) continue
      await saveConversation({
        conversationId: joined.conversationId,
        groupId,
        peer: joined.peer ?? c.peer ?? '',
        on: true,
        transport: 'irc',
        by: joined.inviter || joined.peer,
        at: Date.parse(joined.createdAt) || Date.now(),
      })
      const peer = joined.peer ?? ''
      if (peer)
        pins[peer] = {
          verified: (await call<{ verified: boolean } | undefined>('pin', peer))?.verified ?? false,
        }
    }
  }

  /**
   * Applies a chat's commits from this device's epoch on. For each epoch the server lists every
   * candidate in the order the IRC server stamped them; the core applies the first it accepts,
   * so every device ends in the same state. A device that accepts none lost step and asks to be
   * let back in.
   */
  async function catchUpChat(groupId: string) {
    const serverId = groupIdToServer(groupId)
    /** The epochs at which this device's own commit was merged in this run. */
    const own = new Set<number>()
    for (let round = 0; round < 200; round++) {
      const epoch = await call<number>('epoch', groupId).catch(() => -1)
      if (epoch < 0) return own
      const page = await apiClient()
        .e2eeChatCommits(serverId, epoch)
        .catch(() => undefined)
      if (!page) return own
      const candidates = page.items.filter((c) => c.epoch === epoch)
      // Commits only for later epochs: the log no longer reaches back to this device's epoch.
      const later = page.items.some((c) => c.epoch > epoch)
      if (!candidates.length) {
        if (later) await fallOut(groupId)
        return own
      }
      const before = groups[groupId]
      const result = await call<Candidates>(
        'applyCandidates',
        groupId,
        candidates.map((c) => fromBase64(c.commit)),
      ).catch(() => undefined)
      if (!result) return own
      if (!result.accepted) {
        // None applies. With later epochs, the others moved on without this device; without,
        // the candidates were bad and every honest device ignores them alike.
        if (later) await fallOut(groupId)
        return own
      }
      if (fellOut[groupId]) delete fellOut[groupId]
      const at = Date.parse(candidates[result.accepted.index]?.position.at ?? '') || Date.now()
      const applied: Pick<AppliedCommit, 'committer' | 'epoch' | 'removedSelf'> & {
        identityChanges: AppliedCommit['identityChanges']
      } = result.accepted.own
        ? {
            committer: { account: account.value, deviceId: info.value.deviceId! },
            epoch,
            removedSelf: false,
            identityChanges: [],
          }
        : result.accepted.applied
      if (result.accepted.own) own.add(epoch)
      for (const change of applied.identityChanges) await noteIdentityChange(change)
      if (!before) continue // A direct chat: nothing to show.
      const after = await refreshGroupView(groupId)
      if (applied.removedSelf || !after) {
        await recordEvents(
          commitEvents(before, before, { ...applied, removedSelf: true }, at, new Set()),
        )
        await removedFrom(groupId)
        return own
      }
      await recordEvents(
        commitEvents(before, after, applied, at, new Set(leftGroup[groupId] ?? [])),
      )
    }
    return own
  }

  /**
   * An admin removed this account (or this device) from a group: its keys are forgotten and the
   * conversation stays, saying so. What was read stays readable. The server already took away
   * the right to enter and kicked the account; leaving is the person's choice.
   */
  async function removedFrom(groupId: string) {
    await call('forgetGroup', groupId).catch(() => {})
    delete groups[groupId]
    delete fellOut[groupId]
    client?.announce('groups')
  }

  /** This device lost step with a group: asks the group to take it back in. */
  async function fallOut(groupId: string) {
    if (!groups[groupId] || fellOut[groupId]) return
    try {
      const request = await call<Uint8Array>('rejoinRequest', groupId)
      const certificate = await call<Uint8Array>('certificate')
      // The backend's rejoin object carries the certificate and, as its key package, the core's
      // signed request, which holds the fresh key package (wire.md 7.4.6).
      await apiClient().e2eeRequestRejoin(groupIdToServer(groupId), {
        deviceId: info.value.deviceId!,
        certificate: toBase64(certificate),
        keyPackage: toBase64(request),
      })
      fellOut[groupId] = 'asking'
    } catch {
      fellOut[groupId] = 'failed'
    }
  }

  /**
   * Posts a commit to a chat carried over IRC. The server answers after it settled: accepted when
   * it came first for its epoch. A commit that lost is dropped, the winner applied, and the change
   * made again on top of it.
   */
  async function commitChat(
    groupId: string,
    make: () => Promise<Change>,
    meta: ChatChangeMeta = {},
  ) {
    const serverId = groupIdToServer(groupId)
    if (fellOut[groupId]) throw new Error(t('encryption.group.fellOutComposer'))
    for (let attempt = 0; attempt < 3; attempt++) {
      await catchUpChat(groupId)
      if (fellOut[groupId]) throw new Error(t('encryption.group.fellOutComposer'))
      // A commit made but never sent would block this one. One that was sent is among the
      // candidates by now (a post answers only after the server's echo), and the catch-up
      // above settled it; a post that failed waits below until its commit settles.
      await call('discardCommit', groupId).catch(() => {})
      const change = await make()
      let result: Awaited<ReturnType<ReturnType<typeof apiClient>['e2eePostChatCommit']>>
      try {
        result = await apiClient().e2eePostChatCommit(serverId, {
          epoch: change.epoch,
          commit: toBase64(change.commit),
          ...(change.welcome && meta.added?.length && { welcome: toBase64(change.welcome) }),
          ...(meta.added?.length && { added: meta.added }),
          ...(meta.removed?.length && { removed: meta.removed }),
          ...(meta.admins?.length && { admins: meta.admins }),
          ...(meta.members?.length && { members: meta.members }),
        })
      } catch (error) {
        // The lines may have gone out before the answer was lost: never discard a commit that
        // others may have merged. Its candidates settle it once they are listed.
        await new Promise((resolve) => setTimeout(resolve, 3000))
        await catchUpChat(groupId)
        throw error
      }
      // The candidates of the epoch settle a sent commit, on every device alike: the core merges
      // this device's own when it came first, and drops it for the winner otherwise
      // (wire.md 7.5). confirmCommit is for the phase 1 log only. The core decides, not the
      // server's answer: both agree unless an earlier candidate was invalid.
      const merged = (await catchUpChat(groupId)).has(change.epoch)
      if (!merged) continue
      for (const warning of result.warnings) chat.notify(warning, { error: true })
      // The server sends the Welcome and changes channel rights only for a commit it saw win.
      if (!result.accepted && meta.added?.length)
        chat.notify(t('encryption.group.welcomeNotSent'), { error: true })
      client?.announce('groups')
      return true
    }
    return false
  }

  /**
   * Chores of a group member: answering rejoin requests (the account's own devices at once, an
   * admin after a pause), removing people who declined or left (admins), and removing devices
   * that an account's newest signed device list no longer names.
   */
  async function tendGroups() {
    for (const [groupId, view] of Object.entries(groups)) {
      const c = chats[groupId]
      // A device out of step changes nothing until it is back in.
      if (!c || c.state !== 'joined' || fellOut[groupId]) continue
      const admin = isGroupAdmin(view, account.value)
      const rejoins = await apiClient()
        .e2eeRejoins(groupIdToServer(groupId))
        .catch(() => undefined)
      for (const r of rejoins?.items ?? []) {
        const own = sameAccount(r.account, account.value)
        if (own && r.deviceId === info.value.deviceId) continue
        if (!own && !(admin && Date.now() - Date.parse(r.createdAt) > 20_000)) continue
        try {
          await commitChat(
            groupId,
            () => call<Change>('readmit', groupId, fromBase64(r.keyPackage), r.account),
            { added: [r.account] },
          )
          await apiClient()
            .e2eeDeleteRejoin(r.id)
            .catch(() => {})
        } catch (error) {
          // A request that is invalid, already answered or not this device's to answer.
          if (error instanceof E2eeError && error.code !== 'not-admin')
            await apiClient()
              .e2eeDeleteRejoin(r.id)
              .catch(() => {})
        }
      }
      if (!admin) continue
      const gone = [...c.declined, ...(leftGroup[groupId] ?? [])].filter(
        (a, i, all) =>
          !sameAccount(a, account.value) &&
          view.members.some((m) => sameAccount(m.account, a)) &&
          all.findIndex((b) => sameAccount(a, b)) === i,
      )
      if (gone.length)
        await commitChat(groupId, () => call<Change>('removeAccounts', groupId, gone), {
          removed: gone,
        }).catch(() => {})
    }
    await addAllPending()
    await checkDeviceLists()
  }

  /** When each account's directory was last checked for a newer device list or identity. */
  const listChecked = new Map<string, number>()
  async function checkDeviceLists() {
    const people = new Map<string, string>()
    for (const v of Object.values(groups))
      for (const m of v.members)
        if (!sameAccount(m.account, account.value)) people.set(m.account.toLowerCase(), m.account)
    for (const [key, person] of people) {
      if (Date.now() - (listChecked.get(key) ?? 0) < 5 * 60_000) continue
      listChecked.set(key, Date.now())
      const dir = await apiClient()
        .e2eeAccount(person)
        .catch(() => undefined)
      if (!dir) continue
      try {
        const trust = await call<string>('pinIdentity', person, fromBase64(dir.identityKey))
        pins[person] = { verified: trust === 'verified' }
      } catch (error) {
        if (error instanceof E2eeError && error.code === 'identity-changed')
          await noteIdentityChange(error)
        continue
      }
      if (!dir.deviceList) continue
      const checked = await call<{ account: string; devices: string[] }>(
        'checkDeviceList',
        fromBase64(dir.deviceList.list),
      ).catch(() => undefined)
      if (!checked) continue
      if (sameAccount(checked.account, person)) noteListOf(person)
      for (const [groupId, view] of Object.entries(groups)) {
        if (!chats[groupId] || fellOut[groupId] || !isGroupAdmin(view, account.value)) continue
        // The person's own devices remove a signed-out device first. An admin steps in only
        // when the list still leaves it out a while later, so a device approved just before its
        // list was published is not removed.
        const stale = staleDevices(view, person, checked.devices).filter((d) => {
          const key = `${groupId}:${d.deviceId}`
          const since = staleSince.get(key) ?? Date.now()
          staleSince.set(key, since)
          return Date.now() - since > STALE_GRACE
        })
        if (stale.length) {
          listChecked.delete(key)
          await commitChat(groupId, () => call<Change>('removeDevices', groupId, stale)).catch(
            () => {},
          )
        } else if (staleDevices(view, person, checked.devices).length) listChecked.delete(key)
      }
    }
  }
  /** When an admin's device first saw another account's device left out of its list. */
  const staleSince = new Map<string, number>()

  /** The server says an encrypted chat changed: sync now instead of at the next poll. */
  let changeTimer: ReturnType<typeof setTimeout> | undefined
  function changed(change: ChatChange) {
    if (!booted) return
    if (change.reason === 'notice' && !change.account && !change.groupId) {
      // This account's own state: keys found on another server, or set up again.
      void settle().catch(() => {})
      return
    }
    if (change.account) {
      listChecked.delete(change.account.toLowerCase())
      checkedPeers.delete(change.account)
      listsRead.delete(change.account.toLowerCase())
    }
    clearTimeout(changeTimer)
    changeTimer = setTimeout(() => {
      retryAfterSync = true
      void sync()
    }, 250)
  }
  /** Messages this device could not read are tried again after the next complete sync. */
  let retryAfterSync = false

  // A commit this device made and posted, until it knows whether the log took it. It is kept in
  // this browser's storage, so a tab that closes in between leaves the answer to the next one.
  const pendingKey = (groupId: string) => `ircord.${auth.account?.id}.e2ee-commit.${groupId}`
  const pendingCommit = (groupId: string) =>
    readLocal(pendingKey(groupId), (v) =>
      v && typeof v === 'object' && 'epoch' in v && 'commit' in v
        ? (v as { epoch: number; commit: string })
        : undefined,
    )

  /**
   * Settles a commit whose fate this device does not know: merged when the log holds exactly it
   * at its epoch, dropped when the log holds another one or none. Returns false while the log
   * cannot be read, so nothing is guessed.
   */
  async function settlePending(groupId: string) {
    const pending = pendingCommit(groupId)
    if (!pending) return true
    const page = await apiClient()
      .e2eeCommits(groupId, pending.epoch)
      .catch(() => undefined)
    if (!page) return false
    const logged = page.items.find((c) => c.epoch === pending.epoch)
    if (logged && logged.commit === pending.commit)
      await call('confirmCommit', groupId).catch(() => {})
    else await call('discardCommit', groupId).catch(() => {})
    writeLocal(pendingKey(groupId), null)
    return true
  }

  /** Applies a group's commits from this device's epoch on. */
  async function catchUp(groupId: string) {
    if (!(await settlePending(groupId))) return
    for (;;) {
      const epoch = await call<number>('epoch', groupId).catch(() => -1)
      if (epoch < 0) return
      const page = await apiClient()
        .e2eeCommits(groupId, epoch)
        .catch(() => undefined)
      const commits = page?.items.filter((c) => c.epoch >= epoch) ?? []
      if (!commits.length) return
      for (const commit of commits) {
        const apply = () =>
          call<{ removedSelf: boolean }>('processCommit', fromBase64(commit.commit))
        try {
          let applied: { removedSelf: boolean }
          try {
            applied = await apply()
          } catch {
            // A commit this device made but never posted (it is recorded before posting) blocks
            // every other one: drop it and try again.
            await call('discardCommit', groupId).catch(() => {})
            applied = await apply()
          }
          if (applied.removedSelf) return
        } catch {
          return
        }
      }
      if (commits.length < 100) return
    }
  }

  /** Posts a commit this device made, and merges it, or drops it when another commit won. */
  async function commitChange(
    groupId: string,
    make: () => Promise<Change>,
    welcomeFor: { account: string; deviceId: string }[] = [],
  ) {
    // A chat carried over IRC: the Welcome goes to each added account's server.
    if (chats[groupId])
      return commitChat(groupId, make, {
        added: [...new Set(welcomeFor.map((d) => d.account))],
      })
    if (!(await settlePending(groupId))) return false
    for (let attempt = 0; attempt < 3; attempt++) {
      const change = await make()
      const commit = toBase64(change.commit)
      writeLocal(pendingKey(groupId), { epoch: change.epoch, commit })
      try {
        await apiClient().e2eePostCommit(groupId, {
          epoch: change.epoch,
          commit,
          ...(change.groupInfo && { groupInfo: toBase64(change.groupInfo) }),
          ...(change.welcome && {
            welcomes: welcomeFor.map((d) => ({ ...d, welcome: toBase64(change.welcome!) })),
          }),
        })
      } catch (error) {
        if (!status409(error)) {
          // A timeout or a server error may have stored it anyway: the log decides.
          await settlePending(groupId)
          throw error
        }
        await call('discardCommit', groupId).catch(() => {})
        writeLocal(pendingKey(groupId), null)
        await catchUp(groupId)
        continue
      }
      await call('confirmCommit', groupId)
      writeLocal(pendingKey(groupId), null)
      return true
    }
    return false
  }

  /** Removes this account's devices that left the key directory from every group. */
  async function removeSignedOutDevices(groups: { groupId: string }[]) {
    const own = await apiClient().e2eeOwnDirectory()
    directory.value = own
    noteNewDevices(own)
    const listed = new Set(own.devices.map((d) => d.deviceId))
    for (const group of groups) {
      const members = await call<{ account: string; deviceId: string }[]>('members', group.groupId)
      const gone = members.filter(
        (m) =>
          m.account === account.value &&
          m.deviceId !== info.value.deviceId &&
          !listed.has(m.deviceId),
      )
      if (gone.length)
        await commitChange(group.groupId, () => call('removeDevices', group.groupId, gone)).catch(
          () => {},
        )
    }
  }

  async function topUp() {
    const self = directory.value?.devices.find((d) => d.deviceId === info.value.deviceId)
    if (!self || self.keyPackages >= KEY_PACKAGE_STOCK) return
    const packages = await call<Uint8Array[]>('keyPackages', KEY_PACKAGE_BATCH)
    await apiClient()
      .e2eeAddKeyPackages(info.value.deviceId!, packages.map(toBase64))
      .catch(() => {})
  }

  /** The direct conversation with `peer` on the home network, if this workspace has one. */
  function conversationWith(peer: string) {
    const home = homeNetwork.value?.id
    return chat.data?.conversations.find(
      (c) =>
        c.networkId === home &&
        c.kind === 'direct' &&
        !c.party &&
        peerOf(c).toLowerCase() === peer.toLowerCase(),
    )
  }

  async function saveConversation(record: ConversationRecord) {
    // A group whose chat the server carries over IRC keeps its commits there.
    if (chats[record.groupId] && !record.transport) record = { ...record, transport: 'irc' }
    conversations[record.conversationId] = record
    await call('putConversation', toRaw(record))
    client?.announce('conversations')
    scheduleRecord()
  }

  /**
   * Binds this account's side of a conversation to a group on the server, only if the server
   * already names that group as the conversation's current one. A device that joined or read a
   * group never changes which group is current: a Welcome or a message read late would otherwise
   * bring back a group that was turned off since. Starting encryption replaces groups; this never.
   * A Welcome can arrive just before its starter binds the group, so the group's "turned on"
   * event tries again; once bound, a group is not asked for again in this session.
   */
  const boundGroups = new Set<string>()
  async function bindExisting(conversationId: string, groupId: string, peer: string) {
    // A chat carried over IRC binds the conversation when it is joined.
    if (boundGroups.has(`${conversationId}:${groupId}`) || chats[groupId]) return
    await apiClient()
      .e2eeBindConversation(conversationId, { groupId, peer, replaces: groupId })
      .then(() => boundGroups.add(`${conversationId}:${groupId}`))
      .catch(() => {})
  }

  /**
   * Ends the server's binding of a conversation to a group, if that group is still current. The
   * call changes nothing when the group was turned off or replaced already.
   */
  async function unbind(conversationId: string, groupId: string) {
    boundGroups.delete(`${conversationId}:${groupId}`)
    if (chats[groupId] || conversations[conversationId]?.transport === 'irc') {
      // Leaving a direct chat carried over IRC accepts plaintext on this side again.
      await apiClient()
        .e2eeLeaveChat(groupIdToServer(groupId))
        .catch((error) => {
          if (!status404(error)) throw error
        })
      delete chats[groupId]
      return
    }
    await apiClient().e2eeTurnOff(conversationId, groupId)
  }

  /** A group this device joined: the conversation with that person is encrypted from now on. */
  async function bindJoined(groupId: string, peer: string, conversationId?: string) {
    const c = conversationId
      ? chat.data?.conversations.find((x) => x.id === conversationId)
      : conversationWith(peer)
    if (!c) return
    const current = conversations[c.id]
    if (!joinTurnsOn(current, groupId)) return
    await saveConversation({
      conversationId: c.id,
      groupId,
      peer,
      on: true,
      by: peer,
      at: Date.now(),
    })
    pins[peer] = {
      verified: (await call<{ verified: boolean } | undefined>('pin', peer))?.verified ?? false,
    }
    await bindExisting(c.id, groupId, peer)
  }

  async function noteIdentityChange(error: { account?: string; presented?: Uint8Array }) {
    if (!error.account || !error.presented) return
    const id = `identity:${error.account}`
    if (notices.value.some((n) => n.id === id && sameBytes(n.presented, error.presented!))) return
    const record: NoticeRecord = {
      id,
      kind: 'identity-changed',
      account: error.account,
      presented: error.presented,
      at: Date.now(),
    }
    await call('putNotice', record)
    notices.value = [...notices.value.filter((n) => n.id !== id), record]
    client?.announce('notices')
  }

  /** Checks a person's identity key in the directory against this device's pin. */
  const checkedPeers = new Map<string, number>()
  async function checkPeer(peer: string) {
    if (!ready.value || Date.now() - (checkedPeers.get(peer) ?? 0) < 60_000) return
    checkedPeers.set(peer, Date.now())
    try {
      const dir = await apiClient().e2eeAccount(peer)
      const trust = await call<string>('pinIdentity', peer, fromBase64(dir.identityKey))
      pins[peer] = { verified: trust === 'verified' }
    } catch (error) {
      if (error instanceof E2eeError && error.code === 'identity-changed')
        await noteIdentityChange(error)
    }
  }

  // ---- Conversations ---------------------------------------------------------------------------

  /**
   * Whether a conversation never takes plaintext from this device: an encrypted chat, and any
   * encrypted group's channel, also one this device cannot read.
   */
  const isEncrypted = (conversationId: string) =>
    !!conversations[conversationId]?.on ||
    (!!acrossServers.value && isGroupChannel(chat.conversationSettings(conversationId)))
  /** Each group's other person, as MLS (not the server) says. */
  const groupPeers = reactive<Record<string, string>>({})
  async function refreshGroups() {
    const groups = await call<{ groupId: string; peer: string }[]>('groups').catch(() => [])
    for (const id of Object.keys(groupPeers)) delete groupPeers[id]
    for (const g of groups) groupPeers[g.groupId] = g.peer
    return groups
  }
  const samePeer = (a?: string, b?: string) => !!a && !!b && a.toLowerCase() === b.toLowerCase()
  /**
   * Encryption works on the home network only: in direct, non-party conversations, and in an
   * encrypted group's own channel, named after its ID.
   */
  const eligible = (conversationId: string) => {
    const c = chat.conversationSettings(conversationId)
    if (!c || c.party || c.networkId !== homeNetwork.value?.id) return false
    return c.kind === 'direct' || (c.kind === 'channel' && !!groupOfChannel(c.name))
  }
  /** The encrypted group a channel conversation belongs to, as this device recorded it. */
  const groupOf = (conversationId: string) => {
    const record = conversations[conversationId]
    return record?.kind === 'group' ? record : undefined
  }
  /** Whether a conversation is an encrypted group's channel, recorded here or not. */
  const isGroupChannel = (c: Pick<Conversation, 'kind' | 'name'> | undefined) =>
    !!c && c.kind === 'channel' && !!groupOfChannel(c.name)
  /** Accounts found by WHOIS, by folded nick: a direct message alone does not tell. */
  const whoisAccounts = reactive<Record<string, string>>({})
  const peerOf = (c: Conversation) => {
    const value = chat.directPartner(c)?.account
    if (value && value !== '*') return value
    return whoisAccounts[c.name.toLowerCase()] ?? ''
  }
  /** Looks up the other person's services account when the network has not reported it. */
  async function resolvePeer(c: Conversation) {
    if (peerOf(c) || c.kind !== 'direct') return peerOf(c)
    const nick = chat.directPartner(c)?.nick ?? c.name
    try {
      const found = await apiClient().whois(c.networkId, nick)
      if (found.found && found.account) whoisAccounts[c.name.toLowerCase()] = found.account
    } catch {
      // Offline or unknown: the dialog says the person is not logged in.
    }
    return peerOf(c)
  }

  /** What stops `start`, checked without asking the server. */
  function startBlocker(c: Conversation | undefined): StartBlocker | undefined {
    if (!c || c.kind !== 'direct' || c.party) return 'notDirect'
    const peer = peerOf(c)
    return startBlockerFor({
      networkId: c.networkId,
      homeNetworkId: homeNetwork.value?.id,
      selfAccount: account.value,
      bot: chat.directPartner(c)?.role === 'bot',
      peer,
      ready: ready.value,
      peerHasKeys: peerKeys[peer.toLowerCase()],
      peerUnreachable: peerUnreachable[peer.toLowerCase()],
      acrossServers: acrossServers.value,
    })
  }
  /**
   * What stops encryption with a person before a direct conversation exists, for the person menu.
   * An account the network has not reported yet does not block, and neither do the person's
   * keys: the dialog looks both up again, so a stale answer here would not lock anyone out.
   */
  function personBlocker(person: Member, networkId: string): StartBlocker | undefined {
    const known =
      person.account && person.account !== '*'
        ? person.account
        : whoisAccounts[person.nick.toLowerCase()]
    return startBlockerFor({
      networkId,
      homeNetworkId: homeNetwork.value?.id,
      selfAccount: account.value,
      bot: person.role === 'bot',
      peer: known || (person.account === '*' ? '' : undefined),
      ready: ready.value,
    })
  }
  /**
   * What stops a person from joining an encrypted group, by account ('' when not logged in), for
   * the group's people picker. Keys count once `checkPeerKeys` looked them up. This device's own
   * setup does not count: the dialog says so once, not for each person.
   */
  function accountBlocker(peer: string, bot = false): StartBlocker | undefined {
    return startBlockerFor({
      networkId: homeNetwork.value?.id ?? '',
      homeNetworkId: homeNetwork.value?.id,
      selfAccount: account.value,
      bot,
      peer,
      ready: true,
      peerHasKeys: peerKeys[peer.toLowerCase()],
      peerUnreachable: peerUnreachable[peer.toLowerCase()],
      acrossServers: acrossServers.value,
    })
  }
  /** Whether people have published keys, as far as this session checked. */
  const peerKeys = reactive<Record<string, boolean>>({})
  /** Why a person's keys could not be read: their IRCord server did not answer. */
  const peerUnreachable = reactive<Record<string, boolean>>({})
  async function checkPeerKeys(peer: string) {
    const key = peer.toLowerCase()
    try {
      const dir = await apiClient().e2eeAccount(peer)
      delete peerUnreachable[key]
      // Another IRCord server answered over IRC: it lists devices, and hands out their key
      // packages only when claimed.
      peerKeys[key] =
        dir.source === 'network'
          ? dir.devices.length > 0
          : dir.devices.some((d) => d.keyPackages > 0 || d.lastResort)
    } catch (error) {
      if (status404(error)) peerKeys[key] = false
      else if (error instanceof ApiError && error.status === 504) peerUnreachable[key] = true
    }
    return peerKeys[key]
  }
  /** The readable reason a person's keys are not available, for errors and the dialog. */
  function keysMissingText(peer: string, name: string) {
    if (peerUnreachable[peer.toLowerCase()]) return t('encryption.blocked.peerNoAnswer', { name })
    return acrossServers.value
      ? t('encryption.blocked.peerNoKeysAcross', { name })
      : t('encryption.blocked.peerNoKeys', { name })
  }

  /**
   * Makes a group this device just started the conversation's current group, replacing `current`
   * when the server named one. After encryption was turned off the server names none to this
   * side, yet an older client that missed the "off" may have made an old group current again, and
   * the server then refuses with 409. That group is one this device shares with the person, so
   * each of those is tried as the one to replace.
   */
  async function bindStarted(conversationId: string, groupId: string, peer: string, current = '') {
    const bind = (replaces: string) =>
      apiClient().e2eeBindConversation(conversationId, {
        groupId,
        peer,
        ...(replaces && replaces !== groupId && { replaces }),
      })
    try {
      await bind(current)
    } catch (error) {
      if (!status409(error)) throw error
      await refreshGroups()
      const older = Object.keys(groupPeers).filter(
        (id) => id !== groupId && id !== current && samePeer(groupPeers[id], peer),
      )
      for (const old of older) {
        try {
          await bind(old)
          return
        } catch (retry) {
          if (!status409(retry)) throw retry
        }
      }
      throw error
    }
  }

  /**
   * Reads a person's directory and pins their identity key on first sight. Throws a readable
   * Error when their keys changed since and the change waits for acknowledgment.
   */
  async function pinPerson(person: string, name = person) {
    const dir = await apiClient().e2eeAccount(person)
    try {
      const trust = await call<string>('pinIdentity', person, fromBase64(dir.identityKey))
      pins[person] = { verified: trust === 'verified' }
    } catch (error) {
      if (error instanceof E2eeError && error.code === 'identity-changed') {
        await noteIdentityChange(error)
        throw new Error(t('encryption.reset.acknowledgeFirst', { name }), { cause: error })
      }
      throw error
    }
    return dir
  }

  /** Claims one key package for each of this account's other devices (see `pickClaimed`). */
  async function claimOwnDevices() {
    const ours = await apiClient().e2eeClaim(account.value)
    const self = info.value.deviceId?.toLowerCase()
    return pickClaimed(account.value, ours.items, (id) => id !== self)
  }

  type Picked = Awaited<ReturnType<typeof pickClaimed>>

  /**
   * Starts a direct chat carried over IRC, which reaches the person whichever IRCord server of
   * the home network they use. The server binds the conversation and delivers the Welcome to
   * the person's server, and to this account's other devices on this server.
   */
  async function startChat(c: Conversation, peer: string, theirs: Picked, own: Picked) {
    const started = await call<{ groupId: string; welcome: Uint8Array }>(
      'startDm',
      peer,
      [...theirs.packages, ...own.packages],
      [...theirs.expected, ...own.expected],
    )
    const previous = conversations[c.id]
    try {
      const created = await apiClient().e2eeCreateChat({
        groupId: groupIdToServer(started.groupId),
        kind: 'direct',
        conversationId: c.id,
        peer,
        epoch: await call<number>('epoch', started.groupId),
        welcome: toBase64(started.welcome),
        ...(previous?.groupId && { replaces: groupIdToServer(previous.groupId) }),
      })
      chats[started.groupId] = created.chat
    } catch (error) {
      await call('forgetGroup', started.groupId).catch(() => {})
      throw error
    }
    await saveConversation({
      conversationId: c.id,
      groupId: started.groupId,
      peer,
      on: true,
      by: account.value,
      at: Date.now(),
      transport: 'irc',
    })
    await refreshGroups()
  }

  /** Turns on encryption in a direct conversation. Throws an Error with a readable message. */
  async function start(c: Conversation) {
    await resolvePeer(c)
    const blocker = startBlocker(c)
    if (blocker)
      throw new Error(
        t(`encryption.blocked.${blocker}`, { name: chat.directPartner(c)?.nick ?? c.name }),
      )
    const peer = peerOf(c)
    const name = chat.directPartner(c)?.nick ?? c.name
    if (!(await checkPeerKeys(peer))) throw new Error(keysMissingText(peer, name))
    await flow(async () => {
      await pinPerson(peer, name)
      const claim = await apiClient().e2eeClaim(peer)
      const theirs = await pickClaimed(peer, claim.items)
      if (!theirs.packages.length) throw nothingToAdd(peer, name, theirs)
      const own = await claimOwnDevices()
      if (acrossServers.value) {
        await startChat(c, peer, theirs, own)
        return
      }
      const started = await call<{ groupId: string; welcome: Uint8Array; groupInfo?: Uint8Array }>(
        'startDm',
        peer,
        [...theirs.packages, ...own.packages],
        [...theirs.expected, ...own.expected],
      )
      try {
        // Each Welcome goes to the device its key package's certificate names.
        await apiClient().e2eeCreateGroup({
          groupId: started.groupId,
          members: [account.value, peer],
          epoch: await call<number>('epoch', started.groupId),
          ...(started.groupInfo && { groupInfo: toBase64(started.groupInfo) }),
          welcomes: [
            ...theirs.devices.map((d) => ({ account: peer, deviceId: d.deviceId })),
            ...own.devices.map((d) => ({ account: account.value, deviceId: d.deviceId })),
          ].map((d) => ({ ...d, welcome: toBase64(started.welcome) })),
        })
      } catch (error) {
        await call('forgetGroup', started.groupId).catch(() => {})
        throw error
      }
      // After a reset the server still names the old group: this one replaces it.
      const server = await apiClient()
        .e2eeConversation(c.id)
        .catch(() => undefined)
      await bindStarted(c.id, started.groupId, peer, server?.groupId)
      await saveConversation({
        conversationId: c.id,
        groupId: started.groupId,
        peer,
        on: true,
        by: account.value,
        at: Date.now(),
      })
      pins[peer] = {
        verified: (await call<{ verified: boolean } | undefined>('pin', peer))?.verified ?? false,
      }
    })
    await sendPayload(c.id, { v: 1, id: newPayloadId(), t: 'control', op: 'encryption-on' })
  }

  /** Turns off encryption for both people, with a signed notice first. */
  async function turnOff(c: Conversation) {
    const record = conversations[c.id]
    if (!record?.on) return
    await sendPayload(c.id, { v: 1, id: newPayloadId(), t: 'control', op: 'encryption-off' })
    try {
      await unbind(c.id, record.groupId)
    } catch (error) {
      // 404: this account has no binding left, because the other person's client already ended
      // it on reading the notice. Nothing is left to undo.
      if (!status404(error)) {
        if (!status409(error)) throw error
        // 409: the server still names another group, bound again by a client that missed an
        // earlier "off". When it is one of this person's groups, it ends too; otherwise the
        // server would keep refusing plaintext while this side shows encryption as off.
        const server = await apiClient()
          .e2eeConversation(c.id)
          .catch(() => undefined)
        await refreshGroups()
        if (!server?.groupId || !samePeer(groupPeers[server.groupId], record.peer)) throw error
        await unbind(c.id, server.groupId)
      }
    }
    await saveConversation({ ...toRaw(record), on: false, by: account.value, at: Date.now() })
  }

  /** Why sending into an encrypted conversation is paused, if it is. */
  function sendPause(conversationId: string) {
    const record = conversations[conversationId]
    // A group's channel this device has no record of: it cannot read or send there.
    if (!record && isEncrypted(conversationId)) return t('encryption.group.notMember')
    if (!record?.on) return undefined
    if (!ready.value)
      return phase.value === 'needs-approval' || phase.value === 'reset-elsewhere'
        ? t('encryption.composer.approveFirst')
        : t('encryption.composer.notReady')
    if (record.kind === 'group') {
      if (fellOut[record.groupId]) return t('encryption.group.fellOutComposer')
      const view = groups[record.groupId]
      if (!view) return t('encryption.group.notMember')
      // Someone you verified has new keys: you send again once you acknowledged the change.
      const changed = notices.value.find(
        (n) =>
          pins[n.account]?.verified && view.members.some((m) => sameAccount(m.account, n.account)),
      )
      if (changed) return t('encryption.reset.acknowledgeFirst', { name: changed.account })
      return undefined
    }
    if (notices.value.some((n) => n.account === record.peer))
      return t('encryption.reset.acknowledgeFirst', { name: record.peer })
    return undefined
  }

  /** The current group of an encrypted conversation, replacing one that was forgotten. */
  async function activeGroup(conversationId: string) {
    const record = conversations[conversationId]!
    if (record.kind === 'group') {
      if (groups[record.groupId]) return record.groupId
      throw new Error(t('encryption.group.notMember'))
    }
    await refreshGroups()
    // A group counts only if MLS says it is a DM with this conversation's person.
    if (samePeer(groupPeers[record.groupId], record.peer)) return record.groupId
    // The other person started fresh and already made a replacement group this device joined.
    const server = await apiClient()
      .e2eeConversation(conversationId)
      .catch(() => undefined)
    if (server?.groupId && samePeer(groupPeers[server.groupId], record.peer)) {
      await saveConversation({ ...toRaw(record), groupId: server.groupId })
      return server.groupId
    }
    // A device a passkey added waits for a member to let it in, rather than replacing the group.
    if (record.letIn && Date.now() - record.letIn < LET_IN_WAIT)
      throw new Error(
        t(
          canStartOver(conversationId)
            ? 'encryption.passkey.waitingComposerLong'
            : 'encryption.passkey.waitingComposer',
        ),
      )
    // The group was forgotten after the other person started fresh: start a new one.
    const c = chat.data?.conversations.find((x) => x.id === conversationId)
    if (!c) throw new Error(t('encryption.composer.notReady'))
    await start(c)
    return conversations[conversationId]!.groupId
  }

  /**
   * Encrypts one payload for a conversation and returns what to send: one `encrypted` object per
   * IRC line. The plaintext is kept on this device so its own copy shows at once.
   */
  async function encryptPayload(
    conversationId: string,
    payload: Payload,
  ): Promise<EncryptedField[]> {
    const pause = sendPause(conversationId)
    if (pause && payload.t !== 'control') throw new Error(pause)
    const groupId = await activeGroup(conversationId)
    const at = Date.now()
    const result = await call<{ tags: string[]; records: PlainRecord[] }>(
      'encrypt',
      groupId,
      JSON.stringify(payload),
      { conversationId, at },
    )
    result.tags.forEach((tag, i) => plain.set(tagToEncrypted(tag).payload, result.records[i]!))
    const list = stored.get(conversationId)
    if (list) stored.set(conversationId, [...list, ...result.records])
    return result.tags.map(tagToEncrypted)
  }

  /** Encrypts and sends a payload through the chat store's outbox. */
  async function sendPayload(conversationId: string, payload: Payload) {
    const fields = await encryptPayload(conversationId, payload)
    for (const encrypted of fields) chat.sendEncrypted(conversationId, encrypted)
  }

  /** Sends a chat message into an encrypted conversation. */
  async function sendMessage(
    conversationId: string,
    fields: {
      text: string
      kind?: 'message' | 'action'
      replyTo?: Message
      attachments?: Attachment[]
      gif?: { url: string; width?: number; height?: number; title?: string }
    },
  ) {
    await sendPayload(
      conversationId,
      messagePayload({
        text: fields.text,
        kind: fields.kind,
        reply: fields.replyTo?.e2ee?.innerId,
        attachments: fields.attachments,
        gif: fields.gif,
      }),
    )
  }

  async function react(message: Message, emoji: string, remove: boolean) {
    const target = message.e2ee?.innerId
    if (!target) return
    await sendPayload(message.conversationId, {
      v: 1,
      id: newPayloadId(),
      t: 'react',
      target,
      emoji,
      ...(remove && { remove }),
    })
  }

  async function edit(message: Message, text: string) {
    const target = message.e2ee?.innerId
    if (!target) return
    await sendPayload(message.conversationId, { v: 1, id: newPayloadId(), t: 'edit', target, text })
  }

  // ---- Receiving -------------------------------------------------------------------------------

  let ingesting: Promise<void> = Promise.resolve()
  const queued = new Set<string>()

  /** Decrypts encrypted messages that arrived, in order, one at a time. */
  function ingest(messages: readonly Message[]) {
    const fresh = messages.filter(
      (m) =>
        m.encrypted &&
        // A ciphertext dropped into a channel is never decrypted there.
        eligible(m.conversationId) &&
        // Already read, unless this is the echo that tells this device its own message's ID.
        (!plain.has(m.encrypted.payload) ||
          (!plain.get(m.encrypted.payload)!.messageId && !m.id.startsWith('pending-'))) &&
        !failures.has(m.encrypted.payload) &&
        !queued.has(m.encrypted.payload),
    )
    if (!fresh.length || !client) return
    for (const m of fresh) queued.add(m.encrypted!.payload)
    ingesting = ingesting.then(() => receiveAll(fresh)).catch(() => {})
  }

  async function receiveAll(messages: Message[]) {
    await loaded
    let synced = false
    for (const message of messages) {
      const payload = message.encrypted!.payload
      try {
        let record: PlainRecord | undefined
        for (let attempt = 0; ; attempt++) {
          try {
            record = await receiveOne(message)
            break
          } catch (error) {
            // A message from a group or epoch this device has not reached yet.
            const retry =
              error instanceof E2eeError &&
              (error.code === 'unknown-group' || error.code === 'mls') &&
              attempt === 0 &&
              !synced &&
              ready.value
            if (!retry) throw error
            synced = true
            await sync()
          }
        }
        if (record) await accept(record, message)
        else failures.set(payload, t('encryption.message.ownLost'))
      } catch (error) {
        if (error instanceof E2eeError && error.code === 'identity-changed')
          await noteIdentityChange(error)
        // A group this device has not joined, while the other person's new keys wait for
        // acknowledgment: the message is in their replacement group.
        const peer = conversations[message.conversationId]?.peer
        const waiting =
          error instanceof E2eeError &&
          error.code === 'unknown-group' &&
          !!peer &&
          notices.value.some((n) => n.account === peer)
        failures.set(
          payload,
          waiting ? t('encryption.message.identityChanged') : failureText(error),
        )
      } finally {
        queued.delete(payload)
      }
    }
  }

  function receiveOne(message: Message) {
    return call<PlainRecord | undefined>(
      'receive',
      encryptedToTag(message.encrypted!),
      message.senderAccount || message.account || '',
      {
        conversationId: message.conversationId,
        at: Date.parse(message.createdAt) || Date.now(),
        messageId: message.id,
      },
    )
  }

  function failureText(error: unknown) {
    if (!(error instanceof E2eeError)) return t('encryption.message.unreadable')
    switch (error.code) {
      case 'no-device':
      case 'stopped':
        return t('encryption.message.notApproved')
      case 'unknown-group':
      case 'mls':
        return t('encryption.message.beforeDevice')
      case 'sender-mismatch':
        return t('encryption.message.senderMismatch')
      case 'identity-changed':
        return t('encryption.message.identityChanged')
      default:
        return t('encryption.message.unreadable')
    }
  }

  /** A decrypted record: show it, and follow encryption turning on or off. */
  async function accept(record: PlainRecord, message: Message) {
    plain.set(message.encrypted!.payload, record)
    const list = stored.get(message.conversationId)
    if (list && !list.some((r) => r.key === record.key))
      stored.set(message.conversationId, [...list, record])
    const payload = record.payload
    if (!payload || record.own) return
    const current = conversations[message.conversationId]
    // In a group, only "left" changes anything here: an admin's client removes that person.
    if (
      current?.kind === 'group' ||
      isGroupChannel(chat.conversationSettings(message.conversationId))
    ) {
      if (payload.t === 'control' && payload.op === 'left' && current?.groupId === record.groupId) {
        const list = leftGroup[record.groupId] ?? []
        if (!list.some((a) => sameAccount(a, record.account)))
          leftGroup[record.groupId] = [...list, record.account]
        if (isGroupAdmin(groups[record.groupId], account.value)) void sync()
      }
      return
    }
    // History is read again on every load and late on a device that was offline: the rules are
    // in shared/e2ee/state.ts. Only the conversation's own current group can turn it off, so a
    // server cannot replay a genuine "off" from another chat here.
    const op = payload.t === 'control' ? payload.op : undefined
    // "Left" belongs to groups; in a direct chat it changes nothing.
    if (op === 'left') return
    const change = eventChange(current, { groupId: record.groupId, op, at: record.at })
    if (change === 'on') await turnedOn(message.conversationId, record)
    else if (change === 'off') {
      await saveConversation({ ...toRaw(current!), on: false, by: record.account, at: record.at })
      // A device of this account may have bound the group after the other person turned it off.
      await unbind(message.conversationId, record.groupId).catch(() => {})
    } else if (op === 'encryption-on' && current?.on && current.groupId === record.groupId)
      await bindExisting(message.conversationId, record.groupId, current.peer)
  }

  /**
   * Records a conversation as encrypted in the record's group: only when MLS says that group is a
   * DM with this conversation's person. The server binding follows when that group is current.
   */
  async function turnedOn(conversationId: string, record: PlainRecord) {
    const c = chat.conversationSettings(conversationId)
    if (!c || !eligible(conversationId)) return
    await refreshGroups()
    // Another device of this account may have started a chat over IRC that this device joined
    // just now: the server's list says so, and the record keeps it.
    if (!chats[record.groupId]) await refreshChats()
    const peer = groupPeers[record.groupId]
    const expected = conversations[conversationId]?.peer || (await resolvePeer(c))
    if (!samePeer(peer, expected) || !peer) return
    await saveConversation({
      conversationId,
      groupId: record.groupId,
      peer,
      on: true,
      by: record.account,
      at: record.at,
    })
    pins[peer] = {
      verified: (await call<{ verified: boolean } | undefined>('pin', peer))?.verified ?? false,
    }
    await bindExisting(conversationId, record.groupId, peer)
  }

  /** Loads what this device stored for a conversation: edits and reactions apply to older messages. */
  const serverChecked = new Set<string>()
  async function open(conversationId: string) {
    if (!client) return
    await loaded
    if (!stored.has(conversationId)) {
      const records = await call<PlainRecord[]>('conversationPlain', conversationId).catch(() => [])
      stored.set(conversationId, records)
    }
    // A device without its own record (new, or after starting fresh) takes the server's word
    // that a conversation is encrypted, so it never offers to send plaintext into it.
    const c = chat.conversationSettings(conversationId)
    if (
      c &&
      c.kind === 'direct' &&
      eligible(conversationId) &&
      !serverChecked.has(conversationId) &&
      !conversations[conversationId]
    ) {
      serverChecked.add(conversationId)
      const server = await apiClient()
        .e2eeConversation(conversationId)
        .catch(() => undefined)
      if (server?.encrypted && !conversations[conversationId]) {
        // The server's word turns encryption on, never off, and never picks the person: the
        // group is used only if MLS says it is a DM with the person this chat resolves to.
        await refreshGroups()
        const peer = (await resolvePeer(c)) || server.peer || ''
        const groupId =
          server.groupId && samePeer(groupPeers[server.groupId], peer) ? server.groupId : ''
        if (peer && !conversations[conversationId])
          await saveConversation({ conversationId, groupId, peer, on: true, at: Date.now() })
      }
    }
    const peer = conversations[conversationId]?.peer
    if (peer) void checkPeer(peer)
    // Someone invited before they set up encryption may have done so since.
    if (conversations[conversationId]?.pending?.length)
      void flow(() => addPendingNow(conversationId)).catch(() => {})
  }

  /** The server deleted a message: its plaintext leaves this device too. */
  function forget(message: Message) {
    if (!message.encrypted || !client) return
    plain.delete(message.encrypted.payload)
    void call('forgetMessage', message.id).catch(() => {})
  }

  const effects = computed(() => {
    const byConversation = new Map<string, ConversationEffects>()
    const all = new Map<string, PlainRecord[]>()
    for (const [id, list] of stored) all.set(id, [...list])
    for (const record of plain.values()) {
      const list = all.get(record.conversationId) ?? []
      if (!list.some((r) => r.key === record.key)) list.push(record)
      all.set(record.conversationId, list)
    }
    for (const [id, list] of all) byConversation.set(id, buildEffects(list))
    return byConversation
  })

  /**
   * The message as the timeline shows it: decrypted text and files, edits and reactions applied,
   * or a placeholder with the reason. Returns null for events that only change other messages.
   */
  function present(message: Message): Message | null {
    const conversation = conversations[message.conversationId]
    if (!message.encrypted && !conversation) return message
    const c = chat.conversationSettings(message.conversationId)
    const partner = c ? chat.directPartner(c)?.id : undefined
    let record = message.encrypted ? plain.get(message.encrypted.payload) : undefined
    let failure = message.encrypted ? failures.get(message.encrypted.payload) : undefined
    const inGroup = isGroupChannel(c)
    if (message.encrypted && !eligible(message.conversationId)) {
      record = undefined
      failure = t('encryption.message.unreadable')
    } else if (record && !record.own && inGroup) {
      // A group's channel is named after its ID: a ciphertext of any other group, or a direct
      // chat, that the server shows here is not this group's.
      if (record.groupId !== groupOfChannel(c?.name ?? '')) {
        record = undefined
        failure = t('encryption.message.wrongConversation')
      }
    } else if (record && !record.own) {
      // The server says which conversation a ciphertext belongs to; MLS says whose it is. A
      // message from another chat's group, or from someone else, is not shown as this chat's.
      const expected = conversation?.peer || (c ? peerOf(c) : '')
      const group = groupPeers[record.groupId]
      const fromHere =
        samePeer(record.account, account.value) || !expected || samePeer(record.account, expected)
      if ((group && expected && !samePeer(group, expected)) || !fromHere) {
        record = undefined
        failure = t('encryption.message.wrongConversation')
      }
    }
    return presentMessage(message, {
      record,
      failure,
      effects: effects.value.get(message.conversationId),
      conversation,
      selfAccount: account.value,
      partnerId: partner,
      ...(inGroup && { memberIdOf: (a: string) => memberIdFor(message.conversationId, a) }),
      nickOf: (id) => chat.member(id)?.nick ?? '',
    })
  }

  /** The member ID of an account in a conversation, for reactions and reply quotes in a group. */
  function memberIdFor(conversationId: string, person: string) {
    const c = chat.conversationSettings(conversationId)
    if (!c) return ''
    return (
      c.memberIds?.find((id) => sameAccount(chat.member(id, c.networkId)?.account, person)) ?? ''
    )
  }

  /**
   * An encrypted group's timeline lines (who added, removed or promoted whom) as messages, for
   * the timeline to sort in among the others.
   */
  function groupEventMessages(conversationId: string): Message[] {
    const record = groupOf(conversationId)
    if (!record) return []
    return groupEvents.value
      .filter((e) => e.groupId === record.groupId)
      .map(
        (e) =>
          ({
            id: `e2ee-event-${e.id}`,
            clientId: `e2ee-event-${e.id}`,
            conversationId,
            senderId: '',
            kind: 'notice',
            text: '',
            createdAt: new Date(e.at).toISOString(),
            reactions: [],
            e2ee: { state: 'ok', groupEvent: e },
          }) as unknown as Message,
      )
  }

  /** Decrypts what it can of `messages` and returns them as the timeline shows them. */
  async function resolve(messages: Message[]) {
    if (!messages.some((m) => m.encrypted)) return messages
    const conversationIds = new Set(messages.map((m) => m.conversationId))
    for (const id of conversationIds) await open(id)
    ingest(messages)
    await ingesting
    return messages.flatMap((m) => present(m) ?? [])
  }

  /** Local search over decrypted messages, newest first. */
  async function search(text: string, conversationId?: string, limit = 50) {
    if (!client || !ready.value) return []
    return call<PlainRecord[]>('search', text, limit, conversationId).catch(() => [])
  }

  // ---- Encrypted groups ------------------------------------------------------------------------

  /** Invitations to groups that this device opened: the title comes from MLS. */
  const invitations = computed(() =>
    Object.entries(chats)
      .filter(([id, c]) => c.kind === 'group' && c.state === 'invited' && groups[id])
      .map(([id, c]) => ({ groupId: id, title: groups[id]!.title, inviter: c.inviter ?? '' })),
  )

  /** The lock of a group's header and its verification count. */
  function groupLockFor(conversationId: string) {
    const record = groupOf(conversationId)
    const view = record ? groups[record.groupId] : undefined
    return groupLock({
      view,
      self: account.value,
      pins,
      changed: notices.value.map((n) => n.account),
      trouble: !ready.value || (!!record && !!fellOut[record.groupId]),
    })
  }

  /**
   * Claims one key package per device of each person, after pinning their identity, and keeps
   * those of devices their checked device list names (`pickClaimed`).
   */
  async function claimPeople(people: string[]) {
    const packages: Uint8Array[] = []
    const expected: DeviceRef[] = []
    const accounts: string[] = []
    for (const person of people) {
      if (!(await checkPeerKeys(person))) throw new Error(keysMissingText(person, person))
      await pinPerson(person)
      const claim = await apiClient().e2eeClaim(person)
      const picked = await pickClaimed(person, claim.items)
      if (!picked.packages.length) throw nothingToAdd(person, person, picked)
      packages.push(...picked.packages)
      expected.push(...picked.expected)
      accounts.push(claim.account)
    }
    return { packages, expected, accounts }
  }

  /**
   * Creates an encrypted group with a title and people (their accounts). The server registers the
   * group's channel, gives each person the right to enter it and sends them the Welcome over IRC.
   * This account's other devices join it too. Returns the channel conversation's ID once the
   * server reports it.
   *
   * People who have not set up encryption yet stay pending: each gets one ordinary message that
   * says only that they were invited and need to set up encryption, and joins once their keys
   * appear. The message goes to the nick logged in to their account: `nicks[account]` from the
   * picker, or the network's people search. An account the search does not know fails, so a typo
   * is not invited.
   */
  async function createGroup(title: string, people: string[], nicks: Record<string, string> = {}) {
    const wanted = [...new Set(people.map((p) => p.trim()).filter(Boolean))].filter(
      (p) => !sameAccount(p, account.value),
    )
    if (!wanted.length) throw new Error(t('encryption.group.needPeople'))
    if (wanted.length + 1 > GROUP_MAX_ACCOUNTS)
      throw new Error(t('encryption.group.tooMany', { count: GROUP_MAX_ACCOUNTS }))
    const waiting: string[] = []
    const reach: Record<string, string> = {}
    for (const person of wanted) {
      if ((await checkPeerKeys(person)) !== false || peerUnreachable[person.toLowerCase()]) continue
      const nick = nicks[person.toLowerCase()] || (await lookUpAccount(person))
      if (nick === undefined)
        throw new Error(t('encryption.group.unknownAccount', { name: person }))
      if (nick) reach[person.toLowerCase()] = nick
      waiting.push(person)
    }
    const ready = wanted.filter((p) => !waiting.includes(p))
    if (!ready.length) throw new Error(t('encryption.group.needReadyPerson'))
    const id = await flow(async () => {
      const { packages, expected, accounts } = await claimPeople(ready)
      const own = await claimOwnDevices()
      const created = await call<{ groupId: string; welcome: Uint8Array }>(
        'createGroup',
        title.trim(),
        [...packages, ...own.packages],
        [...expected, ...own.expected],
      )
      let answer: Awaited<ReturnType<ReturnType<typeof apiClient>['e2eeCreateChat']>>
      try {
        answer = await apiClient().e2eeCreateChat({
          groupId: groupIdToServer(created.groupId),
          kind: 'group',
          members: accounts,
          epoch: await call<number>('epoch', created.groupId),
          welcome: toBase64(created.welcome),
        })
      } catch (error) {
        await call('forgetGroup', created.groupId).catch(() => {})
        throw error
      }
      for (const warning of answer.warnings) chat.notify(warning, { error: true })
      chats[created.groupId] = answer.chat
      const view = await refreshGroupView(created.groupId)
      await recordEvents([
        {
          id: `${created.groupId}:created`,
          groupId: created.groupId,
          at: Date.now(),
          kind: 'created',
          by: account.value,
          subject: view?.title ?? title,
        },
      ])
      const id = answer.chat.conversationId ?? ''
      if (id && !(await saveGroupRecord(id, created.groupId, account.value))) return ''
      return id
    })
    if (id && waiting.length) {
      await saveConversation({ ...conversations[id]!, pending: waiting })
      // Only that they were invited: never the group's title or its people.
      const text = t('encryption.group.pendingNotice')
      const offline: string[] = []
      for (const person of waiting) {
        const nick = reach[person.toLowerCase()]
        if (nick) chat.raw(`PRIVMSG ${nick} :${text}`, homeNetwork.value?.id)
        else offline.push(person)
      }
      if (offline.length)
        chat.notify(t('encryption.group.pendingNotSent', { names: offline.join(', ') }))
    }
    return id
  }

  /**
   * Finds the nick logged in to an account through the network's people search: '' when the
   * account exists but nobody uses it right now, undefined when the search does not know it.
   */
  async function lookUpAccount(person: string) {
    const page = await apiClient()
      .people({
        networkId: homeNetwork.value?.id ?? '',
        purpose: 'services',
        query: person,
        limit: 20,
      })
      .catch(() => undefined)
    // Without an answer the account cannot be checked: invite it, without a message.
    if (!page || page.status !== 'ready') return ''
    const found = page.items.find((p) => p.eligible && sameAccount(p.servicesAccount, person))
    if (!found) return undefined
    return (found.presence !== 'offline' && found.nickname) || ''
  }

  /**
   * Adds the pending people of a group (see `createGroup`) whose keys have appeared. Checks each
   * person at most once a minute; runs inside `flow`. Each person is added on their own, so one
   * who cannot be added does not hold up the others.
   */
  const pendingChecked = new Map<string, number>()
  async function addPendingNow(conversationId: string) {
    const record = conversations[conversationId]
    if (!record?.pending?.length || !canAddPending(conversationId)) return
    const done: string[] = []
    for (const person of record.pending) {
      const view = groups[record.groupId]!
      if (view.members.some((m) => sameAccount(m.account, person))) {
        done.push(person)
        continue
      }
      const key = person.toLowerCase()
      if (Date.now() - (pendingChecked.get(key) ?? 0) < 60_000) continue
      pendingChecked.set(key, Date.now())
      if (!(await checkPeerKeys(person))) continue
      // A full group waits until someone leaves.
      if (view.members.length + 1 > GROUP_MAX_ACCOUNTS) break
      // Keys that cannot be claimed yet, or someone who changed the group at the same time:
      // the person stays pending for the next check.
      if (await addPeopleNow(record.groupId, [person]).catch(() => false)) done.push(person)
    }
    if (!done.length) return
    const current = conversations[conversationId]
    if (current)
      await saveConversation({
        ...current,
        pending: (current.pending ?? []).filter((p) => !done.some((r) => sameAccount(p, r))),
      })
  }
  /** Whether this device adds a group's pending people: it is in the group, as an admin. */
  function canAddPending(conversationId: string) {
    const record = conversations[conversationId]
    const view = record && groups[record.groupId]
    const c = record && chats[record.groupId]
    return (
      !!view &&
      !!c &&
      c.state === 'joined' &&
      !fellOut[record.groupId] &&
      isGroupAdmin(view, account.value)
    )
  }
  async function addAllPending() {
    for (const [id, record] of Object.entries(conversations))
      if (record.pending?.length) await addPendingNow(id).catch(() => {})
  }
  /** Stops waiting for a pending person: they are not added when their keys appear. */
  async function cancelPending(conversationId: string, person: string) {
    const current = conversations[conversationId]
    if (!current?.pending) return
    await saveConversation({
      ...current,
      pending: current.pending.filter((p) => !sameAccount(p, person)),
    })
  }

  /** Accepts an invitation: enters the group's channel. Returns its conversation ID. */
  async function joinInvitation(groupId: string) {
    const answer = await apiClient().e2eeJoinChat(groupIdToServer(groupId))
    chats[groupId] = answer
    const id = answer.conversationId ?? ''
    const saved = !!id && (await saveGroupRecord(id, groupId, answer.inviter))
    void sync().then(() => flow(() => addMissingOwnDevices(groupId)).catch(() => {}))
    return saved ? id : ''
  }

  /**
   * Adds this account's devices that a group lacks: those approved while the group was still an
   * invitation. The server hands them the Welcome.
   */
  async function addMissingOwnDevices(groupId: string) {
    const members = await call<DeviceRef[]>('members', groupId)
    const own = await apiClient().e2eeOwnDirectory()
    const missing = (deviceId: string) =>
      fold(deviceId) !== fold(info.value.deviceId ?? '') &&
      !members.some(
        (m) => sameAccount(m.account, account.value) && fold(m.deviceId) === fold(deviceId),
      )
    if (!own.devices.some((d) => missing(d.deviceId) && d.keyPackages > 0)) return
    const claim = await apiClient().e2eeClaim(account.value)
    const picked = await pickClaimed(account.value, claim.items, missing)
    if (!picked.packages.length) return
    await commitChat(
      groupId,
      () => call<Change>('addDevices', groupId, picked.packages, picked.expected),
      { added: [account.value] },
    )
  }

  /** Declines an invitation: the inviter's client removes this account from the group. */
  async function declineInvitation(groupId: string) {
    await apiClient().e2eeDeclineChat(groupIdToServer(groupId))
    delete chats[groupId]
    await call('forgetGroup', groupId).catch(() => {})
    delete groups[groupId]
  }

  /** The group of a conversation, for the group actions below. */
  function needGroup(conversationId: string) {
    const record = groupOf(conversationId)
    if (!record || !groups[record.groupId]) throw new Error(t('encryption.group.notMember'))
    return record.groupId
  }

  /** Adds people to a group (an admin): their devices join from the Welcome. */
  async function addPeople(conversationId: string, people: string[]) {
    const groupId = needGroup(conversationId)
    const view = groups[groupId]!
    const wanted = [...new Set(people.map((p) => p.trim()).filter(Boolean))].filter(
      (p) => !view.members.some((m) => sameAccount(m.account, p)),
    )
    if (!wanted.length) return
    // People still pending keep their place.
    const pending = (conversations[conversationId]?.pending ?? []).filter(
      (p) =>
        !view.members.some((m) => sameAccount(m.account, p)) &&
        !wanted.some((w) => sameAccount(w, p)),
    )
    if (view.members.length + pending.length + wanted.length > GROUP_MAX_ACCOUNTS)
      throw new Error(t('encryption.group.tooMany', { count: GROUP_MAX_ACCOUNTS }))
    await flow(async () => {
      if (!(await addPeopleNow(groupId, wanted))) throw new Error(t('encryption.group.busy'))
    })
  }
  /** Claims the people's keys and commits adding them, inside `flow`. */
  async function addPeopleNow(groupId: string, people: string[]) {
    const { packages, expected, accounts } = await claimPeople(people)
    return commitChat(groupId, () => call<Change>('addDevices', groupId, packages, expected), {
      added: accounts,
    })
  }

  /** Removes a person from a group (an admin): their devices can read nothing sent after. */
  async function removePerson(conversationId: string, person: string) {
    const groupId = needGroup(conversationId)
    await flow(async () => {
      if (
        !(await commitChat(groupId, () => call<Change>('removeAccounts', groupId, [person]), {
          removed: [person],
        }))
      )
        throw new Error(t('encryption.group.busy'))
    })
  }

  /** Makes a member an admin, or an ordinary member again (an admin). */
  async function setAdmin(conversationId: string, person: string, admin: boolean) {
    const groupId = needGroup(conversationId)
    await flow(async () => {
      if (
        !(await commitChat(
          groupId,
          () => call<Change>('setAdmin', groupId, person, admin),
          admin ? { admins: [person] } : { members: [person] },
        ))
      )
        throw new Error(t('encryption.group.busy'))
    })
  }

  /** Hands the group over to another member (the creator), who becomes its creator. */
  async function handOver(conversationId: string, person: string) {
    const groupId = needGroup(conversationId)
    await flow(async () => {
      if (
        !(await commitChat(groupId, () => call<Change>('handOver', groupId, person), {
          admins: [person],
        }))
      )
        throw new Error(t('encryption.group.busy'))
    })
  }

  /** Lets a person who started fresh back in (an admin): their old devices go, new ones join. */
  async function letBackIn(conversationId: string, person: string) {
    const groupId = needGroup(conversationId)
    await flow(async () => {
      // Letting them back in is accepting their new identity key on this device.
      const notice = notices.value.find((n) => sameAccount(n.account, person))
      if (notice) {
        await call('acceptIdentityChange', notice.account, notice.presented)
        await call('deleteNotice', notice.id)
        notices.value = notices.value.filter((n) => n.id !== notice.id)
        pins[notice.account] = { verified: false }
        await noteMark(notice.account)
        forgetListOf(notice.account)
        client?.announce('notices')
      }
      const claim = await apiClient().e2eeClaim(person)
      // Their device list is signed by the new identity key: read it again.
      const picked = await pickClaimed(person, claim.items, undefined, true)
      if (!picked.packages.length) throw nothingToAdd(person, person, picked)
      if (
        !(await commitChat(
          groupId,
          () => call<Change>('letBackIn', groupId, person, picked.packages, picked.expected),
          { added: [person] },
        ))
      )
        throw new Error(t('encryption.group.busy'))
    })
  }

  /**
   * Leaves a group: an encrypted "left" notice first, so the others see it, then the channel. An
   * admin's client removes this account's devices. With `close`, the creator ends the group for
   * everyone: its channel registration is removed.
   */
  async function leaveGroup(conversationId: string, close = false) {
    const record = groupOf(conversationId)
    if (!record) return
    const view = groups[record.groupId]
    if (!close && view && sameAccount(view.creator, account.value))
      throw new Error(t('encryption.group.creatorLeave'))
    if (!close && view) {
      await sendPayload(conversationId, { v: 1, id: newPayloadId(), t: 'control', op: 'left' })
      // The notice goes out before this account parts the channel.
      for (let i = 0; i < 50 && (chat.outbox[conversationId]?.length ?? 0) > 0; i++)
        await new Promise((resolve) => setTimeout(resolve, 100))
    }
    await apiClient()
      .e2eeLeaveChat(groupIdToServer(record.groupId), close)
      .catch((error) => {
        if (!status404(error)) throw error
      })
    delete chats[record.groupId]
    await call('forgetGroup', record.groupId).catch(() => {})
    delete groups[record.groupId]
    await saveConversation({ ...toRaw(record), on: false, by: account.value, at: Date.now() })
  }

  // ---- Verification and resets -----------------------------------------------------------------

  async function securityCode(peer: string) {
    return call<{ digits: string; qr: string }>('securityCode', peer)
  }

  async function setVerified(peer: string, verified: boolean) {
    await call('setVerified', peer, verified)
    pins[peer] = { verified }
    await noteMark(peer)
    client?.announce('device')
  }

  /** Accepts a person's new identity after they started fresh. */
  async function acceptReset(notice: NoticeRecord) {
    await flow(async () => {
      await call('acceptIdentityChange', notice.account, notice.presented)
      await call('deleteNotice', notice.id)
    })
    notices.value = notices.value.filter((n) => n.id !== notice.id)
    pins[notice.account] = { verified: false }
    // A new identity is not verified: the record's mark for the old one goes.
    await noteMark(notice.account)
    // Its new identity key signs a new device list, which this device has not seen yet.
    forgetListOf(notice.account)
    checkedPeers.delete(notice.account)
    client?.announce('notices')
    // The replacement group's Welcome waited for this: join it, then read what it carried.
    await sync()
    failures.clear()
    retries.value++
  }

  // ---- Device approval -------------------------------------------------------------------------

  /**
   * On a device that needs approval: shows a new approval code (as text and QR code) and waits
   * for a certificate sealed under it. See the handshake in shared/e2ee/codec.ts.
   */
  async function requestApproval(onApproved: () => void) {
    if (!info.value.device) info.value = await call<E2eeStatus>('createDevice', account.value)
    const code = newApprovalCode()
    const request = await sealApprovalRequest(code, await call<Uint8Array>('certificateRequest'))
    const deviceId = info.value.deviceId!
    const post = () =>
      apiClient()
        .e2eeRelay({ fromDevice: deviceId, toDevice: APPROVAL_MAILBOX, payload: toBase64(request) })
        .catch(() => undefined)
    await post()
    let stopped = false
    let busy = false
    const repost = setInterval(() => void post(), 8 * 60_000)
    const stop = () => {
      stopped = true
      clearInterval(poll)
      clearInterval(repost)
    }
    const poll = setInterval(async () => {
      if (stopped || busy) return
      busy = true
      try {
        const messages = await apiClient()
          .e2eeApprovals(deviceId)
          .catch(() => undefined)
        for (const item of messages?.items ?? []) {
          let answer: { certificate?: unknown } | undefined
          try {
            // Only an answer sealed under this device's code counts: the server cannot make one.
            answer = (await openHandover(code, fromBase64(item.payload))) as typeof answer
          } catch {
            continue
          }
          if (typeof answer?.certificate !== 'string') continue
          stop()
          await apiClient()
            .e2eeDeleteApproval(item.id)
            .catch(() => {})
          info.value = await call<E2eeStatus>('installCertificate', fromBase64(answer.certificate))
          // From version 3 every approved device holds the identity key (wire.md 3.2.1). One
          // that does not open, or is not the key that signed the certificate, is refused.
          const identity = (answer as { identity?: unknown }).identity
          if (typeof identity === 'string')
            info.value = await call<E2eeStatus>('installIdentity', fromBase64(identity)).catch(
              () => info.value,
            )
          noteAddedWith('code')
          try {
            await registerDevice()
            await applyHandover(answer)
          } finally {
            // A failed publish is retried by settle: this device was never registered.
            client?.announce('device')
            await settle().catch(() => {})
          }
          onApproved()
          return
        }
      } finally {
        busy = false
      }
    }, 2000)
    return { qr: approvalQr(code), code: formatApprovalCode(code), cancel: stop }
  }

  /**
   * Takes what a code approval's handover or the account record carries: the verified identities
   * and the encrypted conversations. With `letIn`, from the record after a passkey added this
   * device: each conversation waits for a member to let this device in.
   */
  async function applyHandover(value: unknown) {
    const handover = value as {
      verified?: { account: string; identityKey: string }[]
      conversations?: ConversationRecord[]
      letIn?: boolean
    }
    for (const v of Array.isArray(handover.verified) ? handover.verified : []) {
      if (typeof v?.account !== 'string' || typeof v.identityKey !== 'string') continue
      try {
        await call('pinIdentity', v.account, fromBase64(v.identityKey))
        await call('setVerified', v.account, true)
      } catch {
        // A pin that does not match stays as this device found it.
      }
    }
    const list = Array.isArray(handover.conversations) ? handover.conversations : []
    for (const record of list)
      if (
        typeof record?.conversationId === 'string' &&
        /^[0-9a-f]{32}$/.test(record.groupId) &&
        typeof record.peer === 'string' &&
        typeof record.on === 'boolean'
      )
        await saveConversation({
          ...record,
          ...(handover.letIn && record.on && { letIn: Date.now() }),
        })
  }

  /** On an approved device: how many devices wait in the account's approval mailbox. */
  async function waitingApprovals() {
    const messages = await apiClient().e2eeApprovals(APPROVAL_MAILBOX)
    return messages.items.length
  }

  /**
   * Approves the new device that shows `input` (its approval code, typed or scanned): certifies
   * its request, sends back the certificate with this device's verification marks and encrypted
   * chat list, sealed under the code, then adds the device to every group. Throws when no waiting
   * request was made with that code.
   */
  async function approve(input: string) {
    const code = parseApprovalQr(input) ?? normalizeApprovalCode(input)
    if (!code) throw new Error(t('encryption.approval.badCode'))
    const messages = await apiClient().e2eeApprovals(APPROVAL_MAILBOX)
    let found: { id: number; request: Uint8Array } | undefined
    for (const item of messages.items) {
      const request = await openApprovalRequest(code, fromBase64(item.payload))
      if (request) {
        found = { id: item.id, request }
        break
      }
    }
    if (!found) throw new Error(t('encryption.approval.notFound'))
    const deviceId = requestDevice(found.request)
    const certificate = await call<Uint8Array>('certifyDevice', found.request)
    const verified: { account: string; identityKey: string }[] = []
    for (const peer of new Set(Object.values(conversations).map((c) => c.peer))) {
      const pin = await call<{ identityKey: Uint8Array; verified: boolean } | undefined>(
        'pin',
        peer,
      )
      if (pin?.verified) verified.push({ account: peer, identityKey: toBase64(pin.identityKey) })
    }
    // The identity key goes too, sealed to the new device's own key (wire.md 3.2.1): any device
    // can then approve another, sign the device list and let a passkey add devices.
    const identity = info.value.holdsIdentity
      ? await call<Uint8Array>('sealIdentityFor', found.request)
      : undefined
    const sealed = await sealHandover(code, {
      certificate: toBase64(certificate),
      ...(identity && { identity: toBase64(identity) }),
      verified,
      conversations: Object.values(conversations).map((c) => {
        const { letIn: _letIn, ...rest } = toRaw(c)
        return rest
      }),
    })
    knowDevice(deviceId)
    // This device vouches for it: the next device list it signs names it.
    noteApproved(deviceId)
    await apiClient().e2eeRelay({
      fromDevice: info.value.deviceId!,
      toDevice: deviceId,
      payload: toBase64(sealed),
    })
    await apiClient()
      .e2eeDeleteApproval(found.id)
      .catch(() => {})
    const request = { deviceId }
    // The new device publishes its key packages once it installed the certificate.
    for (let i = 0; i < 90; i++) {
      const own = await apiClient().e2eeOwnDirectory()
      directory.value = own
      if (own.devices.some((d) => d.deviceId === request.deviceId && d.keyPackages > 0)) break
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
    // The signed list names the new device before any group adds it, so no admin elsewhere
    // takes it for a signed-out one.
    await publishDeviceList().catch(() => {})
    await addOwnDevice(request.deviceId)
    await flow(() =>
      writeRecord([{ deviceId: request.deviceId, added: 'code', at: Date.now() }]),
    ).catch(() => {})
  }

  /**
   * Adds one of this account's devices to every group this device is in. In a chat carried over
   * IRC, the server hands the Welcome to the account's devices itself. Invitations not yet
   * accepted are left out: accepting one adds the account's missing devices.
   */
  async function addOwnDevice(deviceId: string) {
    // The list that names the approved device was signed just now: read it, not a cached one.
    listsRead.delete(fold(account.value))
    await flow(async () => {
      const list = await call<{ groupId: string }[]>('coreConversations')
      for (const group of list) {
        const c = chats[group.groupId]
        if (c && (c.state !== 'joined' || fellOut[group.groupId])) continue
        const members = await call<{ account: string; deviceId: string }[]>(
          'members',
          group.groupId,
        )
        if (members.some((m) => m.deviceId === deviceId && m.account === account.value)) continue
        // Each group needs its own single-use key package. The approved device is the one the
        // package's certificate names, whatever the server's label says.
        const claim = await apiClient().e2eeClaim(account.value)
        const picked = await pickClaimed(
          account.value,
          claim.items,
          (id) => id === deviceId.toLowerCase(),
        )
        if (!picked.packages.length) continue
        await commitChange(
          group.groupId,
          () => call('addDevices', group.groupId, picked.packages, picked.expected),
          picked.devices,
        ).catch(() => {})
      }
    })
  }

  // ---- Adding devices with a passkey (ircord/issues#236, wire.md section 12) ------------------

  /** How this device was added, for its entry in the account record. */
  const addedKey = () => `ircord.${auth.account?.id}.e2ee-added`
  function noteAddedWith(added: AddedWith, passkey?: string) {
    writeLocal(addedKey(), { deviceId: info.value.deviceId, added, passkey, at: Date.now() })
  }
  function ownEntry(): RecordDevice | undefined {
    const value = readLocal(addedKey(), (v) =>
      v && typeof v === 'object' ? v : null,
    ) as Partial<RecordDevice> | null
    const self = info.value.deviceId
    if (!value || !self || value.deviceId !== self || !value.added || !value.at) return
    return {
      deviceId: self,
      added: value.added,
      at: value.at,
      ...(value.passkey && { passkey: value.passkey }),
    }
  }

  /** Settings offers, once, to let a passkey add devices: after setup, and after starting fresh. */
  const offerKey = () => `ircord.${auth.account?.id}.e2ee-offer-passkey`
  const passkeyOffer = ref(false)
  function offerPasskey(on: boolean) {
    writeLocal(offerKey(), on)
    passkeyOffer.value = on
  }

  /** Reads which passkeys can add devices. Undefined while the server does not answer. */
  async function refreshWraps() {
    if (!enabled.value) return undefined
    const list = await apiClient()
      .e2eePasskeyWraps()
      .catch((error): WrapList | undefined => (status404(error) ? { passkeys: [] } : undefined))
    if (!list) return wraps.value
    wraps.value = list
    passkeyOffer.value = !!readLocal(offerKey(), (v) => v === true)
    // The operator's password reset removes every passkey, and so every wrap: say so once.
    const hadKey = `ircord.${auth.account?.id}.e2ee-had-wraps`
    if (list.passkeys.length) writeLocal(hadKey, true)
    else if (readLocal(hadKey, (v) => v === true)) {
      writeLocal(hadKey, false)
      const passkeys = await apiClient()
        .passkeys()
        .catch(() => undefined)
      if (passkeys && !passkeys.passkeys.length) passkeysVanished.value = true
    }
    return list
  }
  /** The wraps are about to go on purpose (this device removed them): no vanished notice. */
  const expectWrapsGone = () => writeLocal(`ircord.${auth.account?.id}.e2ee-had-wraps`, false)

  const wrappedCredentials = () =>
    (wraps.value?.passkeys ?? []).map((p) => fromBase64(p.credentialId))
  /** The wrapped passkey whose secret this is. */
  const wrapOf = (secret: { credentialId: Uint8Array }) =>
    wraps.value?.passkeys.find((p) => sameBytes(fromBase64(p.credentialId), secret.credentialId))

  /**
   * Opens the account record the server keeps. Returns {} when there is none yet, and undefined
   * when it cannot be read or opened, so that nothing is written over it.
   */
  async function readRecord(): Promise<AccountRecordJson | undefined> {
    if (!info.value.holdsIdentity) return undefined
    let stored: Awaited<ReturnType<ReturnType<typeof apiClient>['e2eeRecord']>>
    try {
      stored = await apiClient().e2eeRecord()
    } catch (error) {
      if (!status404(error)) return undefined
      accountRecord.value ??= {}
      return {}
    }
    try {
      const opened = await call<{ json: string }>('openAccountRecord', fromBase64(stored.record))
      accountRecord.value = parseRecord(opened.json)
      return accountRecord.value
    } catch {
      // An older record than one this device opened, or another identity's: not written over.
      return undefined
    }
  }

  /**
   * The verification marks this device changed since it last wrote the record, kept in this
   * browser so that a reload does not lose them. Only these override the record's marks, so a
   * device that never verified someone does not remove another device's mark.
   */
  const marksKey = () => `ircord.${auth.account?.id}.e2ee-mark-changes`
  const markChanges = () =>
    noteFor<MarkChange[]>(
      readLocal(marksKey(), (v) => v),
      info.value.deviceId,
      [],
    ).filter((m) => typeof m?.account === 'string' && typeof m.at === 'number')
  const saveMarks = (value: MarkChange[]) =>
    writeLocal(marksKey(), { device: info.value.deviceId, value })
  async function noteMark(account: string) {
    const pin = await call<{ identityKey: Uint8Array; verified: boolean } | undefined>(
      'pin',
      account,
    ).catch(() => undefined)
    if (!pin) return
    const change = {
      account,
      identityKey: toBase64(pin.identityKey),
      verified: pin.verified,
      at: Date.now(),
    }
    saveMarks([...markChanges().filter((m) => !sameAccount(m.account, account)), change])
    scheduleRecord()
  }
  /** All of this device's marks, for a record that does not exist yet. */
  async function allMarks(): Promise<MarkChange[]> {
    const peers = new Set<string>([
      ...Object.values(conversations).flatMap((c) => (c.peer ? [c.peer] : [])),
      ...Object.keys(pins),
    ])
    const out: MarkChange[] = []
    for (const peer of peers) {
      const pin = await call<{ identityKey: Uint8Array; verified: boolean } | undefined>(
        'pin',
        peer,
      ).catch(() => undefined)
      if (pin?.verified)
        out.push({ account: peer, identityKey: toBase64(pin.identityKey), verified: true, at: 0 })
    }
    return out
  }

  /** The record no longer fits the core's limit even after pruning: Settings says so. */
  const recordTooLarge = ref(false)

  /**
   * Writes the account record (wire.md 12.4) when a passkey can add devices: what a code approval
   * hands over, for a device that has no approver. Merges this device's changes into the server's
   * record (mergeRecord) and writes it with the next counter; when another device wrote first, it
   * reads, merges and writes again. Runs inside `flow`.
   */
  async function writeRecord(devices: RecordDevice[] = [], force = false) {
    if (!ready.value || !info.value.holdsIdentity) return
    if (!force && !wraps.value?.passkeys.length) return
    const generation = directory.value?.identity?.generation
    if (!generation) return
    const self = ownEntry()
    const changes = markChanges()
    for (let attempt = 0; attempt < 3; attempt++) {
      const server = await readRecord()
      if (!server) return
      const fresh = !Object.keys(server).length
      const extra = [...devices]
      if (self && !recordDevices(server).some((d) => d.deviceId === self.deviceId)) extra.push(self)
      const merged = mergeRecord(server, {
        marks: fresh ? [...(await allMarks()), ...changes] : changes,
        conversations: Object.values(conversations).map((c) => toRaw(c)),
        devices: extra,
        current: directory.value?.devices.map((d) => d.deviceId),
        now: Date.now(),
      })
      if (!fresh && sameRecord(merged, server)) {
        clearMarks(changes)
        return
      }
      const json = JSON.stringify(merged)
      recordTooLarge.value = new TextEncoder().encode(json).length > RECORD_MAX_BYTES
      if (recordTooLarge.value) {
        console.warn('The account record is too large to write.')
        return
      }
      const sealed = await call<Uint8Array>('sealAccountRecord', json)
      try {
        const stored = await apiClient().e2eePutRecord({
          generation,
          counter: encodedCounter(sealed),
          record: toBase64(sealed),
        })
        // The counter is remembered only from a record opened as the server's.
        const opened = await call<{ json: string }>('openAccountRecord', fromBase64(stored.record))
        accountRecord.value = parseRecord(opened.json)
        clearMarks(changes)
        return
      } catch (error) {
        if (!status409(error)) throw error
      }
    }
  }
  /** Forgets the mark changes a write carried; newer ones made meanwhile stay. */
  function clearMarks(written: MarkChange[]) {
    saveMarks(
      markChanges().filter(
        (m) => !written.some((w) => sameAccount(w.account, m.account) && w.at === m.at),
      ),
    )
  }
  /** Writes the record a little later: marks and encrypted conversations changed. */
  let recordTimer: ReturnType<typeof setTimeout> | undefined
  function scheduleRecord() {
    if (!wraps.value?.passkeys.length || !info.value.holdsIdentity) return
    clearTimeout(recordTimer)
    recordTimer = setTimeout(() => {
      recordTimer = undefined
      void flow(() => writeRecord()).catch(() => {})
    }, 3000)
  }

  /** How a device of this account was added, as the account record says. */
  function addedWith(deviceId: string) {
    return recordDevices(accountRecord.value ?? {}).find((d) => d.deviceId === deviceId)
  }

  /**
   * Notices a device of this account that this device did not add (wire.md 12.4): it shows a
   * notice until dismissed and raises a system notification. The first time this device looks,
   * it only learns the devices there are.
   */
  const knownKey = () => `ircord.${auth.account?.id}.e2ee-known-devices`
  const noticesKey = () => `ircord.${auth.account?.id}.e2ee-device-notices`
  const readKnown = () =>
    readLocal(knownKey(), (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null))
  /**
   * A device this device added itself, so it raises no notice. Before this device's first look
   * there is no list yet; that look learns every device there is.
   */
  function knowDevice(deviceId: string) {
    const known = readKnown()
    if (known && !known.includes(deviceId)) writeLocal(knownKey(), [...known, deviceId])
  }
  function noteNewDevices(own: Directory) {
    deviceNotices.value = readLocal(noticesKey(), (v) =>
      Array.isArray(v) ? (v as DeviceNotice[]) : [],
    )
    const known = readKnown()
    const ids = own.devices.map((d) => d.deviceId)
    if (!known) {
      writeLocal(knownKey(), ids)
      return
    }
    const fresh = own.devices.filter(
      (d) => !known.includes(d.deviceId) && d.deviceId !== info.value.deviceId,
    )
    writeLocal(knownKey(), [...new Set([...known, ...ids])])
    if (!fresh.length) return
    const added = fresh.map((d) => ({
      deviceId: d.deviceId,
      label: d.label || d.deviceId.slice(0, 8),
      at: Date.parse(d.createdAt) || Date.now(),
    }))
    deviceNotices.value = [
      ...deviceNotices.value.filter((n) => !added.some((a) => a.deviceId === n.deviceId)),
      ...added,
    ]
    writeLocal(noticesKey(), deviceNotices.value)
    void readRecord()
      .catch(() => {})
      .then(() => {
        for (const notice of added) void alertDevice(notice)
      })
  }
  /** The words of a device notice, with the passkey's name when the record names one. */
  function deviceNoticeText(notice: DeviceNotice) {
    const entry = addedWith(notice.deviceId)
    const when = new Date(notice.at).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
    const values = { device: notice.label, when, passkey: entry?.passkey ?? '' }
    if (entry?.added === 'passkey' && entry.passkey) return t('encryption.added.passkey', values)
    if (entry?.added === 'code') return t('encryption.added.code', values)
    return t('encryption.added.unknown', values)
  }
  async function alertDevice(notice: DeviceNotice) {
    const platform = usePlatform()
    if ((await platform.notifications.getPermission()) !== 'granted') return
    await platform.notifications
      .show({
        title: t('encryption.added.title'),
        body: deviceNoticeText(notice),
        icon: '/icons/icon-192.png',
        silent: false,
      })
      .catch(() => {})
  }
  function dismissDeviceNotice(deviceId: string) {
    deviceNotices.value = deviceNotices.value.filter((n) => n.deviceId !== deviceId)
    writeLocal(noticesKey(), deviceNotices.value)
  }

  /**
   * Lets a passkey add devices (wire.md 12.2): seals the identity key under the passkey's secret
   * and stores it for that passkey, then writes the account record. Needs the identity key.
   *
   * The server stores the wrap under `passkeyId` without reading it, so this checks afterwards
   * that the server names the secret's credential for that passkey; on a mismatch the wrap is
   * removed again, since that passkey's prompt could never open it and removing the passkey
   * that made it would not remove it.
   */
  async function enablePasskey(passkeyId: string, secret: PasskeySecret) {
    if (!ready.value || !info.value.holdsIdentity) throw new Error(t('encryption.passkey.needsKey'))
    const generation = (await apiClient().e2eeOwnDirectory()).identity?.generation
    if (!generation) throw new Error(t('encryption.passkey.needsKey'))
    const wrap = await call<Uint8Array>('sealPasskeyWrap', secret.credentialId, secret.prf)
    await apiClient().e2eePutPasskeyWrap(passkeyId, { generation, wrap: toBase64(wrap) })
    // A failed read proves nothing either way: the wrap stays, and the person tries again.
    const list = await apiClient()
      .e2eePasskeyWraps()
      .catch(() => undefined)
    if (!list) {
      void refreshWraps()
      throw new Error(t('encryption.passkey.checkFailed'))
    }
    wraps.value = list
    const stored = list.passkeys.find((p) => p.passkeyId === passkeyId)
    if (!stored || !sameBytes(fromBase64(stored.credentialId), secret.credentialId)) {
      await apiClient()
        .e2eeDeletePasskeyWrap(passkeyId)
        .catch(() => {})
      await refreshWraps()
      throw new Error(t('encryption.passkey.whichPasskey'))
    }
    offerPasskey(false)
    await flow(() => writeRecord([], true)).catch(() => {})
  }

  /** Stops a passkey adding devices. Devices it added keep their keys. */
  async function disablePasskey(passkeyId: string) {
    if ((wraps.value?.passkeys ?? []).every((p) => p.passkeyId === passkeyId)) expectWrapsGone()
    await apiClient()
      .e2eeDeletePasskeyWrap(passkeyId)
      .catch((error) => {
        if (!status404(error)) throw error
      })
    await refreshWraps()
  }

  /** The person is removing a passkey: its wrap goes with it, which is no cause for a notice. */
  function forgetPasskey(passkeyId: string) {
    if ((wraps.value?.passkeys ?? []).every((p) => p.passkeyId === passkeyId)) expectWrapsGone()
  }

  /** A passkey sign-in on this browser kept a secret that can add it: no second prompt then. */
  const signInSecret = computed(
    () =>
      phase.value === 'needs-approval' &&
      !!wraps.value?.passkeys.length &&
      !!heldSecret(auth.account?.id, wrappedCredentials()),
  )

  /** Why adding with a passkey failed, in words; a closed prompt has none. */
  function passkeyFailure(error: unknown) {
    if (error instanceof NoPasskeySecret) return t('encryption.passkey.noResultHere')
    if (error instanceof E2eeError && error.code === 'passkey')
      return t('encryption.passkey.wrongAccount')
    return error instanceof Error ? error.message : String(error)
  }

  /**
   * Adds this browser to encrypted chats with a passkey (wire.md 12.3): asks one of the passkeys
   * that can add devices for its secret, with a challenge of this page's own, unless a passkey
   * sign-in just now kept one; opens that passkey's wrap and certifies this device itself.
   */
  async function addWithPasskey(useSignIn = false) {
    const list = await refreshWraps()
    if (!list?.passkeys.length) throw new Error(t('encryption.passkey.noneOn'))
    const ids = list.passkeys.map((p) => fromBase64(p.credentialId))
    const secret =
      (useSignIn && takeSecret(auth.account?.id, ids)) ||
      (await askPasskeySecret({ rpId: list.rpId, credentialIds: ids }))
    const entry = wrapOf(secret)
    if (!entry) throw new Error(t('encryption.passkey.wrongAccount'))
    const { wrap } = await apiClient().e2eePasskeyWrap(entry.passkeyId)
    await unlockFrom(fromBase64(wrap), entry.name, (w, key) =>
      info.value.device
        ? call<E2eeStatus>('unlockWithPasskey', w, secret.prf, key)
        : call<E2eeStatus>('createFromPasskey', account.value, w, secret.prf, key),
    )
  }

  /**
   * The desktop shell reaches passkeys only through the system browser (docs/desktop-sign-in.md):
   * the page there seals the passkey's secret to a one-time key that this app's worker holds, and
   * the worker opens the wrap with it. The secret never leaves the core.
   */
  const desktopUnlock = computed(() => usePlatform().passkeyUnlock)
  async function addWithDesktopPasskey() {
    const bridge = desktopUnlock.value
    if (!bridge) throw new Error(t('encryption.passkey.unsupported'))
    const list = await refreshWraps()
    if (!list?.passkeys.length) throw new Error(t('encryption.passkey.noneOn'))
    const publicKey = await call<Uint8Array>('handoffKey')
    let sealed: string
    try {
      sealed = await bridge.start(toBase64Url(publicKey), list.rpId)
    } catch (error) {
      await call('dropHandoff').catch(() => {})
      throw error
    }
    const credentialId = await call<Uint8Array>('openHandoff', fromBase64(sealed))
    const entry = wrapOf({ credentialId })
    if (!entry) {
      await call('dropHandoff').catch(() => {})
      throw new Error(t('encryption.passkey.wrongAccount'))
    }
    const { wrap } = await apiClient().e2eePasskeyWrap(entry.passkeyId)
    await unlockFrom(fromBase64(wrap), entry.name, (w, key) =>
      info.value.device
        ? call<E2eeStatus>('unlockWithHandoff', w, key)
        : call<E2eeStatus>('createFromHandoff', account.value, w, key),
    )
  }

  /**
   * Opens a wrap with `open` and finishes as an approved device does: publishes this device and a
   * device list that adds it, takes the verified identities and encrypted conversations from the
   * account record, and notes in the record that a passkey added it. The account's other devices,
   * or the people it chats with, let it into each conversation (wire.md 7.4.5).
   */
  async function unlockFrom(
    wrap: Uint8Array,
    passkeyName: string,
    open: (wrap: Uint8Array, identityKey: Uint8Array) => Promise<E2eeStatus>,
  ) {
    await flow(async () => {
      const own = await apiClient().e2eeOwnDirectory()
      if (!own.identity) throw new Error(t('encryption.passkey.wrongAccount'))
      info.value = await open(wrap, fromBase64(own.identity.identityKey))
      noteAddedWith('passkey', passkeyName)
      await registerDevice()
      const record = await readRecord()
      if (record) {
        const { conversations: list, ...rest } = record
        await applyHandover({ ...rest, conversations: list, letIn: true })
      }
    })
    addedWithPasskey.value = true
    client?.announce('device')
    client?.announce('conversations')
    await settle()
    await flow(() => writeRecord()).catch(() => {})
  }

  /**
   * The rule for letting a device into conversations (wire.md 7.4.5): when an account's newest
   * signed device list names a device that a conversation lacks, the account's own devices add it
   * at once; the other person in a direct chat, or an admin in a group, after a minute. Only a
   * device the checked list names is added: the core checks its key package under the pinned
   * identity key, and the package's own certificate must name that device (`pickClaimed`). Runs
   * inside `flow`.
   */
  const letIn: LetInState = { since: new Map(), failed: new Map() }
  const listsRead = new Map<string, { at: number; outcome: ListOutcome }>()
  /**
   * What an account's newest signed device list says about which of its devices may be added
   * (`listOutcome`). The account's own list is read once per sync pass; another account's
   * directory may come over IRC from its server, so it is read every few minutes, or at once
   * when the server says the account changed. A directory that did not answer is asked again
   * next time.
   */
  async function listedDevices(person: string): Promise<ListOutcome> {
    const key = person.toLowerCase()
    const own = sameAccount(person, account.value)
    const cached = listsRead.get(key)
    if (cached && Date.now() - cached.at < (own ? 30_000 : 3 * 60_000)) return cached.outcome
    const dir = own
      ? await apiClient()
          .e2eeOwnDirectory()
          .catch(() => undefined)
      : await apiClient()
          .e2eeAccount(person)
          .catch(() => undefined)
    const checked = dir?.deviceList
      ? await call<CheckedList>('checkDeviceList', fromBase64(dir.deviceList.list)).catch(
          () => undefined,
        )
      : undefined
    const outcome = listOutcome({
      account: person,
      answered: !!dir,
      carried: !!dir?.deviceList,
      checked,
      seenBefore: own ? sawList() : sawListOf(person),
    })
    if ('list' in outcome) {
      if (own) noteChecked([...outcome.list.devices])
      else noteListOf(person)
    }
    if (dir) listsRead.set(key, { at: Date.now(), outcome })
    return outcome
  }
  /**
   * The other accounts whose device list this device checked, so that a directory without one
   * is withholding it (`listOutcome`). Kept for this device only; an account that started fresh
   * is forgotten, since its new identity key signs a new list.
   */
  const listsSeenKey = () => `ircord.${auth.account?.id}.e2ee-lists-seen`
  const listsSeen = (): string[] => {
    const value = noteFor<unknown>(
      readLocal(listsSeenKey(), (v) => v),
      info.value.deviceId,
      [],
    )
    return Array.isArray(value) ? value.filter((a) => typeof a === 'string') : []
  }
  const saveListsSeen = (value: string[]) =>
    writeLocal(listsSeenKey(), { device: info.value.deviceId, value })
  const sawListOf = (person: string) => listsSeen().includes(fold(person))
  function noteListOf(person: string) {
    if (!sawListOf(person)) saveListsSeen([...listsSeen(), fold(person)])
  }
  function forgetListOf(person: string) {
    listsRead.delete(fold(person))
    saveListsSeen(listsSeen().filter((a) => a !== fold(person)))
  }

  /**
   * The key packages of `person`'s claim to add, and the devices to pass the core as expected
   * (see `pickKeyPackages`): the core names the device of each package from its own certificate,
   * and only those that `person`'s checked device list names are kept. `want` narrows the
   * devices. With `fresh`, the list is read again, such as after `person` started fresh.
   * `refused` says that their list could not be trusted, so nothing is kept.
   */
  async function pickClaimed(
    person: string,
    items: readonly { keyPackage: string }[],
    want?: (deviceId: string) => boolean,
    fresh = false,
  ) {
    if (fresh) listsRead.delete(person.toLowerCase())
    const list = await listedDevices(person)
    const packages = items.map((i) => fromBase64(i.keyPackage))
    const named =
      items.length && !('refused' in list)
        ? await call<(DeviceRef | null)[]>('keyPackageDevices', packages)
        : []
    const picked = pickKeyPackages({ account: person, items: packages, named, list, want })
    return {
      packages: picked.items,
      devices: picked.devices,
      expected: picked.expected,
      refused: 'refused' in list,
    }
  }
  /**
   * The error for `person` when no key package of theirs can be added: their device list could
   * not be checked, or they have no keys to claim.
   */
  function nothingToAdd(person: string, name: string, picked: { refused: boolean }) {
    return new Error(
      picked.refused
        ? t('encryption.blocked.listUnchecked', { name })
        : keysMissingText(person, name),
    )
  }
  async function letInListedDevices(dms: { groupId: string; peer: string }[]) {
    if (!acrossServers.value) return
    const self = info.value.deviceId!
    // A fresh read of this account's own list for this pass, shared by every conversation.
    listsRead.delete(account.value.toLowerCase())
    const targets: { groupId: string; accounts: string[] }[] = []
    for (const dm of dms) targets.push({ groupId: dm.groupId, accounts: [account.value, dm.peer] })
    for (const [groupId, view] of Object.entries(groups)) {
      const others = isGroupAdmin(view, account.value)
        ? view.members.map((m) => m.account).filter((a) => !sameAccount(a, account.value))
        : []
      targets.push({ groupId, accounts: [account.value, ...others] })
    }
    for (const { groupId, accounts } of targets) {
      const c = chats[groupId]
      if ((c && c.state !== 'joined') || fellOut[groupId]) continue
      const members = await call<DeviceRef[]>('members', groupId).catch(() => undefined)
      if (!members) continue
      for (const person of accounts) {
        if (!person) continue
        const outcome = await listedDevices(person)
        // Only a device a checked list names is let in.
        if (!('list' in outcome)) continue
        const listed = outcome.list
        const own = sameAccount(person, account.value)
        const due = dueToLetIn(
          devicesToLetIn(members, listed.account, listed.devices, self),
          own,
          letIn,
          groupId,
          Date.now(),
        )
        if (!due.length) continue
        const claim = await apiClient()
          .e2eeClaim(person)
          .catch(() => undefined)
        // The device of each package is the one its certificate names, never the server's label.
        const picked = await pickClaimed(person, claim?.items ?? [], (id) =>
          due.some((d) => d.deviceId === id),
        ).catch(() => undefined)
        let ok = false
        if (picked?.packages.length) {
          const make = () => call<Change>('addDevices', groupId, picked.packages, picked.expected)
          ok = await commitChange(groupId, make, picked.devices).catch(() => false)
        }
        // A failed add, or a device with no key package to claim, waits before the next try.
        letInDone(letIn, groupId, due, ok, Date.now())
      }
    }
  }

  /** Whether this device waits for a member to let it into a conversation (wire.md 7.4.5). */
  function waitingToLetIn(conversationId: string) {
    const record = conversations[conversationId]
    if (!ready.value || !record?.on || !record.letIn) return false
    if (Date.now() - record.letIn >= LET_IN_WAIT) return false
    return record.kind === 'group' ? !groups[record.groupId] : !groupPeers[record.groupId]
  }

  /** Whether a direct chat waited long enough that the person may start a new one instead. */
  function canStartOver(conversationId: string) {
    const record = conversations[conversationId]
    return (
      waitingToLetIn(conversationId) &&
      record?.kind !== 'group' &&
      Date.now() - (record?.letIn ?? 0) >= LET_IN_OFFER
    )
  }
  /** Stops waiting to be let into a direct chat and starts a new encrypted chat in its place. */
  async function startOver(conversationId: string) {
    const record = conversations[conversationId]
    const c = chat.data?.conversations.find((x) => x.id === conversationId)
    if (!record || !c) return
    const { letIn: _letIn, ...rest } = toRaw(record)
    await saveConversation(rest)
    await start(c)
  }

  /** Removes another device of this account from encryption. */
  async function removeDevice(deviceId: string) {
    forgetApproval(deviceId)
    await apiClient().e2eeDeleteDevice(deviceId)
    await flow(async () => {
      await removeSignedOutDevices(await call<{ groupId: string }[]>('coreConversations'))
      await publishDeviceList().catch(() => {})
    })
  }

  /**
   * Starts fresh: a new identity for the account. Other devices lose their approval, peers see a
   * warning, and earlier encrypted messages stay readable only where they were already read.
   */
  async function startFresh() {
    await flow(async () => {
      for (const id of Object.keys(conversations)) delete conversations[id]
      info.value = await call<E2eeStatus>('dropDevice')
      info.value = await call<E2eeStatus>('createAccount', account.value)
      // The backend drops the old identity's passkey wraps and record with it.
      expectWrapsGone()
      await apiClient().e2eePublishIdentity(toBase64(info.value.identityKey!), true)
      noteAddedWith('first')
      accountRecord.value = undefined
      await registerDevice()
      offerPasskey(true)
    })
    serverChecked.clear()
    client?.announce('all')
    await settle()
    if (chat.activeId) await open(chat.activeId)
  }

  /** Signing out: removes this device from the directory and deletes its keys and history. */
  async function signOut() {
    if (!client || !auth.account) return
    // A record write still waiting would go with this device's keys: a device that a passkey
    // adds later would miss the chats and marks it carried.
    if (recordTimer) {
      clearTimeout(recordTimer)
      recordTimer = undefined
      await flow(() => writeRecord()).catch(() => {})
    }
    if (info.value.deviceId && info.value.certified)
      await apiClient()
        .e2eeDeleteDevice(info.value.deviceId)
        .catch(() => {})
    await call('wipe', auth.account.id).catch(() => {})
    client.stop()
    client = undefined
  }

  /** Signing out of the only device that can read encrypted chats loses them for good. */
  const lastDevice = computed(
    () =>
      ready.value &&
      Object.keys(conversations).length > 0 &&
      (directory.value?.devices.length ?? 0) <= 1,
  )

  watch(
    () => [enabled.value, account.value, auth.account?.id] as const,
    ([on, name]) => {
      if (on && !booted) void boot()
      else if (on && name && phase.value === 'waiting') void settle().catch(() => {})
    },
    { immediate: true },
  )
  watch(
    () => chat.activeId,
    (id) => {
      if (id && (conversations[id] || chat.active?.kind === 'direct')) void open(id)
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    clearInterval(syncTimer)
    client?.stop()
  })

  return {
    phase,
    failure,
    info,
    directory,
    conversations,
    notices,
    pins,
    panel,
    retries,
    enabled,
    ready,
    account,
    homeNetwork,
    lastDevice,
    peerKeys,
    chats,
    groups,
    groupEvents,
    fellOut,
    groupDialog,
    acrossServers,
    groupsAvailable,
    invitations,
    groupOf: computed(() => groupOf),
    isGroupChannel: computed(() => isGroupChannel),
    groupLockFor: computed(() => groupLockFor),
    groupEventMessages: computed(() => groupEventMessages),
    memberIdFor,
    createGroup,
    joinInvitation,
    declineInvitation,
    addPeople,
    cancelPending,
    canAddPending: computed(() => canAddPending),
    removePerson,
    setAdmin,
    handOver,
    letBackIn,
    leaveGroup,
    changed,
    isEncrypted: computed(() => isEncrypted),
    present: computed(() => present),
    startBlocker: computed(() => startBlocker),
    personBlocker: computed(() => personBlocker),
    accountBlocker: computed(() => accountBlocker),
    sendPause: computed(() => sendPause),
    checkPeerKeys,
    resolvePeer,
    peerOf: computed(() => peerOf),
    start,
    turnOff,
    sendMessage,
    react,
    edit,
    ingest,
    resolve,
    forget,
    search,
    securityCode,
    setVerified,
    acceptReset,
    requestApproval,
    waitingApprovals,
    approve,
    removeDevice,
    wraps,
    accountRecord,
    deviceNotices,
    addedWithPasskey,
    passkeysVanished,
    passkeyOffer,
    offerPasskey,
    refreshWraps,
    readRecord,
    enablePasskey,
    disablePasskey,
    forgetPasskey,
    addWithPasskey,
    addWithDesktopPasskey,
    desktopUnlock,
    signInSecret,
    passkeyFailure,
    addedWith: computed(() => addedWith),
    deviceNoticeText: computed(() => deviceNoticeText),
    dismissDeviceNotice,
    waitingToLetIn: computed(() => waitingToLetIn),
    canStartOver: computed(() => canStartOver),
    startOver,
    recordTooLarge,
    startFresh,
    signOut,
    sync,
    settle,
  }
})

if (import.meta.hot) import.meta.hot.accept(acceptHMRUpdate(useE2eeStore, import.meta.hot))
