import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  confirmRequest,
  handoffCallback,
  handoffRequest,
  requestHandoffCode,
  unlockRequest,
} from './handoff'

test('the hand-off page accepts only a well-formed challenge and a loopback port', () => {
  const challenge = 'A'.repeat(42) + '_'
  assert.deepEqual(handoffRequest({ challenge, port: '49152' }), { challenge, port: 49152 })
  assert.deepEqual(handoffRequest({ challenge, port: '1024' }), { challenge, port: 1024 })
  assert.deepEqual(handoffRequest({ challenge, port: '65535' }), { challenge, port: 65535 })
  assert.equal(handoffRequest({ challenge, port: '1023' }), null)
  assert.equal(handoffRequest({ challenge, port: '80' }), null)
  assert.equal(handoffRequest({ challenge, port: '65536' }), null)
  assert.equal(handoffRequest({ challenge, port: '4915x' }), null)
  assert.equal(handoffRequest({ challenge: challenge.slice(1), port: '49152' }), null)
  assert.equal(handoffRequest({ challenge: `${challenge.slice(1)}=`, port: '49152' }), null)
  assert.equal(handoffRequest({ challenge: [challenge], port: '49152' }), null)
})

test('the hand-off page takes an app key for encrypted chats only when it is 32 bytes', () => {
  const challenge = 'A'.repeat(42) + '_'
  // 32 bytes of base64url: 43 characters, the last carrying 4 bits.
  const unlock = `${'Bq'.repeat(21)}c`
  assert.deepEqual(handoffRequest({ challenge, port: '49152', unlock }), {
    challenge,
    port: 49152,
    unlock,
  })
  assert.equal(handoffRequest({ challenge, port: '49152', unlock: `${unlock}A` }), null)
  assert.equal(handoffRequest({ challenge, port: '49152', unlock: `${unlock.slice(1)}B` }), null)
  assert.equal(handoffRequest({ challenge, port: '49152', unlock: `${unlock.slice(1)}=` }), null)
})

test('the unlock page needs a port and an app key, and takes a relying-party ID', () => {
  const unlock = `${'Bq'.repeat(21)}c`
  assert.deepEqual(unlockRequest({ port: '49152', unlock }), { port: 49152, unlock })
  assert.deepEqual(unlockRequest({ port: '49152', unlock, rp: 'chat.example.org' }), {
    port: 49152,
    unlock,
    rpId: 'chat.example.org',
  })
  assert.equal(unlockRequest({ port: '49152' }), null)
  assert.equal(unlockRequest({ port: '80', unlock }), null)
  assert.equal(unlockRequest({ port: '49152', unlock, rp: 'evil.example/' }), null)
})

test('the unlock page turns a passkey on only with both a hand-off ID and a passkey ID', () => {
  const unlock = `${'Bq'.repeat(21)}c`
  // 16 bytes of base64url: 22 characters, the last carrying 2 bits.
  const handoff = `${'Ab'.repeat(10)}_w`
  const passkey = 'pk_01-x'
  assert.deepEqual(unlockRequest({ port: '49152', unlock, handoff, passkey }), {
    port: 49152,
    unlock,
    turnOn: { handoff, passkey },
  })
  assert.equal(unlockRequest({ port: '49152', unlock, handoff }), null)
  assert.equal(unlockRequest({ port: '49152', unlock, passkey }), null)
  assert.equal(unlockRequest({ port: '49152', unlock, handoff: `${handoff}A`, passkey }), null)
  assert.equal(
    unlockRequest({ port: '49152', unlock, handoff: `${'Ab'.repeat(10)}_x`, passkey }),
    null,
  )
  assert.equal(unlockRequest({ port: '49152', unlock, handoff, passkey: 'a/b' }), null)
  assert.equal(unlockRequest({ port: '49152', unlock, handoff, passkey: 'a'.repeat(65) }), null)
  assert.equal(unlockRequest({ port: '49152', handoff, passkey }), null)
})

