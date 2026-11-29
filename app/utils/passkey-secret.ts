import { shallowRef } from 'vue'
import type { PasskeySecret } from '../../shared/webauthn'
import { fromBase64, sameBytes, toBase64 } from '../../shared/e2ee/codec'

/**
 * A passkey's secret from the latest prompt (its PRF output), kept so that one prompt can both
 * sign in and add this browser or a desktop app to encrypted chats (docs/wire.md 12.1 in
 * ircord/e2ee). It is held in memory for a few minutes, for one account, and used at most once.
 * It never goes to the server.
 *
 * Signing in reloads the page, so a sign-in's secret crosses that one reload in this tab's
 * session storage, for at most a minute, and the next page takes it out as soon as it starts.
 * That is the trade for a sign-in without a second prompt: the browser may write session storage
 * to disk during normal use, for session restore, and a removed entry can stay in its files for a
 * while. So the secret may reach this computer's disk on each such sign-in. Only a passkey that
 * can add devices is kept this way.
 */
const HOLD = 5 * 60_000
const KEY = 'ircord.passkey-secret'

type Held = { secret: PasskeySecret; account: string; until: number }
/** Reactive, so what offers the held secret follows its use and expiry. */
const held = shallowRef<Held>()
let expiry: ReturnType<typeof setTimeout> | undefined

export function holdSecret(secret: PasskeySecret, account: string) {
  clearTimeout(expiry)
  held.value = { secret, account, until: Date.now() + HOLD }
  expiry = setTimeout(() => (held.value = undefined), HOLD)
}

/** Keeps a sign-in's secret for the page that loads after the sign-in's reload. */
export function keepSecretThroughReload(secret: PasskeySecret, account: string) {
  holdSecret(secret, account)
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({
        a: account,
        c: toBase64(secret.credentialId),
        p: toBase64(secret.prf),
        u: Date.now() + 60_000,
      }),
    )
  } catch {
    // No session storage: the next page asks for the passkey again.
  }
}

/** Moves a secret kept through the reload into memory. Runs once, when the page starts. */
export function restoreHeldSecret() {
  let text: string | null
  try {
    text = sessionStorage.getItem(KEY)
    sessionStorage.removeItem(KEY)
  } catch {
    return
  }
  if (!text) return
  try {
    const value = JSON.parse(text) as { a?: unknown; c?: unknown; p?: unknown; u?: unknown }
    if (typeof value.u !== 'number' || value.u < Date.now()) return
    if (typeof value.a !== 'string' || typeof value.c !== 'string' || typeof value.p !== 'string')
      return
    const prf = fromBase64(value.p)
    if (prf.length === 32) holdSecret({ credentialId: fromBase64(value.c), prf }, value.a)
  } catch {
    // A malformed entry is dropped.
  }
}

/**
 * The held secret, when it is still fresh, belongs to `account`, and was made by one of
 * `credentialIds`. Does not use it up: see takeSecret.
 */
export function heldSecret(account: string | undefined, credentialIds: Uint8Array[]) {
  const value = held.value
  if (!value || !account || value.until < Date.now() || value.account !== account) return undefined
  if (!credentialIds.some((id) => sameBytes(id, value.secret.credentialId))) return undefined
  return value.secret
}

/** The held secret, as heldSecret finds it, used up. */
export function takeSecret(account: string | undefined, credentialIds: Uint8Array[]) {
  const secret = heldSecret(account, credentialIds)
  if (secret) forgetSecret()
  return secret
}

/** Forgets any held secret: it was used, the person signed out, or declined to use it. */
export function forgetSecret() {
  clearTimeout(expiry)
  held.value = undefined
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing was kept.
  }
}
