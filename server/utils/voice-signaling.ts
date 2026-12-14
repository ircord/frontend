import { voiceSignalingOriginAllowed } from '../../shared/utils/voice-signaling-origin'
import { GoSocket, backendSocketURL, socketOrigin } from './go-socket'

/**
 * Bridges LiveKit signaling to the backend. livekit-client opens /voice/rtc/v1 and falls back
 * to /voice/rtc; a route file for each path uses this handler, because an optional catch-all
 * route does not receive the bare path.
 */
export const voiceSignalingHandler = defineWebSocketHandler({
  async upgrade(request) {
    const path = new URL(request.url).pathname
    const backend = backendSocketURL()
    if (!backend || (path !== '/voice/rtc' && path !== '/voice/rtc/v1'))
      throw new Response('Voice signaling unavailable', { status: 404 })
    const origin = request.headers.get('origin')
    if (!voiceSignalingOriginAllowed(origin, socketOrigin(request.url), request.url))
      throw new Response('Origin not allowed', { status: 403 })
    const bridge = new GoSocket(backend, request, true)
    try {
      await bridge.ready
      const context = request.context ?? {}
      context.voiceSocket = bridge
      return { headers: undefined, context }
    } catch (error) {
      bridge.close()
      throw error
    }
  },
  open(peer) {
    if (peer.context.voiceSocket instanceof GoSocket) peer.context.voiceSocket.bind(peer)
  },
  message(peer, frame) {
    if (peer.context.voiceSocket instanceof GoSocket)
      peer.context.voiceSocket.send(frame.uint8Array())
  },
  close(peer) {
    if (peer.context.voiceSocket instanceof GoSocket) peer.context.voiceSocket.close()
  },
})
