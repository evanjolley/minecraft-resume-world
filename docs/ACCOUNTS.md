# Accounts: cut

Logins were removed on 2026-12-31. Every visitor is a guest with a signed
session id (`worker/session/`, `src/session.js`) that keys AI Evan's memory
on that device, and the world is saved only in that browser's IndexedDB.

What was cut, what stayed, and how to restore it is section 7 of
`docs/CUT-FEATURES.md`. The old version of this file, with the passkey flows
and the WebAuthn security review, is at the `accounts-before-cut` tag.
