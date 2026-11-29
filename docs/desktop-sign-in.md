# Desktop sign-in through the browser

This reference defines how a desktop app signs in through the system browser, and how it adds
itself to encrypted chats with a passkey there. The browser can use passkeys for the server's
domain; the desktop apps cannot. The IRCord desktop shell and the GPUI client follow this contract.

## Contract

The app makes a secret and opens a page on the server. The person confirms there, and the browser
returns a one-time code to the app. The app trades the code and the secret for its own session.

1. Make a verifier: 43 to 128 characters of `A-Z`, `a-z`, `0-9`, `.`, `_`, `~` and `-`.
2. Make the challenge: the SHA-256 of the verifier, base64url-encoded without padding (43 characters).
3. Listen on `127.0.0.1` only, on a port from 1024 to 65535.
4. Open `{server origin}/desktop/sign-in?challenge={challenge}&port={port}` in the system browser.
5. Accept one `GET /callback` on the listener. Answer it with a short page that says to return to IRCord.
6. Read `code` from the query. On `error=cancelled`, stop and show nothing.
7. Send `POST /api/v1/auth/handoff/exchange` with `{ "code": …, "verifier": … }`.
8. Store the `ircord_session` cookie from the response, as after a password sign-in.

The page signs the person in first when the browser has no session. It then asks the person to
confirm. The page sends `POST /api/v1/auth/handoff` with the challenge. A browser that signed in
more than five minutes ago must also send the password or a passkey confirmation; the page asks for
one. On success the page goes to `http://127.0.0.1:{port}/callback?code={code}`. When the person
cancels, it goes to `http://127.0.0.1:{port}/callback?error=cancelled`.

### Adding the app to encrypted chats with a passkey

A passkey that the person turned on in Settings → Encryption can add a device to encrypted chats
with no other device at hand ([wire specification, section 12][wire-12]). The page in the browser
asks the passkey for its secret, the output of the WebAuthn PRF extension. It seals the secret to
a one-time key that only the app holds ([section 12.5][wire-12-5]), and returns it with the
callback. The server never receives the secret.

1. Make a one-time key pair with the encryption core: `HandoffKey::generate` (wasm
   `new E2eeHandoffKey()`).
2. Add its public key, 32 bytes in base64url without padding (43 characters), to the page address
   as `unlock`.
3. Read `unlock` from the callback's query: the sealed result, in base64url.
4. Open it with the key pair, once: `HandoffKey::open` (wasm `E2eeHandoffKey.open`). The result
   gives the passkey's credential ID and keeps its secret inside the core.
5. Find that credential ID in `GET /api/v1/e2ee/passkey-wraps`, over the app's own session.
6. Read that passkey's wrap from `GET /api/v1/e2ee/passkey-wraps/{passkeyId}`.
7. Add the device: `Device::create_from_handoff` (wasm `E2eeDevice.createFromHandoff`), or
   `unlock_with_handoff` on a device that has keys without the identity key. Pass the identity key
   that `GET /api/v1/e2ee/identity` publishes.
8. Publish the device as an approved device does, and read the account record
   (`GET /api/v1/e2ee/record`).

There are two pages:

- `{server origin}/desktop/sign-in?challenge={challenge}&port={port}&unlock={public key}` signs the
  app in and, when one of the account's passkeys can add devices, offers **Also add the app to
  your encrypted chats with a passkey**. It is checked by default. A passkey used to sign in or to
  confirm on that page gives the secret with no second prompt; otherwise the page asks for one
  passkey that can add devices. The callback is
  `http://127.0.0.1:{port}/callback?code={code}&unlock={sealed}`. Without `unlock`, the person
  declined, or no passkey can add devices.
