import {
  creationOptions,
  credentialJSON,
  passkeySecret,
  requestOptions,
  withPrf,
  type PasskeySecret,
} from '../../shared/webauthn'
import type { components } from '../../shared/generated/api'
import { fromBase64, toBase64 } from '../../shared/e2ee/codec'
import { holdSecret, keepSecretThroughReload } from './passkey-secret'

type Schema = components['schemas']
/** What stands in for the current password: the password itself or a passkey confirmation. */
export type PasswordProof = { password: string } | { confirmation: string }

/** Whether this browser can use passkeys at all. The desktop shell's page cannot: see browserSignIn. */
export function passkeysSupported() {
  return (
    usePlatform().kind === 'web' &&
    typeof window.PublicKeyCredential === 'function' &&
    typeof navigator.credentials?.get === 'function'
  )
}

/** Whether the browser can offer passkeys in the username field's autofill. */
export async function passkeyAutofillAvailable() {
  try {
    return (await window.PublicKeyCredential?.isConditionalMediationAvailable?.()) === true
  } catch {
    return false
  }
}

/**
 * Answers the server's request options. Every prompt also asks for the passkey's secret (the PRF
 * extension), so one prompt can sign in and add this browser to encrypted chats; the secret stays
 * in the page and never goes to the server (credentialJSON removes it).
 */
async function answer(
  options: unknown,
  mediation?: CredentialMediationRequirement,
  signal?: AbortSignal,
) {
  const credential = (await navigator.credentials.get({
    publicKey: withPrf(requestOptions(options)),
    ...(mediation ? { mediation } : {}),
    ...(signal ? { signal } : {}),
  })) as PublicKeyCredential | null
  if (!credential) throw new DOMException('No passkey was chosen.', 'NotAllowedError')
  return { json: credentialJSON(credential), secret: passkeySecret(credential) }
}

/** Whether one of the account's passkeys that can add devices made this secret. */
async function wrapped(secret: PasskeySecret) {
  const wraps = await apiClient()
    .e2eePasskeyWraps()
    .catch(() => undefined)
  const id = toBase64(secret.credentialId)
  return !!wraps?.passkeys.some((p) => p.credentialId === id)
}

/**
 * Sign in with any of the person's passkeys for this server; no username is needed. With
 * `autofill`, the browser offers the passkeys in the username field's suggestions instead of
 * opening its own prompt, until `signal` aborts. `started` passes options already fetched.
 * When the passkey can add devices to encrypted chats, its secret is kept for the page that
 * loads after sign-in, which offers to add this browser (or a desktop app) without a second
 * prompt.
 */
export async function signInWithPasskey(
  autofill = false,
  signal?: AbortSignal,
  started?: Schema['PasskeyOptions'],
) {
  const { ceremony, options } = started ?? (await apiClient().passkeySignInOptions())
  const { json, secret } = await answer(options, autofill ? 'conditional' : undefined, signal)
  const result = await apiClient().passkeySignIn({ ceremony, credential: json })
  if (secret && (await wrapped(secret))) keepSecretThroughReload(secret, result.account.id)
  return result
}

/**
 * Prove presence with one of this account's passkeys; the result replaces the password once.
 * With `keepSecretFor`, the passkey's secret is held for that account, for a page that uses it
 * next (the desktop sign-in page); otherwise it is dropped.
 */
export async function confirmWithPasskey(keepSecretFor?: string) {
  const { ceremony, options } = await apiClient().passkeyConfirmationOptions()
  const { json, secret } = await answer(options)
  const { confirmation } = await apiClient().confirmPasskey({ ceremony, credential: json })
  if (secret && keepSecretFor) holdSecret(secret, keepSecretFor)
  return confirmation
}

/**
 * Create a passkey in the browser or password manager; `save` then records it with a name. The
 * passkey is made with the PRF extension, so that a security key can give its secret later; some
 * authenticators give it at once (`secret`), which saves a prompt when the person lets the new
 * passkey add devices to encrypted chats.
 */
export async function createPasskey(proof: PasswordProof) {
  const { ceremony, options } = await apiClient().passkeyRegistrationOptions(proof)
  const credential = (await navigator.credentials.create({
    publicKey: withPrf(creationOptions(options)),
  })) as PublicKeyCredential | null
  if (!credential) throw new DOMException('No passkey was created.', 'NotAllowedError')
  const body = credentialJSON(credential)
  return {
    credentialId: new Uint8Array(credential.rawId.slice(0)),
    secret: passkeySecret(credential),
    save: (name: string): Promise<Schema['Passkey']> =>
      apiClient().addPasskey({ ceremony, name, credential: body }),
  }
}

