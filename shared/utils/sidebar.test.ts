import assert from 'node:assert/strict'
import test from 'node:test'
import type { Conversation } from '../types/chat'
import { groupChannel } from '../e2ee/types'
import { conversationSection } from './sidebar'

const conversation = (over: Partial<Conversation>): Conversation => ({
  id: 'c1',
  networkId: 'net',
  kind: 'channel',
  name: '#ircord',
  topic: '',
  unreadCount: 0,
  mentionCount: 0,
  favorite: false,
  joined: true,
  memberIds: [],
  ...over,
})

test('an encrypted group is listed with the channels of its server', () => {
  const group = conversation({ name: groupChannel('0123456789abcdef0123456789abcdef') })
  assert.equal(conversationSection(group), 'channels')
  assert.equal(conversationSection(conversation({ name: '#ircord' })), 'channels')
})

test('direct messages and parties are listed under direct messages', () => {
  assert.equal(conversationSection(conversation({ kind: 'direct', name: 'alice' })), 'directs')
  const party = conversation({ party: {} as NonNullable<Conversation['party']> })
  assert.equal(conversationSection(party), 'directs')
})

test('a favorite is listed under favorites, an encrypted group too', () => {
  const group = conversation({
    name: groupChannel('0123456789abcdef0123456789abcdef'),
    favorite: true,
  })
  assert.equal(conversationSection(group), 'favorites')
})
