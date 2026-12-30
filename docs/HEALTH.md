# Test suite health

What the Playwright suite skips and why, and the fragile spots found so far.
Update the skip list when a skip is added or removed.

## Reaching src modules from a spec

Use `await window.__src('blocks.js')` inside `page.evaluate`, never a bare
`import('/src/blocks.js')`. Once the dev server has seen a file change, vite
serves the game's copy as `/src/blocks.js?t=<edit time>`, and the bare URL
loads a second module with its own state. A spec that mutates that copy tests
nothing (133-fidelity-blocks-movement 68, 102 and 174 and 137:345 failed this
way against a long-lived server). `window.__src` is a dev-only glob in
`src/main.js` that carries the same `?t=` as the game's imports. Spec
00-live-modules rejects bare imports and checks the instances are the game's.

## Skips

Counts are per full run (`npm test`, both projects) with corpus/ present and
no opt-in env vars set: 17 in Chromium, 25 in WebKit.

Opt-in, skipped in both browsers unless the env var is set (16):

| Spec | Tests | Why |
|---|---|---|
| 99-perf-realworld | 5 | `PERF=1`, needs `npm run build:deploy` and a real GPU |
| 99-perf-lowend | 4 | `PERF=1`, slow, throttled, needs a production preview |
| 154-mobile-perf | 5 | `PERF=1`, needs the deploy build; Chromium only (CDP throttling) |
| 150-boot-network:138 | 1 | `PERF=1`; Chromium only (CDP throttling) |
| 63-login-e2e | 1 | `WORLD_API_E2E=1`, needs `wrangler dev`; Chromium only (virtual authenticator) |

Depends on the checkout (1):

| Spec | Tests | Why |
|---|---|---|
| 55-ai-evan-brain:209 | 1 | Runs only when the prompt is the stub (no corpus/), which is CI. With corpus/ the real prompt is built and the test has nothing to check |

Chromium only, skipped in WebKit (8):

| Spec | Tests | Why |
|---|---|---|
| 168-vanilla-dev | 2 | Starts its own server and Chromium against dist/; engine independent. Also skips in Chromium when dist/ has no vanilla set (no local Minecraft install) |
| 160-deploy-404 | 2 | Starts its own server and Chromium against dist/; engine independent |
| 17-non-cube:90 | 1 | Uploads every shape mesh (about 4800) at once; WebKit loses the WebGL context past a few thousand. The booted world draws about 135 |
| 26-heart-animation:200 | 1 | Screencast is a CDP call |
| 177-reported-sequences:285 | 1 | `Page.setWebLifecycleState` freeze is a CDP call |
| 151-ai-evan-touch:85 | 1 | Real touches need CDP; 150-touch covers WebKit gestures |

Guards that never fire with the configured projects: the `!dev` checks in
150-touch, 152-mobile-parity, 153-mobile-layout and 154-mobile-shots skip only
in a browser with no touch device (Firefox, which is not a project).
99-poi-verify-shots skips POIs other than `ONLY=<id>` and is a shots spec.
13-drops:247 skips when public/sounds was never built (a fresh clone).

### Removed skips (2026-12-30)

- 61-persistence "guest and sign-in" (5 tests) was Chromium only, "one engine
  is enough". It failed in WebKit for a test reason: the passkey stub was set
  on the `navigator.credentials` instance from an init script, which WebKit
  drops, so the real `create()` waited for an authenticator. The stub now goes
  on the prototype and all 5 pass in WebKit.
- 150-touch "tapping a hub travel sign travels" skipped itself when the hub
  had no Harvard sign, which would have hidden a missing sign. It now fails.

## Flakes seen and not reproduced

- WebKit 83-sign-edit:332 and 61-persistence:108 failed once in a full run
  under load. Neither failed in 10 or 12 repeats alone under 4 to 6 busy
  CPU cores. The re-lock retry in `requestLockPersistently` (14 tries 150 ms
  apart against a 1.25 s cooldown) cannot burn out early: neither engine
  fires a late `setInterval` back to back after a blocked main thread
  (measured: after a 2.5 s block, WebKit fires once then every 150 ms).
  If either comes back, keep the error text; nobody recorded it last time.
- 79-effects swirl and 77-torch particle stalls: see docs/STATUS.md.
