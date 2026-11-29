import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { E2eeDevice, initSync } from '../../app/e2ee/vendor/ircord_e2ee_wasm.js'
import type { DeviceRef } from './group'
import {
  expectedDevices,
  keyPackageAdders,
  pickKeyPackages,
  type CheckedList,
  type KeyPackageAdder,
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
 * Alice, and Bob with two listed devices and one he signed out (certified, but left off his
 * newest list). Carol is another account. Alice pinned Bob and checked his list.
 */
function world() {
  const alice = E2eeDevice.createAccount(memory(), 'alice')
  const bob = E2eeDevice.createAccount(memory(), 'bob')
  const bob2 = further(bob, 'bob')
  const signedOut = further(bob, 'bob')
  const carol = E2eeDevice.createAccount(memory(), 'carol')
  alice.pinIdentity('bob', bob.identityKey!)
  const listed: CheckedList = alice.checkDeviceList(
    bob.signDeviceList([bob.deviceId, bob2.deviceId]),
  )
  assert.deepEqual([...listed.devices].sort(), [bob.deviceId, bob2.deviceId].sort())
  return { alice, bob, bob2, signedOut, carol, listed }
}

const one = (d: E2eeDevice) => d.keyPackages(1)[0] as Uint8Array

/** What a hostile server's claim returns: a package labelled as some device of the account. */
const claimed = (deviceId: string, keyPackage: Uint8Array) => ({ deviceId, keyPackage })

/** The store's selection: the core names each package's device, the checked list decides. */
function pick(
  alice: E2eeDevice,
  account: string,
  items: { deviceId: string; keyPackage: Uint8Array }[],
  listed?: CheckedList,
) {
  const named = items.map((i) => alice.keyPackageDevice(i.keyPackage) as DeviceRef)
  return pickKeyPackages({ account, items, named, listed })
}

test("a server labelling a signed-out device's package as a listed device does not get it into a direct chat", () => {
  const { alice, bob, bob2, signedOut, listed } = world()
  const items = [
    claimed(bob.deviceId, one(bob)),
    claimed(bob2.deviceId, one(signedOut)), // relabelled
  ]
  const picked = pick(alice, 'bob', items, listed)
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
  assert.throws(
    () => alice.startDm('bob', [one(signedOut)], picked.expected),
    (e: { code?: string }) => e.code === 'membership',
  )
  assert.throws(
    () => alice.addDevices(started.groupId, [one(signedOut)], picked.expected),
    (e: { code?: string }) => e.code === 'membership',
  )
  assert.ok(
    !(alice.members(started.groupId) as DeviceRef[]).some((m) => m.deviceId === signedOut.deviceId),
  )
})

test("a server labelling another account's package as a listed device does not get it into a group", () => {
  const { alice, bob, bob2, carol, listed } = world()
  const items = [
    claimed(bob.deviceId, one(bob)),
    claimed(bob2.deviceId, one(carol)), // relabelled
  ]
  const picked = pick(alice, 'bob', items, listed)
  assert.deepEqual(
    picked.devices.map((d) => d.account),
    ['bob'],
  )
  // Carol's package is refused by the core too, and she is not pinned at first sight.
  assert.throws(
    () => alice.createGroup('Plans', [one(bob), one(carol)], picked.expected),
    (e: { code?: string }) => e.code === 'membership',
  )
  assert.equal(alice.pin('carol'), undefined)
  assert.equal((alice.conversations() as unknown[]).length, 0)

  const created = alice.createGroup(
    'Plans',
    picked.items.map((i) => i.keyPackage),
    picked.expected,
  )
  assert.ok(!(created.members as DeviceRef[]).some((m) => m.account === 'carol'))
  assert.throws(
    () => alice.addDevices(created.groupId, [one(carol)], picked.expected),
    (e: { code?: string }) => e.code === 'membership',
  )
  assert.equal(alice.pin('carol'), undefined)
})

test('without a checked list, only packages whose certificate names the account are kept', () => {
  const { alice, bob, bob2, carol } = world()
  const items = [claimed(bob.deviceId, one(carol)), claimed(bob.deviceId, one(bob2))]
  const picked = pick(alice, 'bob', items)
  assert.deepEqual(picked.devices, [{ account: 'bob', deviceId: bob2.deviceId }])
  assert.deepEqual(picked.expected, picked.devices)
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
    listed,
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

  // With the real core: nothing starts and nobody is pinned.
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
