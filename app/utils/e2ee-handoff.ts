import wasmUrl from '../e2ee/vendor/ircord_e2ee_wasm_bg.wasm?url'
import type { PasskeySecret } from '../../shared/webauthn'
import { fromBase64, toBase64Url } from '../../shared/e2ee/codec'

/**
 * Seals a passkey's secret to a desktop app's one-time public key (docs/wire.md 12.5 in
 * ircord/e2ee), for the desktop pages in the system browser. The encryption core is loaded on
 * these pages only, and holds no keys here: sealing needs none. Returns the result in base64url,
 * for the app's callback.
 *
 * With `handoffSecret`, the secret this page took from the server for the app's hand-off, the
 * result carries it (version 2, 12.5.1), so the app may turn the passkey on with it.
 */
export async function sealForApp(
  publicKey: string,
  secret: PasskeySecret,
  handoffSecret?: Uint8Array,
) {
  const core = await import('../e2ee/vendor/ircord_e2ee_wasm.js')
  await core.default({ module_or_path: wasmUrl })
  const key = fromBase64(publicKey)
  return toBase64Url(
    handoffSecret
      ? core.sealHandoffWithSecret(key, secret.credentialId, secret.prf, handoffSecret)
      : core.sealHandoff(key, secret.credentialId, secret.prf),
  )
}
