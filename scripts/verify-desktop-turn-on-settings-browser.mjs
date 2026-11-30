// Browser check for Settings → Encryption in the desktop shell (docs/desktop-sign-in.md,
// "Desktop shell bridge"): turning a passkey on through the system browser. It runs against the
// demo build with the encryption routes mocked in memory, and with the shell's bridge stubbed.
// The stub plays the browser page: it seals a passkey's PRF output and the hand-off's secret to
// the app's one-time key with the encryption core, as /desktop/unlock does. The app's own
// encryption worker runs for real.
//
// 1. A shell without supportsPasskeyTurnOn says that the desktop app cannot turn this on.
// 2. With the flag, the switch asks with the trade-off, then waits for the browser with Cancel.
//    Cancel stops the bridge and shows nothing.
// 3. The page's answer turns the passkey on: Settings says "Turning on" until the wrap is stored.
//    The page address carries the hand-off's ID, never its secret, and the stored wrap gives the
//    identity key to a new device with that passkey's secret alone.
// 4. An answer sealed without the hand-off's secret stores no wrap and says why.
//
// Run `bun run build`, then `bun run preview:demo`, and point IRCORD_UI_URL at it:
//   IRCORD_UI_URL=http://127.0.0.1:4173 bun scripts/verify-desktop-turn-on-settings-browser.mjs
// Screenshots go to IRCORD_SHOT_DIR (default ../.data).
import { chromium } from 'playwright'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const url = process.env.IRCORD_UI_URL ?? 'http://127.0.0.1:4173'
const shotDir = process.env.IRCORD_SHOT_DIR ?? resolve(process.cwd(), '..', '.data')
mkdirSync(shotDir, { recursive: true })
const vendor = resolve(dirname(fileURLToPath(import.meta.url)), '../app/e2ee/vendor')
const core = await import(resolve(vendor, 'ircord_e2ee_wasm.js'))
core.initSync({ module: readFileSync(resolve(vendor, 'ircord_e2ee_wasm_bg.wasm')) })

function assert(condition, message) {
  if (!condition) throw new Error(message)
}
const step = (text) => console.log(`- ${text}`)
const b64url = (bytes) => Buffer.from(bytes).toString('base64url')
const b64 = (bytes) => Buffer.from(bytes).toString('base64')
const bytes = (base64) => new Uint8Array(Buffer.from(base64, 'base64'))
const json = (route, body, status = 200) =>
  route.fulfill({
    status,
    contentType: status < 400 ? 'application/json' : 'application/problem+json',
    body: JSON.stringify(body),
  })
const CANCELLED = 'The unlock was cancelled.'

/** The account's passkey, as the authenticator holds it: its credential ID and PRF output. */
const passkey = { id: 'pk-laptop', name: 'Laptop', credentialId: randomBytes(16), prf: randomBytes(32) }

