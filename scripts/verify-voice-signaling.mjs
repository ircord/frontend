// Voice signaling reaches the backend on both LiveKit paths through the production build.
// Run `bun run build` first. Uses a local stand-in backend; never targets a real one.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:net'
import { serve } from 'bun'
import WebSocket from 'ws'

const upstream = serve({
  port: 0,
  hostname: '127.0.0.1',
  fetch(request, server) {
    const path = new URL(request.url).pathname
    if (server.upgrade(request, { data: path })) return
    return new Response('Upgrade failed', { status: 500 })
  },
  websocket: {
    open(socket) {
      socket.send(`joined ${socket.data}`)
    },
    message() {},
  },
})

const probe = createServer()
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
const port = probe.address().port
await new Promise((resolve) => probe.close(resolve))
const base = `http://127.0.0.1:${port}`
const frontend = spawn(process.execPath, ['.output/server/index.mjs'], {
  env: {
    ...process.env,
    HOST: '127.0.0.1',
    PORT: String(port),
    NUXT_DEMO: 'false',
    NUXT_BACKEND_URL: `http://127.0.0.1:${upstream.port}`,
    NUXT_SITE_URL: '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
})
let serverLog = ''
frontend.stdout.on('data', (chunk) => (serverLog = (serverLog + chunk).slice(-4000)))
frontend.stderr.on('data', (chunk) => (serverLog = (serverLog + chunk).slice(-4000)))

/** Opens signaling on `path` and resolves with the backend's first frame, or rejects. */
function firstFrame(path, origin = base, token = 'test') {
  return new Promise((resolve, reject) => {
    const query = token ? `?access_token=${token}` : ''
    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}${query}`, {
      headers: { Origin: origin },
    })
    const timer = setTimeout(() => {
      socket.terminate()
      reject(new Error(`${path}: no answer from the backend`))
    }, 3000)
    socket.on('message', (data) => {
      clearTimeout(timer)
      socket.close()
      resolve(String(data))
    })
    socket.on('unexpected-response', (_, response) => {
      clearTimeout(timer)
      reject(new Error(`${path}: HTTP ${response.statusCode}`))
    })
    socket.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
  })
}

try {
  for (let attempt = 0; ; attempt++) {
    try {
      if ((await fetch(base)).status < 500) break
    } catch {
      // The server is not accepting connections yet; retry below.
    }
    assert(attempt < 100 && frontend.exitCode === null, 'Frontend did not start')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  // livekit-client uses /rtc/v1 and falls back to the older /rtc path.
  assert.equal(await firstFrame('/voice/rtc/v1'), 'joined /voice/rtc/v1')
  assert.equal(await firstFrame('/voice/rtc'), 'joined /voice/rtc')
  await assert.rejects(firstFrame('/voice/rtc', 'http://elsewhere.example'), /HTTP 403/)
  await assert.rejects(firstFrame('/voice/rtc/v1/other'), /HTTP 404/)
  // The desktop app's page origins pass only with a voice token; the backend validates it.
  for (const origin of ['tauri://localhost', 'http://tauri.localhost']) {
    for (const path of ['/voice/rtc', '/voice/rtc/v1']) {
      assert.equal(await firstFrame(path, origin), `joined ${path}`)
      await assert.rejects(firstFrame(path, origin, ''), /HTTP 403/)
    }
  }
  await assert.rejects(firstFrame('/voice/rtc/v1', 'tauri://elsewhere'), /HTTP 403/)
  console.log(
    'Voice signaling reaches the backend on /voice/rtc and /voice/rtc/v1, from this server and, with a token, from the desktop app.',
  )
} catch (error) {
  console.error(serverLog)
  throw error
} finally {
  frontend.kill()
  upstream.stop(true)
}
