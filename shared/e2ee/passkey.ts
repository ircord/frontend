/**
 * Adding a device to encrypted chats with a passkey (ircord/issues#236; docs/wire.md section 12 in
 * ircord/e2ee): the account record's JSON, how a device merges it, the counters of the signed
 * objects it uploads, and which devices a member lets into a conversation. Everything here is
 * pure, so it is unit tested without the core.
 */
import type { ConversationRecord } from './types'
import { sameAccount, type DeviceRef } from './group'

/** How a device of the account was added (wire.md 12.4). */
export type AddedWith = 'first' | 'code' | 'passkey'

export interface RecordDevice {
  /** The device ID, 32 hex digits. */
  deviceId: string
  added: AddedWith
  /** The passkey's name, when it was one. */
  passkey?: string
  /** Milliseconds since 1970. */
  at: number
  [field: string]: unknown
}

export interface RecordVerified {
  account: string
  identityKey: string
  [field: string]: unknown
}

/** The account record's JSON. Fields this client does not know are kept when it rewrites it. */
export interface AccountRecordJson {
  verified?: RecordVerified[]
  /** Marks a device removed, with when, so an older "verified" does not bring them back. */
  unverified?: RecordVerified[]
  conversations?: (Partial<ConversationRecord> & Record<string, unknown>)[]
  devices?: RecordDevice[]
  [field: string]: unknown
}

/** The largest record JSON the core seals: 65,536 bytes of UTF-8. */
export const RECORD_MAX_BYTES = 65_536

