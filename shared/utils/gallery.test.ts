import assert from 'node:assert/strict'
import test from 'node:test'
import { GALLERY_TAG, galleryFilter, galleryKinds } from './gallery'
import { linkQueryParams } from './link-catalog'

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
