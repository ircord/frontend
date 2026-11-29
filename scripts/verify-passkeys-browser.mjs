// Browser check for passkeys against a real backend, with Chromium's virtual authenticator in
// place of a fingerprint or security key. It signs up a disposable account, then:
// adds a passkey (password first), names and renames it, refuses a second one on the same
// device, signs out and back in with the passkey, changes the password with "Use a passkey",
// signs a desktop app in through /desktop/sign-in (and cancels once), signs it in again from a
// browser session older than five minutes (the page then asks for the password or a passkey),
// removes the passkey, adds it again and deletes the account with "Use a passkey".
//
// The older-session step waits until the browser's sign-in is five minutes old, so the whole
// check takes about six minutes.
//
// Passkeys need a backend whose public URL is this page's origin (IRCORD_PUBLIC_URL), on
// localhost or HTTPS, and a frontend that proxies to it:
//   IRCORD_PUBLIC_URL=http://localhost:3000 ircord          (backend, from the backend repository)
//   bun run dev                                              (frontend)
//   IRCORD_UI_URL=http://localhost:3000 bun scripts/verify-passkeys-browser.mjs
// Screenshots go to IRCORD_SHOT_DIR (default ../.data).
import { chromium } from 'playwright'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const url = process.env.IRCORD_UI_URL ?? 'http://localhost:3000'
const shotDir = process.env.IRCORD_SHOT_DIR ?? resolve(process.cwd(), '..', '.data')
mkdirSync(shotDir, { recursive: true })
const username = `pk${Date.now().toString(36)}`
let password = 'correct-horse-battery-staple'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
const step = (text) => console.log(`- ${text}`)

/** A desktop app's loopback listener: it waits for one GET /callback and answers with a page. */
function loopback() {
  return new Promise((ready) => {
    let resolveQuery
    const query = new Promise((resolve) => (resolveQuery = resolve))
    const server = createServer((req, res) => {
      const target = new URL(req.url, 'http://127.0.0.1')
      if (target.pathname !== '/callback') return res.writeHead(404).end()
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>Return to IRCord.</p>')
      resolveQuery(Object.fromEntries(target.searchParams))
      server.close()
    })
    server.listen(0, '127.0.0.1', () => ready({ port: server.address().port, query }))
  })
}

