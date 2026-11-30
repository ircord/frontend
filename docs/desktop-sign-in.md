# Desktop sign-in through the browser

This reference defines how a desktop app signs in through the system browser, how it adds
itself to encrypted chats with a passkey there, how it confirms with a passkey there in place of
the password, and how it sends the person there to add a passkey. The browser can use passkeys for the server's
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
  is `http://127.0.0.1:{port}/callback?unlock={sealed}`, or `?error=cancelled`. With `handoff`
  and `passkey`, the same page turns a passkey on instead
  ([Turning a passkey on from the app](#turning-a-passkey-on-from-the-app)).

The app must follow these rules, because anyone who learns the public key can seal a result to it:

- Accept at most one result for each key pair. Forget the key pair after it, or after 5 minutes.
- Use the result only to open a wrap that the server stores. A forged result then opens nothing.
- Never seal a wrap under such a result. To turn a passkey on, use a hand-off with a secret, as
  the next section describes.

### Turning a passkey on from the app

An app that holds the identity key can let one of the account's passkeys add devices
([section 12.5.1][wire-12-5-1]). The browser page prompts for that passkey alone, with a challenge
from the server. The server releases a one-time hand-off secret only for a valid assertion of that
passkey, by a session of the same account. The page seals the secret with the passkey's secret, so
the app knows that the result came from that prompt.

1. Show the person the same trade-off and confirmation as the web client's switch in
   Settings → Encryption.
2. Make a one-time key pair, as above.
3. Send `POST /api/v1/e2ee/passkey-handoffs` with `{ "passkeyId": … }` over the app's own
   session. Keep `id` and `secret` from the response. The hand-off expires after 5 minutes.
4. Open `{server origin}/desktop/unlock?port={port}&unlock={public key}&handoff={id}&passkey={passkeyId}`.
   Never put the secret in the address.
5. Read `unlock` from the callback's query, or `error=cancelled`.
6. Open it once with the secret and the chosen passkey's credential ID:
   `HandoffKey::open_with_secret` (wasm `E2eeHandoffKey.openWithSecret`). The core refuses a
   result without the secret, with another secret, or of another passkey.
7. Seal the wrap: `Device::seal_passkey_wrap_from_handoff` (wasm
   `E2eeDevice.sealPasskeyWrapFromHandoff`).
8. Upload the wrap and then the account record, as the web client does.

The page needs the session of the app's account. Without one, it shows sign-in first. It then:

1. Shows the passkey's name and the trade-off, and waits for **Turn on**.
2. Sends `POST /api/v1/e2ee/passkey-handoffs/{id}/challenge`. The options allow only the hand-off's
   passkey and require user verification.
3. Prompts once with those options and the PRF extension (section 12.1).
4. Removes the PRF result and sends the assertion to `POST /api/v1/e2ee/passkey-handoffs/{id}/take`.
   The server returns the secret once and deletes the hand-off.
5. Seals the PRF output, the credential ID and the secret to the app's key, as version 2.
6. Goes to `http://127.0.0.1:{port}/callback?unlock={sealed}`.

The page keeps the secret and the PRF output in memory only. It stores neither and sends the PRF
output nowhere but into the sealed result.

### Confirming with a passkey from the app

The password change and account deletion take a passkey confirmation in place of the current
password. A confirmation belongs to the session that made it, so the app cannot use one that the
browser makes for itself. It starts a confirmation hand-off over its own session instead:

1. Send `POST /api/v1/auth/passkeys/confirmation-handoffs` with `{ "action": … }` over the app's
   own session. `action` is `password` to change the password, or `delete-account` to delete
   the account. Keep `id` from the response. The hand-off expires after 5 minutes. Offer this
   only when the account has a passkey.
2. Listen on `127.0.0.1`, as for sign-in.
3. Open `{server origin}/desktop/confirm?handoff={id}&action={action}&port={port}`, with the same
   `action`.
4. Accept one `GET /callback`. `confirmed=1` means that the browser completed the hand-off. On
   `error=cancelled`, stop and show nothing.
5. Send `POST /api/v1/auth/passkeys/confirmation-handoffs/{id}/collect` over the same session.
   Use the `confirmation` from the response once, within 5 minutes, on the action's route:
   `POST /api/v1/auth/password` for `password`, `DELETE /api/v1/auth/account` for
   `delete-account`. The server refuses it on every other route with `403`, and spends it.

The page needs the session of the app's account. Without one, it shows sign-in first. It runs
outside the workspace. It then:

1. Reads the hand-off with `GET /api/v1/auth/passkeys/confirmation-handoffs/{id}`. The answer
   holds the action that the app started it for.
2. Names the signed-in account and that action, and waits for **Confirm with a passkey**. For
   `delete-account` it says that deleting cannot be undone. The page shows the server's action,
   never the link's. A link whose `action` differs is refused before any prompt.
3. Confirms with any of the account's passkeys, as Settings does
   (`POST /api/v1/auth/passkeys/confirmation`).
4. Sends that confirmation to `POST /api/v1/auth/passkeys/confirmation-handoffs/{id}/complete`.
   The server spends it and completes the hand-off once.
5. Goes to `http://127.0.0.1:{port}/callback?confirmed=1`. **Cancel** goes to
   `http://127.0.0.1:{port}/callback?error=cancelled`.

The callback carries no secret. The confirmation the app collects is valid only for the session
that started the hand-off, and only for its action. A callback from anyone else gives them nothing
to use.

### Adding a passkey from the app

The app cannot create a passkey. To add one, open `{server origin}/?settings=add-passkey` in the
system browser. The page signs the person in first when the browser has no session. It then opens
Settings → Account → Passkeys and starts **Add a passkey**. The person confirms with the password
or a passkey, and the browser creates the new passkey. Read the passkey list again when the app is
active again.

`?settings=` also takes a section or setting ID from
[the settings index](../shared/settings-index.ts), such as `account`.

When the turn-on page gets no secret from the passkey, its error links to this address in a new
tab. A passkey added before IRCord could use passkeys for encrypted chats may give a secret after
the person adds it again.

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
- `window.__IRCordDesktop.supportsPasskeyTurnOn` is `true` when the shell can turn a passkey on
  through the same page. The web code uses it only together with `supportsPasskeyUnlock`.
- `invoke('passkey_unlock', { unlock, rp?, handoff, passkey })` opens
  `/desktop/unlock?…&handoff={handoff}&passkey={passkey}` in turn-on mode. `handoff` is the `id`
  from `POST /api/v1/e2ee/passkey-handoffs`, and `passkey` is the chosen passkey's ID. Pass both
  or neither. In this mode the shell accepts only a version 2 sealed result and resolves with
  `{ unlock }`, as above. The web code creates the hand-off over the app's session and keeps its
  secret in the web code, so the secret never reaches the native side.
  `invoke('cancel_passkey_unlock')` stops it, and a cancel rejects with
  `The unlock was cancelled.` as above.

The sign-in screen shows **Sign in with your browser** only when the shell reports the flag and
the server reports `passkeys: true` in `GET /api/v1/auth/registration`. Older servers have no
hand-off routes and leave that field out. Settings → Encryption offers **Use a passkey** in the
shell only when the shell reports `supportsPasskeyUnlock` and one of the account's passkeys can
add devices. The shell signs in without `unlock`, then adds itself through `/desktop/unlock`.

In a shell that reports `supportsPasskeyTurnOn`, Settings → Encryption offers the switch
**Let “name” add devices** for each passkey when this app holds the identity key. Turning it on
asks with the same trade-off as the web client. Settings then shows
**Waiting for the passkey in your browser…** with **Cancel**, and **Turning on “name”…** once
the browser has answered. A cancel shows nothing. A shell without the flag says that the desktop
app cannot turn this on.

## Defaults

- The code is valid once, for one minute, while the browser's session stays signed in.
- The app gives up after 5 minutes without a callback.
- The unlock option on the sign-in page is checked by default when the app sends `unlock`.

## Failure modes

- `?settings=` names an unknown ID, or a section that this browser or server does not offer:
  Settings opens Appearance.
- The browser cannot use passkeys or the server has them turned off: `?settings=add-passkey`
  opens Settings → Account and starts nothing. So does an account with 20 passkeys.
- The server policy does not answer within 5 seconds: Settings opens without it, as above.
- A page without a valid `challenge` and `port` says the link is not complete. It returns nothing.
- A sign-in page with an `unlock` that is not 32 bytes of base64url says the same.
- An unlock page without a valid `port` and `unlock` says the same. So does a page with only one
  of `handoff` and `passkey`, or with a malformed one.
- The turn-on page's account has no passkey with the ID in `passkey`: the browser is signed in to
  another account. The page says so and offers no **Turn on**.
- The server has passkeys turned off: the turn-on page says so and offers no **Turn on**.
- The server policy or the passkey list cannot be read: the turn-on page shows the error and
  **Try again**.
- `404` from the challenge or take route: the hand-off expired, was taken, or belongs to another
  account, or the server has encryption or passkeys turned off. The page says to start again from
  the app.
- `409` from the take route: the challenge expired or was used. The page says to try again.
- `422` from the take route: the assertion is not of the hand-off's passkey, or it could not be
  checked. The hand-off stays, and the page says to try again with the named passkey.
- A challenge that does not name exactly one passkey, or a secret that is not 32 bytes: the page
  sends nothing more, seals nothing, and says to start again from the app.
- The passkey gives no secret on the turn-on page: the page says that the passkey cannot add
  devices and links to **Add a new passkey**. It sends nothing, and the hand-off stays.
- `404` from `POST /api/v1/e2ee/passkey-handoffs`: the passkey was removed, or the server has
  encryption or passkeys turned off, or it has no hand-off routes. Settings says so. A hand-off
  without `secret` or `credentialId` comes from an older server, and Settings says the same.
- `409` from `POST /api/v1/e2ee/passkey-handoffs`: the account has 8 unexpired hand-offs. Each
  cancelled or failed attempt keeps its hand-off until it expires. Settings says to wait five
  minutes.
- A hand-off for another passkey, or with a secret that is not 32 bytes: the app opens no page
  and says that it could not tell which passkey was used.
- The server's identity is not this device's, before the page opens or after it answered: the
  app seals nothing and says that this device does not hold the identity key.
- The app's answer does not open with the hand-off's secret and the chosen passkey: Settings says
  that the answer did not come from the page the app opened, and seals nothing.
- The wraps list cannot be read after the upload: the wrap stays, and Settings says to try
  turning it on again.
- After the upload, the wraps list names another credential for the passkey: the app removes the
  wrap again and says that it could not tell which passkey was used.
- A confirm page without a valid `handoff`, `port` and `action` says that the link is not
  complete. It returns nothing.
- The confirm page's account has no passkeys. Either the browser is signed in to another account,
  or the account's last passkey was removed after the app started. The page says that the app may
  use another account, and offers no **Confirm with a passkey**. A server with passkeys turned off
  also gets no **Confirm with a passkey**.
- `404` from the read route: the hand-off expired, was completed, belongs to another account, or
  the server has passkeys turned off. The confirm page says to start again from the app, and
  offers only **Cancel**. It shows no action.
- The link's `action` differs from the hand-off's: the confirm page says that the link does not
  match what the app asked for, shows no action, and offers only **Cancel**.
- After a `404` from the complete route, the confirm page offers only **Cancel**.
- `404` from the complete route: the hand-off expired, was completed, belongs to another account,
  or was started on this browser's session. The page says to start again from the app.
- `403` from the complete route: the confirmation expired. The hand-off stays, and the page says
  to try again.
- `409` from `POST /api/v1/auth/passkeys/confirmation-handoffs`: the account has no passkey, or 8
  hand-offs are waiting. `409` from the collect route: the browser has not completed the
  hand-off yet. `404` from the collect route: it expired or was collected already. Start again.
- `422` from `POST /api/v1/auth/passkeys/confirmation-handoffs`: the action is missing or unknown.
- `403` from the password or account route with a collected confirmation: it was collected for
  the other action. It is spent; start again from the app.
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

- Pages: [DesktopSignIn.vue](../app/components/account/DesktopSignIn.vue),
  [DesktopUnlock.vue](../app/components/account/DesktopUnlock.vue) and
  [DesktopConfirm.vue](../app/components/account/DesktopConfirm.vue)
- [Query checks, code request and callback address](../shared/handoff.ts)
- [Sealing for the app](../app/utils/e2ee-handoff.ts)
- [Desktop shell bridge](../app/utils/platform.ts)
- [Turning a passkey on from the app](../shared/e2ee/desktop-turn-on.ts) and
  [the worker's hand-off key pair](../shared/e2ee/handoff-slot.ts)
- [Wire specification, section 12][wire-12]

[wire-12]: https://github.com/ircord/e2ee/blob/main/docs/wire.md#12-adding-a-device-with-a-passkey
[wire-12-5]: https://github.com/ircord/e2ee/blob/main/docs/wire.md#125-desktop-hand-off
[wire-12-5-1]: https://github.com/ircord/e2ee/blob/main/docs/wire.md#1251-turning-a-passkey-on-from-a-desktop-app
