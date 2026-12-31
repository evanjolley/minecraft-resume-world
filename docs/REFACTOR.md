# Refactor plan

The goal is fewer lines, fewer branches and fewer abstractions, with strict types. Phase 1 (this commit) only added guardrails and changed no behaviour. Phases 2 and on are ranked below by lines saved.

Every number here was measured on main 77da4e5 with the TypeScript parser (comment and code lines come from real comment ranges and tokens, not a regex). Blank lines are not counted as code. The scripts were throwaway and are not in the repo.

## Guardrails (phase 1)

- `npm run lint` runs ESLint with typescript-eslint `strictTypeChecked` and `stylisticTypeChecked`, `switch-exhaustiveness-check`, sonarjs (cognitive complexity 10), unicorn and, for `test/`, playwright. Size limits are on too: 60 lines per function, depth 3, 4 params, cyclomatic complexity 12.
- Existing violations live in `eslint-suppressions.json` (7,563 across 382 files). Only new code has to be clean. After fixing old code run `npm run lint:prune` so the file shrinks and the fix cannot regress.
- `.js` files lint without the `no-unsafe-*` family because `checkJs` is off and everything there is `any`. A file gets the full set the day it becomes `.ts`.
- `npm run lint:fast` is oxlint (under a second, 100 warnings today, none fatal). `npm run knip` is clean, with `placeName` in `worker/agent/worldContext.js` as the one ignored unused export.
- `lefthook.yml` runs oxlint then ESLint on staged files. Install it per clone with `npx lefthook install`.
- `tsconfig.json` is strict. `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` are left off for now because they raise 25 errors in `src/vista.ts` and `src/vistas/patronus-sf.ts`. Turning them on is a phase 2 task.

### Suppressed violations, top 15

| Rule | Count |
|---|---|
| max-depth | 375 |
| sonarjs/cognitive-complexity | 361 |
| unicorn/no-await-expression-member | 296 |
| complexity | 256 |
| @typescript-eslint/no-unnecessary-condition | 252 |
| unicorn/consistent-function-scoping | 214 |
| sonarjs/no-nested-conditional | 203 |
| max-lines-per-function | 199 |
| max-params | 191 |
| unicorn/no-zero-fractions | 179 |
| @typescript-eslint/no-confusing-void-expression | 166 |
| unicorn/explicit-length-check | 165 |
| sonarjs/no-fixed-wait-in-tests | 154 |
| playwright/no-wait-for-timeout | 154 |
| unicorn/prefer-await | 144 |

## Where the lines are

| Folder | Files | Code | Comment | Blank | Comment share of non-blank |
|---|---|---|---|---|---|
| src (top level and subfolders except builds) | 110 | 23,784 | 22,721 | 3,122 | 49% |
| src/builds | 28 | 6,659 | 2,515 | 602 | 27% |
| test (specs) | 171 | 30,086 | 12,230 | 3,920 | 29% |
| test/helpers | 15 | 1,475 | 1,241 | 207 | 46% |
| scripts | 22 | 4,320 | 2,336 | 441 | 35% |
| worker (all) | 59 | 6,007 | 2,566 | 646 | 30% |
| Total | 405 | 72,331 | 43,609 | 8,938 | 38% |

## Phase 2 and on, ranked by lines saved

### 1. Comment prose (about 30,000 lines)

43,609 lines are comments, 38% of every non-blank line. In `src/` it is 49%, so the game code is about half prose. Much of it is history (why a bug happened, what an older version did, which spec found it), and that belongs in git log and `docs/`.

Rule for the pass: keep a comment only if it states a constraint the code cannot show (a Minecraft constant and its source, a browser quirk, an ordering requirement). Target one comment line per ten code lines, about 7,200 in total. Do it file by file together with the function splits below so each file is read once.

### 2. Giant install closures (about 8,000 to 12,000 lines)

There are 11,128 functions. 343 are over 60 lines and 170 are over 100. The architecture is `installX(noa, ...)` closures: 62 exported `install*` functions, 54 of them called from `src/main.js` (1,678 lines), each holding its state in closure variables and talking to the others through `noa` events and globals. The ten largest non-test functions hold 8,400 lines.

| Lines (total / code) | Function |
|---|---|
| 1,899 / 1,061 | `installBlockLight`, src/blockLight.js:530 |
| 1,412 / 673 | `installNPC`, src/npc.js:348 |
| 764 / 392 | `installSounds`, src/sounds.js:770 |
| 755 / 342 | `installParticles`, src/particles.js:192 |
| 645 / 336 | `installChat`, src/chat.js:112 |
| 628 / 317 | `installItemEntities`, src/itemEntity.js:156 |
| 617 / 228 | `installSpeedModes`, src/physics.js:990 |
| 572 / 130 | `createFluids`, src/fluids.js:208 |
| 569 / 279 | `createInventory`, src/inventory.js:47 |
| 539 / 295 | `installDebugScreen`, src/debugScreen.js:364 |
| 537 / 187 | physics tick, `noa.on('tick')` in src/physics.js:1062 |
| 503 / 388 | `installTouch`, src/touch/index.js:62 |

