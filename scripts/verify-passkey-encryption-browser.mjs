// Browser check for adding a device to encrypted chats with a passkey (ircord/issues#236), with
// Chromium's virtual authenticator in place of a fingerprint or security key. Two disposable
// accounts, alice and bob, on one server:
//
// 1. alice adds a passkey and turns it on for encrypted chats when Settings offers it; the
//    creation's PRF output saves a second prompt. She starts an encrypted direct chat with bob.
// 2. alice signs out, which deletes that device's keys, and her browser's site data is cleared.
//    She signs in with the passkey: the page offers "Add this browser to your encrypted chats",
//    with no second prompt. The new device certifies itself, and waits to be let in until bob's
//    client adds it (wire.md 7.4.5). Then it reads a new message from bob.
// 3. The desktop pages: /desktop/unlock without a session, and /desktop/sign-in with `unlock`,
//    each return the passkey's secret sealed to a one-time key that this script opens with the
//    encryption core, as a desktop app does.
// 4. An authenticator without PRF holding the same passkey: it still signs in, and "Use a
//    passkey" says that this browser could not use the passkey for encrypted chats.
//
// Needs a backend with encryption on (IRCORD_E2EE=experimental) and its associated IRC network,
// whose public URL is this page's origin on localhost or HTTPS, and this frontend in front of it:
//   IRCORD_UI_URL=http://localhost:3000 bun scripts/verify-passkey-encryption-browser.mjs
// Letting the device in waits for bob's client, up to a few minutes. Screenshots go to
// IRCORD_SHOT_DIR (default ../.data).
import { chromium } from 'playwright'
import { createHash, randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const url = process.env.IRCORD_UI_URL ?? 'http://localhost:3000'
const shotDir = process.env.IRCORD_SHOT_DIR ?? resolve(process.cwd(), '..', '.data')
mkdirSync(shotDir, { recursive: true })
const stamp = Date.now().toString(36)
const password = 'correct-horse-battery-staple'
const vendor = resolve(dirname(fileURLToPath(import.meta.url)), '../app/e2ee/vendor')
const core = await import(resolve(vendor, 'ircord_e2ee_wasm.js'))
core.initSync({ module: readFileSync(resolve(vendor, 'ircord_e2ee_wasm_bg.wasm')) })

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
const step = (text) => console.log(`- ${text}`)
const b64url = (bytes) => Buffer.from(bytes).toString('base64url')

/** A desktop app's loopback listener: it waits for one GET /callback. */
function loopback() {
  return new Promise((ready) => {
    let resolveQuery
    const query = new Promise((r) => (resolveQuery = r))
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
/** One browser profile with its own virtual authenticator. */
async function device(name, { prf = true } = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
      hasPrf: prf,
    },
  })
  return { name, context, page, cdp, authenticatorId }
}

/** Runs `body` with the page's Pinia stores `chat` and `e2ee` in scope. */
const store = (page, body, arg) =>
  page.evaluate(
    async ({ body, arg }) => {
      const pinia = document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia
      const chat = pinia._s.get('chat')
      const e2ee = pinia._s.get('e2ee')
      return new Function('chat', 'e2ee', 'arg', `return (async () => { ${body} })()`)(
        chat,
        e2ee,
        arg,
      )
    },
    { body, arg },
  )
async function until(what, check, timeout = 60_000) {
  const end = Date.now() + timeout
  for (;;) {
    const value = await check().catch(() => undefined)
    if (value) return value
    if (Date.now() > end) throw new Error(`timed out: ${what}`)
    await new Promise((r) => setTimeout(r, 1000))
  }
}
const phase = (page) => store(page, 'return e2ee.phase')
/** Closes a new account's onboarding, which opens over the workspace. */
async function skipOnboarding(page) {
  for (const name of ['Set up your profile', 'Turn on notifications']) {
    const dialog = page.getByRole('dialog', { name })
    if (await dialog.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' }).catch(() => {})
    }
  }
  const skip = page.getByRole('button', { name: 'Skip for now' })
  if (await skip.count()) await skip.first().click()
}
async function openApp(d) {
  await d.page.goto(url)
  await d.page.getByRole('button', { name: 'User settings' }).waitFor({ timeout: 60_000 })
  await d.page.waitForTimeout(1500)
  await skipOnboarding(d.page)
}
/**
 * Signs in with the passkey from the sign-in screen. The virtual authenticator answers the
 * username field's autofill at once, as if the person picked the passkey there; otherwise the
 * button signs in. Both go through the same passkey sign-in.
 */
async function signInWithPasskey(page) {
  await page.goto(url)
  const button = page.getByRole('button', { name: 'Sign in with a passkey' })
  const workspace = page.getByRole('button', { name: 'User settings' })
  await Promise.race([button.waitFor(), workspace.waitFor({ timeout: 60_000 })])
  if (!(await workspace.isVisible())) await button.click({ timeout: 5_000 }).catch(() => {})
  await workspace.waitFor({ timeout: 60_000 })
  await page.waitForTimeout(1500)
  await skipOnboarding(page)
}
const settings = (page) => page.getByRole('dialog', { name: 'Settings' })
const prompt = (page, title) => page.getByRole('dialog', { name: title })
async function openEncryption(page) {
  await skipOnboarding(page)
  await page.getByRole('button', { name: 'User settings' }).click()
  await settings(page).getByText('Encryption', { exact: true }).first().click()
  await settings(page).getByText('This device', { exact: true }).first().waitFor()
}
async function openSettings(page, query, option, heading) {
  await skipOnboarding(page)
  await page.getByRole('button', { name: 'User settings' }).click()
  await settings(page).getByRole('combobox', { name: 'Search settings' }).fill(query)
  await settings(page).getByRole('option', { name: option }).first().click()
  await settings(page).getByRole('heading', { name: heading }).first().waitFor()
}

const alice = await device('alice')
const alice2 = await device('alice2')
const bob = await device('bob')
const shot = (d, name) => d.page.screenshot({ path: resolve(shotDir, `passkey-e2ee-${name}.png`) })
const users = { alice: `pa${stamp}`, bob: `pb${stamp}` }
try {
  step('sign up alice and bob; each browser sets up encryption')
  for (const d of [alice, bob]) {
    const signup = await d.context.request.post(`${url}/api/v1/auth/signup`, {
      data: { username: users[d.name], password },
    })
    assert(signup.ok(), `signup failed: ${signup.status()} ${await signup.text()}`)
    await openApp(d)
  }
  for (const d of [alice, bob])
    await until(`${d.name} ready`, async () => (await phase(d.page)) === 'ready', 90_000)

  step('alice approves a second browser with a code; it gets the identity key too')
  const login = await alice2.context.request.post(`${url}/api/v1/auth/login`, {
    data: { username: users.alice, password },
  })
  assert(login.ok(), `alice's second browser could not sign in: ${login.status()}`)
  await openApp(alice2)
  await until('second browser waits', async () => (await phase(alice2.page)) === 'needs-approval')
  const code = await store(
    alice2.page,
    'const r = await e2ee.requestApproval(() => (window.__approved = true)); return r.code',
  )
  await store(alice.page, 'await e2ee.approve(arg)', code)
  await until('second browser approved', async () => (await phase(alice2.page)) === 'ready')
  assert(
    await store(alice2.page, 'return e2ee.info.holdsIdentity'),
    'a device approved with a code did not get the identity key',
  )

  // Every passkey request alice's browser sends, to check that no PRF output is among them.
  const sent = []
  alice.page.on('request', (r) => {
    if (r.url().includes('/api/v1/auth/passkeys')) sent.push(r.postData() ?? '')
  })

  step('alice adds a passkey and turns it on when Settings offers it')
  await openSettings(alice.page, 'passkeys', /Passkeys/, 'Passkeys')
  const s = settings(alice.page)
  await s.getByRole('button', { name: 'Add a passkey' }).click()
  await prompt(alice.page, 'Add a passkey').getByLabel('Current password').fill(password)
  await prompt(alice.page, 'Add a passkey').getByRole('button', { name: 'Continue' }).click()
  await prompt(alice.page, 'Name your passkey').getByLabel('Passkey name').fill('Laptop')
  await prompt(alice.page, 'Name your passkey').getByRole('button', { name: 'Save' }).click()
  const offer = prompt(alice.page, 'Let “Laptop” add devices?')
  await offer.getByText(/can add a new device to your encrypted chats by itself/).waitFor()
  await shot(alice, '01-offer')
  await offer.getByRole('button', { name: 'Turn on' }).click()
  await s
    .getByText('“Laptop” can now add devices to your encrypted chats.', { exact: false })
    .waitFor()
  const wraps = await alice.page.evaluate(() =>
    fetch('/api/v1/e2ee/passkey-wraps').then((r) => r.json()),
  )
  assert(wraps.passkeys.length === 1 && wraps.passkeys[0].name === 'Laptop', 'no wrap stored')
  const [credential] = (
    await alice.cdp.send('WebAuthn.getCredentials', { authenticatorId: alice.authenticatorId })
  ).credentials
  assert(
    Buffer.from(wraps.passkeys[0].credentialId, 'base64').equals(
      Buffer.from(credential.credentialId, 'base64'),
    ),
    'the wrap is of another credential',
  )
  await s.getByText(/adds devices to encrypted chats/).waitFor()
  await alice.page.keyboard.press('Escape')

  step('alice starts an encrypted direct chat with bob; bob reads it')
  const dm = await store(
    alice.page,
    `const c = await chat.direct.mutateAsync({ nickname: arg })
     await new Promise((r) => setTimeout(r, 1500))
     await e2ee.start(chat.data.conversations.find((x) => x.id === c.id))
     await e2ee.sendMessage(c.id, { text: 'first, from the old device' })
     return c.id`,
    users.bob,
  )
  const bobDm = await until('bob has the chat', () =>
    store(
      bob.page,
      'await e2ee.sync(); return Object.values(e2ee.conversations).find((c) => c.on)?.conversationId',
    ),
  )

  // alice's second browser goes offline, so only bob's client can let the new device in.
  await until('second browser in the chat', () =>
    store(alice2.page, 'await e2ee.sync(); return !!e2ee.conversations[arg]?.on', dm),
  )
  await alice2.page.close()

  step('alice signs out, and the browser forgets everything of the site')
  await alice.page.getByRole('button', { name: 'User settings' }).click()
  await settings(alice.page).getByRole('button', { name: 'Log out' }).first().click()
  await Promise.all([
    alice.page.waitForEvent('load'),
    prompt(alice.page, 'Log out of IRCord?').getByRole('button', { name: 'Log out' }).click(),
  ])
  await alice.cdp.send('Storage.clearDataForOrigin', {
    origin: new URL(url).origin,
    storageTypes: 'all',
  })
  await alice.context.clearCookies()

  step('alice signs in with the passkey; the page offers to add this browser, with no prompt')
  await signInWithPasskey(alice.page)
  await until('needs approval', async () => (await phase(alice.page)) === 'needs-approval')
  await openEncryption(alice.page)
  const add = settings(alice.page).getByRole('button', {
    name: 'Add this browser to your encrypted chats',
  })
  await add.waitFor()
  await shot(alice, '02-add-this-browser')
  // The sign-in kept the secret: this adds the browser without asking the authenticator again.
  await alice.cdp.send('WebAuthn.setAutomaticPresenceSimulation', {
    authenticatorId: alice.authenticatorId,
    enabled: false,
  })
  await add.click()
  await settings(alice.page)
    .getByText('This device was added.', { exact: false })
    .waitFor({ timeout: 60_000 })
  await alice.cdp.send('WebAuthn.setAutomaticPresenceSimulation', {
    authenticatorId: alice.authenticatorId,
    enabled: true,
  })
  assert((await phase(alice.page)) === 'ready', 'the new device is not ready')
  const info = await store(
    alice.page,
    'return { holds: e2ee.info.holdsIdentity, id: e2ee.info.deviceId }',
  )
  assert(info.holds, 'the device added with a passkey does not hold the identity key')
  await settings(alice.page)
    .getByText(/added with the passkey “Laptop”/)
    .waitFor()
  await shot(alice, '03-added')
  await alice.page.keyboard.press('Escape')

  step('the chat waits to be let in, until bob’s client adds the new device')
  await store(alice.page, 'chat.activate(arg)', dm)
  await alice.page.getByText(/Waiting to be let in/).waitFor()
  await shot(alice, '04-waiting')
  await until(
    'bob lets the device in',
    async () => {
      await store(bob.page, 'await e2ee.sync()')
      await store(alice.page, 'await e2ee.sync()')
      return !(await store(alice.page, 'return e2ee.waitingToLetIn(arg)', dm))
    },
    480_000,
  )
  await store(bob.page, "await e2ee.sendMessage(arg, { text: 'after, for the new device' })", bobDm)
  await until('alice reads the new message', async () => {
    await store(alice.page, 'await e2ee.sync()')
    return (await alice.page.getByText('after, for the new device').count()) > 0
  })
  await shot(alice, '05-reads')

  step('alice’s second browser, back online, says a passkey added a device')
  alice2.page = await alice2.context.newPage()
  await alice2.page.goto(url)
  const notice = alice2.page.locator('[data-encryption-device-added]')
  await notice.getByText(/with the passkey “Laptop”/).waitFor({ timeout: 60_000 })
  // Only the device the passkey added: alice's first browser was known before.
  assert((await notice.count()) === 1, `expected one device notice, saw ${await notice.count()}`)
  await alice2.page.screenshot({ path: resolve(shotDir, 'passkey-e2ee-05b-notice.png') })
  await notice.getByRole('button', { name: 'Dismiss' }).click()
  await notice.waitFor({ state: 'detached' })

  step('/desktop/sign-in with unlock signs the app in and adds it')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const app2 = new core.E2eeHandoffKey()
  const signInBack = await loopback()
  await alice.page.goto(
    `${url}/desktop/sign-in?challenge=${challenge}&port=${signInBack.port}&unlock=${b64url(app2.publicKey)}`,
  )
  await alice.page.getByText('Also add the app to your encrypted chats with a passkey').waitFor()
  await shot(alice, '07-desktop-sign-in')
  await alice.page.getByRole('button', { name: 'Sign in to the desktop app' }).click()
  const signedIn = await signInBack.query
  assert(signedIn.code && signedIn.unlock, 'the sign-in hand-off lacks the code or the unlock')
  const second = app2.open(Buffer.from(signedIn.unlock, 'base64url'))
  assert(
    Buffer.from(second.credentialId).equals(Buffer.from(credential.credentialId, 'base64')),
    'the sign-in hand-off names another passkey',
  )
  // The secret stays inside the core's result.
  assert(second.prf === undefined, 'the hand-off result exposes the secret')
  const desktop = await browser.newContext()
  const exchange = await desktop.request.post(`${url}/api/v1/auth/handoff/exchange`, {
    data: { code: signedIn.code, verifier },
  })
  assert(exchange.ok(), `the app could not trade the code: ${exchange.status()}`)
  await desktop.close()
  await alice.page.waitForURL(/127\.0\.0\.1:\d+\/callback/)

  step('/desktop/unlock returns the sealed secret in a browser with no session')
  const outsider = await browser.newContext({ serviceWorkers: 'block' })
  const plain = await outsider.newPage()
  await plain.goto(`${url}/desktop/unlock?port=1&unlock=bad`)
  await plain.getByText('This link is not complete.', { exact: false }).waitFor()
  await outsider.close()
  // End this browser's session; its authenticator keeps the passkey.
  await alice.page.goto(url)
  await alice.page.evaluate(() => fetch('/api/v1/auth/logout', { method: 'POST' }))
  await alice.context.clearCookies()
  const app = new core.E2eeHandoffKey()
  const unlockBack = await loopback()
  await alice.page.goto(
    `${url}/desktop/unlock?port=${unlockBack.port}&unlock=${b64url(app.publicKey)}`,
  )
  await alice.page.getByText(/Only the app can read what the passkey gives/).waitFor()
  const session = await alice.page.evaluate(() =>
    fetch('/api/v1/auth/session').then((r) => r.json()),
  )
  assert(!session.account, 'the unlock page ran with a session')
  await shot(alice, '06-unlock-page')
  await alice.page.getByRole('button', { name: 'Use a passkey' }).click()
  const unlocked = await unlockBack.query
  await alice.page.waitForURL(/127\.0\.0\.1:\d+\/callback/)
  const opened = app.open(Buffer.from(unlocked.unlock, 'base64url'))
  assert(
    Buffer.from(opened.credentialId).equals(Buffer.from(credential.credentialId, 'base64')),
    'the hand-off names another passkey',
  )

  step('an authenticator without PRF still signs in, and says it cannot add this browser')
  const noPrf = await device('alice-no-prf', { prf: false })
  await noPrf.cdp.send('WebAuthn.addCredential', {
    authenticatorId: noPrf.authenticatorId,
    credential: { ...credential, signCount: credential.signCount + 10 },
  })
  await signInWithPasskey(noPrf.page)
  await until('needs approval', async () => (await phase(noPrf.page)) === 'needs-approval')
  await openEncryption(noPrf.page)
  const ns = settings(noPrf.page)
  assert(
    (await ns.getByRole('button', { name: 'Add this browser to your encrypted chats' }).count()) ===
      0,
    'a sign-in without PRF offered to add the browser',
  )
  await ns.getByRole('button', { name: 'Use a passkey' }).click()
  await ns
    .getByText('This browser could not use the passkey for encrypted chats.', { exact: false })
    .waitFor()
  assert((await phase(noPrf.page)) === 'needs-approval', 'a failed passkey changed the device')
  await shot(noPrf, '08-no-prf')

  assert(sent.length > 0, 'no passkey request was seen')
  for (const body of sent) assert(!/"prf"/.test(body), 'a PRF result went to the server')

  console.log('Passkey encryption browser checks passed.')
} catch (error) {
  for (const d of [alice, bob])
    await d.page
      .screenshot({ path: resolve(shotDir, `passkey-e2ee-failure-${d.name}.png`) })
      .catch(() => {})
  throw error
} finally {
  await browser.close()
}
