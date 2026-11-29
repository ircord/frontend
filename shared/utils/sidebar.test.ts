import assert from 'node:assert/strict'
import test from 'node:test'
import type { Conversation } from '../types/chat'
import { conversationSection } from './sidebar'

// Conversations carry channel names without their `#`.
const groupName = `e2ee-${'0123456789abcdef'.repeat(2)}`

const conversation = (over: Partial<Conversation>): Conversation => ({
  id: 'c1',
  networkId: 'net',
  kind: 'channel',
  name: 'ircord',
  topic: '',
  unreadCount: 0,
  mentionCount: 0,
  favorite: false,
  joined: true,
  memberIds: [],
  ...over,
})

test('an encrypted group is listed with the channels of its server', () => {
  assert.equal(conversationSection(conversation({ name: groupName })), 'channels')
  assert.equal(conversationSection(conversation({ name: 'ircord' })), 'channels')
})

test('direct messages and parties are listed under direct messages', () => {
  assert.equal(conversationSection(conversation({ kind: 'direct', name: 'alice' })), 'directs')
  const party = conversation({ party: {} as NonNullable<Conversation['party']> })
  assert.equal(conversationSection(party), 'directs')
})

test('a favorite is listed under favorites, an encrypted group too', () => {
  assert.equal(conversationSection(conversation({ name: groupName, favorite: true })), 'favorites')
})
