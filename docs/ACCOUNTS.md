# Accounts: guest, passkey, saved worlds

Review done 2026-12-28 against GOAL.md section 6, then fixed on this branch.
Code: `worker/account/*`, `worker/world/*`, `src/account.js`,
`src/profileScreen.js`, `src/persistence.js`. Tests: 60 (Worker), 61 (browser,
fake server), 63 (browser against `wrangler dev`).

## The flows as they stand now

**Arrival.** Every visitor is a guest the moment the page loads. No prompt,
no network call in front of the world. `account.start()` asks
`POST /api/session` in the background and gets a signed guest token (HMAC,
`worker/account/token.js`) naming a random visitor id. Guests cost no storage
on the server.

**Guest world.** Saved to IndexedDB every 4 seconds and on pagehide
(`src/persistence.js`). Never sent to the server.

**Sign up (Create Passkey).** Registers a discoverable passkey whose user
handle is the guest's own visitor id. The guest becomes the account in place:
same id, so the world, the nickname, AI Evan's memory and the chapters Evan
has shown them (`chapters_seen` in the memory object) are already the
account's. Nothing is copied. The local world is pushed to the account right
after.

**Sign in on another device.** The passkey hands back the user handle, which
names the account's Durable Object. No global index. Then:

- this browser has no guest progress: load the account's world
- the account has no world yet: keep this browser's world and push it
- both have something: a "Which world?" screen, Account World or This World.
  Nothing is merged without that choice.

**Sign out.** Pushes the world to the account first. If that push fails it
says so and stays signed in, because the next step wipes the local copy.
Then a fresh guest.

**Forget me.** Confirmed on an in-game screen. Deletes the account object
(passkeys, nickname, saved world), AI Evan's memory object, IndexedDB and the
localStorage keys, then reloads as a stranger. Keyed only by the signed
session, so it can only forget the caller. On a deploy with no session secret
it asks `/api/evan` to forget the browser's own AI Evan id instead.

## Passkey relying party

rpId is `evanjolley.com` (`PASSKEY_RP_ID`), not the host, so a passkey made on
`world.evanjolley.com` keeps working after the site moves to the apex. Origins
allowed by default: `https://world.evanjolley.com`, `https://evanjolley.com`,
and `http://localhost:<port>`. `PASSKEY_ORIGINS` (comma list) replaces the
default list. A host that is not under the rpId (localhost, a workers.dev
preview) uses its own hostname as rpId and its own origin, so dev still works
with passkeys local to it. `worker/account/rp.js` has the rule.

## Findings from the review

Bugs, all fixed on this branch:

1. **Challenges were replayable for five minutes.** The challenge was a signed
   token with an expiry and nothing recorded its use, so a captured login
   response could be replayed until it expired. Synced passkeys report a
   counter of 0, so the counter check did not catch it. Now each challenge is
   recorded as spent in the visitor's Durable Object (`consumeChallenge`).
2. **User verification was requested as "preferred" and never checked.** A
   passkey is the only factor here, so a tap with no Face ID or PIN was
   enough. Now `required` in the options and the UV flag is checked.
3. **rpId was the request host.** Every passkey would have been stranded by
   the move to the apex.
4. **Signing in on a second device silently threw away the guest's world.**
   It wiped IndexedDB and reloaded. Now the choice screen above.
5. **A sync could merge the guest's world into the account without anyone
   choosing.** Saving was only paused after the passkey prompt. The 30-second
   sync or the pagehide flush (a phone's passkey sheet can hide the page)
   firing between login and reload would push the guest world with the
   account's token, take the 409 and merge. Saving is now paused before the
   prompt.
6. **Sign out could lose work.** It wiped the local save whether or not the
   push to the account had worked.
7. **Forget me missed AI Evan's memory on an unsigned deploy**, where memory is
   keyed by the browser's own id rather than a session.
8. The cross-origin check on state-changing routes only knew one origin.

UX changes: the profile status line is now just "Guest" or "Signed in"; the
long sentences under it and on the Forget screen are cut down.

## WebAuthn security review

| Property | Where | State |
| --- | --- | --- |
| Challenge random, 32 bytes | `passkey.js` `randomB64url(32)` | ok |
| Challenge expiry, 5 min | signed token `exp`, `token.js` verify | ok, tested |
| Challenge single-use | `store.js` `consumeChallenge` | fixed, tested |
| Registration challenge bound to the visitor it was issued to | `claims.v` check | ok, tested |
| Ceremony type (`webauthn.create` vs `.get`) and token purpose (`reg` vs `auth`) | `checkClientData`, token `p` | ok |
| Origin | allow-list plus host under rpId, `rp.js` | fixed, tested |
| `crossOrigin: true` refused | `checkClientData` | ok |
| rpIdHash | SHA-256 of rpId compared in both ceremonies | ok |
| User presence | UP flag | ok |
| User verification | UV flag required | fixed, tested |
| Signature | ES256, EdDSA, RS256 via WebCrypto | ok, tested with a software authenticator |
| Counter | once it has moved it must increase; 0 forever allowed for synced passkeys | ok, tested |
| Credential id length | 16 to 1023 bytes | added |
| Attestation | `none`, not verified on purpose | accepted |
| Session token | HMAC-SHA256, constant-time verify, purpose-bound, 90 days account / 365 guest | ok |

Known gaps, not fixed:

- **Sessions cannot be revoked early.** Sign out and Forget me issue a new
  token but the old one stays valid until it expires (90 days). After Forget
  me the old token names an empty object, so it reaches nothing. After a
  plain sign out it is still a working account token. The fix is a session
  generation number in the Visitor object checked on account requests; it
  costs one Durable Object read per account request.
- **AI Evan memory on the second-device conflict path.** When a guest on
  device B chooses This World, the world and the name move to the account but
  that guest's conversation memory stays under the guest id and expires on
  its own. Moving it needs an export/import method on the VisitorMemory
  object (`worker/agent/`, the AI Evan agent's files).
- Escape while the "Which world?" screen is open leaves the visitor signed in
  with saving paused; the next reload loads the account world. Nothing is
  written to the account, but the guest world is lost.

## Vars and secrets

| Name | Kind | Needed |
| --- | --- | --- |
| `SESSION_SECRET` | secret, 32+ chars | yes, without it everyone is a local guest and sign-in is hidden |
| `PASSKEY_RP_ID` | var | no, defaults to `evanjolley.com` |
| `PASSKEY_ORIGINS` | var | no, defaults to world.evanjolley.com and evanjolley.com |
| `PASSKEY_ORIGIN` | var | legacy, added to the list if set |
| `LOGIN` | var | `off` hides sign-in |
