# Desktop sign-in through the browser

This reference defines how a desktop app signs in through the system browser. The browser can use
passkeys for the server's domain; the desktop apps cannot. The IRCord desktop shell and the GPUI
client follow this contract.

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

### Desktop shell bridge

The desktop shell's native side runs the steps above. Its web code uses this bridge:

- `window.__IRCordDesktop.supportsBrowserSignIn` is `true` when the shell has browser sign-in.
- `invoke('browser_sign_in')` resolves with the exchange's `LoginResult` (`{ account }`). It rejects
  with a message to show. It rejects with `The sign-in was cancelled.` when the person cancels in
  the app or on the browser page; the sign-in screen shows nothing for that one.
- `invoke('cancel_browser_sign_in')` stops a pending sign-in.

The sign-in screen shows **Sign in with your browser** only when the shell reports the flag and
the server reports `passkeys: true` in `GET /api/v1/auth/registration`. Older servers have no
hand-off routes and leave that field out.

## Defaults

- The code is valid once, for one minute, while the browser's session stays signed in.
- The app gives up after 5 minutes without a callback.

## Failure modes

- A page without a valid `challenge` and `port` says the link is not complete. It returns nothing.
- `403` from the start route: the password is wrong or the confirmation expired. The page shows the error.
- `401` from the exchange: the code expired, was used, or does not match the verifier. Start again.
- `429` from either route: too many attempts. The start route allows 10 codes for each account in a
  minute; the exchange counts against the sign-in limit for each address. Wait a minute and start again.

## Source

- [Hand-off page](../app/components/account/DesktopSignIn.vue)
- [Query checks, code request and callback address](../shared/handoff.ts)
- [Desktop shell bridge](../app/utils/platform.ts)