/** The encryption routes in memory, for one account. */
function server() {
  const now = new Date().toISOString()
  const state = {
    identity: undefined,
    devices: new Map(),
    deviceList: undefined,
    wraps: new Map(),
    handoffs: new Map(),
    record: undefined,
    recordPuts: 0,
    holdWrap: undefined,
  }
  const own = () => ({
    devices: [...state.devices.values()],
    elsewhere: false,
    ...(state.identity && { identity: state.identity }),
    ...(state.deviceList && { deviceList: state.deviceList }),
  })
  const wrapList = () => ({
    rpId: '127.0.0.1',
    passkeys: [...state.wraps.keys()].map((passkeyId) => ({
      passkeyId,
      name: passkey.name,
      credentialId: b64url(passkey.credentialId),
      createdAt: now,
    })),
  })
  async function handle(route) {
    const req = route.request()
    const { pathname } = new URL(req.url())
    const method = req.method()
    const body = () => req.postDataJSON()
    const path = pathname.replace('/api/v1/e2ee', '')
    if (pathname === '/api/v1/auth/passkeys' && method === 'GET')
      return json(route, {
        passkeys: [
          {
            id: passkey.id,
            name: passkey.name,
            createdAt: now,
            synced: true,
            encryption: state.wraps.has(passkey.id),
          },
        ],
      })
    if (path === '/identity' && method === 'GET') return json(route, own())
    if (path === '/identity' && method === 'PUT') {
      state.identity = { identityKey: body().identityKey, generation: 1, updatedAt: now }
      return json(route, state.identity)
    }
    let match = path.match(/^\/devices\/([0-9a-f]+)$/)
    if (match && method === 'PUT') {
      const device = {
        deviceId: match[1],
        certificate: body().certificate,
        label: body().label,
        keyPackages: 0,
        lastResort: true,
        createdAt: now,
        updatedAt: now,
      }
      state.devices.set(match[1], device)
      return json(route, device)
    }
    if (/^\/devices\/[0-9a-f]+\/key-packages$/.test(path)) return json(route, { keyPackages: 0 })
    if (path === '/device-list' && method === 'PUT') {
      state.deviceList = { list: body().list, counter: body().counter }
      return json(route, state.deviceList)
    }
    if (path === '/passkey-wraps' && method === 'GET') return json(route, wrapList())
    match = path.match(/^\/passkey-wraps\/(.+)$/)
    if (match && method === 'PUT') {
      await state.holdWrap
      state.wraps.set(match[1], body())
      return json(route, { passkeyId: match[1] })
    }
    if (match && method === 'DELETE') {
      state.wraps.delete(match[1])
      return route.fulfill({ status: 204 })
    }
    if (path === '/passkey-handoffs' && method === 'POST') {
      if (body().passkeyId !== passkey.id)
        return json(route, { status: 404, detail: 'No such passkey.' }, 404)
      const handoff = {
        id: `h${state.handoffs.size + 1}`,
        passkeyId: passkey.id,
        credentialId: b64url(passkey.credentialId),
        secret: b64(randomBytes(32)),
        expiresAt: new Date(Date.now() + 300_000).toISOString(),
      }
      state.handoffs.set(handoff.id, handoff)
      return json(route, handoff)
    }
    if (path === '/record' && method === 'GET')
      return state.record
        ? json(route, state.record)
        : json(route, { status: 404, detail: 'No record.' }, 404)
    if (path === '/record' && method === 'PUT') {
      state.recordPuts++
      state.record = { ...body(), updatedAt: now }
      return json(route, state.record)
    }
    return json(route, { status: 404, detail: 'Not found.' }, 404)
  }
  return { state, handle }
}

/**
 * The shell's bridge. `answer` decides what passkey_unlock returns: the page's sealed result, or
 * a wait for cancel_passkey_unlock.
 */
function shell() {
  const calls = []
  let cancel
  const bridge = {
    calls,
    answer: async () => {
      throw new Error('no answer set')
    },
    async invoke(command, args) {
      calls.push([command, args])
      if (command === 'passkey_unlock') return bridge.answer(args)
      if (command === 'cancel_passkey_unlock') cancel?.()
      if (command.includes('notification_permission')) return 'granted'
      return undefined
    },
    /** Resolves when the app cancels. */
    cancelled: () => new Promise((resolve) => (cancel = resolve)),
  }
  return bridge
}

const browser = await chromium.launch()

