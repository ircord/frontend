// Browser check for confirming with a passkey for a desktop app (docs/desktop-sign-in.md), with
// Chromium's virtual authenticator. This script plays the desktop app: it starts a confirmation
// hand-off over its own session, opens /desktop/confirm with the hand-off's ID, waits on its
// loopback listener, and collects a confirmation of its own session.
//
// The app starts each hand-off for one action, `password` or `delete-account`.
//
// 1. Without a session, the page shows sign-in for the desktop app first. A link that is not
//    complete says so.
// 2. The page shows the action the server stored for the hand-off. A link naming another action
//    is refused before any prompt. Cancel returns error=cancelled to the app. With passkeys
//    off, a failed passkey list, or a browser without passkeys, it offers no Confirm.
// 3. A 404 from the passkey step is not taken for a lost hand-off. A confirmation the server
//    refuses (403) says to try again, and the hand-off stays. Then the passkey confirms: the app
//    gets confirmed=1, collects a confirmation, and changes the password with it. A second
//    collect, a second complete and a replayed confirmation are refused.
// 4. An account without passkeys says that the app may use another account. Another account
//    with a passkey of its own is refused the hand-off before any prompt, with only Cancel.
// 5. A confirmation collected for the password does not delete the account. One collected for
//    deleting it does.
//
// Needs a backend with passkeys on, whose public URL is this page's origin on localhost or HTTPS,
// and this frontend in front of it:
//   IRCORD_UI_URL=http://localhost:3000 bun scripts/verify-desktop-confirm-browser.mjs
// It needs no IRC network. Screenshots go to IRCORD_SHOT_DIR (default ../.data).
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'

const url = process.env.IRCORD_UI_URL ?? 'http://localhost:3000'
const shotDir = process.env.IRCORD_SHOT_DIR ?? resolve(process.cwd(), '..', '.data')
mkdirSync(shotDir, { recursive: true })
const stamp = Date.now().toString(36)
const password = 'correct-horse-battery-staple'
const newPassword = 'staple-battery-horse-correct'

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
const step = (text) => console.log(`- ${text}`)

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
async function device(name) {
  const context = await browser.newContext({ serviceWorkers: 'block' })
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  })
  return { name, context, page }
}

async function signIn(context, username, secret = password) {
  const login = await context.request.post(`${url}/api/v1/auth/login`, {
    data: { username, password: secret },
  })
  assert(login.ok(), `${username} could not sign in: ${login.status()} ${await login.text()}`)
}

/** Adds a passkey with the page's authenticator, as Settings → Passkeys does. */
async function addPasskey(d, name) {
  await d.page.goto(`${url}/desktop/unlock`)
  await d.page.evaluate(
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
          excludeCredentials: [],
        },
      })
      await post('/api/v1/auth/passkeys', {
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
    },
    { name, password },
  )
}

const origin = { Origin: new URL(url).origin }
/** The desktop app: its own session starts a hand-off. */
async function startHandoff(app, action) {
  const r = await app.request.post(`${url}/api/v1/auth/passkeys/confirmation-handoffs`, {
    headers: origin,
    data: { action },
  })
  assert(r.ok(), `the app could not start a hand-off: ${r.status()} ${await r.text()}`)
  return r.json()
}
const collect = (app, id) =>
  app.request.post(`${url}/api/v1/auth/passkeys/confirmation-handoffs/${id}/collect`, {
    headers: origin,
  })
const confirmUrl = (port, handoff, action) =>
  `${url}/desktop/confirm?handoff=${handoff}&action=${action}&port=${port}`

const alice = await device('alice')
const bob = await device('bob')
const users = { alice: `ca${stamp}`, bob: `cb${stamp}` }
const shot = (d, name) =>
  d.page.screenshot({ path: resolve(shotDir, `desktop-confirm-${name}.png`) })
