import assert from 'node:assert/strict'
import test from 'node:test'
import type { Message } from '../types/chat'
import {
  activeToken,
  channelTagIds,
  emptyFilters,
  filterChips,
  filterCount,
  hasChannelTag,
  matchesSearch,
  sanitizeRecent,
  searchParams,
  withChip,
  withoutChip,
} from './search-filter'

const news = { key: 'channel-tag' as const, value: 'news' }

test('a channel-tag: chip is counted, shown and sent as channelTag', () => {
  const filters = withChip(emptyFilters(), news)
  assert.deepEqual(filters.channelTags, ['news'])
  assert.equal(filterCount(filters), 1)
  assert.deepEqual(filterChips(filters), [news])
  assert.deepEqual(searchParams('', filters).channelTag, ['news'])
  const cleared = withoutChip(filters, news)
  assert.deepEqual(cleared.channelTags, [])
  assert.equal(searchParams('', cleared).channelTag, undefined)
})

test('at most eight channel tags can be chosen', () => {
  let filters = emptyFilters()
  for (let i = 0; i < 10; i++) filters = withChip(filters, { key: 'channel-tag', value: `t${i}` })
  assert.equal(filters.channelTags?.length, 8)
})

test('filters saved before channel tags still work', () => {
  const old = { from: [], mentions: [], in: [], has: [] }
  assert.equal(filterCount(old), 0)
  assert.deepEqual(filterChips(old), [])
  assert.deepEqual(withChip(old, news).channelTags, ['news'])
})

test('channel-tag: is recognised while it is typed', () => {
  assert.deepEqual(activeToken('kernel channel-tag:ne'), {
    key: 'channel-tag',
    value: 'ne',
    start: 7,
  })
})

test('recent searches keep only valid, unreserved, distinct channel tags', () => {
  const [recent] = sanitizeRecent([
    {
      text: 'x',
      filters: { channelTags: ['news', 'news', 'nsfw', 'nsfw-art', 'all', 'BAD', 'gallery'] },
    },
  ])
  assert.deepEqual(recent?.filters.channelTags, ['news', 'gallery'])
  assert.deepEqual(channelTagIds('news'), [])
})

const tagged = { kind: 'channel', joined: true, channelSettings: { tags: ['news'] } }

test('only a joined channel shows its tags', () => {
  assert.equal(hasChannelTag(tagged, ['news']), true)
  assert.equal(hasChannelTag(tagged, ['gallery']), false)
  assert.equal(hasChannelTag({ ...tagged, joined: false }, ['news']), false)
  assert.equal(hasChannelTag({ ...tagged, kicked: { by: 'op' } }, ['news']), false)
  assert.equal(hasChannelTag({ ...tagged, party: { id: 'p1' } }, ['news']), false)
  assert.equal(hasChannelTag({ ...tagged, kind: 'direct' }, ['news']), false)
  assert.equal(hasChannelTag(undefined, ['news']), false)
})

test('offline and demo search apply channel-tag: through the conversation', () => {
  const message = {
    id: 'm1',
    conversationId: 'c1',
    senderId: 'a',
    text: 'hello',
    createdAt: new Date().toISOString(),
    kind: 'message',
    reactions: [],
  } as unknown as Message
  const filters = { ...emptyFilters(), channelTags: ['news'] }
  const nobody = () => undefined
  assert.equal(
    matchesSearch(message, '', filters, nobody, () => tagged),
    true,
  )
  assert.equal(
    matchesSearch(message, '', filters, nobody, () => ({ ...tagged, joined: false })),
    false,
  )
  assert.equal(matchesSearch(message, '', filters, nobody), false)
})
