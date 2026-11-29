import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { E2eeDevice, initSync } from '../../app/e2ee/vendor/ircord_e2ee_wasm.js'
import {
  claimAnswer,
  directoryAnswer,
  holdsBack,
  LET_IN_BACKOFF,
  LetInBackoff,
  notAdmittedReason,
  ownDirectoryAnswer,
  type Admission,
} from './admission'
import { toBase64 } from './codec'

// The store hands the server's answers to the encryption core as these functions build them;
// these tests run them against the vendored core itself.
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

const now = () => Date.now()
const b64 = (bytes: Uint8Array) => toBase64(bytes)

/** A further device of `account`, certified by `by`. */
function further(by: E2eeDevice, account: string) {
  const d = E2eeDevice.createDevice(memory(), account)
  d.installCertificate(by.certifyDevice(d.certificateRequest(), now()))
  return d
}

/** This account's directory as the backend returns it: identity, list, and each device. */
function ownDirectory(identityKey: Uint8Array, devices: E2eeDevice[], list?: Uint8Array) {
  return {
    identity: { identityKey: b64(identityKey) },
    ...(list && { deviceList: { list: b64(list), counter: 0 } }),
    devices: devices.map((d) => ({ deviceId: d.deviceId, certificate: b64(d.certificate!) })),
  }
}

function publish(bob: E2eeDevice, devices: E2eeDevice[], list?: Uint8Array) {
  const step = bob.nextDeviceList(
    ownDirectoryAnswer(ownDirectory(bob.identityKey!, devices, list)),
    now(),
  )
  assert.equal(step.step, 'publish')
  // Reading the uploaded list back records it.
  const back = bob.nextDeviceList(
    ownDirectoryAnswer(ownDirectory(bob.identityKey!, devices, step.list)),
    now(),
  )
  assert.equal(back.step, 'current')
  return step.list as Uint8Array
}

/**
 * Bob with two listed devices and one he signed out: listed on his older list, left off his
 * newest one, still certified. Carol is another account.
 */
function world() {
  const alice = E2eeDevice.createAccount(memory(), 'alice')
  const bob = E2eeDevice.createAccount(memory(), 'bob')
  const bob2 = further(bob, 'bob')
  const signedOut = further(bob, 'bob')
  const carol = E2eeDevice.createAccount(memory(), 'carol')
  const older = publish(bob, [bob, bob2, signedOut])
  bob.signOut(signedOut.deviceId)
  const newest = publish(bob, [bob, bob2, signedOut], older)
  return { alice, bob, bob2, signedOut, carol, older, newest }
}

const one = (d: E2eeDevice) => d.keyPackages(1)[0] as Uint8Array

/** What a claim returns: a package for each device, with a label the server chose. */
const claim = (
  of: E2eeDevice,
  list: Uint8Array | undefined,
  items: [label: string, keyPackage: Uint8Array][],
) => ({
  account: of.account,
  identityKey: b64(of.identityKey!),
  ...(list && { deviceList: { list: b64(list), counter: 0 } }),
  items: items.map(([deviceId, kp]) => ({
    deviceId,
    keyPackage: b64(kp),
    certificate: '',
    lastResort: false,
  })),
})

const thrown = (fn: () => unknown) => {
  try {
    fn()
  } catch (error) {
    return error as { code?: string; admissions?: Admission[] }
  }
  assert.fail('expected the core to refuse')
}

test("the answers the core gets carry the server's bytes, and no device labels", () => {
  const key = new Uint8Array(32).fill(7)
  const list = new Uint8Array([1, 2])
  const bytesOf = (b: Uint8Array | null | undefined) => (b ? [...b] : b)
  const answer = claimAnswer({
    identityKey: b64(key),
    deviceList: { list: b64(list) },
    items: [{ deviceId: 'label', keyPackage: b64(new Uint8Array([3])) }] as never,
  })!
  assert.deepEqual(Object.keys(answer).sort(), ['deviceList', 'identityKey', 'keyPackages'])
  // The identity key goes in too: the core checks a first contact's list against it.
  assert.deepEqual(bytesOf(answer.identityKey), [...key])
  assert.deepEqual(bytesOf(answer.deviceList), [...list])
  assert.deepEqual([...answer.keyPackages![0]!], [3])
  const dir = directoryAnswer({ identityKey: b64(key), deviceList: { list: b64(list) } })!
  assert.deepEqual(Object.keys(dir).sort(), ['deviceList', 'identityKey'])
  assert.deepEqual(bytesOf(dir.identityKey), [...key])
  assert.deepEqual(bytesOf(dir.deviceList), [...list])
  const own = ownDirectoryAnswer({
    identity: { identityKey: b64(key) },
    deviceList: { list: b64(list) },
    devices: [{ deviceId: 'label', certificate: b64(new Uint8Array([4])) }] as never,
  })!
  assert.deepEqual(Object.keys(own).sort(), ['certificates', 'deviceList', 'identityKey'])
  assert.deepEqual(bytesOf(own.identityKey), [...key])
  assert.deepEqual(bytesOf(own.deviceList), [...list])
  assert.deepEqual([...own.certificates![0]!], [4])
  // A directory without an identity or a list says so; the core tells it from a wrong one.
  assert.equal(ownDirectoryAnswer({ devices: [] })!.identityKey, null)
  assert.equal(directoryAnswer({})!.deviceList, null)
  // No answer stays no answer: the core tells it from an empty one.
  assert.equal(directoryAnswer(undefined), null)
  assert.equal(claimAnswer(undefined), null)
})

