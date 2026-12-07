import assert from 'node:assert/strict'
import test from 'node:test'
import {
  channelTagLabel,
  suggestedTagId,
  tagIdProblem,
  tagNameProblem,
  type NamedTag,
} from './channel-tags'

const tags: NamedTag[] = [
  { id: 'news', builtIn: true },
  { id: 'gallery', builtIn: true },
  { id: 'food', name: 'Food', builtIn: false },
  { id: 'retro', name: 'Retro games', builtIn: false },
]
const builtIn = (id: string) => ({ news: 'News', gallery: 'Gallery' })[id]

test('owner tags show their own name, built-in tags their translated name', () => {
  assert.equal(channelTagLabel('food', tags, builtIn), 'Food')
  assert.equal(channelTagLabel('retro', tags, builtIn), 'Retro games')
  assert.equal(channelTagLabel('news', tags, builtIn), 'News')
})

test('a tag the list does not name shows its ID', () => {
  assert.equal(channelTagLabel('removed', tags, builtIn), 'removed')
  assert.equal(channelTagLabel('food', undefined, builtIn), 'food')
  assert.equal(channelTagLabel('food', [{ id: 'food', name: '  ' }], builtIn), 'food')
})

test('a new ID follows the tag rule and is not reserved or taken', () => {
  assert.equal(tagIdProblem('cooking', tags), undefined)
  assert.equal(tagIdProblem('a', tags), undefined)
  assert.equal(tagIdProblem('x'.repeat(24), tags), undefined)
  assert.equal(tagIdProblem('', tags), 'idRequired')
  assert.equal(tagIdProblem('x'.repeat(25), tags), 'idFormat')
  assert.equal(tagIdProblem('Food', tags), 'idFormat')
  assert.equal(tagIdProblem('-food', tags), 'idFormat')
  assert.equal(tagIdProblem('food drink', tags), 'idFormat')
  for (const id of ['nsfw', 'sfw', 'all', 'none', 'nsfw-art'])
    assert.equal(tagIdProblem(id, tags), 'idReserved', id)
  assert.equal(tagIdProblem('news', tags), 'idTaken')
  assert.equal(tagIdProblem('food', tags), 'idTaken')
})

test('a name has 1 to 32 visible characters after trimming', () => {
  assert.equal(tagNameProblem('  Cooking  ', tags), undefined)
  assert.equal(tagNameProblem('😀 Fun', tags), undefined)
  assert.equal(tagNameProblem('é'.repeat(32), tags), undefined)
  assert.equal(tagNameProblem('   ', tags), 'nameRequired')
  assert.equal(tagNameProblem('x'.repeat(33), tags), 'nameLength')
})

test('a name has no control or format characters and something visible', () => {
  assert.equal(tagNameProblem('Foo​bar', tags), 'nameHidden')
  assert.equal(tagNameProblem('‮evil', tags), 'nameHidden')
  assert.equal(tagNameProblem('a\tb', tags), 'nameHidden')
  assert.equal(tagNameProblem('́́', tags), 'nameInvisible')
})

test('a name cannot read as a built-in tag or reserved word', () => {
  for (const name of ['News', 'GALLERY', 'nsfw', 'Sfw', 'All', 'none'])
    assert.equal(tagNameProblem(name, tags), 'nameReserved', name)
})

test('names are unique among owner tags with case ignored', () => {
  assert.equal(tagNameProblem('food', tags), 'nameTaken')
  assert.equal(tagNameProblem(' RETRO GAMES ', tags), 'nameTaken')
  // Renaming a tag to its own name in another case is allowed.
  assert.equal(tagNameProblem('FOOD', tags, 'food'), undefined)
  assert.equal(tagNameProblem('Food', tags, 'retro'), 'nameTaken')
})

test('a suggested ID is lowercase ASCII with single hyphens and at most 24 characters', () => {
  assert.equal(suggestedTagId('Food & drink'), 'food-drink')
  assert.equal(suggestedTagId('  Crème brûlée! '), 'creme-brulee')
  assert.equal(suggestedTagId('Retro Games 2026'), 'retro-games-2026')
  assert.equal(suggestedTagId('😀'), '')
  assert.equal(suggestedTagId('An extremely long tag name here'), 'an-extremely-long-tag-na')
  assert.equal(suggestedTagId('abcdefghijklmnopqrstuvw xyz'), 'abcdefghijklmnopqrstuvw')
})
