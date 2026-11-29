/**
 * Adding a device to encrypted chats with a passkey (ircord/issues#236; docs/wire.md section 12 in
 * ircord/e2ee): the account record's JSON, how a device merges it, and the counter of the record
 * it uploads. Which devices join a conversation and what the device list says, the encryption
 * core decides (shared/e2ee/admission.ts). Everything here is pure, so it is unit tested without
 * the core.
 */
import type { ConversationRecord } from './types'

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
 * The counter of an account record (or a signed device list) as encoded: after the version byte,
 * the account (a length byte and its bytes) and the 32-byte identity key, a big-endian uint64.
 * The record's upload route takes it beside the bytes.
 */
export function encodedCounter(bytes: Uint8Array) {
  const at = 2 + (bytes[1] ?? 0) + 32
  if (bytes.length < at + 8) throw new Error('too short for a counter')
  const view = new DataView(bytes.buffer, bytes.byteOffset + at, 8)
  const counter = view.getBigUint64(0)
  if (counter > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('counter out of range')
  return Number(counter)
}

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
