/**
 * Conversion between the server's WebAuthn options (their JSON form, with base64url binary fields)
 * and the browser's credential API, which wants and returns ArrayBuffers. The options are
 * converted by hand, which works in every browser with WebAuthn; credentialJSON prefers the
 * browser's own toJSON() and encodes by hand where it is missing.
 */

type Json = Record<string, unknown>

export function toBase64url(bytes: ArrayBuffer | ArrayBufferView) {
  const view =
    bytes instanceof ArrayBuffer
      ? new Uint8Array(bytes)
      : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let binary = ''
  for (let offset = 0; offset < view.length; offset += 8192)
    binary += String.fromCharCode(...view.subarray(offset, offset + 8192))
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromBase64url(value: string): ArrayBuffer {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

const object = (value: unknown): Json =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {}

function descriptors(list: unknown) {
  return Array.isArray(list)
    ? list.map((entry) => {
        const item = object(entry)
        return { ...item, id: fromBase64url(String(item.id ?? '')) }
      })
    : undefined
}

/** PublicKeyCredentialCreationOptionsJSON → the options navigator.credentials.create takes. */
export function creationOptions(json: unknown): PublicKeyCredentialCreationOptions {
  const options = object(json)
  const user = object(options.user)
  const { excludeCredentials, ...rest } = options
  return {
    ...rest,
    challenge: fromBase64url(String(options.challenge ?? '')),
    user: { ...user, id: fromBase64url(String(user.id ?? '')) },
    ...(excludeCredentials ? { excludeCredentials: descriptors(excludeCredentials) } : {}),
  } as unknown as PublicKeyCredentialCreationOptions
}

/** PublicKeyCredentialRequestOptionsJSON → the options navigator.credentials.get takes. */
export function requestOptions(json: unknown): PublicKeyCredentialRequestOptions {
  const options = object(json)
  const { allowCredentials, ...rest } = options
  return {
    ...rest,
    challenge: fromBase64url(String(options.challenge ?? '')),
    ...(allowCredentials ? { allowCredentials: descriptors(allowCredentials) } : {}),
  } as unknown as PublicKeyCredentialRequestOptions
}

interface CredentialLike {
  id: string
  rawId: ArrayBuffer
  type: string
  authenticatorAttachment?: string | null
  response: AuthenticatorResponse
  getClientExtensionResults?: () => AuthenticationExtensionsClientOutputs
  toJSON?: () => unknown
}

/**
 * The extension results without the PRF output. That output unlocks the account's encryption
 * identity (docs/wire.md 12.1 in ircord/e2ee) and must never reach the server; the server's
 * verification does not use it.
 */
function withoutPrf(results: unknown): Json {
  const { prf: _secret, ...rest } = object(results)
  return rest
}

/**
 * The credential as PublicKeyCredential.toJSON() returns it, which the server reads, with the PRF
 * extension's output removed.
 */
export function credentialJSON(credential: CredentialLike): Json {
  if (typeof credential.toJSON === 'function') {
    try {
      const json = object(credential.toJSON())
      return { ...json, clientExtensionResults: withoutPrf(json.clientExtensionResults) }
    } catch {
      // Some browsers expose toJSON but refuse it for some authenticators; encode by hand.
    }
  }
  const response = credential.response as AuthenticatorResponse & {
    attestationObject?: ArrayBuffer
    authenticatorData?: ArrayBuffer
    signature?: ArrayBuffer
    userHandle?: ArrayBuffer | null
    getTransports?: () => string[]
  }
  const encoded: Json = { clientDataJSON: toBase64url(response.clientDataJSON) }
  if (response.attestationObject) {
    encoded.attestationObject = toBase64url(response.attestationObject)
    encoded.transports = response.getTransports?.() ?? []
  }
  if (response.authenticatorData)
    encoded.authenticatorData = toBase64url(response.authenticatorData)
  if (response.signature) encoded.signature = toBase64url(response.signature)
  if (response.userHandle) encoded.userHandle = toBase64url(response.userHandle)
  return {
    id: credential.id,
    rawId: toBase64url(credential.rawId),
    type: credential.type,
    response: encoded,
    clientExtensionResults: withoutPrf(credential.getClientExtensionResults?.()),
    ...(credential.authenticatorAttachment
      ? { authenticatorAttachment: credential.authenticatorAttachment }
      : {}),
  }
}

/**
 * The PRF extension's input for unlocking encrypted chats (docs/wire.md 12.1 in ircord/e2ee). The
 * browser hashes it with its own prefix before it reaches the authenticator.
 */
export const PRF_INPUT = 'ircord-e2ee/3 passkey unlock'

/**
 * Options with the PRF extension asked for, for creation and request options alike. The prompt
 * then also yields the passkey's secret, when the authenticator has one.
 */
export function withPrf<
  T extends PublicKeyCredentialRequestOptions | PublicKeyCredentialCreationOptions,
>(options: T): T {
  const first = new TextEncoder().encode(PRF_INPUT)
  return {
    ...options,
    extensions: { ...options.extensions, prf: { eval: { first } } },
  } as T
}

/** A passkey's secret from one prompt: its credential ID and the 32-byte PRF output. */
export interface PasskeySecret {
  credentialId: Uint8Array
  prf: Uint8Array
}

function bytesOf(value: unknown) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value))
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  return undefined
}

