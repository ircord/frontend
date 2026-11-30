// Browser check for turning a passkey on from a desktop app (docs/desktop-sign-in.md, wire.md
// 12.5.1 in ircord/e2ee), with Chromium's virtual authenticator. This script plays the desktop
// app: it signs in over its own session, creates a hand-off for one passkey, opens
// /desktop/unlock with the hand-off's ID, and opens the result with the encryption core.
//
// 1. Without a session, the page shows sign-in first.
// 2. While the server policy loads, with passkeys off, or when the passkey list fails, the page
//    never claims another account; a failed list offers Try again. A challenge that does not
//    name exactly one passkey is refused before any prompt.
// 3. With the account's session, the page shows the trade-off and asks for that passkey alone.
//    An assertion of another passkey is refused, and the hand-off stays for another try. Then
//    the right passkey turns it on: the app opens the result with its secret, and only for the
//    passkey it chose.
// 4. Another account’s browser sees that the passkey is not its own, and the server refuses it
//    the hand-off even with a passkey of its own.
// 5. An authenticator without PRF says that the passkey cannot add devices, offers to add a new
//    passkey, and leaves the hand-off in place.
//
// Needs a backend with encryption and passkeys on (IRCORD_E2EE=experimental), whose public URL
// is this page's origin on localhost or HTTPS, and this frontend in front of it:
//   IRCORD_UI_URL=http://localhost:3000 bun scripts/verify-desktop-turn-on-browser.mjs
// It needs no IRC network. Screenshots go to IRCORD_SHOT_DIR (default ../.data).
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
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
const bytes = (base64) => Buffer.from(base64, 'base64')

/**
 * A desktop app's loopback listener: it waits for one GET /callback. `query` rejects after 30 s,
 * so a page that never calls back fails the check instead of hanging it.
 */