async function open({ turnOn }) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    serviceWorkers: 'block',
  })
  const backend = server()
  const bridge = shell()
  await context.route('**/api/v1/e2ee/**', backend.handle)
  await context.route('**/api/v1/auth/passkeys', backend.handle)
  // The demo has no encryption: its server says it has, on its first network.
  await context.route('**/api/v1/bootstrap', async (route) => {
    const response = await route.fetch()
    const data = await response.json()
    data.capabilities.encryption = {
      experimental: true,
      acrossServers: false,
      groups: false,
      maxPayload: 3800,
    }
    if (data.networks[0]) {
      data.networks[0].features.encryption = true
      backend.state.account = data.networks[0].account
    }
    await route.fulfill({ response, json: data })
  })
  await context.exposeBinding('__shellInvoke', async (_, command, args) => {
    try {
      return { value: await bridge.invoke(command, args) }
    } catch (error) {
      return { error: typeof error === 'string' ? error : String(error) }
    }
  })
  await context.addInitScript((turnOn) => {
    window.__IRCordDesktop = {
      titleBar: 'linux',
      supportsPasskeyUnlock: true,
      ...(turnOn && { supportsPasskeyTurnOn: true }),
    }
    const noop = async () => {}
    window.__TAURI__ = {
      core: {
        invoke: async (command, args) => {
          const result = await window.__shellInvoke(command, args)
          if ('error' in result) throw result.error
          return result.value
        },
      },
      event: { listen: async () => () => {} },
      window: {
        getCurrentWindow: () => ({
          startDragging: noop,
          minimize: noop,
          toggleMaximize: noop,
          close: noop,
          isMaximized: async () => false,
          isFullscreen: async () => false,
          startResizeDragging: noop,
        }),
      },
    }
  }, turnOn)
  const signup = await context.request.post(`${url}/api/v1/auth/signup`, {
    data: { username: `desk${Date.now().toString(36)}`, password: 'correct horse battery staple' },
  })
  assert(signup.ok(), `demo signup failed: ${signup.status()}`)
  const page = await context.newPage()
  page.setDefaultTimeout(30_000)
  await page.goto(url, { waitUntil: 'domcontentloaded' })
  await page.getByRole('button', { name: 'User settings' }).waitFor({ timeout: 60_000 })
  await page.waitForTimeout(1500)
  for (const name of ['Set up your profile', 'Turn on notifications']) {
    const dialog = page.getByRole('dialog', { name })
    if (await dialog.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' }).catch(() => {})
    }
  }
  const skip = page.getByRole('button', { name: 'Skip for now' })
  if (await skip.count()) await skip.first().click()
  await page.getByRole('button', { name: 'User settings' }).click()
  const settings = page.getByRole('dialog', { name: 'Settings' })
  await settings.getByText('Encryption', { exact: true }).first().click()
  await settings.getByText('This device', { exact: true }).first().waitFor()
  // The first device sets the account up and publishes itself.
  for (let i = 0; i < 60 && !backend.state.devices.size; i++) await page.waitForTimeout(500)
  assert(backend.state.identity && backend.state.devices.size, 'the device never set itself up')
  return { context, page, settings, backend, bridge }
}

const shot = (page, name) =>
  page.screenshot({ path: resolve(shotDir, `desktop-turn-on-settings-${name}.png`) })
const laptopSwitch = (settings) =>
  settings.getByRole('switch', { name: `Let “${passkey.name}” add devices` })

