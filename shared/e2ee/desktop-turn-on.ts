/**
 * Turning a passkey on from the desktop shell (ircord/issues#236; docs/desktop-sign-in.md,
 * "Turning a passkey on from the app"; docs/wire.md 12.5.1 in ircord/e2ee). The shell reaches
 * passkeys only through the system browser, whose answer says nothing about who sealed it. So
 * the app first asks the server for a hand-off with a one-time secret, which the browser page
 * gets only for an assertion of the chosen passkey and seals into its answer. The encryption
 * worker opens the answer only with that secret and that passkey's credential ID
 * (shared/e2ee/handoff-slot.ts), and only then seals the identity key under the passkey's secret.
 *
 * The steps take their effects as arguments, so they are unit tested with a fake bridge, server
 * and worker, and against the encryption core. The store supplies the real ones
 * (app/stores/e2ee.ts).
 */
import { fromBase64, sameBytes, toBase64, toBase64Url } from './codec'

/** Why turning a passkey on from the app failed; the store words each one. */
export type DesktopTurnOnFailure =
  /**
   * The server names no identity, or one that is not this device's: this device cannot seal a
   * wrap for it. Checked before the browser opens and again after it answered.
   */
  | 'needsKey'
  /**
   * 404 from the hand-off route, or a hand-off without its secret or credential ID: the passkey
   * was removed, or the server cannot do this yet.
   */
  | 'gone'
  /** 409 from the hand-off route: too many hand-offs in the last five minutes. */
  | 'limit'
  /** The answer did not open with the hand-off's secret and passkey. */
  | 'notFromPage'
  /** The wraps list could not be read after the upload. The wrap stays. */
  | 'checkFailed'
  /**
   * The server names another credential for the passkey, or its hand-off is of another passkey,
   * or its secret is not 32 bytes.
   */
  | 'whichPasskey'

export class DesktopTurnOnError extends Error {
  readonly reason: DesktopTurnOnFailure
  constructor(reason: DesktopTurnOnFailure, options?: ErrorOptions) {
    super(`Turning the passkey on failed: ${reason}`, options)
    this.name = 'DesktopTurnOnError'
    this.reason = reason
  }
}

export interface DesktopHandoff {
  id: string
  passkeyId: string
  /** base64url without padding. Older servers leave it out. */
  credentialId?: string
  /** 32 bytes, base64. */
  secret: string
}

/** The part of `GET /api/v1/e2ee/passkey-wraps` that the check reads. */
export interface WrapListLike {
  passkeys: { passkeyId: string; credentialId: string }[]
}

export interface DesktopTurnOnSteps<L extends WrapListLike = WrapListLike> {
  /** The account's identity as the server publishes it now. */
  identity(): Promise<{ generation: number; identityKey: Uint8Array } | undefined>
  /** The identity key this device holds. */
  deviceIdentityKey(): Uint8Array | undefined
  /** `POST /api/v1/e2ee/passkey-handoffs`. */
  createHandoff(passkeyId: string): Promise<DesktopHandoff>
  /** The HTTP status of a failed server call, when it has one. */
  status(error: unknown): number | undefined
  /** A one-time key pair in the worker; its public key. */
  handoffKey(): Promise<Uint8Array>
  /**
   * The shell's bridge: opens the browser page and resolves with its sealed answer, base64url.
   * Rejects when the person cancels.
   */
  openPage(
    publicKey: string,
    turnOn: { handoff: string; passkey: string },
    rpId?: string,
  ): Promise<string>
  /** Opens the answer once with the secret and credential ID; returns its credential ID. */
  openWithSecret(sealed: Uint8Array, secret: Uint8Array, credentialId: Uint8Array): Promise<Uint8Array>
  /** Seals the identity key under the opened answer, as that passkey's wrap. */
  sealWrap(): Promise<Uint8Array>
  /** Forgets the key pair and anything it opened. */
  dropHandoff(): Promise<void>
  /** `PUT /api/v1/e2ee/passkey-wraps/{passkeyId}`. */
  putWrap(passkeyId: string, body: { generation: number; wrap: string }): Promise<unknown>
  /** The wraps list, or undefined when it cannot be read. */
  wraps(): Promise<L | undefined>
  /** `DELETE /api/v1/e2ee/passkey-wraps/{passkeyId}`. */
  deleteWrap(passkeyId: string): Promise<unknown>
}

/** The server's identity generation, when its identity is this device's. */
async function ownGeneration(steps: DesktopTurnOnSteps<WrapListLike>) {
  const [identity, held] = [await steps.identity(), steps.deviceIdentityKey()]
  if (!identity || !held || !sameBytes(identity.identityKey, held))
    throw new DesktopTurnOnError('needsKey')
  return identity.generation
}

/**
 * Turns `passkeyId` on: creates the hand-off, opens the browser page, opens its answer with the
 * hand-off's secret, seals and uploads the wrap, then checks that the server names the same
 * credential for that passkey. On a mismatch the wrap is removed again, since that passkey's
 * prompt could never open it. Resolves when the wrap is stored; the caller writes the account
 * record. Throws a DesktopTurnOnError, a server error, or the bridge's rejection.
 */
export async function turnOnFromDesktop<L extends WrapListLike>(
  steps: DesktopTurnOnSteps<L>,
  passkeyId: string,
  rpId?: string,
): Promise<L> {
  await ownGeneration(steps)
  let handoff: DesktopHandoff
  try {
    handoff = await steps.createHandoff(passkeyId)
  } catch (error) {
    const status = steps.status(error)
    if (status === 404) throw new DesktopTurnOnError('gone', { cause: error })
    if (status === 409) throw new DesktopTurnOnError('limit', { cause: error })
    throw error
  }
  if (typeof handoff.secret !== 'string' || typeof handoff.credentialId !== 'string')
    throw new DesktopTurnOnError('gone')
  const secret = fromBase64(handoff.secret)
  const credentialId = fromBase64(handoff.credentialId)
  let wrap: Uint8Array
  let generation: number
  try {
    if (handoff.passkeyId !== passkeyId || secret.length !== 32 || !credentialId.length)
      throw new DesktopTurnOnError('whichPasskey')
    const publicKey = await steps.handoffKey()
    const sealed = await steps.openPage(
      toBase64Url(publicKey),
      { handoff: handoff.id, passkey: passkeyId },
      rpId,
    )
    // The person may have spent minutes at the browser: another device may have started fresh.
    generation = await ownGeneration(steps)
    let opened: Uint8Array
    try {
      opened = await steps.openWithSecret(fromBase64(sealed), secret, credentialId)
    } catch (error) {
      throw new DesktopTurnOnError('notFromPage', { cause: error })
    }
    if (!sameBytes(opened, credentialId)) throw new DesktopTurnOnError('notFromPage')
    wrap = await steps.sealWrap()
  } catch (error) {
    await steps.dropHandoff().catch(() => {})
    throw error
  } finally {
    secret.fill(0)
  }
  await steps.putWrap(passkeyId, { generation, wrap: toBase64(wrap) })
  const list = await steps.wraps()
  if (!list) throw new DesktopTurnOnError('checkFailed')
  const stored = list.passkeys.find((p) => p.passkeyId === passkeyId)
  if (!stored || !sameBytes(fromBase64(stored.credentialId), credentialId)) {
    await steps.deleteWrap(passkeyId).catch(() => {})
    throw new DesktopTurnOnError('whichPasskey')
  }
  return list
}