const browser = await chromium.launch()
const context = await browser.newContext({ serviceWorkers: 'block' })
const page = await context.newPage()
try {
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
  const signup = await context.request.post(`${url}/api/v1/auth/signup`, {
    data: { username, password },
  })
  assert(signup.ok(), `signup failed: ${signup.status()} ${await signup.text()}`)

  const settings = page.getByRole('dialog', { name: 'Settings' })
  const prompt = (title) => page.getByRole('dialog', { name: title })
  async function openAccount() {
    await page.goto(url)
    await page.getByRole('button', { name: 'User settings' }).click()
    await settings.getByRole('combobox', { name: 'Search settings' }).fill('passkeys')
    await settings.getByRole('option', { name: /Passkeys/ }).click()
    await settings.getByRole('heading', { name: 'Passkeys' }).waitFor()
  }

  step('add a passkey after the password')
  await openAccount()
  await settings.getByText('No passkeys yet.').waitFor()
  await settings.getByRole('button', { name: 'Add a passkey' }).click()
  await prompt('Add a passkey').getByLabel('Current password').fill(password)
  // The account has no passkey yet, so there is nothing to use instead of the password.
  assert(
    (await prompt('Add a passkey').getByRole('button', { name: 'Use a passkey' }).count()) === 0,
    'Use a passkey is offered before the account has one',
  )
  await prompt('Add a passkey').getByRole('button', { name: 'Continue' }).click()
  const name = prompt('Name your passkey').getByLabel('Passkey name')
  await name.waitFor()
  assert((await name.inputValue()).includes(' on '), 'the new passkey has no default name')
  await name.fill('Test key')
  await prompt('Name your passkey').getByRole('button', { name: 'Save' }).click()
  await settings.getByText('Passkey “Test key” added.').waitFor()
  await settings.getByText(/Added .* · not used yet/).waitFor()
  await settings.getByText(/Add a second passkey on another device/).waitFor()
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
  assert(
    credentials.length === 1 && credentials[0].isResidentCredential,
    'no discoverable credential',
  )

  step('rename it')
  await settings.getByRole('button', { name: 'Rename Test key' }).click()
  await prompt('Rename passkey').getByLabel('Passkey name').fill('Laptop')
  await prompt('Rename passkey').getByRole('button', { name: 'Save' }).click()
  await settings.getByRole('button', { name: 'Rename Laptop' }).waitFor()

  step('refuse a second passkey on the same device')
  await settings.getByRole('button', { name: 'Add a passkey' }).click()
  await prompt('Add a passkey').getByLabel('Current password').fill(password)
  await prompt('Add a passkey').getByRole('button', { name: 'Continue' }).click()
  await settings.getByText('This device already has a passkey for your account.').waitFor()
  await page.screenshot({ path: resolve(shotDir, 'passkeys-settings.png') })

  const presence = (enabled) =>
    cdp.send('WebAuthn.setAutomaticPresenceSimulation', { authenticatorId, enabled })
  const signedInAs = () => page.evaluate(() => fetch('/api/v1/auth/session').then((r) => r.json()))
  async function logOut() {
    await page.getByRole('button', { name: 'User settings' }).click()
    await settings.getByRole('button', { name: 'Log out' }).first().click()
    // Signing out reloads the page.
    await Promise.all([
      page.waitForEvent('load'),
      prompt('Log out of IRCord?').getByRole('button', { name: 'Log out' }).click(),
    ])
  }

  step('sign out; the sign-in screen offers the passkey in autofill')
  await page.keyboard.press('Escape')
  await logOut()
  // The virtual authenticator answers autofill at once, as if the person picked the passkey.
  await page.getByRole('button', { name: 'User settings' }).waitFor({ timeout: 15_000 })
  assert(
    (await signedInAs()).account?.username === username,
    'autofill signed in to another account',
  )

  step('sign out and sign in with the passkey button')
  await presence(false)
  await logOut()
  const field = page.locator('#signin-username')
  await field.waitFor({ timeout: 15_000 })
  assert(
    (await field.getAttribute('autocomplete')) === 'username webauthn',
    'the username field does not offer passkeys in autofill',
  )
  await page.screenshot({ path: resolve(shotDir, 'passkeys-sign-in.png') })
  await presence(true)
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click()
  await page.getByRole('button', { name: 'User settings' }).waitFor({ timeout: 15_000 })
  // The server lets a desktop sign-in through without proof only within five minutes of this.
  const signedInAt = Date.now()
  assert(
    (await signedInAs()).account?.username === username,
    'the passkey signed in to another account',
  )

  step('change the password with the passkey')
  await openAccount()
  await settings.getByText(/last used/).waitFor()
  await settings.getByRole('button', { name: 'Use a passkey' }).click()
  assert((await settings.locator('#current-password').count()) === 0, 'password field still shown')
  password = 'another-horse-battery-staple'
  await settings.locator('#new-password').fill(password)
  await settings.getByRole('button', { name: 'Change password' }).click()
  await settings.getByText('Password changed.').waitFor()
  const check = await browser.newContext()
  const login = await check.request.post(`${url}/api/v1/auth/login`, {
    data: { username, password },
  })
  assert(login.ok(), `the new password does not sign in: ${login.status()}`)
  await check.close()

  step('sign a desktop app in through the browser')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const app = await loopback()
  await page.goto(`${url}/desktop/sign-in?challenge=${challenge}&port=${app.port}`)
  await page.getByText(`The IRCord desktop app asks to sign in as ${username}.`).waitFor()
  await page.screenshot({ path: resolve(shotDir, 'passkeys-desktop-sign-in.png') })
  await page.getByRole('button', { name: 'Sign in to the desktop app' }).click()
  /** The desktop app's side: trade the code it received for a session of its own. */
  async function signInApp(result) {
    assert(typeof result.code === 'string' && result.code, 'the app got no code')
    const desktop = await browser.newContext()
    const exchange = await desktop.request.post(`${url}/api/v1/auth/handoff/exchange`, {
      data: { code: result.code, verifier },
    })
    assert(exchange.ok(), `the app could not trade the code: ${exchange.status()}`)
    assert((await exchange.json()).account?.username === username, 'the app got another account')
    const appSession = await desktop.request.get(`${url}/api/v1/auth/session`)
    assert((await appSession.json()).account?.username === username, 'the app has no session')
    await desktop.close()
  }
  await signInApp(await app.query)

  step('cancel a desktop sign-in')
  const cancelled = await loopback()
  await page.goto(`${url}/desktop/sign-in?challenge=${challenge}&port=${cancelled.port}`)
  await page.getByRole('button', { name: 'Cancel' }).click()
  assert((await cancelled.query).error === 'cancelled', 'the app was not told about the cancel')
  await page.goto(`${url}/desktop/sign-in?challenge=short&port=1`)
  await page.getByText('This sign-in link is not complete.', { exact: false }).waitFor()

  step('sign a desktop app in from a browser that signed in over five minutes ago')
  const age = signedInAt + 5 * 60_000 + 5_000 - Date.now()
  if (age > 0) {
    console.log(`  waiting ${Math.ceil(age / 1000)} s until the browser's sign-in is old enough`)
    await page.waitForTimeout(age)
  }
  const approve = page.getByRole('button', { name: 'Sign in to the desktop app' })
  const proof = prompt('Confirm it’s you')
  const later = await loopback()
  await page.goto(`${url}/desktop/sign-in?challenge=${challenge}&port=${later.port}`)
  await approve.click()
  await proof.getByLabel('Current password').waitFor()
  // Cancelling the proof leaves the request open, without an error.
  await proof.getByRole('button', { name: 'Cancel' }).click()
  await proof.waitFor({ state: 'detached' })
  assert(await approve.isEnabled(), 'the page stays busy after the proof was cancelled')
  assert((await page.getByRole('alert').count()) === 0, 'cancelling the proof shows an error')
  await approve.click()
  await proof.getByLabel('Current password').fill(password)
  await page.screenshot({ path: resolve(shotDir, 'passkeys-desktop-sign-in-proof.png') })
  await proof.getByRole('button', { name: 'Sign in to the desktop app' }).click()
  await signInApp(await later.query)
  const withPasskey = await loopback()
  await page.goto(`${url}/desktop/sign-in?challenge=${challenge}&port=${withPasskey.port}`)
  await approve.click()
  await proof.getByRole('button', { name: 'Use a passkey' }).click()
  await signInApp(await withPasskey.query)

  step('remove the passkey')
  await openAccount()
  await settings.getByRole('button', { name: 'Remove Laptop' }).click()
  await prompt('Remove “Laptop”?')
    .getByText(/This is your only passkey/)
    .waitFor()
  await prompt('Remove “Laptop”?').getByRole('button', { name: 'Remove' }).click()
  await settings.getByText('No passkeys yet.').waitFor()

  step('add it again, with the password, and delete the account with the passkey')
  await settings.getByRole('button', { name: 'Add a passkey' }).click()
  await prompt('Add a passkey').getByLabel('Current password').fill(password)
  await prompt('Add a passkey').getByRole('button', { name: 'Continue' }).click()
  await prompt('Name your passkey').getByRole('button', { name: 'Save' }).click()
  await settings.getByText(/Passkey “.+” added\./).waitFor()
  await settings.getByRole('button', { name: 'Delete account' }).click()
  await prompt('Delete your account?').getByRole('button', { name: 'Use a passkey' }).click()
  await page.locator('#signin-username').waitFor({ timeout: 15_000 })
  const gone = await browser.newContext()
  const after = await gone.request.post(`${url}/api/v1/auth/login`, {
    data: { username, password },
  })
  assert(!after.ok(), 'the account still signs in after deletion')
  await gone.close()

  console.log('Passkey browser checks passed.')
} catch (error) {
  await page.screenshot({ path: resolve(shotDir, 'passkeys-failure.png') }).catch(() => {})
  throw error
} finally {
  await browser.close()
}
