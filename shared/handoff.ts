/**
 * The browser side of desktop sign-in (docs/desktop-sign-in.md): the page's query, the request
 * for a one-time code, and the address that returns the code to the desktop app.
 */

/** The hand-off page's query, checked: the app's challenge and its loopback port. */
export function handoffRequest(query: Record<string, unknown>) {
  const value = (key: string) => (typeof query[key] === 'string' ? (query[key] as string) : '')
  const challenge = value('challenge')
  const portText = value('port')
  const port = /^\d{4,5}$/.test(portText) ? Number(portText) : NaN
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || !(port >= 1024 && port <= 65535)) return null
  return { challenge, port }
}

/** Where the hand-off page sends the browser: the desktop app's loopback listener. */
export function handoffCallback(port: number, result: { code: string } | { error: 'cancelled' }) {
  const url = new URL(`http://127.0.0.1:${port}/callback`)
  if ('code' in result) url.searchParams.set('code', result.code)
  else url.searchParams.set('error', result.error)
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
