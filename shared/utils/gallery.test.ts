import assert from 'node:assert/strict'
import test from 'node:test'
import type { Message } from '../types/chat'
import { GALLERY_TAG, galleryFilter, galleryKinds, galleryListed, hasPicture } from './gallery'
import { linkQueryParams } from './link-catalog'

const channel = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  kind: 'channel',
  inServerViews: true,
  channelSettings: { tags: [GALLERY_TAG], nsfw: false },
  ...extra,
})

test('a filter never shares its kinds with the Gallery constant', () => {
  const filter = galleryFilter({ includeNsfw: false })
  filter.kinds.push('link')
  assert.deepEqual(galleryKinds, ['image', 'gif'])
})

test('the server-wide Gallery lists tagged channels in server-wide views', () => {
  const view = { includeNsfw: false }
  assert.equal(galleryListed(channel('art'), view), true)
  assert.equal(galleryListed(channel('art', { inServerViews: false }), view), false)
  assert.equal(
    galleryListed(channel('art', { channelSettings: { tags: ['news'], nsfw: false } }), view),
    false,
  )
  assert.equal(galleryListed(channel('art', { joined: false }), view), false)
  assert.equal(galleryListed(undefined, view), false)
})

test('NSFW and unclassified channels count only with Include NSFW on', () => {
  const nsfw = channel('late', { channelSettings: { tags: [GALLERY_TAG], nsfw: true } })
  const unknown = channel('new', { channelSettings: { tags: [GALLERY_TAG] } })
  assert.equal(galleryListed(nsfw, { includeNsfw: false }), false)
  assert.equal(galleryListed(unknown, { includeNsfw: false }), false)
  assert.equal(galleryListed(nsfw, { includeNsfw: true }), true)
})

test("a channel's own Gallery lists only that channel, whatever its tags", () => {
  const untagged = channel('chat', { inServerViews: false, channelSettings: { tags: [] } })
  assert.equal(galleryListed(untagged, { conversationId: 'chat', includeNsfw: false }), true)
  assert.equal(galleryListed(channel('art'), { conversationId: 'chat', includeNsfw: false }), false)
})

test('only posts with an image or GIF link, or an image upload, count as pictures', () => {
  const post = (text: string, extra: Partial<Message> = {}) => ({ text, ...extra }) as Message
  assert.equal(hasPicture(post('look https://example.com/cat.jpg')), true)
  assert.equal(hasPicture(post('https://media.tenor.com/x/dance.gif')), true)
  assert.equal(hasPicture(post('read https://example.com/article')), false)
  assert.equal(hasPicture(post('`https://example.com/cat.jpg` in code')), false)
  assert.equal(
    hasPicture(
      post('caption', {
        attachment: { name: 'a.png', url: '/f/a.png', contentType: 'image/png', alt: '' },
      } as Partial<Message>),
    ),
    true,
  )
})

test('the server-wide Gallery asks for images and GIFs from gallery channels, NSFW left out', () => {
  const params = linkQueryParams(galleryFilter({ includeNsfw: false }))
  assert.equal(params.scope, 'server')
  assert.deepEqual(params.channelTag, [GALLERY_TAG])
  assert.deepEqual(params.kind, ['image', 'gif'])
  assert.equal(params.sensitive, 'exclude')
  assert.equal(params.conversation, undefined)
})

test('Include NSFW asks the server-wide Gallery for sensitive sources too', () => {
  assert.equal(linkQueryParams(galleryFilter({ includeNsfw: true })).sensitive, 'include')
})

test("a channel's own Gallery lists that channel whatever its tags", () => {
  const params = linkQueryParams(galleryFilter({ conversationId: 'c1', includeNsfw: true }))
  assert.deepEqual(params.conversation, ['c1'])
  assert.deepEqual(params.kind, galleryKinds)
  assert.equal(params.scope, undefined)
  assert.equal(params.channelTag, undefined)
  // The channel's own view leaves sensitivity to blurring, as Links does.
  assert.equal(params.sensitive, undefined)
})