/**
 * A passkey confirmation that also asks for the passkey's secret, for letting a passkey add
 * devices. The browser lets the person pick any of the account's passkeys, and the passkey list
 * does not carry credential IDs, so the one used is the one whose last use the confirmation
 * changed. `passkey` is undefined when that cannot be told.
 */
export async function confirmForSecret() {
  const before = (await apiClient().passkeys()).passkeys
  const { ceremony, options } = await apiClient().passkeyConfirmationOptions()
  const { json, secret } = await answer(options)
  await apiClient().confirmPasskey({ ceremony, credential: json })
  const after = (await apiClient().passkeys()).passkeys
  const changed = after.filter(
    (p) => p.lastUsedAt && p.lastUsedAt !== before.find((b) => b.id === p.id)?.lastUsedAt,
  )
  if (changed.length === 1) return { secret, passkey: changed[0] }
  if (after.length === 1) return { secret, passkey: after[0] }
  return { secret, passkey: undefined }
}

/** The passkey gave no secret: it cannot add devices to encrypted chats (docs/wire.md 12.1). */
export class NoPasskeySecret extends Error {
  constructor() {
    super('The passkey gave no secret for encrypted chats.')
    this.name = 'NoPasskeySecret'
  }
}

/**
 * The server's challenge or secret for a desktop app's hand-off is malformed: the challenge does
 * not name exactly one passkey, or the secret is not 32 bytes. Nothing is sealed to the app.
 */
export class HandoffInvalid extends Error {
  constructor() {
    super('The server sent a malformed passkey hand-off.')
    this.name = 'HandoffInvalid'
  }
}

/**
 * Takes a desktop app's hand-off secret for turning a passkey on (docs/wire.md 12.5.1 in
 * ircord/e2ee). The server's challenge allows only the hand-off's passkey and requires user
 * verification; the one prompt also asks for the passkey's secret, which is removed before the
 * assertion goes to the server. A passkey that gives no secret throws NoPasskeySecret before
 * anything is sent, so the hand-off stays for another try. Returns the passkey's secret and the
 * 32-byte hand-off secret, for sealing to the app only.
 */
export async function takeHandoffSecret(handoff: string) {
  const { ceremony, options } = await apiClient().e2eePasskeyHandoffChallenge(handoff)
  const publicKey = withPrf(requestOptions(options))
  // Any other list would let the prompt use a passkey other than the hand-off's.
  if (publicKey.allowCredentials?.length !== 1) throw new HandoffInvalid()
  const credential = (await navigator.credentials.get({ publicKey })) as PublicKeyCredential | null
  if (!credential) throw new DOMException('No passkey was chosen.', 'NotAllowedError')
  const secret = passkeySecret(credential)
  if (!secret) throw new NoPasskeySecret()
  const taken = await apiClient().e2eeTakePasskeyHandoff(handoff, {
    ceremony,
    credential: credentialJSON(credential),
  })
  const handoffSecret = fromBase64(taken.secret)
  if (handoffSecret.length !== 32) throw new HandoffInvalid()
  return { secret, handoffSecret }
}

/**
 * Asks one of the given passkeys for its secret alone. The challenge is this page's own and the
 * signature is thrown away: nothing from this prompt goes to the server. Throws NoPasskeySecret
 * when the authenticator gives none.
 */
export async function askPasskeySecret(request: {
  rpId?: string
  credentialIds?: Uint8Array[]
}): Promise<PasskeySecret> {
  const credential = (await navigator.credentials.get({
    publicKey: withPrf({
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      ...(request.rpId && { rpId: request.rpId }),
      ...(request.credentialIds?.length && {
        allowCredentials: request.credentialIds.map((id) => ({
          type: 'public-key' as const,
          id: id as BufferSource,
        })),
      }),
      userVerification: 'required',
      timeout: 120_000,
    }),
  })) as PublicKeyCredential | null
  if (!credential) throw new DOMException('No passkey was chosen.', 'NotAllowedError')
  const secret = passkeySecret(credential)
  if (!secret) throw new NoPasskeySecret()
  return secret
}
