import assert from 'node:assert/strict'
import test from 'node:test'
import catalog from '../i18n/locales/en.json'
import {
  isActionSetting,
  searchSettings,
  settingsDestination,
  settingsHistoryTarget,
  type SettingsAccess,
  type SettingsMessages,
} from './settings-index'

const access: SettingsAccess = {
  nativeDevice: false,
  voice: false,
  emoteAdd: false,
  notificationTest: false,
  quietHours: false,
  install: false,
  localSpeech: true,
  localSpeechOn: false,
  speechServiceOn: true,
  passkeys: true,
  bots: true,
  hasBots: true,
  canAddBot: true,
}

test('the voice model settings open its switch until it is on', () => {
  assert.deepEqual(settingsDestination('local-voice', access), {
    section: 'notifications',
    setting: 'local-speech',
  })
  assert.deepEqual(settingsDestination('local-voice', { ...access, localSpeechOn: true }), {
    section: 'notifications',
    setting: 'local-voice',
  })
})

test('merged sections still open, at their first setting', () => {
  assert.deepEqual(settingsDestination('devices', access), {
    section: 'account',
    setting: 'device-sessions',
  })
  assert.deepEqual(settingsDestination('read-aloud', access), {
    section: 'notifications',
    setting: 'read-aloud-device',
  })
})

test('Device holds native settings and Account holds sessions on both platforms', () => {
  const desktop = { ...access, nativeDevice: true }
  assert.deepEqual(settingsDestination('device', desktop), { section: 'device' })
  assert.deepEqual(settingsDestination('device', access), { section: 'appearance' })
  assert.deepEqual(settingsDestination('notifications-status', desktop), {
    section: 'device',
    setting: 'notifications-status',
  })
  assert.deepEqual(settingsDestination('notifications-test', desktop), {
    section: 'device',
    setting: 'notifications-device',
  })
  assert.deepEqual(
    settingsDestination('notifications-test', { ...desktop, notificationTest: true }),
    {
      section: 'device',
      setting: 'notifications-test',
    },
  )
  assert.deepEqual(settingsDestination('notifications-device', access), {
    section: 'notifications',
    setting: 'notifications-device',
  })
  assert.deepEqual(settingsDestination('device-sessions', desktop), {
    section: 'account',
    setting: 'device-sessions',
  })
})

test('privacy settings open in Privacy', () => {
  for (const id of ['nsfw-content', 'ask-before-embeds', 'ignored-people'])
    assert.equal(settingsDestination(id, access).section, 'privacy')
  assert.deepEqual(settingsDestination('privacy', access), { section: 'privacy' })
})

test('voice controls open in Voice & video when voice is available', () => {
  const enabled = { ...access, voice: true }
  assert.deepEqual(settingsDestination('voice-video', enabled), { section: 'voice-video' })
  for (const setting of [
    'voice-microphone',
    'voice-noise-suppression',
    'voice-microphone-test',
    'voice-echo-cancellation',
    'voice-automatic-gain',
    'voice-microphone-gain',
  ]) {
    assert.deepEqual(settingsDestination(setting, enabled), { section: 'voice-video', setting })
    assert.deepEqual(settingsDestination(setting, access), { section: 'appearance' })
  }
})

test('the speech service settings open the voice source selector while the voice model is chosen', () => {
  const modelChosen = { ...access, localSpeechOn: true, speechServiceOn: false }
  for (const id of ['speech-service', 'speech-test', 'speech-remove']) {
    assert.deepEqual(settingsDestination(id, modelChosen), {
      section: 'notifications',
      setting: 'local-speech',
    })
    assert.deepEqual(settingsDestination(id, access), { section: 'notifications', setting: id })
  }
})

test('the Add a passkey link opens Account, at the add button where passkeys work', () => {
  assert.deepEqual(settingsDestination('add-passkey', access), {
    section: 'account',
    setting: 'add-passkey',
  })
  assert.deepEqual(settingsDestination('add-passkey', { ...access, passkeys: false }), {
    section: 'account',
  })
})

test('history keeps the section of a setting that starts something', () => {
  assert.equal(settingsHistoryTarget('add-passkey'), 'account')
  assert.equal(settingsHistoryTarget('add-emote'), 'emotes')
  assert.equal(settingsHistoryTarget('passkeys'), 'passkeys')
  assert.equal(settingsHistoryTarget('encryption'), 'encryption')
  assert.equal(settingsHistoryTarget('nonsense'), 'nonsense')
})

test('only the settings that start something are actions', () => {
  assert.equal(isActionSetting('add-passkey'), true)
  assert.equal(isActionSetting('add-emote'), true)
  assert.equal(isActionSetting('passkeys'), false)
  assert.equal(isActionSetting('add-network'), false)
  assert.equal(isActionSetting('account'), false)
})

test('settings search lists Passkeys only where passkeys work', () => {
  const lookup = (key: string) =>
    key.split('.').reduce<unknown>((value, part) => (value as Record<string, unknown>)?.[part], catalog)
  const messages: SettingsMessages = {
    t: (key) => {
      const value = lookup(key)
      return typeof value === 'string' ? value : key
    },
    te: (key) => lookup(key) !== undefined,
    list: (key) => {
      const value = lookup(key)
      return Array.isArray(value) ? (value as string[]) : []
    },
  }
  const found = (passkeys: boolean) =>
    searchSettings('passkey', { ...access, passkeys }, messages).results.some(
      (result) => result.entry.id === 'passkeys',
    )
  assert.equal(found(true), true)
  assert.equal(found(false), false)
})
