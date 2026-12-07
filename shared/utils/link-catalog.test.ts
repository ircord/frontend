import assert from 'node:assert/strict'
import test from 'node:test'
import {
  cardSensitivity,
  countPosted,
  linkQueryParams,
  viewsAffected,
  type LinkFilter,
} from './link-catalog'

const all: LinkFilter = { conversations: [], network: '', kinds: [], q: '' }

test('without chosen channels Links asks for server-wide views, NSFW left out', () => {
  const params = linkQueryParams(all)
  assert.equal(params.scope, 'server')
  assert.equal(params.sensitive, 'exclude')
  assert.equal(params.conversation, undefined)
  assert.equal(params.channelTag, undefined)
})

test('Include NSFW asks for sensitive sources too', () => {
  assert.equal(linkQueryParams({ ...all, includeNsfw: true }).sensitive, 'include')
})

test('chosen channels are their own view and keep the earlier request', () => {
  const params = linkQueryParams({ ...all, conversations: ['c1'], includeNsfw: true })
  assert.equal(params.scope, undefined)
  assert.equal(params.sensitive, undefined)
  assert.deepEqual(params.conversation, ['c1'])
})

test('chosen channel tags are sent in either view', () => {
  assert.deepEqual(linkQueryParams({ ...all, channelTags: ['news'] }).channelTag, ['news'])
  assert.deepEqual(
    linkQueryParams({ ...all, conversations: ['c1'], channelTags: ['news'] }).channelTag,
    ['news'],
  )
})

const channel = {
  joined: true,
  modes: 'nt',
  inServerViews: true,
  channelSettings: { nsfw: false, tags: ['news'], serverViews: 'auto' },
}
const settings = (changes: object) => ({
  ...channel,
  channelSettings: { ...channel.channelSettings, ...changes },
})

test('an update that keeps the classification reloads no view', () => {
  assert.equal(viewsAffected(channel, settings({})), false)
  assert.equal(viewsAffected(channel, { ...channel, modes: 'tn' }), false)
  assert.equal(viewsAffected(channel, { ...channel, modes: 'ntm' }), false)
  assert.equal(
    viewsAffected(settings({ tags: ['news', 'gallery'] }), settings({ tags: ['gallery', 'news'] })),
    false,
  )
})

test('a change to tags, participation, sensitivity, hidden modes or membership reloads views', () => {
  assert.equal(viewsAffected(channel, settings({ tags: ['gallery'] })), true)
  assert.equal(viewsAffected(channel, settings({ serverViews: 'exclude' })), true)
  assert.equal(viewsAffected(channel, settings({ nsfw: true })), true)
  assert.equal(viewsAffected(channel, { ...channel, modes: 'nst' }), true)
  assert.equal(viewsAffected(channel, { ...channel, modes: 'ntk' }), true)
  assert.equal(viewsAffected(channel, { ...channel, joined: false }), true)
  assert.equal(viewsAffected(channel, { ...channel, inServerViews: false }), true)
})

test('settings that become known or unknown reload views', () => {
  assert.equal(viewsAffected(undefined, channel), true)
  assert.equal(viewsAffected({ ...channel, channelSettings: undefined }, channel), true)
  assert.equal(viewsAffected(channel, { ...channel, channelSettings: undefined }), true)
})

test('parties and channels without settings never reload views', () => {
  const party = { party: { id: 'p1' }, joined: true, modes: 'nt' }
  assert.equal(viewsAffected(party, { ...party, modes: 'nts' }), false)
  assert.equal(viewsAffected(undefined, party), false)
  const withSettings = { ...party, channelSettings: { nsfw: false, tags: [] } }
  assert.equal(viewsAffected(withSettings, { ...withSettings, modes: 'nts' }), false)
  const unknown = { joined: false, modes: '' }
  assert.equal(viewsAffected(unknown, { ...unknown, modes: 's' }), false)
})

test('the new-links offer counts only channels the view lists', () => {
  const posted = new Map([
    ['public', 2],
    ['secret', 3],
  ])
  const network = () => 'net'
  assert.equal(countPosted(posted, [], '', network), 5)
  assert.equal(
    countPosted(posted, [], '', network, (id) => id === 'public'),
    2,
  )
})

test('a card shows when every source is safe or on a server whose NSFW content you show', () => {
  assert.equal(cardSensitivity([{ optedIn: false, nsfw: false }]), null)
  assert.equal(
    cardSensitivity([
      { optedIn: true, nsfw: true },
      { optedIn: true, nsfw: undefined },
      { optedIn: false, nsfw: false },
    ]),
    null,
  )
})

test('one NSFW source covers the card, before an unknown one', () => {
  assert.equal(
    cardSensitivity([
      { optedIn: false, nsfw: undefined },
      { optedIn: false, nsfw: true },
    ]),
    'nsfw',
  )
})

test('an unclassified source, or no source at all, covers the card as unknown', () => {
  assert.equal(
    cardSensitivity([
      { optedIn: false, nsfw: false },
      { optedIn: false, nsfw: undefined },
    ]),
    'unknown',
  )
  assert.equal(cardSensitivity([]), 'unknown')
})
