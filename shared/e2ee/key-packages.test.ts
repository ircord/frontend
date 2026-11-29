import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { E2eeDevice, initSync } from '../../app/e2ee/vendor/ircord_e2ee_wasm.js'
import type { DeviceRef } from './group'
import {
  expectedDevices,
  keyPackageAdders,
  listOutcome,
  pickKeyPackages,
  type CheckedList,
  type KeyPackageAdder,
  type ListOutcome,
} from './key-packages'

initSync({
  module: readFileSync(
    fileURLToPath(new URL('../../app/e2ee/vendor/ircord_e2ee_wasm_bg.wasm', import.meta.url)),
  ),
})

function memory() {
  let blob: Uint8Array | null = null
  return {
    load: () => blob,
    save: (state: Uint8Array) => {
      blob = state
    },
  }
}

/** A further device of `account`, certified by `by`. */
function further(by: E2eeDevice, account: string) {
  const d = E2eeDevice.createDevice(memory(), account)
  d.installCertificate(by.certifyDevice(d.certificateRequest()))
  return d
}

/**
 * Alice, and Bob with two listed devices and one he signed out: listed on his older list, left
 * off his newest one, still certified. Carol is another account. Alice pinned Bob and Carol and
 * checked Bob's newest list.
 */
function world() {
  const alice = E2eeDevice.createAccount(memory(), 'alice')
  const bob = E2eeDevice.createAccount(memory(), 'bob')
  const bob2 = further(bob, 'bob')
  const signedOut = further(bob, 'bob')
  const carol = E2eeDevice.createAccount(memory(), 'carol')
  alice.pinIdentity('bob', bob.identityKey!)
  alice.pinIdentity('carol', carol.identityKey!)
  const older = bob.signDeviceList([bob.deviceId, bob2.deviceId, signedOut.deviceId])
  const newest = bob.signDeviceList([bob.deviceId, bob2.deviceId])
  const listed: CheckedList = alice.checkDeviceList(newest)
  assert.deepEqual([...listed.devices].sort(), [bob.deviceId, bob2.deviceId].sort())
  return { alice, bob, bob2, signedOut, carol, listed, older }
}

const one = (d: E2eeDevice) => d.keyPackages(1)[0] as Uint8Array

/** What a hostile server's claim returns: a package with a label of its choice. */
const claimed = (deviceId: string, keyPackage: Uint8Array) => ({ deviceId, keyPackage })

/**
 * The store's reading of a directory (`listedDevices`): the core checks the list it carries,
 * and `listOutcome` decides. `dir` is undefined when the directory did not answer.
 */
function outcomeOf(
  alice: E2eeDevice,
  account: string,
  dir: { list?: Uint8Array } | undefined,
  seenBefore: boolean,
): ListOutcome {
  let checked: CheckedList | undefined
  if (dir?.list)
    try {
      checked = alice.checkDeviceList(dir.list)
    } catch {
      checked = undefined
    }
  return listOutcome({ account, answered: !!dir, carried: !!dir?.list, checked, seenBefore })
}

/** The store's selection: the core names each package's device, the list outcome decides. */
function pick(
  alice: E2eeDevice,
  account: string,
  items: { deviceId: string; keyPackage: Uint8Array }[],
  list: ListOutcome,
) {
  const named = items.map((i) => alice.keyPackageDevice(i.keyPackage) as DeviceRef)
  return pickKeyPackages({ account, items, named, list })
}

const membership = (e: { code?: string }) => e.code === 'membership'

test("a server that relabels a signed-out device's package as a listed device does not get it into a direct chat", () => {
  const { alice, bob, bob2, signedOut, listed } = world()
  const items = [
    claimed(bob.deviceId, one(bob)),
    claimed(bob2.deviceId, one(signedOut)), // relabeled
  ]
  const picked = pick(alice, 'bob', items, { list: listed })
  assert.deepEqual(
    picked.devices.map((d) => d.deviceId),
    [bob.deviceId],
  )
  assert.deepEqual(
    picked.expected.map((d) => d.deviceId).sort(),
    [bob.deviceId, bob2.deviceId].sort(),
  )
  const started = alice.startDm(
    'bob',
    picked.items.map((i) => i.keyPackage),
    picked.expected,
  )
  const members = (alice.members(started.groupId) as DeviceRef[]).map((m) => m.deviceId)
  assert.ok(members.includes(bob.deviceId))
  assert.ok(!members.includes(signedOut.deviceId))

  // Even a package that slipped past the selection is refused: the core compares each package's
  // certificate with the listed devices, and the call adds nothing.
  assert.throws(() => alice.startDm('bob', [one(signedOut)], picked.expected), membership)
  assert.throws(
    () => alice.addDevices(started.groupId, [one(signedOut)], picked.expected),
    membership,
  )
  assert.ok(
    !(alice.members(started.groupId) as DeviceRef[]).some((m) => m.deviceId === signedOut.deviceId),
  )
})

test("a server that relabels another account's package as a listed device does not get it into a group", () => {
  const { alice, bob, bob2, listed } = world()
  // Dave is an account Alice never saw, so adding his package would pin him at first sight.
  const dave = E2eeDevice.createAccount(memory(), 'dave')
  const items = [
    claimed(bob.deviceId, one(bob)),
    claimed(bob2.deviceId, one(dave)), // relabeled
  ]
  const picked = pick(alice, 'bob', items, { list: listed })
  assert.deepEqual(
    picked.devices.map((d) => d.account),
    ['bob'],
  )
  assert.throws(
    () => alice.createGroup('Plans', [one(bob), one(dave)], picked.expected),
    membership,
  )
  assert.equal(alice.pin('dave'), undefined)
  assert.equal((alice.conversations() as unknown[]).length, 0)

  const created = alice.createGroup(
    'Plans',
    picked.items.map((i) => i.keyPackage),
    picked.expected,
  )
  assert.ok(!(created.members as DeviceRef[]).some((m) => m.account === 'dave'))
  assert.throws(() => alice.addDevices(created.groupId, [one(dave)], picked.expected), membership)
  assert.equal(alice.pin('dave'), undefined)
})

