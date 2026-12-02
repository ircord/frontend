/**
 * The browser side of desktop sign-in (docs/desktop-sign-in.md): the page's query, the request
 * for a one-time code, and the address that returns the code to the desktop app. A desktop app
 * that adds itself to encrypted chats with a passkey also sends its one-time public key, and gets
 * the passkey's secret back sealed to it (docs/wire.md 12.5 in ircord/e2ee).
 */

const text = (query: Record<string, unknown>, key: string) =>
  typeof query[key] === 'string' ? (query[key] as string) : ''

/** A loopback port from the query, or NaN. */
function portOf(query: Record<string, unknown>) {
  const portText = text(query, 'port')
  const port = /^\d{4,5}$/.test(portText) ? Number(portText) : NaN
  return port >= 1024 && port <= 65535 ? port : NaN
}

/** The app's one-time X25519 public key: 32 bytes in base64url, 43 characters. */
const unlockKey = (value: string) =>
  /^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/.test(value) ? value : ''

/**
 * The hand-off page's query, checked: the app's challenge, its loopback port and, when the app
 * wants to add itself to encrypted chats, its one-time public key (`unlock`). A malformed
 * `unlock` makes the whole query invalid, so the app never gets less than it asked for silently.
 */
export function handoffRequest(query: Record<string, unknown>) {
  const challenge = text(query, 'challenge')
  const port = portOf(query)
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || Number.isNaN(port)) return null
  const unlockText = text(query, 'unlock')
  if (unlockText && !unlockKey(unlockText)) return null
  return { challenge, port, ...(unlockText && { unlock: unlockText }) }
}

/**
 * The unlock page's query (/desktop/unlock), for an app that is signed in already: its loopback
 * port, its one-time public key, and optionally the passkeys' relying-party ID (`rp`), which the
 * app reads from the list of passkeys that can add devices.
 *
 * To turn a passkey on (docs/wire.md 12.5.1 in ircord/e2ee), the app also sends the ID of the
 * hand-off it created (`handoff`, 16 bytes in base64url) and the passkey it is for (`passkey`).
 * One without the other makes the query invalid. The hand-off's secret is never in the query.
 */
export function unlockRequest(query: Record<string, unknown>) {
  const port = portOf(query)
  const unlock = unlockKey(text(query, 'unlock'))
  const rp = text(query, 'rp')
  const handoff = text(query, 'handoff')
  const passkey = text(query, 'passkey')
  if (Number.isNaN(port) || !unlock) return null
  if (rp && !/^[a-z0-9.-]{1,253}$/.test(rp)) return null
  if (handoff || passkey) {
    if (!/^[A-Za-z0-9_-]{21}[AQgw]$/.test(handoff)) return null
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(passkey)) return null
  }
  return {
    port,
    unlock,
    ...(rp && { rpId: rp }),
    ...(handoff && { turnOn: { handoff, passkey } }),
  }
}

/** What a desktop app can ask the confirm page to confirm with a passkey. */
export const confirmActions = [
  'password',
  'delete-account',
  'bot-password',
  'bot-handover',
  'bot-delete',
] as const
export type ConfirmAction = (typeof confirmActions)[number]

/**
 * The confirm page's query (/desktop/confirm): the ID of the confirmation hand-off that the app
 * started over its own session (24 bytes in base64url), what the app wants the confirmation for
 * (`action`), and its loopback port. The page completes the hand-off with a passkey confirmation
 * of this browser's session, and the app then collects a confirmation of its own.
 */
export function confirmRequest(query: Record<string, unknown>) {
  const handoff = text(query, 'handoff')
  const action = text(query, 'action')
  const port = portOf(query)
  if (!/^[A-Za-z0-9_-]{32}$/.test(handoff) || Number.isNaN(port)) return null
  if (!(confirmActions as readonly string[]).includes(action)) return null
  return { handoff, port, action: action as ConfirmAction }
}

type CallbackResult =
  | { code: string; unlock?: string }
  | { unlock: string }
  | { confirmed: true }
  | { error: 'cancelled' }

/** Where a hand-off page sends the browser: the desktop app's loopback listener. */
export function handoffCallback(port: number, result: CallbackResult) {
  const url = new URL(`http://127.0.0.1:${port}/callback`)
  if ('error' in result) url.searchParams.set('error', result.error)
  else if ('confirmed' in result) url.searchParams.set('confirmed', '1')
  else {
    if ('code' in result) url.searchParams.set('code', result.code)
    if (result.unlock) url.searchParams.set('unlock', result.unlock)
  }
  return url.toString()
}

type Proof = { password: string } | { confirmation: string }

/**
 * Asks the server for a code. A browser that signed in more than five minutes ago gets 422 and
 * must prove it is the person: `prove` asks for the password or a passkey, and the request is
 * sent once more with that proof. Resolves with null when the person cancels the proof.
 */
export async function requestHandoffCode<T>(
  start: (proof?: Proof) => Promise<T>,
  prove: () => Promise<Proof | null>,
  status: (error: unknown) => number | undefined,
): Promise<T | null> {
  try {
    return await start()
  } catch (error) {
    if (status(error) !== 422) throw error
  }
  const proof = await prove()
  return proof ? start(proof) : null
}
