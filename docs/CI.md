# CI

`.github/workflows/deploy.yml`. The repo is public, so GitHub-hosted runners cost nothing; every choice here trades free runner minutes for wall time and never for money.

## Policy

The full suite on Evan's Mac is the gate. `npm test` must be green before a tag or a deploy.

The sharded suite on GitHub is informational. Its runners draw with software GL, so frame timing and pixel checks behave differently there than on a real GPU. A failure that shows up only on GitHub is chased when it points to a real bug in the game or the spec, and otherwise noted in Known CI failures below.

No retries, no swallowed waits and no widened timeouts, here or on the Mac. A wait a test needs fails loudly and says what did not settle (`waitForChunksIdle` names the stuck queue and the place, `waitOrFail` in `test/helpers/world.js` names the condition). A wait a test does not need is removed.

## What runs when

| Job | When | What |
| --- | --- | --- |
| lint | every push, tag, dispatch | oxlint, `npm run typecheck` (tsc), knip, eslint. No browser |
| smoke | every push to a branch | build, then `npm run smoke` (specs 01 and 43, chromium). Skipped with a notice on docs-only pushes |
| package | tags, dispatch | `build:deploy`, dist/ checks, wrangler dry run |
| suite | tags, dispatch | the whole suite, 8 shards per engine, 16 jobs side by side |
| suite-report | tags, dispatch | merges the shard blobs into one HTML report and fails unless every shard reported and every listed test ran green |
| publish | tags, dispatch | needs package, suite and suite-report. Skips until the Cloudflare secret exists, and cannot work from CI anyway (no corpus/) |

lint and smoke start together and neither waits for the other. `.github/actions/setup` does Node 24, `npm ci` and the Playwright browsers for every job.

## Timings

Before, from the last 28 push runs (all smoke only, 2026-12-28 to 2027-01-01). Medians, seconds.

| Step | Median | Max |
| --- | --- | --- |
| checkout | 8 | 513 (one stuck fetch) |
| npm ci | 6 | 10 |
| playwright install --with-deps chromium | 18 | 297 |
| build | 1 | 5 |
| smoke specs | 21 | 39 |
| whole smoke job | 58 | 580 |

After, measured on branch `ci-fast`.

| | Before | After |
| --- | --- | --- |
| smoke job, warm cache | 58 s median | 61 s (run 53157952306) |
| lint job | did not exist | 69 s and 101 s (eslint alone 49 s and 75 s) |
| push feedback, whole run | about 1 min, smoke only | about 1.5 min, because lint now runs and is the slowest job |
| docs-only push | full smoke | smoke skipped, lint only |
| full suite | one job, never passed in CI (last tried 2026-09-17, failed after 62 min) | 16 shards side by side. First run 53157782751: 33 min wall, set by chromium shard 3 (31 min of tests: monkey, state leaks and reported sequences). The other 15 took 2 to 18 min. 16 of 16 shards reported, 2506 listed = 2401 passed + 69 skipped + 36 failed |
| runner cost | $0 | $0 |

Honest reading: the browser cache saves about 10 s (cold `install --with-deps` 26 s, warm restore plus `install-deps` 15 s) because most of that step is apt packages, which a cache cannot hold. Push feedback got slower in wall time, not faster, because it now also lints. Smoke itself answers in the same minute as before.

## Audit findings

