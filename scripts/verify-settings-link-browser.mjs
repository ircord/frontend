// Browser check for links into Settings (docs/desktop-sign-in.md, "Adding a passkey from the
// app"), with Chromium's virtual authenticator. It signs up a disposable account, then:
//
// 1. Signed out, /?settings=add-passkey shows sign-in first. After sign-in, Settings opens on
//    Account and Add a passkey starts; the passkey is created. The query leaves the address.
// 2. A reload keeps Settings on Account and does not start Add a passkey again. Neither do Back
//    and Forward.
// 3. With a server policy that answers late, the link still starts Add a passkey.
// 4. /?settings=account opens Account and starts nothing.
//
// Needs a backend with passkeys on, whose public URL is this page's origin on localhost or HTTPS,
// and this frontend in front of it:
//   IRCORD_UI_URL=http://localhost:3000 bun scripts/verify-settings-link-browser.mjs
// Screenshots go to IRCORD_SHOT_DIR (default ../.data).
import { chromium } from 'playwright'
import { randomBytes } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const url = process.env.IRCORD_UI_URL ?? 'http://localhost:3000'
const shotDir = process.env.IRCORD_SHOT_DIR ?? resolve(process.cwd(), '..', '.data')
mkdirSync(shotDir, { recursive: true })
const username = `link${randomBytes(4).toString('hex')}`
const password = `pw-${randomBytes(12).toString('hex')}`

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
const step = (text) => console.log(`- ${text}`)

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block' })
const page = await context.newPage()
try {
  const signup = await (
    await browser.newContext()
  ).request.post(`${url}/api/v1/auth/signup`, { data: { username, password } })
  assert(signup.ok(), `signup failed: ${signup.status()} ${await signup.text()}`)
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  const settings = page.getByRole('dialog', { name: 'Settings' })
  const addPrompt = page.getByRole('dialog', { name: 'Add a passkey' })
  const passkeys = settings.getByRole('heading', { name: 'Passkeys' })
  async function noAddPrompt(why) {
    await page.waitForTimeout(1500)
    assert((await addPrompt.count()) === 0, `Add a passkey started ${why}`)
  }

  step('signed out, the link shows sign-in first')
  await page.goto(`${url}/?settings=add-passkey`)
  await page.getByLabel('Username').fill(username)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()

  step('after sign-in, Settings opens on Account and Add a passkey starts')
  await addPrompt.getByLabel('Current password').waitFor({ timeout: 20_000 })
  await passkeys.waitFor()
  assert(!new URL(page.url()).searchParams.has('settings'), 'the link stayed in the address')
  await page.screenshot({ path: resolve(shotDir, 'settings-link-add-passkey.png') })
  await addPrompt.getByLabel('Current password').fill(password)
  await addPrompt.getByRole('button', { name: 'Continue' }).click()
  const name = page.getByRole('dialog', { name: 'Name your passkey' })
  await name.getByLabel('Passkey name').fill('Link key')
  await name.getByRole('button', { name: 'Save' }).click()
  await settings.getByText('Passkey “Link key” added.').waitFor()
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
  assert(credentials.length === 1, 'no passkey was created')

  step('a reload, Back and Forward keep Account and start nothing')
  await page.reload()
  await passkeys.waitFor()
  await noAddPrompt('again after a reload')
  await page.goBack()
  await page.goForward()
  await noAddPrompt('again after Back and Forward')

  step('with a late server policy, the link still starts Add a passkey')
  await page.route('**/api/v1/auth/registration', async (route) => {
    await new Promise((done) => setTimeout(done, 3000))
    await route.continue()
  })
  await page.goto(`${url}/?settings=add-passkey`)
  await addPrompt.waitFor({ timeout: 20_000 })
  await addPrompt.getByRole('button', { name: 'Cancel' }).click()
  await page.unroute('**/api/v1/auth/registration')

  step('/?settings=account opens Account and starts nothing')
  await page.goto(`${url}/?settings=account`)
  await passkeys.waitFor()
  await noAddPrompt('from a link to Account')

  console.log('Settings link browser checks passed.')
} catch (error) {
  await page.screenshot({ path: resolve(shotDir, 'settings-link-failure.png') }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
