/**
 * The desktop shell's passkey hand-off in the encryption worker (docs/wire.md 12.5 and 12.5.1 in
 * ircord/e2ee): the one-time key pair whose public half the browser page seals to, then what it
 * opened. Kept in memory only, for one unlock or one turn-on. Each key pair opens one answer.
 *
 * The worker builds it with the core's E2eeHandoffKey; the unit tests build it with the same
 * class, so the rule that a wrap is sealed only from an answer that carries the hand-off's secret
 * is tested on the code the worker runs.
 */
interface Freeable {
  free(): void
}
interface Opened extends Freeable {
  readonly credentialId: Uint8Array
}
export interface HandoffKeyLike<Unlock extends Opened, Authenticated extends Opened>
  extends Freeable {
  readonly publicKey: Uint8Array
  open(sealed: Uint8Array): Unlock
  openWithSecret(sealed: Uint8Array, secret: Uint8Array, credentialId: Uint8Array): Authenticated
}

const passkeyError = (message: string) => Object.assign(new Error(message), { code: 'passkey' })

export function handoffSlot<Unlock extends Opened, Authenticated extends Opened>(
  newKey: () => HandoffKeyLike<Unlock, Authenticated>,
) {
  let key: HandoffKeyLike<Unlock, Authenticated> | undefined
  /** What a page sealed without a secret: it may open a wrap, never seal one. */
  let opened: Unlock | undefined
  /** What a turn-on page sealed with the hand-off's secret: it may seal a wrap. */
  let authenticated: Authenticated | undefined

  function drop() {
    key?.free()
    opened?.free()
    authenticated?.free()
    key = opened = authenticated = undefined
  }
  function takeKey() {
    const taken = key
    key = undefined
    if (!taken) throw passkeyError('No hand-off was started')
    return taken
  }

  return {
    drop,
    /** A new key pair, dropping anything before it; returns its public key. */
    start() {
      drop()
      key = newKey()
      return key.publicKey
    },
    /** Opens what the page sealed, once; returns the passkey's credential ID. */
    open(sealed: Uint8Array) {
      // open() consumes the key pair, whatever it finds.
      opened = takeKey().open(sealed)
      return opened.credentialId
    },
    /**
     * Turning a passkey on: opens what the page sealed, once, only if it carries `secret` and is
     * of `credentialId`. Wipes `secret`. Returns the credential ID.
     */
    openWithSecret(sealed: Uint8Array, secret: Uint8Array, credentialId: Uint8Array) {
      try {
        // openWithSecret() consumes the key pair, whatever it finds.
        authenticated = takeKey().openWithSecret(sealed, secret, credentialId)
      } finally {
        secret.fill(0)
      }
      return authenticated.credentialId
    },
    /** Hands what open() opened to `use`, then drops the hand-off. */
    useOpened<T>(use: (unlock: Unlock) => T) {
      try {
        if (!opened) throw passkeyError('No passkey was handed to this app')
        return use(opened)
      } finally {
        drop()
      }
    },
    /** Hands what openWithSecret() opened to `seal`, then drops the hand-off. */
    useAuthenticated<T>(seal: (unlock: Authenticated) => T) {
      try {
        if (!authenticated) throw passkeyError('No passkey was handed to this app')
        return seal(authenticated)
      } finally {
        drop()
      }
    },
  }
}