- **Lint was never enforced.** ESLint, oxlint and knip ran only in the lefthook pre-commit hook, which needs `npx lefthook install` per clone and is skipped by `--no-verify`. Now a CI job.
- **Typecheck was failing and nobody knew.** `tsc -p tsconfig.json` had 45 errors, all in `scripts/room-audit.mjs`, which opts into `// @ts-check`. Fixed with JSDoc types (no behaviour change, `node scripts/room-audit.mjs hub` output unchanged) and added as `npm run typecheck` in the lint job.
- **The full suite had never passed in CI.** Two dispatch runs ever, both 2026-09-17: one cancelled, one failed after 62 min. So "the full suite gates tags" was a claim no run had backed. It is now sharded and validated, see STATUS.md.
- **No `|| true`, no `continue-on-error`, no retries.** `retries: 0` in `test/playwright.config.js`, with its reason. Kept.
- **Skips all state a reason**: corpus-only (55), PERF opt-in (99-perf, 150-boot-network, 154-mobile-perf), engine-only CDP features, no local vanilla set (168). Shot specs (`*-shots`, 88-photograph) are excluded by `testIgnore` unless `SHOTS=1`; they write screenshots and never run in CI. That is a stated choice, not a hidden one, but it means CI never runs them.
- **No paths-ignore blind spots** before or after. Docs-only skipping is per job from the real diff; anything the diff cannot prove runs everything.
- **Duplicate triggers: none.** Push to main and tags are separate filters; dispatch is manual.
- **Concurrency** was per commit for smoke. Now per event and ref with cancel-in-progress (reasoning in the workflow header). A superseded push is cancelled, and the newer run still tests every older change because it tests the whole tree.
- **The first sharded run found 36 real failures** (run 53157782751), none hidden before, because the suite had never run in CI. Examples: `12-sounds:55` expects vanilla's snow and cloth collisions, which the free sound set a runner builds does not have, so it can only pass on a machine with a Minecraft install; `131-evan-mind:384` (both engines); pixel and timing checks under software GL (36, 39, 69, 77, 86, 90, 99-perf-budget, 175, 176, 177 on webkit). Each needs fixing in the spec or the code, not a retry.
- **Shards are balanced by test count, not time.** Playwright splits by file when `fullyParallel` is false, so one shard of 104 tests took 1.6 min while others take far longer. Rebalance with more shards if one grows past 15 min, never by widening its 45 min timeout.

## Known CI failures

From run 53218574287 (branch ci-fix-c at ab61bf8, 2027-01-01): 16 of 16 shards reported, 2514 listed = 2427 passed + 70 skipped + 17 failed. Shards green: chromium 1, 2, 7; webkit 1 to 4, 7, 8. Each needs a fix in the spec or the code, never a retry or a wider bar.

Fixed on ci-fix-c:

- **REFI bamboo cane drew black** (live bug). The cane read columns 6.5 to 9.5 of `bamboo_stalk.png`, which suits the CE recolour (opaque everywhere) but not REFI, which follows vanilla's layout and is transparent there; bare canes sit on the opaque page, so clear texels drew black. The cane now uses vanilla's `bamboo1_age1.json` face uvs, build-textures moves REFI's cap into vanilla's places, and `94-bamboo` checks every texel the cane faces read on the served set. Green in both engines.
- **Touch double taps** (150:300, 152:179). The touch layer built its KeyboardEvent inside the handler, so physics read the handler's time. The key now carries the touch's timeStamp, and the specs send their touches on a timeline instead of awaiting each CDP ack. A new 150 test blocks the page 700 ms between taps and fails on the old code in both engines. 150, 151, 152 all green in both engines.
- **26-heart-animation:53** (first flash at 641 ms). A low frame rate skipped the early pulses. The spec now reads every rendered frame right after the HUD paints it and checks it against `heartFlashOn` in game time (commit c4b0f52, not in this run; the old spec happened to pass in it).

Still failing in that run, with what is known:

| Spec | Engine | What fails | Lead |
| --- | --- | --- | --- |
| 86-motion-smoothness:28 | chromium | walk jump: drawn position vs tick lerp 0.017, bar 0.001 | not investigated on this branch |
| 33-flight-decay:39 | webkit | cruise 10.22 b/s, bar 10.34 | not investigated |
| 77-torch-flame:278 | both | webkit 0.22 vs 0.16; chromium page closed mid-test (whole-test timeout) | not investigated |
| 172-prod-never-black:162 | chromium | double-tap flight end: player not at rest on the ground | keyboard double tap in the production build; not the touch change |
| 201-hidden-tick:13 | chromium | longest task 350 ms, bar 300 | not investigated |
| 206-visits-client:88 | chromium | entering poi:omaha took over 5000 ms | slow chunk load under software GL |
| 25-orientation:61 | chromium | ch2 behind the camera | new in this run |
| 36-face-shading:150 | chromium | the shading table does not rotate with the sun | not investigated |
| 68-entity-shading:142 | chromium | +X 0.097 vs -X 0.091, bar 0.06 | not investigated |
| 14-tools:96, 14-tools:110 | chromium | test timeout 60 s, then 14-tools:169 sees 16 drops left over | shard 3 ran 38 min; not investigated |
| 183-ai-evan-trip-picture:234 | chromium | black between places 1574 ms, bar 1500 | not investigated |
| 193-ai-evan-talks-still:36 | chromium | not busyTalking the whole time | not investigated |
| 175-monkey:218, 176-state-leaks:152 | chromium | whole-test timeouts (300 s and 240 s) | each POI did `waitForChunksIdle(page, 30_000).catch(() => {})`, which burned up to 30 s silently. Locally (real GPU) every POI went idle in 0.6 to 8.5 s. On branch honest-idle the wait fails and names the stuck queue, the POI and where the player stands, so the next CI run says which queue |

