import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  encodedCounter,
  mergeRecord,
  noteFor,
  parseRecord,
  RECORD_OFF_KEEP,
  recordDevices,
} from './passkey'

const device = (n: number) => n.toString(16).padStart(32, '0')

test('a record that is not a JSON object reads as empty', () => {
  assert.deepEqual(parseRecord(undefined), {})
  assert.deepEqual(parseRecord('[1]'), {})
  assert.deepEqual(parseRecord('nope'), {})
  assert.deepEqual(parseRecord('{"verified":[]}'), { verified: [] })
})

test('merging keeps what this device does not know and applies what it changed', () => {
  const server = {
    future: { kept: true },
    verified: [
      { account: 'bob', identityKey: 'b0', note: 'x', at: 10 },
      { account: 'carol', identityKey: 'c0', at: 10 },
      { account: 'dave', identityKey: 'd0' },
    ],
    conversations: [
      { conversationId: 'c1', groupId: device(1), peer: 'bob', on: true, extra: 1, at: 5 },
      { conversationId: 'c2', groupId: device(2), peer: 'erin', on: true },
    ],
    devices: [{ deviceId: device(9), added: 'first' as const, at: 1 }],
  }
  const merged = mergeRecord(server, {
    marks: [
      { account: 'Bob', identityKey: 'b1', verified: true, at: 20 },
      // This device removed carol's mark after it was set.
      { account: 'carol', identityKey: 'c0', verified: false, at: 20 },
    ],
    conversations: [
      { conversationId: 'c1', groupId: device(1), peer: 'bob', on: false, at: 6, pending: ['x'] },
    ],
    devices: [{ deviceId: device(8), added: 'passkey', passkey: 'YubiKey', at: 2 }],
  })
  assert.deepEqual(merged.future, { kept: true })
  assert.deepEqual(merged.verified, [
    { account: 'Bob', identityKey: 'b1', note: 'x', at: 20 },
    { account: 'dave', identityKey: 'd0' },
  ])
  assert.deepEqual(merged.unverified, [{ account: 'carol', identityKey: 'c0', at: 20 }])
  assert.deepEqual(merged.conversations, [
    { conversationId: 'c1', groupId: device(1), peer: 'bob', on: false, extra: 1, at: 6 },
    { conversationId: 'c2', groupId: device(2), peer: 'erin', on: true },
  ])
  assert.deepEqual(
    recordDevices(merged).map((d) => [d.deviceId, d.added, d.passkey]),
    [
      [device(9), 'first', undefined],
      [device(8), 'passkey', 'YubiKey'],
    ],
  )
})

test("a device that never changed a mark neither removes another device's nor brings one back", () => {
  const server = { verified: [{ account: 'bob', identityKey: 'b0', at: 50 }] }
  // Device B pins bob unverified and never touched the mark: writing changes nothing for bob.
  assert.deepEqual(mergeRecord(server, { marks: [], conversations: [] }).verified, server.verified)
  // This device's own newer removal takes carol's older mark away.
  const stale = mergeRecord(
    { verified: [{ account: 'carol', identityKey: 'c0', at: 90 }] },
    {
      marks: [{ account: 'carol', identityKey: 'c0', verified: false, at: 100 }],
      conversations: [],
    },
  )
  assert.deepEqual(stale.verified, [])
  // An older change loses to the server's newer mark, whichever way it goes, leaving one entry.
  for (const verified of [false, true]) {
    const older = mergeRecord(server, {
      marks: [{ account: 'bob', identityKey: 'b0', verified, at: 40 }],
      conversations: [],
    })
    assert.deepEqual(older.verified, server.verified)
  }
})

test("a mark removed on one device does not come back from another device's older change", () => {
  // Device B verified carol at 90 and has not written since; device A removes the mark at 100.
  const afterA = mergeRecord(
    { verified: [{ account: 'carol', identityKey: 'c0', at: 90 }] },
    {
      marks: [{ account: 'carol', identityKey: 'c0', verified: false, at: 100 }],
      conversations: [],
    },
  )
  // Once a passkey is on, device B writes its waiting change.
  const afterB = mergeRecord(afterA, {
    marks: [{ account: 'carol', identityKey: 'c0', verified: true, at: 90 }],
    conversations: [],
  })
  assert.deepEqual(afterB.verified, [])
  // A newer "verified" does bring it back.
  const again = mergeRecord(afterB, {
    marks: [{ account: 'carol', identityKey: 'c0', verified: true, at: 110 }],
    conversations: [],
  })
  assert.deepEqual(again.verified, [{ account: 'carol', identityKey: 'c0', at: 110 }])
  assert.deepEqual(again.unverified, [])
  // Removals are pruned with the record's other old entries.
  const pruned = mergeRecord(afterA, { marks: [], conversations: [], now: 100 + RECORD_OFF_KEEP })
  assert.deepEqual(pruned.unverified, [])
})

test("the server's newer conversation wins, and old entries are pruned", () => {
  const now = 1_000 * RECORD_OFF_KEEP
  const merged = mergeRecord(
    {
      conversations: [
        { conversationId: 'c1', groupId: device(1), peer: 'bob', on: false, at: now - 1 },
        { conversationId: 'old', groupId: device(2), peer: 'x', on: false, at: 1 },
        { conversationId: 'on', groupId: device(3), peer: 'y', on: true, at: 1 },
      ],
      devices: [
        { deviceId: device(7), added: 'code', at: 1 },
        { deviceId: device(8), added: 'code', at: 1 },
      ],
    },
    {
      marks: [],
      conversations: [
        { conversationId: 'c1', groupId: device(1), peer: 'bob', on: true, at: now - 2 },
      ],
      current: [device(8)],
      now,
    },
  )
  assert.deepEqual(
    (merged.conversations ?? []).map((c) => [c.conversationId, c.on]),
    [
      ['c1', false],
      ['on', true],
    ],
  )
  assert.deepEqual(
    recordDevices(merged).map((d) => d.deviceId),
    [device(8)],
  )
})

test('malformed device entries are not read', () => {
  assert.deepEqual(
    recordDevices({
      devices: [
        { deviceId: 'nothex', added: 'code', at: 1 },
        { deviceId: device(1), added: 'magic', at: 1 },
        { deviceId: device(2), added: 'code', at: 1 },
      ] as never,
    }).map((d) => d.deviceId),
    [device(2)],
  )
})

test('the counter is read where the device list and the record encode it', () => {
  // version 1, account "al", a 32-byte key, then the counter 0x0102.
  const bytes = new Uint8Array([1, 2, 97, 108, ...new Array(32).fill(0), 0, 0, 0, 0, 0, 0, 1, 2, 9])
  assert.equal(encodedCounter(bytes), 258)
  assert.throws(() => encodedCounter(bytes.subarray(0, 40)))
  const huge = bytes.slice()
  huge.set([0, 0x20, 0, 0, 0, 0, 0, 0], 36)
  assert.throws(() => encodedCounter(huge))
})

test('notes are kept for one device', () => {
  assert.deepEqual(noteFor({ device: 'd1', value: [1] }, 'd1', []), [1])
  assert.deepEqual(noteFor({ device: 'd1', value: [1] }, 'd2', []), [])
  assert.deepEqual(noteFor([1], 'd1', []), [])
})
