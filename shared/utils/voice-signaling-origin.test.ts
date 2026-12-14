import assert from 'node:assert/strict'
import test from 'node:test'
import { voiceSignalingOriginAllowed } from './voice-signaling-origin'

const server = 'https://chat.example.com'
const withToken = 'https://chat.example.com/voice/rtc/v1?access_token=token'
const withoutToken = 'https://chat.example.com/voice/rtc/v1'

test('voice signaling accepts this server, with or without a token', () => {
  assert.equal(voiceSignalingOriginAllowed(server, server, withToken), true)
  assert.equal(voiceSignalingOriginAllowed(server, server, withoutToken), true)
})

test('voice signaling accepts the desktop app origins only with a token', () => {
  for (const origin of ['tauri://localhost', 'http://tauri.localhost']) {
    assert.equal(voiceSignalingOriginAllowed(origin, server, withToken), true)
    assert.equal(voiceSignalingOriginAllowed(origin, server, withoutToken), false)
    assert.equal(
      voiceSignalingOriginAllowed(origin, server, `${withoutToken}?access_token=`),
      false,
    )
  }
})

test('voice signaling rejects other origins and a missing origin, even with a token', () => {
  for (const origin of [
    'https://elsewhere.example',
    'http://chat.example.com',
    'tauri://elsewhere',
    'https://tauri.localhost',
    null,
  ]) {
    assert.equal(voiceSignalingOriginAllowed(origin, server, withToken), false)
  }
})
