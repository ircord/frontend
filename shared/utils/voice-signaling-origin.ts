/** The origins the desktop app's page loads from: macOS and Linux, then Windows. */
export const desktopAppOrigins: readonly string[] = ['tauri://localhost', 'http://tauri.localhost']

/**
 * Whether a voice signaling upgrade may reach the backend. Pages on this server's origin may.
 * The desktop app's own origins may only with a voice token, which the backend then validates.
 */
export function voiceSignalingOriginAllowed(
  origin: string | null,
  serverOrigin: string,
  requestURL: string,
) {
  if (origin === serverOrigin) return true
  if (!origin || !desktopAppOrigins.includes(origin)) return false
  return !!new URL(requestURL).searchParams.get('access_token')
}
