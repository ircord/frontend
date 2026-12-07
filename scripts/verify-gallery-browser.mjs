// Run against an isolated NUXT_DEMO server. All accounts and posts are disposable fixtures.
// GALLERY_TEST_BASE names the server, GALLERY_TEST_OUTPUT the folder for failure screenshots.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright'

const base = process.env.GALLERY_TEST_BASE || 'http://127.0.0.1:4178'
const output = process.env.GALLERY_TEST_OUTPUT || '../.data'
const browser = await chromium.launch({ headless: true })
const context = await browser.newContext({
  serviceWorkers: 'block',
  viewport: { width: 1440, height: 900 },
})
const signup = await context.request.post(`${base}/api/v1/auth/signup`, {
  data: {
    username: `gallery${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    password: randomUUID(),
  },
})
assert.equal(signup.status(), 201)
const page = await context.newPage()
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
const listings = []
const previews = []
page.on('request', (request) => {
  const url = request.url()
  if (url.includes('/api/v1/links?')) listings.push(new URL(url))
  if (url.includes('/link-media') || url.includes('/media/gallery/')) previews.push(url)
})
const cards = page.locator('.gallery-list > li')
const covered = page.locator('.gallery-card-covered')

try {
  // The sidebar opens the server-wide Gallery: #design only, the NSFW #off-topic left out.
  await page.goto(`${base}/channel/general`)
  await page.locator('.gallery-link').first().click()
  await page.waitForURL(`${base}/gallery`)
  await cards.first().waitFor()
  const server = listings.at(-1)
  assert.equal(server.searchParams.get('scope'), 'server')
  assert.deepEqual(server.searchParams.getAll('channelTag'), ['gallery'])
  assert.deepEqual(server.searchParams.getAll('kind').sort(), ['gif', 'image'])
  assert.equal(server.searchParams.get('sensitive'), 'exclude')
  assert.equal(await cards.count(), 6, 'five linked pictures and one upload')
  assert.equal(await covered.count(), 0)

  // Include NSFW adds the #off-topic picture, covered, and nothing of it loads.
  await page.locator('.gallery-nsfw button[role="switch"]').click()
  await covered.waitFor()
  assert.equal(listings.at(-1).searchParams.get('sensitive'), 'include')
  assert.equal(await cards.count(), 7)
  await page.waitForTimeout(1000)
  assert.ok(
    !previews.some((url) => url.includes('/off-topic/') || url.includes('after-hours')),
    'a covered picture loads nothing',
  )
  await covered.locator('button').click()
  await page.waitForResponse((response) => response.url().includes('after-hours.svg'))
  assert.equal(await covered.count(), 0)

  // The switch is stored with the preferences.
  await page.reload()
  await covered.waitFor()
  assert.equal(
    await page.locator('.gallery-nsfw button[role="switch"]').getAttribute('aria-checked'),
    'true',
  )

  // A channel's own Gallery opens from its header, without the switch.
  await page.goto(`${base}/channel/design`)
  await page.locator('.channel-gallery').click()
  await page.waitForURL(`${base}/gallery?channel=design`)
  await cards.first().waitFor()
  assert.deepEqual(listings.at(-1).searchParams.getAll('conversation'), ['design'])
  assert.equal(listings.at(-1).searchParams.get('scope'), null)
  assert.equal(await page.locator('.gallery-nsfw').count(), 0)

  // #general, where the account is an operator: its own Gallery lists Noah's upload.
  await page.goto(`${base}/channel/general`)
  await page.locator('.channel-gallery').click()
  await page.waitForURL(`${base}/gallery?channel=general`)
  await cards.first().waitFor()
  const before = await cards.count()

  // A picture posted in another tab while the Gallery stays open is offered, not slipped in.
  // One of the demo's pictures, so its preview resolves; #general hasn't posted it before.
  const sketch = 'https://images.ircord.example/design/palette.png'
  const other = await context.newPage()
  await other.goto(`${base}/channel/general`)
  await other.locator('.composer [contenteditable], .composer textarea').first().fill(sketch)
  await other.keyboard.press('Enter')
  await other.locator('.message-row').filter({ hasText: sketch }).first().waitFor()
  await other.close()
  await page.locator('.gallery-new').waitFor()
  assert.equal(await cards.count(), before)
  await page.locator('.gallery-new').click()
  await page.waitForFunction(
    (n) => document.querySelectorAll('.gallery-list > li').length === n,
    before + 1,
  )

  // Deleting every post behind a picture takes it off the open wall.
  const listing = await (
    await context.request.get(`${base}/api/v1/links?conversation=general&kind=image&kind=gif`)
  ).json()
  const posted = listing.items.find((card) => card.url === sketch)
  assert.ok(posted, 'the new picture is listed')
  for (const source of posted.sources) {
    const deleted = await context.request.delete(
      `${base}/api/v1/conversations/general/messages/${encodeURIComponent(source.messageId)}`,
    )
    assert.ok(deleted.ok(), `delete answered ${deleted.status()}`)
  }
  await page.waitForFunction(
    (n) => document.querySelectorAll('.gallery-list > li').length === n,
    before,
  )

  // A channel without pictures says so.
  await page.goto(`${base}/channel/introductions`)
  await page.locator('.channel-gallery').click()
  await page.getByText('No images have been posted in #introductions yet.').waitFor()

  assert.deepEqual(errors, [])
  console.log('Gallery: scope, NSFW gating, stored switch, channel view, offer and deletion pass.')
} catch (error) {
  await page.screenshot({ path: `${output}/gallery-failure.png` }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
