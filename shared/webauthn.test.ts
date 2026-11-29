import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  creationOptions,
  credentialJSON,
  fromBase64url,
  PASSKEY_NAME_LIMIT,
  passkeyCancelled,
  passkeyDefaultName,
  passkeyName,
  passkeySecret,
  PRF_INPUT,
  requestOptions,
  toBase64url,
  withPrf,
} from './webauthn'

const bytes = (...values: number[]) => new Uint8Array(values).buffer

test('base64url round-trips binary values without padding', () => {
  for (const length of [0, 1, 2, 3, 32, 33]) {
    const value = new Uint8Array(length).map((_, i) => (i * 97 + 251) % 256)
    const encoded = toBase64url(value)
    assert.doesNotMatch(encoded, /[+/=]/)
    assert.deepEqual(new Uint8Array(fromBase64url(encoded)), value)
  }
  assert.equal(toBase64url(bytes(0xfb, 0xff)), '-_8')
})

test('creation options decode the challenge, user ID and excluded credentials', () => {
  const options = creationOptions({
    challenge: toBase64url(bytes(1, 2, 3)),
    rp: { id: 'example.com', name: 'IRCord' },
    user: { id: toBase64url(bytes(9)), name: 'alice', displayName: 'alice' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
    excludeCredentials: [{ type: 'public-key', id: toBase64url(bytes(7, 7)) }],
    authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
  })
  assert.deepEqual(new Uint8Array(options.challenge as ArrayBuffer), new Uint8Array([1, 2, 3]))
  assert.deepEqual(new Uint8Array(options.user.id as ArrayBuffer), new Uint8Array([9]))
  assert.equal(options.user.name, 'alice')
  assert.equal(options.rp.id, 'example.com')
  assert.deepEqual(
    new Uint8Array(options.excludeCredentials![0]!.id as ArrayBuffer),
    new Uint8Array([7, 7]),
  )
  assert.equal(options.authenticatorSelection?.residentKey, 'required')
})

test('request options without a credential list stay without one', () => {
  const options = requestOptions({ challenge: toBase64url(bytes(5)), rpId: 'example.com' })
  assert.deepEqual(new Uint8Array(options.challenge as ArrayBuffer), new Uint8Array([5]))
  assert.equal(options.rpId, 'example.com')
  assert.equal('allowCredentials' in options, false)
})

test('a credential is encoded by hand when the browser has no toJSON', () => {
  const assertion = credentialJSON({
    id: 'AQI',
    rawId: bytes(1, 2),
    type: 'public-key',
    authenticatorAttachment: 'platform',
    response: {
      clientDataJSON: bytes(3),
      authenticatorData: bytes(4),
      signature: bytes(5),
      userHandle: bytes(6),
    } as unknown as AuthenticatorResponse,
    getClientExtensionResults: () => ({}),
  })
  assert.deepEqual(assertion, {
    id: 'AQI',
    rawId: 'AQI',
    type: 'public-key',
    response: { clientDataJSON: 'Aw', authenticatorData: 'BA', signature: 'BQ', userHandle: 'Bg' },
    clientExtensionResults: {},
    authenticatorAttachment: 'platform',
  })
  const attestation = credentialJSON({
    id: 'AQ',
    rawId: bytes(1),
    type: 'public-key',
    response: {
      clientDataJSON: bytes(3),
      attestationObject: bytes(8),
      getTransports: () => ['internal'],
    } as unknown as AuthenticatorResponse,
  })
  assert.deepEqual(attestation.response, {
    clientDataJSON: 'Aw',
    attestationObject: 'CA',
    transports: ['internal'],
  })
  const native = { ok: true, clientExtensionResults: { credProps: { rk: true } } }
  assert.deepEqual(
    credentialJSON({
      id: 'AQ',
      rawId: bytes(1),
      type: 'public-key',
      response: { clientDataJSON: bytes(3) } as AuthenticatorResponse,
      toJSON: () => native,
    }),
    native,
  )
})

test('the PRF output never goes to the server, from toJSON or encoded by hand', () => {
  const secret = 'we04MufuXtmD8QQzUuY3vwzGJJwdLPCxSeAfb81-NGY'
  const results = { credProps: { rk: true }, prf: { enabled: true, results: { first: secret } } }
  const fromBrowser = credentialJSON({
    id: 'AQ',
    rawId: bytes(1),
    type: 'public-key',
    response: { clientDataJSON: bytes(3) } as AuthenticatorResponse,
    toJSON: () => ({ id: 'AQ', response: {}, clientExtensionResults: results }),
  })
  assert.deepEqual(fromBrowser.clientExtensionResults, { credProps: { rk: true } })
  const byHand = credentialJSON({
    id: 'AQ',
    rawId: bytes(1),
    type: 'public-key',
    response: { clientDataJSON: bytes(3), signature: bytes(5) } as unknown as AuthenticatorResponse,
    getClientExtensionResults: () =>
      ({ prf: { results: { first: new Uint8Array(32).fill(7).buffer } } }) as never,
  })
  assert.deepEqual(byHand.clientExtensionResults, {})
  for (const sent of [fromBrowser, byHand]) {
    assert.doesNotMatch(JSON.stringify(sent), /prf|we04Mu/)
  }
})

test('the PRF input is asked for alongside other extensions', () => {
  const options = withPrf({
    challenge: bytes(1),
    extensions: { credProps: true },
  } as PublicKeyCredentialRequestOptions)
  assert.equal(options.extensions?.credProps, true)
  const first = (options.extensions as { prf: { eval: { first: Uint8Array } } }).prf.eval.first
  assert.equal(new TextDecoder().decode(first), PRF_INPUT)
  assert.equal(PRF_INPUT, 'ircord-e2ee/3 passkey unlock')
})

test('a prompt yields a passkey secret only with a 32-byte PRF output', () => {
  const output = new Uint8Array(32).fill(9)
  const found = passkeySecret({
    rawId: bytes(4, 5),
    getClientExtensionResults: () => ({ prf: { results: { first: output.buffer } } }) as never,
  })
  assert.deepEqual(found?.prf, output)
  assert.deepEqual(found?.credentialId, new Uint8Array([4, 5]))
  assert.equal(
    passkeySecret({ rawId: bytes(1), getClientExtensionResults: () => ({ prf: {} }) as never }),
    undefined,
  )
  assert.equal(
    passkeySecret({
      rawId: bytes(1),
      getClientExtensionResults: () =>
        ({ prf: { results: { first: new Uint8Array(16).buffer } } }) as never,
    }),
    undefined,
  )
  assert.equal(passkeySecret({ rawId: bytes(1) }), undefined)
})

test('only a closed or replaced prompt counts as cancelled', () => {
  assert.equal(passkeyCancelled(new DOMException('', 'NotAllowedError')), true)
  assert.equal(passkeyCancelled(new DOMException('', 'AbortError')), true)
  assert.equal(passkeyCancelled(new DOMException('', 'InvalidStateError')), false)
  assert.equal(passkeyCancelled(new Error('Forbidden')), false)
})

test('a new passkey is named after the browser and system', () => {
  const mac =
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15'
  const chrome =
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
  const edge = `${chrome.replace('X11; Linux x86_64', 'Windows NT 10.0; Win64; x64')} Edg/140.0.0.0`
  const iphone =
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
  assert.equal(passkeyDefaultName(mac), 'Safari on macOS')
  assert.equal(passkeyDefaultName(chrome), 'Chrome on Linux')
  assert.equal(passkeyDefaultName(edge), 'Edge on Windows')
  assert.equal(passkeyDefaultName(iphone), 'Safari on iOS')
  assert.equal(passkeyDefaultName(iphone.replace('Version/18.0', 'FxiOS/140.0')), 'Firefox on iOS')
  assert.equal(passkeyDefaultName(iphone.replace('Version/18.0', 'EdgiOS/140.0')), 'Edge on iOS')
  assert.equal(passkeyDefaultName(''), '')
})

test('a passkey name is cut to 64 characters without splitting one', () => {
  assert.equal(passkeyName('Laptop'), 'Laptop')
  const long = `${'a'.repeat(63)}🔑🔑`
  assert.equal(passkeyName(long), `${'a'.repeat(63)}🔑`)
  assert.equal(Array.from(passkeyName(long)).length, PASSKEY_NAME_LIMIT)
  // 64 emoji are 128 UTF-16 units; the server counts 64 characters and accepts them.
  assert.equal(passkeyName('🔑'.repeat(64)), '🔑'.repeat(64))
})