function loopback() {
  return new Promise((ready) => {
    let resolveQuery
    const query = new Promise((resolve, reject) => {
      resolveQuery = resolve
      setTimeout(
        () => reject(new Error('the page never called back; see the screenshots')),
        30_000,
      ).unref()
    })
    // Only the awaited listeners count as unhandled.
    query.catch(() => {})
    const server = createServer((req, res) => {
      const target = new URL(req.url, 'http://127.0.0.1')
      if (target.pathname !== '/callback') return res.writeHead(404).end()
      res.writeHead(200, { 'Content-Type': 'text/html' }).end('<p>Return to IRCord.</p>')
      resolveQuery(Object.fromEntries(target.searchParams))
      server.close()
    })
    server.listen(0, '127.0.0.1', () =>
      ready({ port: server.address().port, query, close: () => server.close() }),
    )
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
  const credentials = async () =>
    (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials
  return { name, context, page, cdp, authenticatorId, credentials }
}

async function signIn(context, username) {
  const login = await context.request.post(`${url}/api/v1/auth/login`, {
    data: { username, password },
  })
  assert(login.ok(), `${username} could not sign in: ${login.status()} ${await login.text()}`)
}

/** Adds a passkey with the page's authenticator, as Settings → Passkeys does. Returns its ID. */
async function addPasskey(d, name) {
  await d.page.goto(`${url}/desktop/unlock`)
  return d.page.evaluate(
    async ({ name, password }) => {
      const decode = (s) =>
        Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
      const encode = (b) =>
        btoa(String.fromCharCode(...new Uint8Array(b)))
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '')
      const post = async (path, body) => {
        const r = await fetch(path, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        })
        if (!r.ok) throw new Error(`${path}: ${r.status} ${await r.text()}`)
        return r.json()
      }
      const { ceremony, options } = await post('/api/v1/auth/passkeys/registration/options', {
        password,
      })
      const credential = await navigator.credentials.create({
        publicKey: {
          ...options,
          challenge: decode(options.challenge),
          user: { ...options.user, id: decode(options.user.id) },
          // One authenticator holds several passkeys of the account: a passkey that is not
          // discoverable does not replace the one before it.
          excludeCredentials: [],
          authenticatorSelection: {
            ...options.authenticatorSelection,
            residentKey: 'discouraged',
            requireResidentKey: false,
          },
          extensions: { prf: {} },
        },
      })
      const saved = await post('/api/v1/auth/passkeys', {
        ceremony,
        name,
        credential: {
          id: credential.id,
          rawId: encode(credential.rawId),
          type: credential.type,
          response: {
            clientDataJSON: encode(credential.response.clientDataJSON),
            attestationObject: encode(credential.response.attestationObject),
            transports: credential.response.getTransports(),
          },
          clientExtensionResults: {},
        },
      })
      return saved.id
    },
    { name, password },
  )
}

/** The desktop app: its own session, and a hand-off for one passkey. */
async function createHandoff(app, passkeyId) {
  const r = await app.request.post(`${url}/api/v1/e2ee/passkey-handoffs`, {
    data: { passkeyId },
    headers: { Origin: new URL(url).origin },
  })
  assert(r.ok(), `the app could not create a hand-off: ${r.status()} ${await r.text()}`)
  return r.json()
}
const turnOnUrl = (port, key, handoff, passkey) =>
  `${url}/desktop/unlock?port=${port}&unlock=${b64url(key.publicKey)}&handoff=${handoff}&passkey=${passkey}`

const alice = await device('alice')
const bob = await device('bob')
const users = { alice: `ta${stamp}`, bob: `tb${stamp}` }
const shot = (d, name) =>
  d.page.screenshot({ path: resolve(shotDir, `desktop-turn-on-${name}.png`) })
try {
  step('sign up alice and bob; alice adds two passkeys, bob one')
  for (const d of [alice, bob]) {
    const signup = await d.context.request.post(`${url}/api/v1/auth/signup`, {
      data: { username: users[d.name], password },
    })
    assert(signup.ok(), `signup failed: ${signup.status()} ${await signup.text()}`)
  }
  const laptop = await addPasskey(alice, 'Laptop')
  const [laptopCredential] = await alice.credentials()
  const phone = await addPasskey(alice, 'Phone')
  const phoneCredential = (await alice.credentials()).find(
    (c) => c.credentialId !== laptopCredential.credentialId,
  )
  const bobKey = await addPasskey(bob, 'Bob’s key')

  const app = await browser.newContext()
  await signIn(app, users.alice)

  step('without a session, the turn-on page shows sign-in first')
  const outsider = await browser.newContext({ serviceWorkers: 'block' })
  const signedOut = await outsider.newPage()
  const early = await createHandoff(app, laptop)
  await signedOut.goto(turnOnUrl(1024, new core.E2eeHandoffKey(), early.id, laptop))
  await signedOut.getByRole('button', { name: 'Sign in with a passkey' }).waitFor()
  assert(
    (await signedOut.locator('[data-desktop-turn-on]').count()) === 0,
    'the turn-on page ran without a session',
  )
  // Unlocking, without `handoff`, still needs no session.
  await signedOut.goto(
    `${url}/desktop/unlock?port=1024&unlock=${b64url(new core.E2eeHandoffKey().publicKey)}`,
  )
  await signedOut.getByRole('button', { name: 'Use a passkey' }).waitFor()
  await outsider.close()

  // Every hand-off request alice's browser sends, to check that no PRF output is among them.
  const sent = []
  alice.page.on('request', (r) => {
    if (r.url().includes('/api/v1/e2ee/passkey-handoffs')) sent.push(r.postData() ?? '')
  })

  const handoff = await createHandoff(app, laptop)
  const key = new core.E2eeHandoffKey()
  const back = await loopback()
  const page = turnOnUrl(back.port, key, handoff.id, laptop)

  step('while the server policy loads, the page claims no other account')
  await alice.page.route('**/api/v1/auth/registration', async (route) => {
    await new Promise((r) => setTimeout(r, 3000))
    // The page may have moved on by then.
    await route.continue().catch(() => {})
  })
  await alice.page.goto(page)
  await alice.page.locator('[data-desktop-turn-on]').waitFor()
  for (let i = 0; i < 4; i++) {
    assert(
      (await alice.page.locator('[data-desktop-other-account]').count()) === 0,
      'the page said “another account” while the server policy loaded',
    )
    await alice.page.waitForTimeout(500)
  }
  await alice.page.unroute('**/api/v1/auth/registration')

  step('a server with passkeys off says so, not “another account”')
  await alice.page.route('**/api/v1/auth/registration', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), passkeys: false } })
  })
  await alice.page.goto(page)
  await alice.page.locator('[data-desktop-passkeys-off]').waitFor()
  assert(
    (await alice.page.locator('[data-desktop-other-account]').count()) === 0,
    'passkeys off said “another account”',
  )
  await alice.page.unroute('**/api/v1/auth/registration')

  step('a failed passkey list shows the error and Try again')
  await alice.page.route('**/api/v1/auth/passkeys', (route) =>
    route.fulfill({ status: 500, json: { title: 'Internal Server Error', detail: 'list failed' } }),
  )
  await alice.page.goto(page)
  await alice.page.locator('[data-desktop-load-failed]').getByText('list failed').waitFor()
  assert(
    (await alice.page.locator('[data-desktop-other-account]').count()) === 0,
    'a failed list said “another account”',
  )
  await alice.page.unroute('**/api/v1/auth/passkeys')
  await alice.page.getByRole('button', { name: 'Try again' }).click()

  step('alice’s browser shows the trade-off for “Laptop”')
  await alice.page.getByRole('heading', { name: 'Let “Laptop” add devices?' }).waitFor()
  await alice.page.getByText(/can add a new device to your encrypted chats by itself/).waitFor()
  await shot(alice, '01-trade-off')

  step('a challenge that does not name exactly one passkey is refused before any prompt')
  for (const ids of [[], [laptopCredential, phoneCredential]]) {
    let taken = 0
    const count = (route) => {
      taken++
      return route.continue()
    }
    await alice.page.route('**/passkey-handoffs/*/take', count)
    await alice.page.route('**/passkey-handoffs/*/challenge', async (route) => {
      const response = await route.fetch()
      const body = await response.json()
      body.options.allowCredentials = ids.map((c) => ({
        type: 'public-key',
        id: b64url(bytes(c.credentialId)),
      }))
      await route.fulfill({ response, json: body })
    })
    await alice.page.getByRole('button', { name: 'Turn on' }).click()
    await alice.page.getByText('The server sent a request that IRCord cannot use.').waitFor()
    assert(taken === 0, `a challenge naming ${ids.length} passkeys reached the take route`)
    await alice.page.unroute('**/passkey-handoffs/*/challenge')
    await alice.page.unroute('**/passkey-handoffs/*/take', count)
  }
  await shot(alice, '01b-malformed-challenge')

  step('an assertion of another passkey is refused, and the hand-off stays')
  // Point the prompt at "Phone" instead: the server checks the hand-off's passkey only.
  await alice.page.route('**/passkey-handoffs/*/challenge', async (route) => {
    const response = await route.fetch()
    const body = await response.json()
    body.options.allowCredentials = [
      { type: 'public-key', id: b64url(bytes(phoneCredential.credentialId)) },
    ]
    await route.fulfill({ response, json: body })
  })
  await alice.page.getByRole('button', { name: 'Turn on' }).click()
  await alice.page.getByText('The passkey check did not pass. Try again with “Laptop”.').waitFor()
  await shot(alice, '02-other-passkey')
  await alice.page.unroute('**/passkey-handoffs/*/challenge')

  step('“Laptop” turns on: the app opens the result with its secret, for “Laptop” only')
  await alice.page.getByRole('button', { name: 'Turn on' }).click()
  const result = await back.query
  await alice.page.waitForURL(/127\.0\.0\.1:\d+\/callback/)
  assert(Object.keys(result).join() === 'unlock', `the callback carries ${Object.keys(result)}`)
  const sealed = bytes(result.unlock)
  assert(sealed[0] === 2, 'the hand-off is not of the version with a secret')
  const secret = bytes(handoff.secret)
  assert(!result.unlock.includes(b64url(secret)), 'the secret is in the callback address')
  // The core refuses the result for another passkey, or with another secret.
  assert(
    (() => {
      try {
        new core.E2eeHandoffKey().openWithSecret(
          sealed,
          secret,
          bytes(phoneCredential.credentialId),
        )
        return false
      } catch {
        return true
      }
    })(),
    'a stray key opened the hand-off',
  )
  const opened = key.openWithSecret(sealed, secret, bytes(laptopCredential.credentialId))
  assert(
    Buffer.from(opened.credentialId).equals(bytes(laptopCredential.credentialId)),
    'the hand-off names another passkey',
  )
  const wrongPasskey = new core.E2eeHandoffKey()
  const otherBack = await loopback()
  const phoneHandoff = await createHandoff(app, phone)
  await alice.page.goto(turnOnUrl(otherBack.port, wrongPasskey, phoneHandoff.id, phone))
  await alice.page.getByRole('button', { name: 'Turn on' }).click()
  const phoneResult = bytes((await otherBack.query).unlock)
  let refused = false
  try {
    wrongPasskey.openWithSecret(
      phoneResult,
      bytes(phoneHandoff.secret),
      bytes(laptopCredential.credentialId),
    )
  } catch (e) {
    refused = e.code === 'passkey'
  }
  assert(refused, 'the app accepted a hand-off of another passkey')

  step('the secret is released once, and went into no storage or address')
  await alice.page.waitForURL(/127\.0\.0\.1:\d+\/callback/)
  await alice.page.goto(`${url}/desktop/unlock`)
  const again = await alice.page.evaluate(
    (id) =>
      fetch(`/api/v1/e2ee/passkey-handoffs/${id}/challenge`, { method: 'POST' }).then(
        (r) => r.status,
      ),
    handoff.id,
  )
  assert(again === 404, `a used hand-off offered another challenge: ${again}`)
  const stored = await alice.page.evaluate(() =>
    JSON.stringify({ ...localStorage, ...sessionStorage }),
  )
  assert(!stored.includes(handoff.secret), 'the secret is in the browser’s storage')
  assert(sent.length > 0, 'no hand-off request was seen')
  for (const body of sent) {
    assert(!/"prf"/.test(body), 'a PRF result went to the server')
    assert(!body.includes(handoff.secret), 'the secret went back to the server')
  }

  step('another account’s browser is refused the hand-off')
  const forBob = await createHandoff(app, laptop)
  const bobBack = await loopback()
  await bob.page.goto(turnOnUrl(bobBack.port, new core.E2eeHandoffKey(), forBob.id, laptop))
  await bob.page.locator('[data-desktop-other-account]').waitFor()
  assert(
    await bob.page.getByRole('button', { name: 'Turn on' }).isDisabled(),
    'another account could turn the passkey on',
  )
  await shot(bob, '03-other-account')
  // With a passkey of bob's own named in the address, the server still refuses the hand-off.
  await bob.page.goto(turnOnUrl(bobBack.port, new core.E2eeHandoffKey(), forBob.id, bobKey))
  await bob.page.getByRole('button', { name: 'Turn on' }).click()
  await bob.page
    .getByText(/This request expired, was used already, or is for another account/)
    .waitFor()
  await shot(bob, '04-refused')
  bobBack.close()

  step(
    'an authenticator without PRF says the passkey cannot add devices, offers to add a new passkey, and keeps the hand-off',
  )
  const noPrf = await device('alice-no-prf', { prf: false })
  await noPrf.cdp.send('WebAuthn.addCredential', {
    authenticatorId: noPrf.authenticatorId,
    credential: { ...laptopCredential, signCount: laptopCredential.signCount + 10 },
  })
  await signIn(noPrf.context, users.alice)
  const noPrfBack = await loopback()
  await noPrf.page.goto(turnOnUrl(noPrfBack.port, new core.E2eeHandoffKey(), forBob.id, laptop))
  await noPrf.page.getByRole('button', { name: 'Turn on' }).click()
  await noPrf.page.getByText('This passkey cannot add devices to encrypted chats.').waitFor()
  await noPrf.page.getByText(/A passkey added before .* may need adding again\./).waitFor()
  // A new passkey may give a secret, so the error offers Add a passkey, in a new tab.
  const addAgain = noPrf.page.getByRole('link', { name: 'Add a new passkey' })
  assert(
    (await addAgain.getAttribute('href')) === '/?settings=add-passkey' &&
      (await addAgain.getAttribute('target')) === '_blank',
    'the error does not offer Add a passkey in a new tab',
  )
  await shot(noPrf, '05-no-prf')
  const kept = await noPrf.page.evaluate(
    (id) =>
      fetch(`/api/v1/e2ee/passkey-handoffs/${id}/challenge`, { method: 'POST' }).then(
        (r) => r.status,
      ),
    forBob.id,
  )
  assert(kept === 200, `the hand-off did not stay after a prompt without PRF: ${kept}`)
  noPrfBack.close()

  console.log('Desktop turn-on browser checks passed.')
} catch (error) {
  for (const d of [alice, bob])
    await d.page
      .screenshot({ path: resolve(shotDir, `desktop-turn-on-failure-${d.name}.png`) })
      .catch(() => {})
  throw error
} finally {
  await browser.close()
}