Passed in that run after failing before: 200-black-screen (both, including renderDrift), 37-menu-cursor (both), 177-reported-sequences (both), 26-heart-animation (both, old spec). Passing once is not a fix: 200, 37 and 177 were not changed on this branch, so treat them as intermittent until a cause is found.

## Caches

npm (`~/.npm`, keyed on the lockfile) and Playwright browsers (keyed on the installed Playwright version and browser list). Restored everywhere, saved only from main, so a branch reads main's cache and never fills the repository quota. ESLint's own cache is NOT used: the type-aware rules read other files, and a content cache keyed per file would not notice a change elsewhere that breaks this file. That would be checking less.

## Picking specs locally: `npm run test:affected`

For fast agent and local loops only. It gates nothing, and nothing that used to run the full suite runs it instead.

    npm run test:affected                      # specs touched since merge-base with origin/main, plus uncommitted and untracked files
    npm run test:affected -- --list --why      # what it would run and why, per file
    npm run test:affected -- --base HEAD~3     # another base
    npm run test:affected -- --strict          # a src file the page loads at boot runs everything
    npm run test:affected -- -- --project=chromium   # after a second --, args go to playwright

How it picks, in order:

1. Root inputs run the FULL suite: package.json, the lockfile, vite, index.html, wrangler, the Playwright config, `test/helpers/`, `src/main.js` and the core boot modules (blocks, blockMeshes, physics, island, poi, settings, persistence), the build scripts for textures, sounds, paintings, prompt, splashes and deploy, and `public/`, the `*-src/` asset folders and `deploy/`.
2. Inert files run nothing: `docs/`, root `*.md`, `.github/`, lint and tsc config.
3. A changed spec runs itself.
4. Anything else picks every spec whose import closure reaches it. The closure starts at the spec and at every repo path the spec names as a string (a script it spawns), and follows static imports and literal `import('/src/...')` strings evaluated in the page. It also picks specs whose text names the file by a path tail like `builds/hub.js`, and specs whose file name holds the file's stem (`src/commands.js` picks `11-commands` and `171-command-usage`).
5. A file nothing picks runs the FULL suite.

Specs 01 and 43 ride along with any narrowed run.

Limits, plainly:

- Every world spec boots `src/main.js` and so runs most of `src/`. A narrowed run picks the specs that target a file, not every spec that happens to execute it. A change to `src/commands.js` runs 9 specs; a regression it causes in, say, the monkey spec is caught only by the full suite on a tag, or with `--strict`. `--why` marks every such file.
- Template imports (`import(\`/src/${x}\`)`), fetches of `public/` assets and `page.evaluate` code that reaches modules through `window.game` are invisible to it.
- The stem rule can over-pick (harmless) and can miss a spec named differently from the module it tests.
- Picks are computed from the working tree, so a file deleted in the diff maps by name only.

Proof runs (2027-01-01, one appended comment line each, `--base HEAD`):

| Changed file | Result |
| --- | --- |
| `src/physics.js` | FULL (core boot file) |
| `test/helpers/play.js` | FULL (root input) |
| `docs/STATUS.md` | nothing to run |
| `worker/guard/injection.js` | 10 specs, all worker specs plus the smoke pair |
| `scripts/eval/redteam/attacks.mjs` | 130-guard-worker (it spawns `scripts/eval/redteam/run.mjs`) plus the smoke pair |
| `src/commands.js` | 11, 113, 122, 166, 171, 206, 22 plus the smoke pair; `--strict` runs all |
| `src/renderWatchdog.js` | 113, 172, 177, 184, 206, 22 plus the smoke pair |
