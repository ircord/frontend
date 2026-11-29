/**
 * Choosing which key packages to add (wire.md 7.4.5). The key directory labels each key package
 * with a device id, but that label is the server's word: a hostile server could label a
 * signed-out device's package, or another account's, with the id of a device the person listed.
 * The device a package adds is the one its own certificate names. So the client asks the core
 * which device each claimed package is, keeps only the ones a checked device list names, and
 * passes those listed devices to the core as the devices it expects. The core then refuses the
 * whole call when any package is of a device outside them.
 */
import { sameAccount, type DeviceRef } from './group'

/** An account's newest signed device list, as the core checked it. */
export interface CheckedList {
  /** The account as the list names it, which is how its devices' certificates name it. */
  account: string
  devices: readonly string[]
}

const fold = (id: string) => id.toLowerCase()

/**
 * Which devices of an account may be added, as far as its device list says:
 * - `list`: the newest list, checked. Only the devices it names.
 * - `none`: the account never published a list that this device saw. Any device whose own
 *   certificate names the account, since nothing says which of its devices are current.
 * - `refused`: the list cannot be trusted now, so no device. The directory did not answer, or
 *   its list failed the core's check (an older list than one this device saw, say), or it is
 *   another account's, or it carries none although this device checked one of the account
 *   before (the server withholds it).
 */
export type ListOutcome = { list: CheckedList } | { none: true } | { refused: true }

/**
 * Decides the `ListOutcome` of what an account's directory returned. `checked` is the core's
 * check of the directory's list, or undefined when the check threw. `seenBefore` says whether
 * this device checked a list of the account before: only an account without one may count as
 * having none, so a server cannot turn a list it withholds into "any device".
 */
export function listOutcome(input: {
  account: string
  answered: boolean
  carried: boolean
  checked?: CheckedList
  seenBefore: boolean
}): ListOutcome {
  if (!input.answered) return { refused: true }
  if (!input.carried) return input.seenBefore ? { refused: true } : { none: true }
  if (!input.checked || !sameAccount(input.checked.account, input.account)) return { refused: true }
  return { list: input.checked }
}

/**
 * Picks the claimed key packages of `account` to add, and the devices to pass the core as
 * expected.
 *
 * `named[i]` is the device that `items[i]`'s own certificate names (the core's
 * `keyPackageDevice`), or undefined when the package fails the leaf check. The label on each
 * item is never read.
 *
 * With a checked list, a package is kept only when its certificate names a device of that list,
 * and the expected devices are the list's devices. When the account has none (`listOutcome`), a
 * package is kept only when its certificate names `account`, and the expected devices are the
 * devices those packages name. A refused list keeps nothing. `want` narrows the devices, such as
 * to the ones a conversation lacks, and one package per device is kept.
 */
export function pickKeyPackages<T>(input: {
  account: string
  items: readonly T[]
  named: readonly (DeviceRef | null | undefined)[]
  list: ListOutcome
  want?: (deviceId: string) => boolean
}): { items: T[]; devices: DeviceRef[]; expected: DeviceRef[] } {
  const { account, want = () => true } = input
  if ('refused' in input.list) return { items: [], devices: [], expected: [] }
  const listed = 'list' in input.list ? input.list.list : undefined
  const allowed = listed && new Set(listed.devices.map(fold).filter(want))
  const items: T[] = []
  const devices: DeviceRef[] = []
  const seen = new Set<string>()
  input.items.forEach((item, i) => {
    const named = input.named[i]
    if (!named) return
    const deviceId = fold(named.deviceId)
    const ours = listed ? named.account === listed.account : sameAccount(named.account, account)
    if (!ours || seen.has(deviceId)) return
    if (allowed ? !allowed.has(deviceId) : !want(deviceId)) return
    seen.add(deviceId)
    items.push(item)
    devices.push({ account: named.account, deviceId })
  })
  const expected = allowed
    ? [...allowed].map((deviceId) => ({ account: listed.account, deviceId }))
    : devices
  return { items, devices, expected }
}

/**
 * The expected devices of a call that adds key packages, checked before the call reaches the
 * core. A call that leaves them out is a bug in this client, not a device to allow.
 */
export function expectedDevices(value: unknown): DeviceRef[] {
  const malformed = () =>
    Object.assign(new Error('A call that adds key packages must name the devices it expects'), {
      code: 'malformed',
    })
  if (!Array.isArray(value)) throw malformed()
  return value.map((d: unknown) => {
    const { account, deviceId } = (d ?? {}) as Partial<Record<keyof DeviceRef, unknown>>
    if (typeof account !== 'string' || !account || typeof deviceId !== 'string' || !deviceId)
      throw malformed()
    return { account, deviceId }
  })
}

/** The core's calls that add key packages. */
export interface KeyPackageAdder {
  startDm(peer: string, keyPackages: Uint8Array[], expected: DeviceRef[]): unknown
  addDevices(groupId: string, keyPackages: Uint8Array[], expected: DeviceRef[]): unknown
  createGroup(title: string, keyPackages: Uint8Array[], expected: DeviceRef[]): unknown
  letBackIn(
    groupId: string,
    account: string,
    keyPackages: Uint8Array[],
    expected: DeviceRef[],
  ): unknown
}

/** The worker's calls that add key packages: each checks its expected devices first. */
export function keyPackageAdders(core: () => KeyPackageAdder) {
  return {
    startDm: (peer: string, keyPackages: Uint8Array[], expected?: DeviceRef[]) => {
      const devices = expectedDevices(expected)
      return core().startDm(peer, keyPackages, devices)
    },
    addDevices: (groupId: string, keyPackages: Uint8Array[], expected?: DeviceRef[]) => {
      const devices = expectedDevices(expected)
      return core().addDevices(groupId, keyPackages, devices)
    },
    createGroup: (title: string, keyPackages: Uint8Array[], expected?: DeviceRef[]) => {
      const devices = expectedDevices(expected)
      return core().createGroup(title, keyPackages, devices)
    },
    letBackIn: (
      groupId: string,
      account: string,
      keyPackages: Uint8Array[],
      expected?: DeviceRef[],
    ) => {
      const devices = expectedDevices(expected)
      return core().letBackIn(groupId, account, keyPackages, devices)
    },
  }
}