/**
 * The PRF output of a prompt, or undefined when the authenticator gave none. The client decides by
 * this result, never by the browser's capability flag.
 */
export function passkeySecret(credential: {
  rawId: ArrayBuffer
  getClientExtensionResults?: () => AuthenticationExtensionsClientOutputs
}): PasskeySecret | undefined {
  const results = credential.getClientExtensionResults?.() as
    { prf?: { results?: { first?: unknown } } } | undefined
  const first = bytesOf(results?.prf?.results?.first)
  if (!first || first.length !== 32) return undefined
  return { credentialId: new Uint8Array(credential.rawId.slice(0)), prf: new Uint8Array(first) }
}

/** The person closed or declined the browser's passkey prompt, or another prompt replaced it. */
export function passkeyCancelled(error: unknown) {
  const name = (error as { name?: string } | null)?.name
  return name === 'NotAllowedError' || name === 'AbortError'
}

/** "Chrome on macOS", from the User-Agent, as the default name of a new passkey. */
export function passkeyDefaultName(userAgent: string) {
  // Firefox and Edge on iOS carry "Safari/" and their own tokens, FxiOS and EdgiOS.
  const browser = /Edg\/|EdgiOS\/|EdgA\//.test(userAgent)
    ? 'Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /Firefox\/|FxiOS\//.test(userAgent)
        ? 'Firefox'
        : /Chrome\/|CriOS\//.test(userAgent)
          ? 'Chrome'
          : /Safari\//.test(userAgent)
            ? 'Safari'
            : ''
  const os = /iPad/.test(userAgent)
    ? 'iPadOS'
    : /iPhone|iPod/.test(userAgent)
      ? 'iOS'
      : /Android/.test(userAgent)
        ? 'Android'
        : /Mac OS X|Macintosh/.test(userAgent)
          ? 'macOS'
          : /Windows/.test(userAgent)
            ? 'Windows'
            : /CrOS/.test(userAgent)
              ? 'ChromeOS'
              : /Linux/.test(userAgent)
                ? 'Linux'
                : ''
  return browser && os ? `${browser} on ${os}` : browser || os || ''
}

/** The server's limit on a passkey name: 64 characters, counted as code points, not UTF-16 units. */
export const PASSKEY_NAME_LIMIT = 64
/** The name cut to the server's limit without splitting a character such as an emoji. */
export const passkeyName = (name: string) => Array.from(name).slice(0, PASSKEY_NAME_LIMIT).join('')
