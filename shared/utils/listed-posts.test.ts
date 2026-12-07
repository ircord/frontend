import assert from 'node:assert/strict'
import test from 'node:test'
import { ListedPosts } from './listed-posts'

test('a post two views list stays listed while one of them still lists it', () => {
  const listed = new ListedPosts()
  listed.set('links', ['a', 'b'])
  listed.set('news', ['b', 'c'])
  // News narrows its filter: it no longer lists b, Links still does.
  listed.set('news', ['c'])
  assert.ok(listed.has('b'))
  assert.ok(listed.has('c'))
  // Links refreshes with a different page: b is gone from every view.
  listed.set('links', ['a'])
  assert.ok(!listed.has('b'))
  assert.ok(listed.has('a'))
})

test('releasing a view drops only the posts no other view lists', () => {
  const listed = new ListedPosts()
  listed.set('links', ['a', 'b'])
  listed.set('news', ['b'])
  listed.release('links')
  assert.ok(!listed.has('a'))
  assert.ok(listed.has('b'))
  listed.release('news')
  assert.ok(!listed.has('b'))
})

test('a view setting the same posts again counts them once', () => {
  const listed = new ListedPosts()
  listed.set('news', ['a', 'a'])
  listed.set('news', ['a'])
  listed.release('news')
  assert.ok(!listed.has('a'))
  // Releasing a view that lists nothing changes nothing.
  listed.release('gallery')
  assert.ok(!listed.has('a'))
})
