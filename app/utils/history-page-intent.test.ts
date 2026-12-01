import assert from 'node:assert/strict'
import { test } from 'node:test'
import { edgePage, fillPage, windowFull, type EdgeState } from './history-page-intent'

/** A short, full window: both edges in reach, every loaded row shown, both ways open. */
const short: EdgeState = {
  nearTop: true,
  nearBottom: true,
  canFetchOlder: true,
  canPageNewer: true,
  hiddenRows: false,
  windowFull: true,
  pageDirection: 'older',
}

test('a window is full once another page would pass its cap', () => {
  assert.equal(windowFull(440, 40, 500), false)
  assert.equal(windowFull(460, 40, 500), false)
  assert.equal(windowFull(480, 40, 500), true)
  assert.equal(windowFull(500, 40, 500), true)
})

test('a short, full window does not page on its own scroll corrections', () => {
  // The loop: each page's correction flips the scroll direction, so neither may page.
  for (const pageDirection of ['older', 'newer'] as const)
    assert.deepEqual(edgePage({ ...short, pageDirection }), {
      direction: undefined,
      sliding: true,
    })
})

test("a short, full window pages the way the reader scrolled, whatever the timeline's direction", () => {
  assert.deepEqual(edgePage({ ...short, pageDirection: 'newer', readerDirection: 'older' }), {
    direction: 'older',
    sliding: true,
  })
  assert.deepEqual(edgePage({ ...short, pageDirection: 'older', readerDirection: 'newer' }), {
    direction: 'newer',
    sliding: true,
  })
})

test('a short window that can still grow follows the scroll direction', () => {
  const growing = { ...short, windowFull: false }
  assert.deepEqual(edgePage({ ...growing, pageDirection: 'older' }), {
    direction: 'older',
    sliding: false,
  })
  assert.deepEqual(edgePage({ ...growing, pageDirection: 'newer' }), {
    direction: 'newer',
    sliding: false,
  })
})

test('hidden rows above are revealed in the scroll direction, without a reader intent', () => {
  assert.deepEqual(edgePage({ ...short, hiddenRows: true, canFetchOlder: false }), {
    direction: 'older',
    sliding: false,
  })
  assert.deepEqual(edgePage({ ...short, hiddenRows: true, pageDirection: 'newer' }), {
    direction: 'newer',
    sliding: false,
  })
})

test('near one edge only, a full window pages toward that edge', () => {
  assert.deepEqual(edgePage({ ...short, nearBottom: false, pageDirection: 'newer' }), {
    direction: 'older',
    sliding: false,
  })
  assert.deepEqual(edgePage({ ...short, nearTop: false, pageDirection: 'older' }), {
    direction: 'newer',
    sliding: false,
  })
  assert.equal(edgePage({ ...short, nearTop: false, canPageNewer: false }).direction, undefined)
})

test('filling a short timeline stops once the window is full', () => {
  assert.equal(fillPage({ ...short, pageDirection: 'older' }), undefined)
  assert.equal(fillPage({ ...short, pageDirection: 'newer' }), undefined)
  assert.equal(fillPage({ ...short, windowFull: false, pageDirection: 'older' }), 'older')
  assert.equal(fillPage({ ...short, windowFull: false, pageDirection: 'newer' }), 'newer')
  // Revealing hidden rows makes no request, so it still fills.
  assert.equal(fillPage({ ...short, hiddenRows: true, pageDirection: 'older' }), 'older')
  assert.equal(
    fillPage({ ...short, windowFull: false, canFetchOlder: false, pageDirection: 'older' }),
    undefined,
  )
})
