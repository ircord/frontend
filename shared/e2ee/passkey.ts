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

/**
 * What this device knows, to merge into the record: its verification marks (an account it knows
 * and has not verified removes a mark), its encrypted conversations, and devices to note.
 */
export interface RecordUpdate {
  /** Every account this device has a pin for, with whether it verified it and the key. */
  pins: { account: string; identityKey: string; verified: boolean }[]
  conversations: ConversationRecord[]
  devices?: RecordDevice[]
}

/**
 * Merges this device's view into the server's record. This device's word counts for accounts and
 * conversations it knows; everything else in the record, including fields this client does not
 * know, stays.
 */
export function mergeRecord(server: AccountRecordJson, update: RecordUpdate): AccountRecordJson {
  const known = new Set(update.pins.map((p) => p.account.toLowerCase()))
  const verified: RecordVerified[] = [
    ...list<RecordVerified>(server.verified).filter(
      (v) => typeof v?.account === 'string' && !known.has(v.account.toLowerCase()),
    ),
    ...update.pins
      .filter((p) => p.verified)
      .map((p) => {
        const old = list<RecordVerified>(server.verified).find((v) =>
          sameAccount(v?.account, p.account),
        )
        return { ...old, account: p.account, identityKey: p.identityKey }
      }),
  ]
  const ours = new Map(update.conversations.map((c) => [c.conversationId, c]))
  const conversations = [
    ...list<Record<string, unknown>>(server.conversations).filter(
      (c) => typeof c?.conversationId === 'string' && !ours.has(c.conversationId),
    ),
    ...update.conversations.map((c) => {
      const old = list<Record<string, unknown>>(server.conversations).find(
        (o) => o?.conversationId === c.conversationId,
      )
      // Pending invitations stay on the creator's devices, and whether this device waits to be
      // let in is its own; the record carries the rest.
      const { pending: _pending, letIn: _letIn, ...rest } = c
      return { ...old, ...rest }
    }),
  ]
  const devices = new Map(recordDevices(server).map((d) => [d.deviceId, d]))
  for (const d of update.devices ?? [])
    devices.set(d.deviceId, { ...devices.get(d.deviceId), ...d })
  return { ...server, verified, conversations, devices: [...devices.values()] }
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

/**
 * Which of the devices waiting to be let in this member adds now: the account's own devices add at
 * once; another account's member (a direct chat's other person, or a group admin) only after the
 * device waited `LET_IN_GRACE`. `since` remembers when each was first seen waiting, by key.
 */
export function dueToLetIn(
  waiting: readonly DeviceRef[],
  own: boolean,
  since: Map<string, number>,
  scope: string,
  now: number,
) {
  return waiting.filter((d) => {
    if (own) return true
    const key = `${scope}:${d.account.toLowerCase()}:${d.deviceId}`
    const first = since.get(key) ?? now
    since.set(key, first)
    return now - first >= LET_IN_GRACE
  })
}
