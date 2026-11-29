/**
 * Conversion between the server's WebAuthn options (their JSON form, with base64url binary fields)
 * and the browser's credential API, which wants and returns ArrayBuffers. Browsers with
 * PublicKeyCredential.parseCreationOptionsFromJSON and toJSON() do this themselves; these
 * helpers cover browsers that have WebAuthn without those methods.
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

/** The credential as PublicKeyCredential.toJSON() returns it, which the server reads. */
export function credentialJSON(credential: CredentialLike): Json {
  if (typeof credential.toJSON === 'function') {
    try {
      return object(credential.toJSON())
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
    clientExtensionResults: credential.getClientExtensionResults?.() ?? {},
    ...(credential.authenticatorAttachment
      ? { authenticatorAttachment: credential.authenticatorAttachment }
      : {}),
  }
}

/** The person closed or declined the browser's passkey prompt, or another prompt replaced it. */
export function passkeyCancelled(error: unknown) {
  const name = (error as { name?: string } | null)?.name
  return name === 'NotAllowedError' || name === 'AbortError'
}

/** "Chrome on macOS", from the User-Agent, as the default name of a new passkey. */
export function passkeyDefaultName(userAgent: string) {
  const browser = /Edg\//.test(userAgent)
    ? 'Edge'
    : /OPR\//.test(userAgent)
      ? 'Opera'
      : /Firefox\//.test(userAgent)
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