test("a server that relabels a signed-out device's package gets it into no direct chat", () => {
  const { alice, bob, bob2, signedOut, newest } = world()
  const theirs = claim(bob, newest, [
    [bob.deviceId, one(bob)],
    [bob2.deviceId, one(signedOut)], // labeled as a listed device
  ])
  const started = alice.startDm('bob', claimAnswer(theirs), null, now())
  assert.deepEqual(
    started.added.map((d: { deviceId: string }) => d.deviceId),
    [bob.deviceId],
  )
  const held = started.admissions[0].held as Admission['held']
  assert.ok(held.some((h) => h.device?.deviceId === signedOut.deviceId && h.why === 'not-listed'))
})

test("another account's package labeled as the person's device is left out", () => {
  const { alice, bob, carol, newest } = world()
  const theirs = claim(bob, newest, [
    [bob.deviceId, one(bob)],
    [bob.deviceId, one(carol)],
  ])
  const started = alice.startDm('bob', claimAnswer(theirs), null, now())
  assert.deepEqual(
    started.added.map((d: { account: string }) => d.account),
    ['bob'],
  )
})

test('a list withheld, older or of another account puts the devices on hold; no answer does not', () => {
  const { alice, bob, carol, older, newest } = world()
  const dir = (list?: Uint8Array, of = bob) =>
    directoryAnswer({
      identityKey: b64(of.identityKey!),
      ...(list && { deviceList: { list: b64(list) } }),
    })
  assert.equal(alice.admit('bob', dir(newest), now()).list.state, 'checked')
  const cases: [string, Admission][] = [
    ['withheld', alice.admit('bob', dir(), now())],
    ['older', alice.admit('bob', dir(older), now())],
    ['other-account', alice.admit('carol', dir(newest, carol), now())],
  ]
  for (const [reason, a] of cases) {
    assert.deepEqual(a.list, { state: 'refused', reason })
    assert.ok(holdsBack(a.list), reason)
    assert.deepEqual(a.devices, [])
  }
  const unanswered = alice.admit('bob', null, now()) as Admission
  assert.deepEqual(unanswered.list, { state: 'refused', reason: 'unanswered' })
  assert.equal(holdsBack(unanswered.list), false)
  assert.equal(holdsBack({ state: 'refused', reason: 'identity-changed' }), false)
  assert.equal(holdsBack({ state: 'checked', counter: 2 }), false)
})

test('nothing of an account without a list is added, and the person is told why', () => {
  const { alice } = world()
  const dave = E2eeDevice.createAccount(memory(), 'dave')
  const error = thrown(() =>
    alice.startDm(
      'dave',
      claimAnswer(claim(dave, undefined, [[dave.deviceId, one(dave)]])),
      null,
      now(),
    ),
  )
  assert.equal(error.code, 'not-admitted')
  assert.deepEqual(error.admissions![0]!.list, { state: 'never-published' })
  assert.equal(notAdmittedReason(error.admissions, 'Dave'), 'unpublished')
})

test('why nothing could be added reads from the admissions', () => {
  const of = (list: Admission['list']): Admission[] => [
    { account: 'bob', list, devices: [], ready: [], held: [], work: [] },
  ]
  assert.equal(
    notAdmittedReason(of({ state: 'refused', reason: 'unanswered' }), 'bob'),
    'unanswered',
  )
  assert.equal(notAdmittedReason(of({ state: 'refused', reason: 'withheld' }), 'bob'), 'list')
  assert.equal(notAdmittedReason(of({ state: 'checked', counter: 1 }), 'bob'), 'keys')
  assert.equal(notAdmittedReason(undefined, 'bob'), 'keys')
})

test('a failed add waits before the next try, per conversation and account', () => {
  const backoff = new LetInBackoff()
  backoff.done('g', 'Bob', false, 1000)
  assert.equal(backoff.waiting('g', 'bob', 1000 + LET_IN_BACKOFF - 1), true)
  assert.equal(backoff.waiting('h', 'bob', 1001), false)
  assert.equal(backoff.waiting('g', 'carol', 1001), false)
  assert.equal(backoff.waiting('g', 'bob', 1000 + LET_IN_BACKOFF), false)
  backoff.done('g', 'bob', false, 2000)
  backoff.done('g', 'bob', true, 2001)
  assert.equal(backoff.waiting('g', 'bob', 2002), false)
})