- `{server origin}/desktop/unlock?port={port}&unlock={public key}` is for an app that is signed in
  already. The page needs no session, and it sends nothing from the passkey prompt to the server.
  The app shell it runs in still checks for a session, as on every page. It asks for any passkey
  of the server's domain, with a challenge of its own whose signature it discards. Add `rp={relying-party ID}`
  from `GET /api/v1/e2ee/passkey-wraps` when it differs from the server's host name. The callback
  is `http://127.0.0.1:{port}/callback?unlock={sealed}`, or `?error=cancelled`.

The app must follow these rules, because anyone who learns the public key can seal a result to it:

- Accept at most one result for each key pair. Forget the key pair after it, or after 5 minutes.
- Use the result only to open a wrap that the server stores. A forged result then opens nothing.
- Never seal a wrap under a result from these pages. The person turns a passkey on where the
  browser prompts for it directly, in the web client.

### Desktop shell bridge

The desktop shell's native side runs the steps above. Its web code uses this bridge:

- `window.__IRCordDesktop.supportsBrowserSignIn` is `true` when the shell has browser sign-in.
- `invoke('browser_sign_in')` resolves with the exchange's `LoginResult` (`{ account }`). It rejects
  with a message to show. It rejects with `The sign-in was cancelled.` when the person cancels in
  the app or on the browser page; the sign-in screen shows nothing for that one.
- `invoke('cancel_browser_sign_in')` stops a pending sign-in.
- `window.__IRCordDesktop.supportsPasskeyUnlock` is `true` when the shell can open the unlock page.
- `invoke('passkey_unlock', { unlock, rp? })` opens `/desktop/unlock` with the public key that the
  web code made (`unlock`, base64url) and the optional relying-party ID. It resolves with
  `{ unlock }`, the sealed result from the callback. The native side only carries bytes; the web
  code's encryption worker holds the key pair and opens the result. It rejects with
  `The unlock was cancelled.` when the person cancels; Settings shows nothing for that one.
- `invoke('cancel_passkey_unlock')` stops a pending unlock.

The sign-in screen shows **Sign in with your browser** only when the shell reports the flag and
the server reports `passkeys: true` in `GET /api/v1/auth/registration`. Older servers have no
hand-off routes and leave that field out. Settings → Encryption offers **Use a passkey** in the
shell only when the shell reports `supportsPasskeyUnlock` and one of the account's passkeys can
add devices. The shell signs in without `unlock`, then adds itself through `/desktop/unlock`.

## Defaults

- The code is valid once, for one minute, while the browser's session stays signed in.
- The app gives up after 5 minutes without a callback.
- The unlock option on the sign-in page is checked by default when the app sends `unlock`.

## Failure modes

- A page without a valid `challenge` and `port` says the link is not complete. It returns nothing.
- A sign-in page with an `unlock` that is not 32 bytes of base64url says the same.
- An unlock page without a valid `port` and `unlock` says the same.
- `403` from the start route: the password is wrong or the confirmation expired. The page shows the error.
- `401` from the exchange: the code expired, was used, or does not match the verifier. Start again.
- `429` from either route: too many attempts. The start route allows 10 codes for each account in a
  minute; the exchange counts against the sign-in limit for each address. Wait a minute and start again.
- The passkey gives no secret: the page says that this browser could not use the passkey for
  encrypted chats. The sign-in page then offers to try again or to continue without encrypted chats.
- The result opens no wrap of the account: the passkey belongs to another account, or to an
  identity from before a fresh start. Add nothing, and say that the passkey does not belong to this
  account's encryption keys.

## Source

- [Hand-off pages](../app/components/account/DesktopSignIn.vue) and
  [the unlock page](../app/components/account/DesktopUnlock.vue)
- [Query checks, code request and callback address](../shared/handoff.ts)
- [Sealing for the app](../app/utils/e2ee-handoff.ts)
- [Desktop shell bridge](../app/utils/platform.ts)
- [Wire specification, section 12][wire-12]

[wire-12]: https://github.com/ircord/e2ee/blob/main/docs/wire.md#12-adding-a-device-with-a-passkey
[wire-12-5]: https://github.com/ircord/e2ee/blob/main/docs/wire.md#125-desktop-hand-off
