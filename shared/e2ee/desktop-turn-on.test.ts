import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toBase64, toBase64Url } from './codec'
import {
  DesktopTurnOnError,
  turnOnFromDesktop,
  type DesktopHandoff,
  type DesktopTurnOnSteps,
} from './desktop-turn-on'

const CANCELLED = 'The unlock was cancelled.'
const credential = Uint8Array.from({ length: 16 }, (_, i) => i + 1)
const other = Uint8Array.from({ length: 16 }, (_, i) => 100 + i)
const secret = new Uint8Array(32).fill(7)
const publicKey = new Uint8Array(32).fill(9)
const sealedBytes = Uint8Array.of(2, 1, 2, 3)
const notFound = Object.assign(new Error('not found'), { status: 404 })

/**
 * A fake shell, server and worker. The worker's openWithSecret opens only an answer with the
 * hand-off's secret and credential, as the core does. Records every step in `log`.
 */
function fake(overrides: Partial<DesktopTurnOnSteps> & { stored?: Uint8Array; handoff?: Partial<DesktopHandoff> } = {}) {
  const log: string[] = []
  const wraps = new Map<string, string>()
  let given: { secret: Uint8Array; credentialId: Uint8Array } | undefined
  const steps: DesktopTurnOnSteps = {
    generation: async () => 3,
    createHandoff: async (passkeyId) => {
      log.push(`create ${passkeyId}`)
      return {
        id: 'h1',
        passkeyId,
        credentialId: toBase64Url(credential),
        secret: toBase64(secret),
        ...overrides.handoff,
      }
    },
    notFound: (error) => (error as { status?: number }).status === 404,
    handoffKey: async () => {
      log.push('key')
      return publicKey
    },
    openPage: async (key, turnOn, rpId) => {
      log.push(`page ${key} ${turnOn.handoff} ${turnOn.passkey} ${rpId ?? ''}`)
      return toBase64Url(sealedBytes)
    },
    openWithSecret: async (sealed, s, credentialId) => {
      assert.deepEqual(sealed, sealedBytes)
      given = { secret: Uint8Array.from(s), credentialId }
      log.push('open')
      if (s.some((b) => b !== 7)) throw new Error('wrong secret')
      return credentialId
    },
    sealWrap: async () => {
      log.push('seal')
      return Uint8Array.of(42)
    },
    dropHandoff: async () => {
      log.push('drop')
    },
    putWrap: async (passkeyId, body) => {
      log.push(`put ${passkeyId} ${body.generation} ${body.wrap}`)
      wraps.set(passkeyId, body.wrap)
    },
    wraps: async () => ({
      passkeys: [...wraps.keys()].map((passkeyId) => ({
        passkeyId,
        credentialId: toBase64Url(overrides.stored ?? credential),
      })),
    }),
    deleteWrap: async (passkeyId) => {
      log.push(`delete ${passkeyId}`)
      wraps.delete(passkeyId)
    },
    ...overrides,
  }
  return { steps, log, wraps, given: () => given }
}

const reason = (r: string) => (error: unknown) =>
  error instanceof DesktopTurnOnError && error.reason === r

test('a passkey turned on from the app stores its wrap and checks it', async () => {
  const { steps, log, wraps, given } = fake()
  const list = await turnOnFromDesktop(steps, 'p1', 'example.org')
  assert.deepEqual(log, [
    'create p1',
    'key',
    `page ${toBase64Url(publicKey)} h1 p1 example.org`,
    'open',
    'seal',
    `put p1 3 ${toBase64(Uint8Array.of(42))}`,
  ])
  assert.deepEqual(given()?.secret, secret)
  assert.deepEqual(given()?.credentialId, credential)
  assert.equal(wraps.get('p1'), toBase64(Uint8Array.of(42)))
  assert.deepEqual(list.passkeys.map((p) => p.passkeyId), ['p1'])
})

test('the page address never carries the hand-off secret', async () => {
  const { steps, log } = fake()
  await turnOnFromDesktop(steps, 'p1')
  const page = log.find((line) => line.startsWith('page'))!
  assert.ok(!page.includes(toBase64(secret)))
  assert.ok(!page.includes(toBase64Url(secret)))
})

test('a cancel in the browser or the app drops the key pair and stores nothing', async () => {
  const { steps, log, wraps } = fake({
    openPage: async () => {
      throw CANCELLED
    },
  })
  await assert.rejects(turnOnFromDesktop(steps, 'p1'), (e) => e === CANCELLED)
  assert.deepEqual(log, ['create p1', 'key', 'drop'])
  assert.equal(wraps.size, 0)
})

test('an answer without the hand-off secret seals nothing', async () => {
  const { steps, log, wraps } = fake({
    openWithSecret: async () => {
      throw new Error('handoff')
    },
  })
  await assert.rejects(turnOnFromDesktop(steps, 'p1'), reason('notFromPage'))
  assert.ok(!log.includes('seal'))
  assert.ok(log.includes('drop'))
  assert.equal(wraps.size, 0)
})

test('a hand-off for another passkey, or with a short secret, is refused before the page', async () => {
  for (const handoff of [{ passkeyId: 'p2' }, { secret: toBase64(new Uint8Array(16)) }]) {
    const { steps, log } = fake({ handoff })
    await assert.rejects(turnOnFromDesktop(steps, 'p1'), reason('whichPasskey'))
    assert.ok(!log.some((line) => line.startsWith('page')))
  }
})

test('a server that names another credential has the wrap removed again', async () => {
  const { steps, log, wraps } = fake({ stored: other })
  await assert.rejects(turnOnFromDesktop(steps, 'p1'), reason('whichPasskey'))
  assert.ok(log.includes('delete p1'))
  assert.equal(wraps.size, 0)
})

test('a wraps list that cannot be read leaves the wrap for another try', async () => {
  const { steps, wraps } = fake({ wraps: async () => undefined })
  await assert.rejects(turnOnFromDesktop(steps, 'p1'), reason('checkFailed'))
  assert.equal(wraps.size, 1)
})

test('a removed passkey or a server without hand-offs says so', async () => {
  const { steps, log } = fake({
    createHandoff: async () => {
      throw notFound
    },
  })
  await assert.rejects(turnOnFromDesktop(steps, 'p1'), reason('gone'))
  assert.deepEqual(log, [])
})

test('without an identity generation nothing is asked', async () => {
  const { steps, log } = fake({ generation: async () => undefined })
  await assert.rejects(turnOnFromDesktop(steps, 'p1'), reason('needsKey'))
  assert.deepEqual(log, [])
})