test('the confirm page needs a hand-off ID, a known action and a loopback port', () => {
  // 24 bytes of base64url: 32 characters with no padding.
  const handoff = `${'Ab_-'.repeat(8)}`
  assert.deepEqual(confirmRequest({ handoff, action: 'password', port: '49152' }), {
    handoff,
    action: 'password',
    port: 49152,
  })
  assert.deepEqual(confirmRequest({ handoff, action: 'delete-account', port: '49152' }), {
    handoff,
    action: 'delete-account',
    port: 49152,
  })
  assert.equal(confirmRequest({ action: 'password', port: '49152' }), null)
  assert.equal(confirmRequest({ handoff, port: '49152' }), null)
  assert.equal(confirmRequest({ handoff, action: 'password' }), null)
  assert.equal(confirmRequest({ handoff, action: 'password', port: '80' }), null)
  assert.equal(confirmRequest({ handoff, action: 'sign-in', port: '49152' }), null)
  assert.equal(confirmRequest({ handoff: `${handoff}A`, action: 'password', port: '49152' }), null)
  assert.equal(
    confirmRequest({ handoff: `${handoff.slice(1)}=`, action: 'password', port: '49152' }),
    null,
  )
  assert.equal(
    confirmRequest({ handoff: `${handoff.slice(1)}/`, action: 'password', port: '49152' }),
    null,
  )
  assert.equal(confirmRequest({ handoff: [handoff], action: 'password', port: '49152' }), null)
})

test('the hand-off page returns to the app on 127.0.0.1 only', () => {
  assert.equal(
    handoffCallback(49152, { confirmed: true }),
    'http://127.0.0.1:49152/callback?confirmed=1',
  )
  assert.equal(
    handoffCallback(49152, { code: 'a b&c' }),
    'http://127.0.0.1:49152/callback?code=a+b%26c',
  )
  assert.equal(
    handoffCallback(49152, { error: 'cancelled' }),
    'http://127.0.0.1:49152/callback?error=cancelled',
  )
  assert.equal(
    handoffCallback(49152, { code: 'c', unlock: 'AQ-_' }),
    'http://127.0.0.1:49152/callback?code=c&unlock=AQ-_',
  )
  assert.equal(
    handoffCallback(49152, { unlock: 'AQ-_' }),
    'http://127.0.0.1:49152/callback?unlock=AQ-_',
  )
})

class Refused extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`)
  }
}
const status = (error: unknown) => (error instanceof Refused ? error.status : undefined)

/** The server: 422 until a proof arrives, then a code. Records every request. */
function server(needsProof: boolean) {
  const calls: unknown[] = []
  const start = async (proof?: object) => {
    calls.push(proof ?? null)
    if (needsProof && !proof) throw new Refused(422)
    return { code: 'one-time' }
  }
  return { calls, start }
}

test('a fresh sign-in gets a code without proof', async () => {
  const { calls, start } = server(false)
  let asked = false
  const result = await requestHandoffCode(start, async () => ((asked = true), null), status)
  assert.deepEqual(result, { code: 'one-time' })
  assert.equal(asked, false)
  assert.deepEqual(calls, [null])
})

test('an older sign-in asks for proof and sends the request once more with it', async () => {
  for (const proof of [{ password: 'secret-word' }, { confirmation: 'confirmed' }]) {
    const { calls, start } = server(true)
    const result = await requestHandoffCode(start, async () => proof, status)
    assert.deepEqual(result, { code: 'one-time' })
    assert.deepEqual(calls, [null, proof])
  }
})

test('a cancelled proof sends nothing more', async () => {
  const { calls, start } = server(true)
  assert.equal(await requestHandoffCode(start, async () => null, status), null)
  assert.deepEqual(calls, [null])
})

test('other refusals reach the page without asking for proof', async () => {
  let asked = false
  const refused = () => Promise.reject(new Refused(429))
  await assert.rejects(
    requestHandoffCode(refused, async () => ((asked = true), null), status),
    (error) => status(error) === 429,
  )
  assert.equal(asked, false)
  // A wrong password on the second request is shown too.
  const wrong = async (proof?: object) => {
    throw new Refused(proof ? 403 : 422)
  }
  await assert.rejects(
    requestHandoffCode(wrong, async () => ({ password: 'wrong' }), status),
    (error) => status(error) === 403,
  )
})