test('a server that sends an older device list adds no device', () => {
  const { alice, bob, signedOut, older } = world()
  // The core refuses a list older than the newest one it checked.
  assert.throws(() => alice.checkDeviceList(older), membership)
  const list = outcomeOf(alice, 'bob', { list: older }, true)
  assert.deepEqual(list, { refused: true })
  const picked = pick(
    alice,
    'bob',
    [claimed(bob.deviceId, one(bob)), claimed(signedOut.deviceId, one(signedOut))],
    list,
  )
  assert.deepEqual(picked, { items: [], devices: [], expected: [] })
})

test("a server that sends another account's list for the account adds no device", () => {
  const { alice, bob, carol } = world()
  const carolList = carol.signDeviceList([carol.deviceId])
  // The list checks, since Alice pinned Carol, but it is not Bob's.
  assert.equal(alice.checkDeviceList(carolList).account, 'carol')
  const list = outcomeOf(alice, 'bob', { list: carolList }, true)
  assert.deepEqual(list, { refused: true })
  assert.equal(pick(alice, 'bob', [claimed(bob.deviceId, one(bob))], list).items.length, 0)
})

test('a server that holds back a list this device checked before, or does not answer, adds no device', () => {
  const { alice, bob, signedOut } = world()
  const items = [claimed(bob.deviceId, one(bob)), claimed(bob.deviceId, one(signedOut))]
  for (const list of [
    outcomeOf(alice, 'bob', {}, true),
    outcomeOf(alice, 'bob', undefined, false),
  ]) {
    assert.deepEqual(list, { refused: true })
    assert.equal(pick(alice, 'bob', items, list).items.length, 0)
  }
})

test('an account that never published a list: only packages whose certificate names it are kept', () => {
  const { alice, bob, bob2, carol } = world()
  const list = outcomeOf(alice, 'bob', {}, false)
  assert.deepEqual(list, { none: true })
  const items = [claimed(bob.deviceId, one(carol)), claimed(bob.deviceId, one(bob2))]
  const picked = pick(alice, 'bob', items, list)
  assert.deepEqual(picked.devices, [{ account: 'bob', deviceId: bob2.deviceId }])
  assert.deepEqual(picked.expected, picked.devices)
})

test('the newest list, checked, is the outcome', () => {
  const { alice, bob, bob2 } = world()
  const newest = bob.signDeviceList([bob.deviceId, bob2.deviceId])
  const list = outcomeOf(alice, 'bob', { list: newest }, true)
  assert.ok('list' in list)
  assert.equal(list.list.account, 'bob')
  // An account name is compared without case, as IRC services accounts are.
  assert.ok('list' in outcomeOf(alice, 'Bob', { list: newest }, true))
})

test('selection ignores the label, keeps one package per device and applies want', () => {
  const listed = { account: 'bob', devices: ['AA', 'bb', 'cc'] }
  const named = [
    { account: 'bob', deviceId: 'aa' },
    { account: 'bob', deviceId: 'aa' }, // a second package of the same device
    null, // fails the leaf check
    { account: 'Bob', deviceId: 'bb' }, // not the account as the list names it
    { account: 'bob', deviceId: 'cc' },
    { account: 'bob', deviceId: 'dd' }, // not listed
  ]
  const picked = pickKeyPackages({
    account: 'bob',
    items: named.map((_, i) => i),
    named,
    list: { list: listed },
    want: (id) => id !== 'cc',
  })
  assert.deepEqual(picked.items, [0])
  assert.deepEqual(picked.expected, [
    { account: 'bob', deviceId: 'aa' },
    { account: 'bob', deviceId: 'bb' },
  ])
})

test('a call that adds key packages without its expected devices fails before the core', () => {
  const calls: string[] = []
  const spy: KeyPackageAdder = {
    startDm: () => calls.push('startDm'),
    addDevices: () => calls.push('addDevices'),
    createGroup: () => calls.push('createGroup'),
    letBackIn: () => calls.push('letBackIn'),
  }
  const adders = keyPackageAdders(() => spy)
  const kp = [new Uint8Array([1])]
  const refused = (e: { code?: string }) => e.code === 'malformed'
  assert.throws(() => adders.startDm('bob', kp), refused)
  assert.throws(() => adders.addDevices('g', kp), refused)
  assert.throws(() => adders.createGroup('t', kp), refused)
  assert.throws(() => adders.letBackIn('g', 'bob', kp), refused)
  assert.throws(
    () => adders.addDevices('g', kp, [{ account: 'bob' }] as unknown as DeviceRef[]),
    refused,
  )
  assert.deepEqual(calls, [])
  adders.addDevices('g', kp, [])
  assert.deepEqual(calls, ['addDevices'])

  // With the real core: nothing starts.
  const { alice, signedOut } = world()
  const real = keyPackageAdders(() => alice)
  assert.throws(() => real.startDm('bob', [one(signedOut)]), refused)
  assert.equal((alice.conversations() as unknown[]).length, 0)
})

test('expected devices must each name an account and a device', () => {
  assert.deepEqual(expectedDevices([{ account: 'bob', deviceId: 'aa', extra: 1 }]), [
    { account: 'bob', deviceId: 'aa' },
  ])
  for (const bad of [undefined, null, 'bob', {}, [null], [{ account: '', deviceId: 'aa' }]])
    assert.throws(() => expectedDevices(bad))
})
