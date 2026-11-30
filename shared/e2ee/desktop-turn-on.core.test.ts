import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  E2eeDevice,
  E2eeHandoffKey,
  initSync,
  sealHandoff,
  sealHandoffWithSecret,
} from '../../app/e2ee/vendor/ircord_e2ee_wasm.js'
import { fromBase64, toBase64, toBase64Url } from './codec'
import { DesktopTurnOnError, turnOnFromDesktop, type DesktopTurnOnSteps } from './desktop-turn-on'
import { handoffSlot } from './handoff-slot'

// The same turn-on against the vendored encryption core and the hand-off slot the worker runs
// (app/workers/e2ee.worker.ts): the shell's bridge is stubbed and plays the browser page, which
// seals the passkey's PRF output with the hand-off's secret.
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
 * The app's side as the store and worker wire it, over the real core and the worker's hand-off
 * slot, with the server in memory. `page` plays the browser page from the hand-off secret the
 * server released.
 */
function app(page: (publicKey: Uint8Array, secret: Uint8Array) => Uint8Array) {
  const device = E2eeDevice.createAccount(memory(), 'alice')
  const secret = new Uint8Array(randomBytes(32))
  const wraps = new Map<string, string>()
  const slot = handoffSlot(() => new E2eeHandoffKey())
  const steps: DesktopTurnOnSteps = {
    identity: async () => ({ generation: 1, identityKey: device.identityKey! }),
    deviceIdentityKey: () => device.identityKey,
    createHandoff: async (passkeyId) => ({
      id: 'h1',
      passkeyId,
      credentialId: toBase64Url(credentialId),
      secret: toBase64(secret),
    }),
    status: () => undefined,
    handoffKey: async () => slot.start(),
    openPage: async (publicKey) => toBase64Url(page(fromBase64(publicKey), secret)),
    // The worker gets a copy over postMessage; so does the slot here.
    openWithSecret: async (sealed, s, credential) =>
      slot.openWithSecret(sealed, Uint8Array.from(s), credential),
    sealWrap: async () => slot.useAuthenticated((unlock) => device.sealPasskeyWrapFromHandoff(unlock)),
    dropHandoff: async () => slot.drop(),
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
  return { device, steps, wraps, slot }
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
    // A version 1 answer, as /desktop/unlock gives when it joins a device.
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

test('the hand-off slot seals only from an answer that carried the secret', () => {
  const { device, slot } = app(() => new Uint8Array())
  // A version 1 answer opens for joining, but nothing opened that way seals a wrap.
  const key = slot.start()
  slot.open(sealHandoff(key, credentialId, prf))
  assert.throws(
    () => slot.useAuthenticated((unlock) => device.sealPasskeyWrapFromHandoff(unlock)),
    /No passkey was handed/,
  )
  // Each key pair opens one answer, and the secret is wiped either way.
  const again = slot.start()
  const secret = new Uint8Array(randomBytes(32))
  const sealed = sealHandoffWithSecret(again, credentialId, prf, secret)
  const copy = Uint8Array.from(secret)
  assert.deepEqual(slot.openWithSecret(sealed, copy, credentialId), credentialId)
  assert.ok(copy.every((b) => b === 0))
  assert.throws(() => slot.openWithSecret(sealed, Uint8Array.from(secret), credentialId), /No hand-off/)
})
