import { fromBase64 } from './codec'
import type { DeviceRef } from './group'

/**
 * Which devices may join an encrypted conversation is decided in the encryption core, from the
 * server's answer about an account as it arrived (`admit`, wire.md 7.4.5). This module only puts
 * that answer together from the backend's JSON and reads what the core returns. The server's
 * device labels never go in: each device is the one its own certificate names.
 */

/** What a server returned about one account, for the core. `null` means it did not answer. */
export interface AccountAnswer {
  identityKey?: Uint8Array | null
  deviceList?: Uint8Array | null
  keyPackages?: Uint8Array[]
  /** This account only: the device certificates its directory shows. */
  certificates?: Uint8Array[]
}

/** Why the core did not take an account's device list. */
export type ListRefusal =
  | 'unanswered'
  | 'withheld'
  | 'older'
  | 'conflicting'
  | 'other-account'
  | 'invalid'
  | 'identity-changed'
  | 'unanchored'

export type ListState =
  | { state: 'checked'; counter: number }
  | { state: 'never-published' }
  | { state: 'refused'; reason: ListRefusal }

/** One conversation where an account's devices differ from its newest checked list. */
export interface Work {
  groupId: string
  /** Listed devices the conversation lacks, as hex IDs. */
  add: string[]
  /** Members the list no longer names. */
  remove: DeviceRef[]
  role: 'own' | 'peer' | 'admin' | 'member'
  /** This device adds now; the core times the wait for the account's own devices. */
  addDue: boolean
  removeDue: boolean
}

/** The core's decision about one account's devices. */
export interface Admission {
  account: string
  list: ListState
  identityChange?: { account: string; pinned: Uint8Array; presented: Uint8Array }
  devices: string[]
  ready: string[]
  held: { device?: DeviceRef; why: string }[]
  work: Work[]
}

const bytes = (value: string | undefined) => (value ? fromBase64(value) : null)

/** A person's directory entry (`GET /e2ee/accounts/{account}`), or `undefined` for no answer. */
export function directoryAnswer(
  dir: { identityKey?: string; deviceList?: { list: string } } | undefined,
): AccountAnswer | null {
  if (!dir) return null
  return { identityKey: bytes(dir.identityKey), deviceList: bytes(dir.deviceList?.list) }
}

/** This account's directory (`GET /e2ee/identity`): the list, and each device's certificate. */
export function ownDirectoryAnswer(
  own:
    | {
        identity?: { identityKey: string }
        deviceList?: { list: string }
        devices: readonly { certificate: string }[]
      }
    | undefined,
): AccountAnswer | null {
  if (!own) return null
  return {
    identityKey: bytes(own.identity?.identityKey),
    deviceList: bytes(own.deviceList?.list),
    certificates: own.devices.map((d) => fromBase64(d.certificate)),
  }
}

/** A key package claim (`POST /e2ee/accounts/{account}/key-packages/claim`). */
export function claimAnswer(
  claim:
    | {
        identityKey?: string
        deviceList?: { list: string }
        items: readonly { keyPackage: string }[]
      }
    | undefined,
): AccountAnswer | null {
  if (!claim) return null
  return {
    identityKey: bytes(claim.identityKey),
    deviceList: bytes(claim.deviceList?.list),
    keyPackages: claim.items.map((i) => fromBase64(i.keyPackage)),
  }
}

/**
 * Whether an account's new devices are on hold because its device list could not be verified:
 * every refusal holds back, except a server that did not answer (asked again on the next pass)
 * and an identity change (which has its own notice). A refusal the core adds later holds back too.
 */
export function holdsBack(list: ListState) {
  return (
    list.state === 'refused' && list.reason !== 'unanswered' && list.reason !== 'identity-changed'
  )
}

/**
 * Why nothing of an account could be added, from the core's `not-admitted` error: its list could
 * not be verified (`list`), it never published one (`unpublished`: the key directory alone is
 * never enough, so its devices wait until one of them runs a current IRCord), its server did not
 * answer (`unanswered`), or its devices offered no key package that may join (`keys`).
 */
export function notAdmittedReason(
  admissions: readonly Admission[] | undefined,
  account: string,
): 'list' | 'unpublished' | 'unanswered' | 'keys' {
  const a = admissions?.find((x) => x.account.toLowerCase() === account.toLowerCase())
  if (!a) return 'keys'
  if (a.list.state === 'refused') return a.list.reason === 'unanswered' ? 'unanswered' : 'list'
  if (a.list.state === 'never-published') return 'unpublished'
  return 'keys'
}

/** How long this device waits before trying again to add devices it failed to add. */
export const LET_IN_BACKOFF = 10 * 60_000

/**
 * Conversations where adding an account's devices failed, until when they are left alone, so a
 * failing add does not claim key packages on every sync.
 */
export class LetInBackoff {
  private until = new Map<string, number>()
  private key = (groupId: string, account: string) => `${groupId}:${account.toLowerCase()}`
  waiting(groupId: string, account: string, now: number) {
    return (this.until.get(this.key(groupId, account)) ?? 0) > now
  }
  done(groupId: string, account: string, ok: boolean, now: number) {
    if (ok) this.until.delete(this.key(groupId, account))
    else this.until.set(this.key(groupId, account), now + LET_IN_BACKOFF)
  }
}