try {
  console.log('A shell without the turn-on flag')
  {
    const { context, page, settings } = await open({ turnOn: false })
    await settings
      .getByText('The desktop app cannot turn this on. Turn it on in IRCord in a web browser.')
      .waitFor()
    assert(await laptopSwitch(settings).isDisabled(), 'the switch is enabled without the flag')
    await shot(page, 'older-shell')
    step('says the desktop app cannot turn this on, and the switch stays off')
    await context.close()
  }

  console.log('A shell with the turn-on flag')
  {
    const { context, page, settings, backend, bridge } = await open({ turnOn: true })
    await settings.getByText('Turning one on opens your browser for the passkey prompt.').waitFor()
    assert(await laptopSwitch(settings).isEnabled(), 'the switch is disabled with the flag')
    step('offers the switch, and says the browser opens')

    // Cancel while the browser waits.
    bridge.answer = async () => {
      await bridge.cancelled()
      throw CANCELLED
    }
    await laptopSwitch(settings).click()
    const confirm = page.getByRole('dialog', { name: `Let “${passkey.name}” add devices?` })
    await confirm.getByText('A passkey you turn on here can add a new device').waitFor()
    await shot(page, 'confirm')
    await confirm.getByRole('button', { name: 'Turn on' }).click()
    const waiting = settings.getByText('Waiting for the passkey in your browser…')
    await waiting.waitFor()
    await shot(page, 'waiting')
    await settings.getByRole('button', { name: 'Cancel' }).click()
    await waiting.waitFor({ state: 'hidden' })
    await page.waitForTimeout(300)
    assert(!(await settings.getByRole('alert').count()), 'a cancel showed an error')
    assert(!backend.state.wraps.size, 'a cancel stored a wrap')
    assert(
      bridge.calls.some(([command]) => command === 'cancel_passkey_unlock'),
      'Cancel did not stop the bridge',
    )
    step('asks with the trade-off, waits for the browser, and Cancel shows nothing')

    // A forged answer: sealed to the app's key, without the hand-off's secret.
    bridge.answer = async (args) => ({
      unlock: b64url(core.sealHandoff(bytes(args.unlock), passkey.credentialId, passkey.prf)),
    })
    await laptopSwitch(settings).click()
    await confirm.getByRole('button', { name: 'Turn on' }).click()
    await settings
      .getByText('The browser’s answer did not come from the page IRCord opened')
      .waitFor()
    assert(!backend.state.wraps.size, 'a forged answer stored a wrap')
    await shot(page, 'forged')
    step('an answer without the hand-off secret stores nothing and says why')

    // The page's real answer. The wrap upload waits so the "Turning on" state shows.
    let release
    backend.state.holdWrap = new Promise((resolve) => (release = resolve))
    bridge.answer = async (args) => {
      assert(args.handoff && args.passkey === passkey.id, 'turn-on arguments missing')
      const handoff = backend.state.handoffs.get(args.handoff)
      assert(handoff, 'the bridge got an unknown hand-off')
      for (const value of Object.values(args))
        assert(
          !String(value).includes(handoff.secret) &&
            !String(value).includes(b64url(bytes(handoff.secret))),
          'the hand-off secret reached the bridge',
        )
      const sealed = core.sealHandoffWithSecret(
        bytes(args.unlock),
        passkey.credentialId,
        passkey.prf,
        bytes(handoff.secret),
      )
      return { unlock: b64url(sealed) }
    }
    const recordsBefore = backend.state.recordPuts
    await laptopSwitch(settings).click()
    await confirm.getByRole('button', { name: 'Turn on' }).click()
    await settings.getByText(`Turning on “${passkey.name}”…`).waitFor()
    assert(
      !(await settings.getByRole('button', { name: 'Cancel' }).count()),
      'Cancel shows after the browser answered',
    )
    await shot(page, 'storing')
    release()
    await settings
      .getByText(`“${passkey.name}” can now add devices to your encrypted chats.`)
      .waitFor()
    await page.waitForFunction(
      (name) =>
        document.querySelector(`[role="switch"][aria-label="${name}"]`)?.getAttribute('aria-checked') ===
        'true',
      `Let “${passkey.name}” add devices`,
    )
    await page.waitForTimeout(500)
    await shot(page, 'turned-on')
    const stored = backend.state.wraps.get(passkey.id)
    assert(stored?.generation === 1, 'no wrap stored for the current identity')
    const added = core.E2eeDevice.createFromPasskey(
      { load: () => null, save: () => {} },
      backend.state.account,
      bytes(stored.wrap),
      passkey.prf,
      bytes(backend.state.identity.identityKey),
    )
    assert(added.holdsIdentity, 'the wrap did not give the identity key')
    for (let i = 0; i < 20 && backend.state.recordPuts === recordsBefore; i++)
      await page.waitForTimeout(250)
    assert(backend.state.recordPuts > recordsBefore, 'the account record was not written')
    const turnOnCall = bridge.calls.findLast(([command]) => command === 'passkey_unlock')[1]
    assert(
      turnOnCall.rp === '127.0.0.1' && turnOnCall.unlock.length === 43,
      'unexpected bridge arguments',
    )
    step('the page’s answer turns the passkey on; its wrap adds a new device')
    await context.close()
  }
  console.log('Desktop turn-on settings check passed.')
} finally {
  await browser.close()
}
