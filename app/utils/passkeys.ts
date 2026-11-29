import { creationOptions, credentialJSON, requestOptions } from '../../shared/webauthn'
import type { components } from '../../shared/generated/api'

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

async function answer(
  options: unknown,
  mediation?: CredentialMediationRequirement,
  signal?: AbortSignal,
) {
  const credential = await navigator.credentials.get({
    publicKey: requestOptions(options),
    ...(mediation ? { mediation } : {}),
    ...(signal ? { signal } : {}),
  })
  if (!credential) throw new DOMException('No passkey was chosen.', 'NotAllowedError')
  return credentialJSON(credential as PublicKeyCredential)
}

/**
 * Sign in with any of the person's passkeys for this server; no username is needed. With
 * `autofill`, the browser offers the passkeys in the username field's suggestions instead of
 * opening its own prompt, until `signal` aborts. `started` passes options already fetched.
 */
export async function signInWithPasskey(
  autofill = false,
  signal?: AbortSignal,
  started?: Schema['PasskeyOptions'],
) {
  const { ceremony, options } = started ?? (await apiClient().passkeySignInOptions())
  const credential = await answer(options, autofill ? 'conditional' : undefined, signal)
  return apiClient().passkeySignIn({ ceremony, credential })
}

/** Prove presence with one of this account's passkeys; the result replaces the password once. */
export async function confirmWithPasskey() {
  const { ceremony, options } = await apiClient().passkeyConfirmationOptions()
  const credential = await answer(options)
  const { confirmation } = await apiClient().confirmPasskey({ ceremony, credential })
  return confirmation
}

/** Create a passkey in the browser or password manager; `save` then records it with a name. */
export async function createPasskey(proof: PasswordProof) {
  const { ceremony, options } = await apiClient().passkeyRegistrationOptions(proof)
  const credential = await navigator.credentials.create({ publicKey: creationOptions(options) })
  if (!credential) throw new DOMException('No passkey was created.', 'NotAllowedError')
  const body = credentialJSON(credential as PublicKeyCredential)
  return {
    save: (name: string): Promise<Schema['Passkey']> =>
      apiClient().addPasskey({ ceremony, name, credential: body }),
  }
}
