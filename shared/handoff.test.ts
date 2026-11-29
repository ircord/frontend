import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handoffCallback, handoffRequest, requestHandoffCode } from './handoff'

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

test('the hand-off page returns to the app on 127.0.0.1 only', () => {
  assert.equal(
    handoffCallback(49152, { code: 'a b&c' }),
    'http://127.0.0.1:49152/callback?code=a+b%26c',
  )
  assert.equal(
    handoffCallback(49152, { error: 'cancelled' }),
    'http://127.0.0.1:49152/callback?error=cancelled',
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
