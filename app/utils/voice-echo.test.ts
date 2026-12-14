import assert from 'node:assert/strict'
import test from 'node:test'
import { voiceSignalURL } from './voice-echo'

test('voiceSignalURL accepts /voice on the web page origin', () => {
  assert.equal(
    voiceSignalURL('wss://chat.example.com/voice', 'https://chat.example.com'),
    'wss://chat.example.com/voice',
  )
  assert.equal(
    voiceSignalURL('ws://127.0.0.1:3000/voice', 'http://127.0.0.1:3000'),
    'ws://127.0.0.1:3000/voice',
  )
})

test('voiceSignalURL checks the desktop app server, not the app page origin', () => {
  // The desktop app's page loads from tauri://localhost or http://tauri.localhost and passes
  // its chosen server instead.
  assert.equal(
    voiceSignalURL('wss://chat.example.com/voice', 'https://chat.example.com'),
    'wss://chat.example.com/voice',
  )
  for (const pageOrigin of ['tauri://localhost', 'http://tauri.localhost'])
    assert.throws(
      () => voiceSignalURL('wss://chat.example.com/voice', pageOrigin),
      /Invalid voice server/,
    )
})

test('voiceSignalURL rejects another server, path, scheme or extra parts', () => {
  for (const value of [
    'wss://elsewhere.example/voice',
    'ws://chat.example.com/voice',
    'wss://chat.example.com/voice/rtc',
    'wss://user:pass@chat.example.com/voice',
    'wss://chat.example.com/voice?x=1',
    'wss://chat.example.com/voice#x',
  ])
    assert.throws(() => voiceSignalURL(value, 'https://chat.example.com'), /Invalid voice server/)
})
