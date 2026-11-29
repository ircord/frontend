import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  devicesToLetIn,
  dueToLetIn,
  encodedCounter,
  LET_IN_GRACE,
  mergeRecord,
  parseRecord,
  recordDevices,
} from './passkey'

const device = (n: number) => n.toString(16).padStart(32, '0')

test('a record that is not a JSON object reads as empty', () => {
  assert.deepEqual(parseRecord(undefined), {})
  assert.deepEqual(parseRecord('[1]'), {})
  assert.deepEqual(parseRecord('nope'), {})
  assert.deepEqual(parseRecord('{"verified":[]}'), { verified: [] })
})

test('merging keeps what this device does not know and takes its word for what it does', () => {
  const server = {
    future: { kept: true },
    verified: [
      { account: 'bob', identityKey: 'b0', note: 'x' },
      { account: 'carol', identityKey: 'c0' },
      { account: 'dave', identityKey: 'd0' },
    ],
    conversations: [
      { conversationId: 'c1', groupId: device(1), peer: 'bob', on: true, extra: 1 },
      { conversationId: 'c2', groupId: device(2), peer: 'erin', on: true },
    ],
    devices: [{ deviceId: device(9), added: 'first' as const, at: 1 }],
  }
  const merged = mergeRecord(server, {
    pins: [
      { account: 'Bob', identityKey: 'b1', verified: true },
      // Carol is known here and not verified: her mark goes.
      { account: 'carol', identityKey: 'c0', verified: false },
    ],
    conversations: [
      { conversationId: 'c1', groupId: device(1), peer: 'bob', on: false, pending: ['x'] },
    ],
    devices: [{ deviceId: device(8), added: 'passkey', passkey: 'YubiKey', at: 2 }],
  })
  assert.deepEqual(merged.future, { kept: true })
  assert.deepEqual(merged.verified, [
    { account: 'dave', identityKey: 'd0' },
    { account: 'Bob', identityKey: 'b1', note: 'x' },
  ])
  assert.deepEqual(merged.conversations, [
    { conversationId: 'c2', groupId: device(2), peer: 'erin', on: true },
    { conversationId: 'c1', groupId: device(1), peer: 'bob', on: false, extra: 1 },
  ])
  assert.deepEqual(
    recordDevices(merged).map((d) => [d.deviceId, d.added, d.passkey]),
    [
      [device(9), 'first', undefined],
      [device(8), 'passkey', 'YubiKey'],
    ],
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

test('a member lets in only listed devices the conversation lacks, and never itself', () => {
  const members = [
    { account: 'alice', deviceId: device(1) },
    { account: 'bob', deviceId: device(2) },
  ]
  assert.deepEqual(
    devicesToLetIn(members, 'Alice', [device(1), device(3), device(4), device(3)], device(4)),
    [{ account: 'Alice', deviceId: device(3) }],
  )
  assert.deepEqual(devicesToLetIn(members, 'bob', [device(2)], device(1)), [])
})

test("another account's member waits for the account's own devices first", () => {
  const since = new Map<string, number>()
  const waiting = [{ account: 'bob', deviceId: device(5) }]
  assert.deepEqual(dueToLetIn(waiting, true, since, 'g', 0), waiting)
  assert.deepEqual(dueToLetIn(waiting, false, since, 'g', 1000), [])
  assert.deepEqual(dueToLetIn(waiting, false, since, 'g', 1000 + LET_IN_GRACE - 1), [])
  assert.deepEqual(dueToLetIn(waiting, false, since, 'g', 1000 + LET_IN_GRACE), waiting)
  // Each conversation waits on its own.
  assert.deepEqual(dueToLetIn(waiting, false, since, 'h', 1000 + LET_IN_GRACE), [])
})