try {
  step('sign up alice and bob; alice adds a passkey')
  for (const d of [alice, bob]) {
    const signup = await d.context.request.post(`${url}/api/v1/auth/signup`, {
      data: { username: users[d.name], password },
    })
    assert(signup.ok(), `signup failed: ${signup.status()} ${await signup.text()}`)
  }
  await addPasskey(alice, 'Laptop')
  const app = await browser.newContext()
  await signIn(app, users.alice)

  step('without a session, the page shows sign-in first; an incomplete link says so')
  const outsider = await browser.newContext({ serviceWorkers: 'block' })
  const signedOut = await outsider.newPage()
  const early = await startHandoff(app, 'password')
  await signedOut.goto(confirmUrl(1024, early.id, 'password'))
  await signedOut.getByRole('button', { name: 'Sign in with a passkey' }).waitFor()
  await signedOut.getByText('Sign in here to continue to the IRCord desktop app.').waitFor()
  assert(
    (await signedOut.locator('[data-desktop-confirm]').count()) === 0,
    'the confirm page ran without a session',
  )
  await outsider.close()
  await alice.page.goto(`${url}/desktop/confirm?handoff=${early.id}&action=password`)
  await alice.page.getByText('This link is not complete.').waitFor()
  await alice.page.goto(confirmUrl(1024, early.id, 'sign-in'))
  await alice.page.getByText('This link is not complete.').waitFor()

  step('the page says what the app asks; Cancel returns error=cancelled')
  const cancelBack = await loopback()
  await alice.page.goto(confirmUrl(cancelBack.port, early.id, 'password'))
  await alice.page
    .getByText(
      `You are signed in here as ${users.alice}. The IRCord desktop app asks you to confirm with a passkey so that it can change your password.`,
    )
    .waitFor()
  assert(
    (await alice.page.locator('.workspace').count()) === 0,
    'the confirm page runs inside the workspace',
  )
  await shot(alice, '01-password')
  await alice.page.getByRole('button', { name: 'Cancel' }).click()
  const cancelled = await cancelBack.query
  assert(cancelled.error === 'cancelled', `Cancel returned ${JSON.stringify(cancelled)}`)

  step('a link naming another action than the hand-off’s is refused before any prompt')
  let prompted = 0
  const countPrompt = (route) => {
    prompted++
    return route.continue()
  }
  await alice.page.route('**/api/v1/auth/passkeys/confirmation/options', countPrompt)
  await alice.page.goto(confirmUrl(1024, early.id, 'delete-account'))
  await alice.page.getByText('This link does not match what the desktop app asked for.').waitFor()
  assert(
    (await alice.page.locator('[data-desktop-confirm-body]').count()) === 0,
    'a mismatched link still names an action',
  )
  assert(
    await alice.page.getByRole('button', { name: 'Confirm with a passkey' }).isDisabled(),
    'a mismatched link offers Confirm',
  )
  assert(prompted === 0, 'a mismatched link asked for the passkey')
  await alice.page.unroute('**/api/v1/auth/passkeys/confirmation/options', countPrompt)
  await shot(alice, '01b-mismatch')

  step('passkeys off, a failed passkey list, and a browser without passkeys offer no Confirm')
  const confirmButton = (page) => page.getByRole('button', { name: 'Confirm with a passkey' })
  await alice.page.route('**/api/v1/auth/registration', async (route) => {
    const response = await route.fetch()
    await route.fulfill({ response, json: { ...(await response.json()), passkeys: false } })
  })
  await alice.page.goto(confirmUrl(1024, early.id, 'password'))
  await alice.page.locator('[data-desktop-passkeys-off]').waitFor()
  assert(await confirmButton(alice.page).isDisabled(), 'Confirm is offered with passkeys off')
  assert(
    (await alice.page.locator('[data-desktop-other-account]').count()) === 0,
    'passkeys off said “another account”',
  )
  await alice.page.unroute('**/api/v1/auth/registration')
  await alice.page.route('**/api/v1/auth/passkeys', (route) =>
    route.fulfill({ status: 500, json: { title: 'Internal Server Error', detail: 'list failed' } }),
  )
  await alice.page.goto(confirmUrl(1024, early.id, 'password'))
  await alice.page.locator('[data-desktop-load-failed]').getByText('list failed').waitFor()
  assert(await confirmButton(alice.page).isDisabled(), 'Confirm is offered after a failed list')
  assert(
    (await alice.page.locator('[data-desktop-other-account]').count()) === 0,
    'a failed list said “another account”',
  )
  await alice.page.unroute('**/api/v1/auth/passkeys')
  await alice.page.getByRole('button', { name: 'Try again' }).click()
  // Try again offers Confirm once the list loads.
  await alice.page.locator('[data-desktop-confirm-action]:not([disabled])').waitFor()
  const noWebAuthn = await alice.context.newPage()
  await noWebAuthn.addInitScript(() =>
    Object.defineProperty(window, 'PublicKeyCredential', {
      value: undefined,
      configurable: true,
      writable: true,
    }),
  )
  await noWebAuthn.goto(confirmUrl(1024, early.id, 'password'))
  await noWebAuthn.getByText('This browser cannot use passkeys.').waitFor()
  assert(
    await confirmButton(noWebAuthn).isDisabled(),
    'Confirm is offered without browser passkeys',
  )
  await noWebAuthn.close()

  step('before the browser confirms, collect answers 409')
  const handoff = await startHandoff(app, 'password')
  const pending = await collect(app, handoff.id)
  assert(pending.status() === 409, `collect before completing answered ${pending.status()}`)

  step('a 404 from the passkey step is not taken for a lost hand-off')
  const back = await loopback()
  await alice.page.goto(confirmUrl(back.port, handoff.id, 'password'))
  await alice.page.route('**/api/v1/auth/passkeys/confirmation/options', (route) =>
    route.fulfill({ status: 404, json: { title: 'Not Found', detail: 'passkeys are off' } }),
  )
  await alice.page.getByRole('button', { name: 'Confirm with a passkey' }).click()
  await alice.page.getByRole('alert').getByText('passkeys are off').waitFor()
  assert(
    (await alice.page.getByText(/This request expired/).count()) === 0,
    'a 404 from the passkey step said the request expired',
  )
  assert(
    await alice.page.getByRole('button', { name: 'Confirm with a passkey' }).isEnabled(),
    'a 404 from the passkey step ended the page',
  )
  await alice.page.unroute('**/api/v1/auth/passkeys/confirmation/options')

  step('a refused confirmation says to try again, and the hand-off stays')
  await alice.page.route('**/confirmation-handoffs/*/complete', (route) =>
    route.continue({ postData: JSON.stringify({ confirmation: 'not-a-confirmation' }) }),
  )
  await alice.page.getByRole('button', { name: 'Confirm with a passkey' }).click()
  await alice.page.getByText('The passkey check expired. Try again.').waitFor()
  await shot(alice, '02-refused-confirmation')
  await alice.page.unroute('**/confirmation-handoffs/*/complete')

  step('the passkey confirms: the app gets confirmed=1 and changes the password')
  await alice.page.getByRole('button', { name: 'Confirm with a passkey' }).click()
  const result = await back.query
  assert(
    JSON.stringify(result) === JSON.stringify({ confirmed: '1' }),
    `the callback carries ${JSON.stringify(result)}`,
  )
  const collected = await collect(app, handoff.id)
  assert(collected.ok(), `collect answered ${collected.status()} ${await collected.text()}`)
  const { confirmation } = await collected.json()
  assert(typeof confirmation === 'string' && confirmation, 'collect returned no confirmation')
  const again = await collect(app, handoff.id)
  assert(again.status() === 404, `a second collect answered ${again.status()}`)
  const secondComplete = await alice.context.request.post(
    `${url}/api/v1/auth/passkeys/confirmation-handoffs/${handoff.id}/complete`,
    { headers: origin, data: { confirmation: 'any' } },
  )
  assert(secondComplete.status() === 404, `a second complete answered ${secondComplete.status()}`)
  const changed = await app.request.post(`${url}/api/v1/auth/password`, {
    headers: origin,
    data: { confirmation, password: newPassword },
  })
  assert(changed.ok(), `the password change answered ${changed.status()} ${await changed.text()}`)
  const replay = await app.request.post(`${url}/api/v1/auth/password`, {
    headers: origin,
    data: { confirmation, password },
  })
  assert(!replay.ok(), 'the collected confirmation worked twice')

  step('an account without passkeys says that the app may use another account')
  const forBob = await startHandoff(app, 'delete-account')
  const bobBack = await loopback()
  await bob.page.goto(confirmUrl(bobBack.port, forBob.id, 'delete-account'))
  await bob.page.locator('[data-desktop-other-account]').waitFor()
  assert(
    (await bob.page.locator('[data-desktop-confirm-body]').count()) === 0,
    'an account without passkeys is told the app acts on its account',
  )
  assert(
    await bob.page.getByRole('button', { name: 'Confirm with a passkey' }).isDisabled(),
    'an account without passkeys could confirm',
  )
  await shot(bob, '03-no-passkeys')

  step('another account with a passkey of its own is refused the hand-off before any prompt')
  await addPasskey(bob, 'Bob’s key')
  await bob.page.goto(confirmUrl(bobBack.port, forBob.id, 'delete-account'))
  await bob.page.locator('[data-desktop-handoff-gone]').waitFor()
  assert(
    (await bob.page.locator('[data-desktop-confirm-body]').count()) === 0,
    'another account is told what the app asks to do',
  )
  assert(
    await bob.page.getByRole('button', { name: 'Confirm with a passkey' }).isDisabled(),
    'Confirm is offered for another account’s hand-off',
  )
  // Sent anyway, the server refuses bob's confirmation for alice's hand-off.
  const bobTry = await bob.page.evaluate(async (id) => {
    const r = await fetch(`/api/v1/auth/passkeys/confirmation-handoffs/${id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmation: 'any' }),
    })
    return r.status
  }, forBob.id)
  assert(bobTry === 404, `bob's complete answered ${bobTry}`)
  assert(await bob.page.getByRole('button', { name: 'Cancel' }).isEnabled(), 'Cancel is gone')
  await shot(bob, '04-other-account')
  bobBack.close()

  step('a confirmation collected for the password does not delete the account')
  // The password change may have signed the browser out; sign it in again.
  await signIn(alice.context, users.alice, newPassword)
  const forPassword = await startHandoff(app, 'password')
  const passwordBack = await loopback()
  await alice.page.goto(confirmUrl(passwordBack.port, forPassword.id, 'password'))
  await alice.page.getByRole('button', { name: 'Confirm with a passkey' }).click()
  assert((await passwordBack.query).confirmed === '1', 'the confirmation did not call back')
  const passwordOnly = await collect(app, forPassword.id)
  assert(passwordOnly.ok(), `collect answered ${passwordOnly.status()}`)
  const wrongRoute = await app.request.delete(`${url}/api/v1/auth/account`, {
    headers: origin,
    data: { confirmation: (await passwordOnly.json()).confirmation },
  })
  assert(
    wrongRoute.status() === 403,
    `a password confirmation deleting answered ${wrongRoute.status()}`,
  )

  step('the app deletes the account with a confirmation collected for that')
  const deleteBack = await loopback()
  await alice.page.goto(confirmUrl(deleteBack.port, forBob.id, 'delete-account'))
  await alice.page
    .getByText(/so that it can delete your account\. Deleting the account cannot be undone\./)
    .waitFor()
  await shot(alice, '05-delete-account')
  await alice.page.getByRole('button', { name: 'Confirm with a passkey' }).click()
  assert((await deleteBack.query).confirmed === '1', 'the delete confirmation did not call back')
  const forDelete = await collect(app, forBob.id)
  assert(forDelete.ok(), `collect answered ${forDelete.status()}`)
  const deleted = await app.request.delete(`${url}/api/v1/auth/account`, {
    headers: origin,
    data: { confirmation: (await forDelete.json()).confirmation },
  })
  assert(deleted.ok(), `deleting the account answered ${deleted.status()} ${await deleted.text()}`)
  const gone = await app.request.post(`${url}/api/v1/auth/login`, {
    data: { username: users.alice, password: newPassword },
  })
  assert(!gone.ok(), 'the deleted account still signs in')

  console.log('Desktop confirm browser checks passed.')
} catch (error) {
  for (const d of [alice, bob])
    await d.page
      .screenshot({ path: resolve(shotDir, `desktop-confirm-failure-${d.name}.png`) })
      .catch(() => {})
  throw error
} finally {
  await browser.close()
}