Plan per closure: pull state into one typed object, make the per-tick work plain functions of `(state, input)`, delete the event plumbing that only exists to cross closure walls. The physics tick is the pilot: 537 lines with flying, swimming, sneaking and sprinting each read as separate booleans (`flying` appears 48 times in physics.js, `sprinting` 28, `sneaking` 26, `swimming` 21). `createFluids` is 572 lines with 130 of code; since fluid flow was cut (docs/CUT-FEATURES.md), check what is left of it before refactoring.

### 3. Test suite (about 5,000 to 8,000 lines)

169 spec files, 48,973 lines. Literal copy-paste is low (jscpd finds 1.3% duplicated lines), so the waste is helpers rewritten by hand in each file.

- 102 helper names are defined in three or more test files, 3,431 lines in all.
- Worker fakes: `makeEnv` is defined in 7 spec files, `sqlAdapter` and `mapStorage` in 4, `fakeNamespace` in 3, while `test/helpers/do-harness.js` already exists for this. Move all of them there.
- `installFakePointerLock` is copied into 5 files (215 lines). `pad`, `hold`, `step`, `sample` and `frame` repeat across 6 to 11 files each.
- 20 test functions run over 200 lines (5,397 lines together); the largest `describe` bodies are test/23-debug-screen.spec.js (415), test/12-sounds.spec.js (409) and test/152-mobile-parity.spec.js (399). Many are tables written out as code; make them data plus one loop.
- 154 `waitForTimeout` calls are fixed sleeps. Replacing them with polls on game state shortens run time more than line count, but removes flakes like the order-dependent 177 and 179 failures.

### 4. One-caller modules (about 2,000 lines)

93 of the 197 modules in `src/` and `worker/` have exactly one non-test importer (28,034 lines). Most of those are `main.js` wiring an `install*` and are fine. The 33 under 150 lines (2,389 lines in total) are the inline candidates, for example `src/swing.js` (30), `src/consoleTap.js` (40, only `bugReport.js`), `src/splashes.js` (40, only `titleScreen.js`), `src/builds/font.js` (48, only `lettering.js`), `src/titleContent.js` (77), `src/renderLerp.js` (67), and in the Worker `worker/account/profile.js` (32), `adopt.js` (42) and `forget.js` (45), all imported only by `routes.js` (57), which is itself imported only by `main.js`. Inlining saves the module headers and their prose, and each file's interface disappears.

### 5. Discriminated unions (types first, then fewer branches)

Candidates where a string tag or a set of booleans already acts as a union. Writing the type first lets `switch-exhaustiveness-check` replace the if/else chains.

- `MoveMode` in physics.js: `walk | sprint | sneak | swim | fly | climb` instead of separate `flying`, `sprinting`, `sneaking`, `swimming`, `crouching` booleans that the tick has to keep consistent.
- `AgentEvent` for the chat stream from the Worker: `say | delta | retract | stream_end | tool_use | tool_result | error`, today an if/else chain on `ev.type` in src/npc.js:809.
- `Goal` from `GOALS` in src/evanMind/goalMenu.js (`guide_to`, `lead_tour_step`, `wander_near`, `inspect`, `react`, `follow_loosely`, `give_space`, `wait`, `teleport_with_player`, `emote`), shared by the browser and worker/agent/goals.js, with each goal's arguments typed.
- `Openable` in src/blocks.js: `gate | lever | button | plate | trapdoor`, today `OPENABLE` and `UNPRESSED_OF` maps checked with `.kind ===` in several places.
- `ChestHalf`: `single | pos | neg` (blocks.js:3000 to 3075).
- `SignMount`: `standing | wall | hanging | wall_hanging`.
- `BlockShape` for the 13 shape strings in blocks.js and blockMeshes.js (`slab_bottom`, `slab_top`, `torch`, `lantern`, `lantern_hanging`, `carpet`, `farmland`, `pressure_plate`, `rail_north_south` and so on).
- `GameMode`: `survival | creative | adventure | spectator`, written as bare string literals 10 times in 4 files in src/.
- Worker guard results: one `{ ok: true } | { ok: false, reason }` union for the limit checks in worker/guard (9 `ok: false` returns today).
- `src/vista.ts` already uses `Part` with `kind: 'loft'`. It is the model for the rest.

### Order of work

1. Turn on `noUncheckedIndexedAccess` and fix the 25 errors in the two `.ts` files.
2. Physics as the pilot: convert physics.js to `.ts` with `MoveMode`, split the tick, cut its comments. Measure lines and run specs 02, 03 and 131.
3. Repeat for the other large closures, biggest first, each a separate branch with its own spec subset.
4. Test helper consolidation in one pass, since it touches many spec files but no game code.
5. Inline the small one-caller modules last, once the closures they serve have shrunk.
