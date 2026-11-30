import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  E2eeDevice,
  E2eeHandoffKey,
  type E2eeAuthenticatedUnlock,
  initSync,
  sealHandoff,
  sealHandoffWithSecret,
} from '../../app/e2ee/vendor/ircord_e2ee_wasm.js'
import { fromBase64, toBase64, toBase64Url } from './codec'
import { DesktopTurnOnError, turnOnFromDesktop, type DesktopTurnOnSteps } from './desktop-turn-on'

// The same turn-on against the vendored encryption core: the shell's bridge is stubbed and plays
// the browser page, which seals the passkey's PRF output with the hand-off's secret.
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

const credentialId = new Uint8Array(randomBytes(16))
const prf = new Uint8Array(randomBytes(32))

/**
 * The app's side as the store and worker wire it, over the real core, with the server in memory.
 * `page` plays the browser page from the hand-off secret the server released.
 */
function app(page: (publicKey: Uint8Array, secret: Uint8Array) => Uint8Array) {
  const device = E2eeDevice.createAccount(memory(), 'alice')
  const secret = new Uint8Array(randomBytes(32))
  const wraps = new Map<string, string>()
  let key: E2eeHandoffKey | undefined
  let opened: E2eeAuthenticatedUnlock | undefined
  const steps: DesktopTurnOnSteps = {
    generation: async () => 1,
    createHandoff: async (passkeyId) => ({
      id: 'h1',
      passkeyId,
      credentialId: toBase64Url(credentialId),
      secret: toBase64(secret),
    }),
    notFound: () => false,
    handoffKey: async () => {
      key = new E2eeHandoffKey()
      return key.publicKey
    },
    openPage: async (publicKey) => toBase64Url(page(fromBase64(publicKey), secret)),
    openWithSecret: async (sealed, s, credential) => {
      const k = key!
      key = undefined
      opened = k.openWithSecret(sealed, s, credential)
      return opened.credentialId
    },
    sealWrap: async () => {
      try {
        return device.sealPasskeyWrapFromHandoff(opened!)
      } finally {
        opened?.free()
        opened = undefined
      }
    },
    dropHandoff: async () => {
      key?.free()
      opened?.free()
      key = opened = undefined
    },
    putWrap: async (passkeyId, body) => {
      wraps.set(passkeyId, body.wrap)
    },
    wraps: async () => ({
      passkeys: [...wraps.keys()].map((passkeyId) => ({
        passkeyId,
        credentialId: toBase64Url(credentialId),
      })),
    }),
    deleteWrap: async (passkeyId) => {
      wraps.delete(passkeyId)
    },
  }
  return { device, steps, wraps }
}

test('a passkey turned on from the app adds a new device with that passkey alone', async () => {
  const { device, steps, wraps } = app((publicKey, secret) =>
    sealHandoffWithSecret(publicKey, credentialId, prf, secret),
  )
  await turnOnFromDesktop(steps, 'p1')
  const wrap = wraps.get('p1')
  assert.ok(wrap)
  const added = E2eeDevice.createFromPasskey(
    memory(),
    'alice',
    fromBase64(wrap),
    prf,
    device.identityKey!,
  )
  assert.ok(added.holdsIdentity)
  assert.deepEqual(added.identityKey, device.identityKey)
})

test('an answer sealed without the hand-off secret, or with another, seals no wrap', async () => {
  const forged = [
    (publicKey: Uint8Array) => sealHandoff(publicKey, credentialId, prf),
    (publicKey: Uint8Array) =>
      sealHandoffWithSecret(publicKey, credentialId, prf, new Uint8Array(randomBytes(32))),
    (publicKey: Uint8Array, secret: Uint8Array) =>
      sealHandoffWithSecret(publicKey, new Uint8Array(randomBytes(16)), prf, secret),
  ]
  for (const page of forged) {
    const { steps, wraps } = app(page)
    await assert.rejects(
      turnOnFromDesktop(steps, 'p1'),
      (e) => e instanceof DesktopTurnOnError && e.reason === 'notFromPage',
    )
    assert.equal(wraps.size, 0)
  }
})
