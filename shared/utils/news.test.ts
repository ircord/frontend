import assert from 'node:assert/strict'
import test from 'node:test'
import { linkQueryParams } from './link-catalog'
import { isNewsChannel, newsChannels, newsFilter, newsKinds, newsListed, NEWS_TAG } from './news'

const channel = (
  tags: string[],
  extra: Record<string, unknown> = {},
): {
  id?: string
  kind: string
  joined?: boolean
  inServerViews?: boolean
  channelSettings?: { tags?: string[]; nsfw?: boolean }
} => ({
  kind: 'channel',
  joined: true,
  inServerViews: true,
  channelSettings: { tags, nsfw: false },
  ...extra,
})

test('the server-wide feed asks for news channels in server scope, NSFW left out', () => {
  const params = linkQueryParams(
    newsFilter({ conversations: [], network: '', q: '', includeNsfw: false }),
  )
  assert.equal(params.scope, 'server')
  assert.deepEqual(params.channelTag, [NEWS_TAG])
  assert.equal(params.sensitive, 'exclude')
  assert.deepEqual(params.kind, newsKinds)
  assert.equal(params.conversation, undefined)
})

test('News leaves images and GIFs to the Gallery', () => {
  assert.ok(!newsKinds.includes('image'))
  assert.ok(!newsKinds.includes('gif'))
  assert.ok(newsKinds.includes('link'))
})

test('Include NSFW asks the server-wide feed for sensitive sources', () => {
  const params = linkQueryParams(
    newsFilter({ conversations: [], network: 'libera', q: '', includeNsfw: true }),
  )
  assert.equal(params.sensitive, 'include')
  assert.equal(params.network, 'libera')
})

test("a channel's own feed lists its news posts without server scope", () => {
  const params = linkQueryParams(
    newsFilter({ conversations: ['news'], network: 'libera', q: 'kernel', includeNsfw: true }),
  )
  assert.deepEqual(params.conversation, ['news'])
  assert.deepEqual(params.channelTag, [NEWS_TAG])
  assert.equal(params.scope, undefined)
  assert.equal(params.sensitive, undefined)
  // A chosen channel already names its network.
  assert.equal(params.network, undefined)
  assert.equal(params.q, 'kernel')
})

test('only joined news channels feed News', () => {
  assert.ok(isNewsChannel(channel(['news'])))
  assert.ok(isNewsChannel(channel(['gallery', 'news'])))
  assert.ok(!isNewsChannel(channel(['gallery'])))
  assert.ok(!isNewsChannel(channel(['news'], { joined: false })))
  assert.ok(!isNewsChannel(channel(['news'], { party: { id: 'p' } })))
  assert.ok(!isNewsChannel(channel(['news'], { kind: 'direct' })))
  assert.ok(!isNewsChannel(undefined))
  assert.deepEqual(
    newsChannels([
      channel(['news'], { id: 'a' }),
      channel([], { id: 'b' }),
      channel(['news'], { id: 'c', kicked: true }),
    ]).map((c) => c.id),
    ['a'],
  )
})

test('new posts count in the feed only where the server would list them', () => {
  const server = { conversations: [], includeNsfw: false }
  assert.ok(newsListed(channel(['news']), server))
  assert.ok(!newsListed(channel(['gallery']), server))
  // Hidden channels stay out of the server-wide feed, but their own feed lists them.
  assert.ok(!newsListed(channel(['news'], { inServerViews: false }), server))
  assert.ok(
    newsListed(channel(['news'], { inServerViews: false }), {
      conversations: ['x'],
      includeNsfw: false,
    }),
  )
  const nsfw = channel([], { channelSettings: { tags: ['news'], nsfw: true } })
  assert.ok(!newsListed(nsfw, server))
  assert.ok(newsListed(nsfw, { ...server, includeNsfw: true }))
  // Unknown sensitivity stays out until Include NSFW is on.
  const unknown = channel([], { channelSettings: { tags: ['news'] } })
  assert.ok(!newsListed(unknown, server))
})
