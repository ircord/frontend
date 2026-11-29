import type { PasskeySecret } from '../../shared/webauthn'
import { fromBase64, toBase64 } from '../../shared/e2ee/codec'

/**
 * A passkey's secret from the latest prompt (its PRF output), kept so that one prompt can both
 * sign in and add this browser or a desktop app to encrypted chats (docs/wire.md 12.1 in
 * ircord/e2ee). It is held in memory for a few minutes and used at most once. Signing in reloads
 * the page, so a sign-in's secret crosses that one reload in this tab's session storage and is
 * taken out of it as soon as the next page starts. It never goes to the server.
 */
const HOLD = 5 * 60_000
const KEY = 'ircord.passkey-secret'

let held: { secret: PasskeySecret; account?: string; until: number } | undefined

export function holdSecret(secret: PasskeySecret, account?: string) {
  held = { secret, account, until: Date.now() + HOLD }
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

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, i) => value === b[i])

/**
 * The held secret, when it is still fresh, belongs to `account` (when known), and was made by
 * one of `credentialIds` (when given). Does not use it up: see takeSecret.
 */
export function heldSecret(account?: string, credentialIds?: Uint8Array[]) {
  if (!held || held.until < Date.now()) {
    held = undefined
    return undefined
  }
  if (account && held.account && held.account !== account) return undefined
  if (credentialIds && !credentialIds.some((id) => sameBytes(id, held!.secret.credentialId)))
    return undefined
  return held.secret
}

/** The held secret, as heldSecret finds it, used up. */
export function takeSecret(account?: string, credentialIds?: Uint8Array[]) {
  const secret = heldSecret(account, credentialIds)
  if (secret) held = undefined
  return secret
}

/** Forgets any held secret: signing out, or the person declined to use it. */
export function forgetSecret() {
  held = undefined
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    // Nothing was kept.
  }
}
