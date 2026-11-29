import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  creationOptions,
  credentialJSON,
  fromBase64url,
  handoffCallback,
  handoffRequest,
  passkeyCancelled,
  passkeyDefaultName,
  requestOptions,
  toBase64url,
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
  const native = { ok: true }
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
  assert.equal(passkeyDefaultName(''), '')
})

test('the hand-off page accepts only a well-formed challenge and a loopback port', () => {
  const challenge = 'A'.repeat(42) + '_'
  assert.deepEqual(handoffRequest({ challenge, port: '49152' }), { challenge, port: 49152 })
  assert.equal(handoffRequest({ challenge, port: '80' }), null)
  assert.equal(handoffRequest({ challenge, port: '65536' }), null)
  assert.equal(handoffRequest({ challenge, port: '4915x' }), null)
  assert.equal(handoffRequest({ challenge: challenge.slice(1), port: '49152' }), null)
  assert.equal(handoffRequest({ challenge: `${challenge.slice(1)}=`, port: '49152' }), null)
  assert.equal(handoffRequest({ challenge: [challenge], port: '49152' }), null)
})

test('the hand-off page returns to the app on 127.0.0.1 only', () => {
  assert.equal(
    handoffCallback(49152, { code: 'a b&c' }),
    'http://127.0.0.1:49152/callback?code=a+b%26c',
  )
  assert.equal(
    handoffCallback(49152, { error: 'cancelled' }),
    'http://127.0.0.1:49152/callback?error=cancelled',
  )
})
