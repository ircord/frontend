import wasmUrl from '../e2ee/vendor/ircord_e2ee_wasm_bg.wasm?url'
import type { PasskeySecret } from '../../shared/webauthn'
import { fromBase64, toBase64Url } from '../../shared/e2ee/codec'

/**
 * Seals a passkey's secret to a desktop app's one-time public key (docs/wire.md 12.5 in
 * ircord/e2ee), for the desktop pages in the system browser. The encryption core is loaded on
 * these pages only, and holds no keys here: sealing needs none. Returns the result in base64url,
 * for the app's callback.
 */
export async function sealForApp(publicKey: string, secret: PasskeySecret) {
  const core = await import('../e2ee/vendor/ircord_e2ee_wasm.js')
  await core.default({ module_or_path: wasmUrl })
  return toBase64Url(core.sealHandoff(fromBase64(publicKey), secret.credentialId, secret.prf))
}