/** Reads a record's JSON text; anything but an object reads as an empty record. */
export function parseRecord(json: string | undefined): AccountRecordJson {
  if (!json) return {}
  try {
    const value = JSON.parse(json)
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
const isDevice = (d: unknown): d is RecordDevice =>
  !!d &&
  typeof d === 'object' &&
  /^[0-9a-f]{32}$/.test(String((d as RecordDevice).deviceId)) &&
  ['first', 'code', 'passkey'].includes(String((d as RecordDevice).added))

/** The record's device entries that are well formed. */
export const recordDevices = (record: AccountRecordJson) =>
  list<unknown>(record.devices).filter(isDevice)

/** A verification mark this device set or removed, for the record. */
export interface MarkChange {
  account: string
  identityKey: string
  verified: boolean
  /** When the person changed it, in milliseconds. */
  at: number
}

/**
 * What this device has to merge into the record: the verification marks it changed since its last
 * write (all its marks when the record is new), its encrypted conversations, and devices to note.
 */
export interface RecordUpdate {
  marks: MarkChange[]
  conversations: ConversationRecord[]
  devices?: RecordDevice[]
  /** Devices the account has now: entries of other devices are dropped. */
  current?: readonly string[]
  /** Now, in milliseconds: conversations turned off long ago are dropped. */
  now?: number
}

/** How long the record keeps a conversation that was turned off. */
export const RECORD_OFF_KEEP = 30 * 24 * 60 * 60_000

const atOf = (value: unknown) => {
  const at = (value as { at?: unknown } | undefined)?.at
  return typeof at === 'number' ? at : 0
}

/**
 * Merges this device's changes into the server's record, keeping fields this client does not
 * know (wire.md 12.4).
 *
 * - Marks: only what this device changed counts, and per account the newest of the record's mark,
 *   the record's removal and this device's change wins. A removed mark stays in the record as a
 *   removal (`unverified`, a field older readers ignore), so another device's older "verified"
 *   does not bring it back. A device that never changed a mark does not touch it.
 * - Conversations: this device's record wins unless the server's is newer by `at`.
 * - Devices: entries are added or updated, and with `current` those of devices the account no
 *   longer has are dropped. With `now`, conversations turned off and removals of marks more than
 *   RECORD_OFF_KEEP old are dropped, so the record does not only grow.
 */
export function mergeRecord(server: AccountRecordJson, update: RecordUpdate): AccountRecordJson {
  type Entry = { mark: RecordVerified; verified: boolean; at: number; mine: boolean }
  const newest = new Map<string, Entry>()
  const offer = (account: string, entry: Entry) => {
    const key = account.toLowerCase()
    const held = newest.get(key)
    // On equal times this device's change wins: it is the one being written.
    if (!held || entry.at > held.at || (entry.at === held.at && entry.mine)) newest.set(key, entry)
  }
  const valid = (v: RecordVerified | undefined): v is RecordVerified =>
    typeof v?.account === 'string' && typeof v.identityKey === 'string'
  for (const v of list<RecordVerified>(server.verified).filter(valid))
    offer(v.account, { mark: v, verified: true, at: atOf(v), mine: false })
  for (const v of list<RecordVerified>(server.unverified).filter(valid))
    offer(v.account, { mark: v, verified: false, at: atOf(v), mine: false })
  for (const m of update.marks) {
    const old = newest.get(m.account.toLowerCase())?.mark
    offer(m.account, {
      mark: { ...old, account: m.account, identityKey: m.identityKey, at: m.at },
      verified: m.verified,
      at: m.at,
      mine: true,
    })
  }
  const entries = [...newest.values()]
  const verified = entries.filter((e) => e.verified).map((e) => e.mark)
  const unverified = entries
    .filter((e) => !e.verified)
    .filter((e) => update.now === undefined || update.now - e.at < RECORD_OFF_KEEP)
    .map((e) => e.mark)

  const serverConversations = list<Record<string, unknown>>(server.conversations).filter(
    (c) => typeof c?.conversationId === 'string',
  )
  const merged = new Map(serverConversations.map((c) => [c.conversationId as string, c]))
  for (const c of update.conversations) {
    const old = merged.get(c.conversationId)
    if (old && atOf(old) > (c.at ?? 0)) continue
    // Pending invitations stay on the creator's devices, and whether this device waits to be let
    // in is its own; the record carries the rest.
    const { pending: _pending, letIn: _letIn, ...rest } = c
    merged.set(c.conversationId, { ...old, ...rest })
  }
  const now = update.now
  const conversations = [...merged.values()].filter(
    (c) => now === undefined || c.on !== false || now - atOf(c) < RECORD_OFF_KEEP,
  )

  const devices = new Map(recordDevices(server).map((d) => [d.deviceId, d]))
  for (const d of update.devices ?? [])
    devices.set(d.deviceId, { ...devices.get(d.deviceId), ...d })
  const current = update.current && new Set(update.current.map((d) => d.toLowerCase()))
  return {
    ...server,
    verified,
    unverified,
    conversations,
    devices: [...devices.values()].filter((d) => !current || current.has(d.deviceId)),
  }
}

/** Whether two records say the same, so an unchanged one is not written again. */
export const sameRecord = (a: AccountRecordJson, b: AccountRecordJson) =>
  JSON.stringify(a) === JSON.stringify(b)

/**
 * The counter of a signed device list or an account record as encoded: after the version byte,
 * the account (a length byte and its bytes) and the 32-byte identity key, a big-endian uint64.
 * Both upload routes take it beside the bytes.
 */
export function encodedCounter(bytes: Uint8Array) {
  const at = 2 + (bytes[1] ?? 0) + 32
  if (bytes.length < at + 8) throw new Error('too short for a counter')
  const view = new DataView(bytes.buffer, bytes.byteOffset + at, 8)
  const counter = view.getBigUint64(0)
  if (counter > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('counter out of range')
  return Number(counter)
}

/**
 * The devices a device holding the identity key signs into the account's next device list
 * (wire.md 3.3), or undefined when it signs none.
 *
 * The list follows the newest list this device checked, never the server's directory alone: a
 * signed-out device keeps a valid certificate, so a server that lists it in the directory again
 * must not get it back into the signed list, which members trust to let devices into
 * conversations (7.4.5). From the checked list it drops what the directory no longer has (a
 * device signed out), and it adds only this device when no list named it yet (a device that just
 * added itself, 12.3) and devices this device approved itself.
 *
 * - `checked`: the devices of the newest list this device checked, or undefined when the server
 *   shows none.
 * - `seenList`: this device checked a list of the account before. Then a missing list is the
 *   server withholding it, and nothing is signed. Only an account that never had a list starts
 *   one from the directory.
 * - `wasListed`: a list named this device before; one that no longer does signed it out.
 */
export function nextDeviceList(input: {
  checked?: readonly string[]
  directory: readonly string[]
  self: string
  seenList: boolean
  wasListed: boolean
  approved: readonly string[]
}): string[] | undefined {
  const fold = (ids: readonly string[]) => ids.map((d) => d.toLowerCase())
  const directory = new Set(fold(input.directory))
  const self = input.self.toLowerCase()
  if (!directory.has(self)) return undefined
  let base: string[]
  if (input.checked) {
    const checked = fold(input.checked)
    if (!checked.includes(self) && input.wasListed) return undefined
    base = [...checked, self]
  } else {
    if (input.seenList) return undefined
    base = [...directory]
  }
  const next = new Set([...base, ...fold(input.approved)].filter((d) => directory.has(d)))
  return [...next].sort()
}

/**
 * The arguments of nextDeviceList from what a device has at hand: the server's list after this
 * device checked it (undefined when there is none, or it did not check), the server's directory,
 * and what this browser remembers. The directory only ever bounds the list; it never stands in
 * for the checked list.
 *
 * A device from before this browser remembered seeing lists has no such note. When it was
 * registered and the directory names other devices too, the account had a list then, so a
 * missing one now is withheld, not new.
 */
export function deviceListInputs(input: {
  checked?: readonly string[]
  directory: readonly string[]
  self: string
  local: {
    sawList: boolean
    wasListed: boolean
    wasRegistered: boolean
    approved: readonly string[]
  }
}): Parameters<typeof nextDeviceList>[0] {
  const self = input.self.toLowerCase()
  const others = input.directory.some((d) => d.toLowerCase() !== self)
  return {
    checked: input.checked,
    directory: input.directory,
    self: input.self,
    seenList: input.local.sawList || (input.local.wasRegistered && others),
    wasListed: input.local.wasListed,
    approved: input.local.approved,
  }
}

/** How long this device vouches for a device it approved that no list names yet. */
export const APPROVED_KEEP = 24 * 60 * 60_000

/** A note this browser keeps for one device of the account only. */
export interface DeviceNote<T> {
  device: string
  value: T
}
/** The note's value when it belongs to `device`, otherwise `fallback`. */
export function noteFor<T>(note: unknown, device: string | undefined, fallback: T): T {
  const n = note as DeviceNote<T> | null | undefined
  return n && typeof n === 'object' && device && n.device === device ? n.value : fallback
}

/** Approvals still waiting to be listed: fresh ones only, without those a list named. */
export function pendingApprovals(
  approved: readonly { deviceId: string; at: number }[],
  now: number,
  named: ReadonlySet<string> = new Set(),
) {
  return approved.filter(
    (a) =>
      typeof a?.deviceId === 'string' &&
      typeof a.at === 'number' &&
      now - a.at < APPROVED_KEEP &&
      !named.has(a.deviceId.toLowerCase()),
  )
}

/**
 * The devices of `account` that its newest signed device list names and a conversation lacks
 * (wire.md 7.4.5). `self` is this device, which never adds itself.
 */
export function devicesToLetIn(
  members: readonly DeviceRef[],
  account: string,
  listed: readonly string[],
  self: string,
): DeviceRef[] {
  const present = new Set(
    members.filter((m) => sameAccount(m.account, account)).map((m) => m.deviceId.toLowerCase()),
  )
  return [...new Set(listed.map((d) => d.toLowerCase()))]
    .filter((d) => d !== self.toLowerCase() && !present.has(d))
    .map((deviceId) => ({ account, deviceId }))
}

/** How long another account's member waits for the account's own devices to let a device in. */
export const LET_IN_GRACE = 60_000

/** How long a member waits before trying again to let in a device it failed to add. */
export const LET_IN_BACKOFF = 10 * 60_000

/** What a member remembers about devices waiting to be let in, by conversation and device. */
export interface LetInState {
  /** When each device was first seen waiting. */
  since: Map<string, number>
  /** Until when a device that could not be added is left alone. */
  failed: Map<string, number>
}

const letInKey = (scope: string, d: DeviceRef) =>
  `${scope}:${d.account.toLowerCase()}:${d.deviceId.toLowerCase()}`

/**
 * Which of the devices waiting to be let in this member adds now: the account's own devices add at
 * once; another account's member (a direct chat's other person, or a group admin) only after the
 * device waited `LET_IN_GRACE`. A device this member failed to add waits `LET_IN_BACKOFF`, so a
 * failing add does not claim key packages on every sync.
 */
export function dueToLetIn(
  waiting: readonly DeviceRef[],
  own: boolean,
  state: LetInState,
  scope: string,
  now: number,
) {
  return waiting.filter((d) => {
    const key = letInKey(scope, d)
    if ((state.failed.get(key) ?? 0) > now) return false
    if (own) return true
    const first = state.since.get(key) ?? now
    state.since.set(key, first)
    return now - first >= LET_IN_GRACE
  })
}

/** Records the outcome of adding devices: done ones are forgotten, failed ones back off. */
export function letInDone(
  state: LetInState,
  scope: string,
  devices: readonly DeviceRef[],
  ok: boolean,
  now: number,
) {
  for (const d of devices) {
    const key = letInKey(scope, d)
    if (ok) {
      state.since.delete(key)
      state.failed.delete(key)
    } else state.failed.set(key, now + LET_IN_BACKOFF)
  }
}
