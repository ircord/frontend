import assert from 'node:assert/strict'
import test from 'node:test'
import { sanitizeContentViews, sanitizePreferences } from './preferences'

test('the NSFW opt-in is one account-wide switch, off unless set to true', () => {
  assert.equal(sanitizePreferences({}).showNsfw, false)
  assert.equal(sanitizePreferences({ showNsfw: 'yes' }).showNsfw, false)
  assert.equal(sanitizePreferences({ showNsfw: true }).showNsfw, true)
})

test('the channel guide notice stays until it is marked seen', () => {
  assert.equal(sanitizePreferences({}).channelGuideSeen, false)
  assert.equal(sanitizePreferences({ channelGuideSeen: 1 }).channelGuideSeen, false)
  assert.equal(sanitizePreferences({ channelGuideSeen: true }).channelGuideSeen, true)
})

test('stored view filters default to none, with NSFW left out', () => {
  assert.deepEqual(sanitizePreferences({}).contentViews, {})
  assert.deepEqual(
    sanitizePreferences({ contentViews: { links: { channelTags: ['news'], includeNsfw: true } } })
      .contentViews,
    { links: { channelTags: ['news'], includeNsfw: true } },
  )
  assert.deepEqual(sanitizeContentViews({ links: { includeNsfw: 'yes' } }), {
    links: { channelTags: [], includeNsfw: false },
  })
})

test('stored view tags keep valid, unreserved, distinct IDs, at most eight', () => {
  const tags = ['news', 'news', 'nsfw', 'sfw', 'all', 'none', 'nsfw-art', 'Bad', '-x', 1]
  assert.deepEqual(sanitizeContentViews({ links: { channelTags: tags } }).links?.channelTags, [
    'news',
  ])
  const many = 'abcdefghij'.split('')
  assert.deepEqual(
    sanitizeContentViews({ links: { channelTags: many } }).links?.channelTags,
    many.slice(0, 8),
  )
})

test('stored views keep the first 20 valid view names, like the backend', () => {
  const views = Object.fromEntries(
    Array.from({ length: 25 }, (_, i) => [`v${String(i).padStart(2, '0')}`, {}]),
  )
  const kept = Object.keys(sanitizeContentViews({ ...views, 'bad key!': {} }))
  assert.equal(kept.length, 20)
  assert.equal(kept[0], 'v00')
  assert.ok(!kept.includes('bad key!'))
})
