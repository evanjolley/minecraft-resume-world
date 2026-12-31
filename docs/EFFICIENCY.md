# Efficiency and dead code audit

Audit of main at b7bcaf4 (Merge: hanging signs), 2026-12-28. Analysis only. No file under src/ or worker/ was changed. The plan at the bottom is for a follow up wave of three edit agents.

## How it was measured

- `vite build` with sourcemaps, chunk sizes split by source module from the maps.
- `knip@5`, then every flagged export grepped across src, worker, scripts and test (specs import src modules by absolute URL inside the page, which knip cannot see, so its raw list overstates).
- `wrangler deploy --dry-run --outdir` with a stub prompt, sizes split by module. The real prompt was sized by length only, never printed.
- ONE profiling session. Production build (`vite preview` on port 5234), headless Chromium on the real GPU (ANGLE Metal), 1280x720, no pointer lock, so the chunk budget ran in its 16 ms idle mode. Every `noa.on('tick' | 'beforeRender' | 'afterRender')` listener, every scene render observer and `world.tick` was wrapped with a timer. Heap sampling profiler for 3 s at the hub. Then teleports to all six POIs, then two repeat visits. The machine was loaded by other agents, so treat absolute numbers as upper bounds and ratios as the signal.
- Node micro benchmark for the chunk fill loop.

Raw outputs are not committed (scratch only).

## Headline numbers

| What | Number |
|---|---|
| Boot, navigation to loading card hidden | 353 ms (DCL 310 ms) |
| Overworld generation | 46 ms |
| Chunk backlog drain after the card hides | 1715 ms more |
| JS fetched before first frame | 20 files, 1710 KB decoded, about 530 KB gzip |
| Main chunk `index-*.js` | 846 KB min, 255 KB gzip |
| PNGs before first frame | 45 files, 214 KB (10 atlas pages plus UI and held sprites) |
| Sounds before first frame | none (already lazy) |
| Hub, idle and walking | p50 16.7 ms, p99 16.8 ms, vsync bound |
| Hub, all game handlers per frame | 0.23 ms total, render 0.8 ms |
| Hub allocation rate | about 170 KB/s, mostly Babylon internals (`Vector3.add` in math.plane, `_checkScenePerformancePriority`) |
| Worker bundle (stub prompt) | 256 KB, 78 KB gzip. Real prompt module adds 98 KB |
| Real prompt | SYSTEM_PROMPT about 2.5k tokens, CHUNKS about 10k, BM25_INDEX about 11k (the last two are data, not prompt) |

Per POI, first visit (resolve includes the 180 ms fade):

| POI | travel resolves | backlog first hits 0 | next 2.5 s: p95 / p99 / worst frame | worst single `world.tick` |
|---|---|---|---|---|
| omaha | 307 ms | 307 ms | 50 / 67 / 67 ms | 59 ms |
| harvard | 305 | 545 | 50 / 67 / 83 | 75 |
| bilibili | 419 | 840 | 17 / 33 / 33 | 43 |
| nologo-ny | 306 | 828 | 50 / 67 / 100 | 122 |
| patronus-sf | 326 | 646 | 33 / 117 / 150 | 161 |
| the-climb | 263 | 733 | 33 / 67 / 83 | 94 |

Second visits resolve in 190 ms (fade plus about 10 ms), so a first visit spends 70 to 230 ms generating and stamping the POI. After every arrival `world.tick` averages 11 to 16 ms per frame for well over 2.5 s, and single calls of 43 to 161 ms are the hitches. Everything else in the game costs under 0.3 ms per frame. **The hub is already fast. POI arrival is where the jank is.**

Across the six visits, scene materials went 49 to 73, textures 48 to 73, and used JS heap 118 MB to 321 MB, and none of it came back on the next visit. That is the second signal worth chasing.

## Ranked plan

Ranked by (snappiness win x confidence) / risk. "Guard" lists the specs that must stay green.

### 1. Hide POI arrival behind the fade
- Files: src/travel.js (`go`), src/chunkBudget.js
- Change: after `dimensions.enter`, keep the overlay opaque until the near ring around spawn is meshed (backlog for chunks within 1 to 2 chunks of the player is 0, with a hard cap around 1.5 s). While the overlay is up, raise the chunk budget to about 40 ms per frame, since nobody sees those frames. Expose a `chunkBudget.boost(ms, untilFn)` rather than poking the constants.
- Win: replaces about 2.5 s of 20 to 30 fps with hitches to 160 ms by roughly 0.4 to 0.8 s of black, then a clean 60 fps arrival. Biggest felt win in the audit.
- Risk: low to medium. Specs that time travel or read the overlay could need their waits widened.
- Guard: 76-hub, 99-poi-rows, poi-the-climb, 99-perf-budget, 112-ai-evan-tour, 135-mind-tour-lock, 11-commands.

### 2. Find and split the 40 to 160 ms single chunk calls
- Files: src/chunkBudget.js (instrument), then whichever of src/blockMeshes.js, src/signText.js, src/paintingArt.js, src/blockLight.js owns the cost
- Change: time each inner `world.tick` call and record which chunk it meshed (noa `_chunksToMesh` pop) and how many object meshes it holds. The chunk budget only checks the clock between calls, so one heavy chunk blows the whole frame. Likely culprits are chunks dense with non-cube blocks (POI interiors), sign and painting rebuilds on chunk add, or block light recompute. Fix depends on the finding (merge object meshes per chunk, defer sign/painting attach to a later frame, or spread light propagation).
- Win: worst frame at every POI from 60 to 160 ms toward one frame. Also helps play inside dense builds, not just arrival.
- Risk: medium (cause not pinned yet, so step one is measurement only).
- Guard: 17-non-cube, 68-entity-shading, 66-torch, sign and painting specs, 99-perf-budget.

### 3. Free POI worlds you left
- Files: src/island.js (`patches` Map), src/dimensions.js, plus whoever creates per dimension materials (check signText.js, paintingArt.js, blockLight.js, terrainAnimation.js)
- Change: keep the active patch plus one previous POI, drop the rest (regeneration is pure and costs 70 to 230 ms). Find the 4 materials and 4 textures each POI adds and dispose them on leave or reuse one set.
- Win: heap stayed at 321 MB after six visits and kept climbing. Fewer and shorter GC pauses, no slow decline over a long session. Medium confidence on the size of the win because `usedJSHeapSize` includes uncollected garbage.
- Risk: medium. Paintings and signs that live in a patch must re-register on re-entry.
- Guard: 51-worlds, 44-portals, 76-hub, 99-poi-rows, 61-persistence.

### 4. Prewarm the next POI
- Files: src/dimensions.js (export `prewarm(name)` = `prepare` without entering), src/travel.js
- Change: call `prewarm` on `requestIdleCallback` when the crosshair is on a travel sign, when `/tp` is being typed, or when AI Evan's tour picks a destination. `prepare` is pure, so doing it early is safe.
- Win: 70 to 230 ms off every first visit (bilibili is the worst at about 230).
- Risk: low. Memory goes up by one patch until item 3 evicts it.
- Guard: same as item 1.

### 5. Move the archived road world out of the main chunk
- Done another way: the archive was deleted on 2026-12-31 (`docs/CUT-FEATURES.md`). So were 79-effects, 71-parkour and 44-portals, named below.
- Files: src/dimensions.js (the `claude-opus-5-1` row), src/flatworld.js, src/builds/index.js
- Change: give that row a `load: () => import('./builds/archive.js')` like the POI rows already have, so `stampBuilds`, the eight 01 to 08 builds, road.js and the plot table stop being static imports. Today they are about 330 KB of source inside `index-*.js` only so `/world claude-opus-5-1` works.
- Win: estimated 80 to 100 KB min, 25 to 30 KB gzip off the boot chunk, plus their module eval. Not yet measured after the change.
- Risk: low. The pattern already exists for POIs.
- Guard: 51-worlds, 70-builds, 71-parkour, 25-orientation, 44-portals, 01-world.
- Push back worth having: this world is about 7,900 lines and about 50 tests (70-builds, 71-parkour, 25-orientation, parts of 51-worlds and 44-portals) kept because Evan said save it. If it is never going to be shown again, deleting it plus its specs is the bigger win. That is Evan's call.

### 6. Get the Turnstile ticket before the first message
- Files: src/evanTicket.js, src/chat.js (or wherever the chat box opens)
- Change: on chat open, or on idle a few seconds after boot when the API is enabled, start `ticketHeaders` in the background. Today the first message runs config fetch, Turnstile script load, challenge solve and ticket POST in series before the turn request is even sent.
- Win: likely 0.5 to 2 s off the first reply (not measured, no live Worker in this pass). Later messages are unaffected.
- Risk: low. A ticket that expires before use already has the 401 retry path.
- Guard: 21-ai-evan, 133-ai-evan-stream, 130-guard-worker, 132-integration-worker.

### 7. Stop rewriting the save every 4 s when nothing changed
- Files: src/persistence.js (`saveLocal`, the 4 s interval)
- Change: skip `buildSave()` and the IndexedDB write unless `dirty` is set or the player moved more than about a block since the last write. Same check before the 30 s sync.
- Win: removes a periodic serialize plus IDB transaction whose cost grows with the number of edits. Small per call, but it is the only periodic main thread spike while idle.
- Risk: low.
- Guard: 61-persistence, 63-login-e2e.

### 8. Fewer serial Durable Object round trips before the first token
- Files: worker/guard/evan.js, worker/guard/meter.js (`nestedLedger.reserve`), worker/agent/turn.js (`memory.begin`)
- Change: run `memory.begin` concurrently with the spend reservation, and make the nested ledger one call (or run inner and outer reserves together and release on either failure). Today the order is session lookup, limits (parallel), inner reserve, outer reserve, memory begin, then the model call.
- Win: one or two DO round trips, usually 10 to 50 ms each, more when a DO lives in another region. Not measured here.
- Risk: medium. The order exists so an over cap visitor cannot burn shared counters, and 140-concurrency checks the release paths.
- Guard: 140-concurrency, 130-guard-worker, 132-integration-worker.

### 9. Confirm prompt caching actually hits on the fast model
- Files: worker/agent/upstream.js, worker/agent/models.js
- Change: log `cache_read_input_tokens` per tier for a day of turns. The static system block is about 2.5k tokens plus tool definitions. Check the minimum cacheable prompt length for the default fast model in the Anthropic docs; if the static prefix is under it, the 1 h cache write never happens on most turns and every turn pays full input. Fix would be to fold tool definitions and fixed instructions into the cached prefix.
- Win: time to first token and cost on every turn, if it is missing. Zero if it already hits.
- Risk: low (logging first).
- Guard: 130-guard-worker, eval runs.

### 10. Worker stops importing the old plot table
- Files: worker/agent/tools.js, worker/agent/knowledge.js (`chapterNotes`)
- Change: take chapter ids and labels from `TOUR_PLACES` in src/evanToolDefs.js instead of `CHAPTERS` from src/builds/plots.js. `chapterNotes` uses `plot.n` and `plot.label`, both derivable.
- Win: 18 KB of old overworld geometry out of the Worker bundle, and one less tie to the archived world.
- Risk: very low.
- Guard: 21-ai-evan, 110-ai-evan-memory, 130-guard-worker.

### 11. Lazy load the screens nobody opens at boot
- Files: src/main.js, src/debugScreen.js, src/creative.js, src/signScreen.js, src/profileScreen.js
- Change: dynamic import on first F3, first creative inventory open, first sign edit, first profile open. Keep the `window.game` handles as thin async wrappers so specs keep working.
- Win: debugScreen alone is 39 KB source; together roughly 20 to 30 KB gzip off the boot chunk. Small next to Babylon, which is about 1.2 MB of source across the boot chunks and is already deep imported.
- Risk: medium, because many specs reach these through `window.game` synchronously.
- Guard: 23-debug-screen, 05-inventory, sign specs, 131-ui-fidelity.

### 12. Jump one tick late
- Files: src/physics.js (jump handling in the speed modes tick, around the `S.jump` reads), noa input order
- Change: noa runs at 30 Hz and copies `inputs.state` into the movement component in a system that runs before the `tick` event. Anything physics.js derives from `S.jump` inside its `tick` handler (sprint jump boost, `sinceJump`) lands a tick later. Move that logic into a component system ordered before movement, or set the movement component's `jumping` from the key down handler. Measure first with a key down to velocity change probe.
- Win: up to 33 ms on jump response, which players feel on parkour.
- Risk: medium to high, it is fidelity sensitive.
- Guard: 02-physics, 24-air-control, 131-fidelity-movement, 133-fidelity-blocks-movement, 71-parkour, poi-the-climb.

### 13. Test suite time
- Files: test/79-effects.spec.js, test/playwright.config.js, the screenshot specs
- Change: 109 `waitForTimeout` calls hold 149 s of fixed sleep. 79-effects alone sleeps 50 s waiting for real effect timers; give effects a test only time scale (for example `?timescale=10`) or advance ticks directly. Next worst are 71-parkour 7.5 s, 130-fidelity-animation 6.7 s, 03-sprint-sneak 6.6 s, 121-mobs 6.1 s, 19-fluids 6.0 s; most can wait on a tick count or a condition. Move the photo specs (74-world-shots, 88-photograph, 98-harvard-shots, 99-poi-verify-shots, 99-poi-bili-climb-shots with its 900 s timeouts) behind a `@shots` tag excluded from `npm test`.
- Win: minutes per full run (1,469 tests in 130 specs, serial, one worker).
- Risk: low.
- Guard: the specs themselves.

### 14. Faster chunk fill
- Files: src/island.js (new `fillChunk(data, x, y, z, ids)`), src/main.js (`worldDataNeeded` calls it)
- Change: fill by column straight into `data.data`, skipping chunks entirely above `yTop` or below `yMin`, instead of 32,768 `getVoxelID` plus `ndarray.set` calls per chunk.
- Win: node benchmark over a 9x7x9 POI sized load, 567 chunks: 59 ms down to 15 ms. Real but small next to meshing.
- Risk: low; persistence overlay still runs after.
- Guard: 01-world, 61-persistence, 51-worlds.

### 15. Dead code and asset cleanup
- Files: see the inventory below
- Change: delete the root preview PNGs, drop the 24 dead symbols, remove `export` from internal only names, add a knip config listing the package.json script entries so the tool is usable, fix build-textures to emit held sprites only for item keys, refresh stale docs.
- Win: repo and deploy size, faster grep and review. No runtime change.
- Risk: very low.
- Guard: smoke.

## Dead code inventory

Totals: **about 8,000 lines of archive only code** (kept on purpose, see item 5), **24 dead symbols**, **200 exports used only in their own file**, **19 unreferenced committed images (2.9 MB)**, **no dead scripts**, **no dead src files**.

| Kind | Finding |
|---|---|
| Archive world code | src/builds/01-omaha.js to 08-parkour-sf.js, index.js, road.js, plots.js, src/flatworld.js: 7,929 lines. Only used by `/world claude-opus-5-1`. Old overworld names also linger in src/island.js (imports `SPAWN_PATCH_X/Z`, `ORIGIN_X/Z` from plots.js) and in the Worker (item 10). |
| Stale comment | The overworld row in src/dimensions.js says "see src/builds/land.js"; that file does not exist. |
| Dead symbols (defined, never used anywhere) | blockLight `getTerrainLight`; blocks `bambooId`, `isBambooId`, `PLANT_KEYS`; builds/font `textWidth`; builds/lettering `decodeRows`; builds/plots `LAND_SPAWN_X`, `LAND_SPAWN_Z`, `SIGHT_LINES`; crafting `smeltingTableSize`, `fuelTableSize`; effects `EFFECT_BY_ID`; entityBox `entitiesInCell`; evanMind/nav `STEP_UP`; island `NETHER_SPAWN`; nickname `isAllowedNickname`; paintings `BACK_ART_URL`; signText `resetSignText`; sounds `MIX_TABLE`; viewBob `viewBobState`; worker session `clearCookie`; goals `GOAL_MODEL_ALTERNATIVES`; route `localMemory`; brain `askBrain`. Verify each with a grep before deleting; a few may be console helpers. |
| Needless exports | 200 names exported but referenced only inside their own file (full list from knip plus grep). Tree shaking already drops unused code, so this is hygiene, not speed. |
| Duplicate exports | blockMeshes `SIGN_FACINGS`, `PAINTING_FACINGS`, `LADDER_FACINGS` are one value under three names; plots `LAND_ORIGIN_X/Z` equal `LAND_SPAWN_X/Z`. |
| Unused deps | knip flags devDependencies `@anthropic-ai/sdk` and `prismarine-nbt`. prismarine-nbt is used by scripts/terrain; check the SDK before removing. |
| Scripts | Every file in scripts/ is reached from package.json or another script. knip's "27 unused files" is a missing config, not dead code. |
| Specs for removed features | None for deleted features. 112-ai-evan-tour already asserts `walk_to_plot` is gone. The archive world specs are listed under item 5. |
| Committed images | 19 `preview*.png` in the repo root, 2.9 MB, referenced nowhere except one mention of preview-clouds-under.png. |
| Local assets (listed only, not touched) | public/terrain/terrain.bin and terrain.json, 981 KB, the old imported overworld; nothing requests them. public/textures/held holds 5,361 sprites, 21 MB; about 3,400 of them (13 MB) are block state names (`_ceiling_`, `_pressed`, `_east`, `_open`, `_lit` and similar) that no inventory item can be, so the held view should never request them. That comes from scripts/build-textures.mjs and also inflates the deploy file count. |
| Stale docs | docs/builds/README.md (CLAUDE.md still says to read it "before touching any chapter plot"), parts of docs/FUTURE.md, README.md, docs/SPRINT-1.md, docs/DEPLOYMENT.md and docs/ai-evan/04-memory.md still describe the road and plot overworld. docs/decisions.md and DECISIONS.md both exist. |

## Things checked that are fine

- Per frame game code at the hub totals 0.23 ms. Nothing in tick or render loops is worth optimising for frame rate; the hub is vsync bound with a lot of headroom.
- The 65536 entry lookup tables in blockLight.js are two Uint8Arrays (128 KB total), filled once. No issue.
- No sound is fetched or decoded at boot.
- Only the atlas pages and a few sprites are fetched at boot (214 KB of PNG); the 6,700 file texture folder is not on the boot path.
- 60 `addEventListener` calls against 7 removals are all install once, page lifetime handlers. No per entity listener leak found.
- Boot is far inside the 4 s budget locally (353 ms to the card hiding). On a real network the gate is the 255 KB gzip main chunk, which is why item 5 and 11 matter more than they look here.

## Proposed split into three edit agents

Ownership does not overlap. Each agent runs smoke plus the guard specs for its items, on its own port.

**Agent A, world runtime (items 1, 2, 3, 4, 5, 14 island side)**
Owns src/travel.js, src/chunkBudget.js, src/dimensions.js, src/island.js, src/flatworld.js, src/builds/**, src/poi.js, plus the per dimension material owners it finds in item 2 and 3 (src/signText.js, src/paintingArt.js, src/blockLight.js, src/blockMeshes.js, src/terrainAnimation.js). Exports `fillChunk` from island.js for agent B to wire.

**Agent B, client boot and input (items 6, 7, 11, 12, 14 main.js side)**
Owns src/main.js, src/debugScreen.js, src/creative.js, src/signScreen.js, src/profileScreen.js, src/inventory.js, src/persistence.js, src/physics.js, src/evanTicket.js, src/chat.js, src/aiEvan.js. Wires `fillChunk` into `worldDataNeeded` after A lands it.

**Agent C, Worker, tests, docs, assets (items 8, 9, 10, 13, 15)**
Owns worker/**, scripts/** (including build-textures held sprite fix), test/** (sleep removal, `@shots` tag, playwright config), docs/**, root preview PNGs, package.json and a knip config. Dead symbol removal inside src files is split by the owner lists above; C removes dead symbols only in src files no other agent owns (src/blocks.js, src/crafting.js, src/effects.js, src/entityBox.js, src/evanMind/nav.js, src/nickname.js, src/paintings.js, src/sounds.js, src/viewBob.js). The dead symbols in src/builds/font.js, src/builds/lettering.js, src/builds/plots.js, src/island.js, src/blockLight.js and src/signText.js belong to A.

## Results, agent A (world runtime)

Measured on a real GPU (ANGLE Metal), production preview, headless Chromium, six POIs visited twice from the hub. The machine was shared with other agents, so single frame numbers are noisy.

| Item | Before | After |
|---|---|---|
| 1. Fade held until the ground is meshed | fade lifted at 321 to 428 ms onto half built terrain | fade lifts at 509 to 965 ms once every chunk at and below the player within one chunk has meshed once (cap 1 s); budget 80 ms a tick while black |
| 2. Single heavy chunk calls | meshChunk called 1164 to 1850 times per arrival (about four times per chunk), 2.0 to 2.5 s of meshing | 975 to 1013 calls, 1.0 to 1.45 s; block light now marks a chunk whose neighbourhood is still arriving instead of queueing it |
| 2. What blows a frame | measured: block light seeding in `chunkAdded` up to 85 ms (patronus-sf), single meshChunk up to 37 ms | split, see "Low end, part 2" below |
| 3. POI worlds and heap | used heap after GC 98 MB at boot, 197 to 219 MB after six POIs and staying there | 94 to 145 MB across all twelve visits (only current and previous POI patch kept); light stores dropped on every world change |
| 3. Materials | 54 to 72 after six POIs | unchanged, not done |
| 4. Prewarm | none | `prewarm(id)` on travel.js and game.travel; fired when the crosshair rests on a hub travel sign; saves the 79 to 117 ms build |
| 5. Archive world | index chunk 847,072 B, 253,157 B gzip | 764,738 B, 232,231 B gzip; `/world claude-opus-5-1` loads on demand |
| 14. fillChunk | 105 to 114 ms for 546 chunks (getVoxelID loop) | 9 to 10 ms, identical output; main.js wiring is agent B's |

Also fixed here: trips no longer refuse a second trip while one is under way (they queue), the cloud material is kept live so the night colour reaches the GPU, and the Millard North photograph now hangs at the Omaha POI (88-photograph retargeted).

## Results, boot and bundle

Measured with `test/150-boot-network.spec.js` (PERF=1, NO_GL_FLAGS=1), which serves the `npm run build:deploy` output over HTTP/2 with deploy/_headers, brotli and 304s, and throttles with Chrome's own presets. Times are ms from navigation; "textured" is the last terrain atlas page landing.

| Run | card | first frame | textured | interactive | KB to first frame |
|---|---|---|---|---|---|
| Fast 3G cold, before | 708 | 4255 | 5826 | 4549 | 486 |
| Fast 3G cold, after | 700 | 4149 | 5633 | 4424 | 474 |
| 4G cold, before | 216 | 1132 | 1416 | 1537 | 486 |
| 4G cold, after | 208 | 1128 | 1375 | 1519 | 474 |
| Fast 3G warm | about 650 | about 950 | | about 1200 | 12 |
| 4G warm | about 200 | about 410 | | about 800 | 12 |

What changed:

- All of node_modules in one `vendor` chunk (vite.config.js). Boot JS went from 17 chunks, 406 KB brotli to 12 chunks, 388 KB. The bigger win is after a deploy: the vendor hash does not move when only src/ changes (checked), so a returning visitor re-downloads about 130 KB gzip of app code instead of about 230 KB plus whichever Babylon pieces got re-split.
- build:deploy re-encodes every shipped PNG at the smallest lossless setting and keeps it only when the decoded RGBA is identical: 2527 KB to 2065 KB, atlas pages about 10% smaller.

Checked and not worth doing:

- Babylon is already deep imported everywhere, in src and in noa. Every heavy Babylon module in the boot bundle (scene input manager and DeviceInput, ray picking via the octree component, free camera inputs, image processing and color curves, the full standard material shader includes) is reached from Babylon's own internals off `Scene`, `StandardMaterial`, `FreeCamera` and the octree. Marking Babylon side effect free changed the output by zero bytes. The only way further is aliasing Babylon internals to stubs, which is fragile across Babylon updates.
- terser instead of the default minifier: 0.3% smaller brotli, 2.5x slower build.
- Preloading the atlas pages from index.html: textured went from 5.8 s to 2.9 s on Fast 3G but first frame got 0.7 s later, because they share the bandwidth the JS needs. Not adopted.
- KTX2/Basis atlases: lossy for RGBA8, and the transcoder outweighs all the atlas pages.

Left for other owners:

- src/potions.js dynamic-imports five modules that are already in the boot graph, which costs five extra requests one round trip after the main chunk runs. Static imports there would drop them, but the comment explains a node resolver reason for keeping them dynamic.
- Atlas filenames are not content hashed, so /textures/* cannot be `immutable` and a warm visit still revalidates after a day.
- index.html is must-revalidate on purpose, so every warm visit pays one round trip (about 560 ms on Fast 3G) before anything else.

## Results, low end part 2 (no chunk call over one frame)

`test/99-perf-lowend.spec.js` (PERF=1, NO_GL_FLAGS=1) against a production preview, before and after, same machine, same day. worstCall is the slowest single chunk call during the arrival at that POI; worst is the worst rAF frame in the 3 s after it.

| Profile | worstCall before | worstCall after | worst frame before | worst frame after |
|---|---|---|---|---|
| 1x | 13.7 to 22.3 ms | 6.8 to 8.5 ms | 16.8 to 33.3 ms | 16.8 ms |
| 4x | 53 to 101 ms | 16 to 21 ms | 50 to 100 ms | 33 ms |
| 6x | 67 to 139 ms | 22 to 32 ms | 67 to 150 ms | 33 to 50 ms |
| mobile 4x | 38 to 75 ms | 17 to 21 ms | 50 to 67 ms | 33 ms |

What changed:

- The vertex light write left meshChunk. noa's mesher builds the new meshes hidden, the old ones stay drawn, and the light write, the fluid pass and the sky-length guard run as chunkBudget work in 5 ms slices. The swap is one call, so no frame shows unlit or half lit terrain or a hole. One wrap of meshChunk instead of three; fluidGeometry registers a pass. docs/lighting.md section 9 has the contract.
- Light seeding is sliced too. seedSky's seam pass walks a new roof's shadow down every chunk below it, and that walk was 30 ms in one call at 4x on patronus-sf and nologo-ny. seedChunk, seedSky and the removal walk are generators run inside lightStep in the same order as before.
- `noa.world.settled()` (chunkBudget.js) resolves when noa's queues, the light flood and pending mesh passes are all empty for three frames. `worldSettled(page)` in test/helpers/world.js wraps it; 58, 65, 66, 69 and 96 use it.
- travel.js does not lift the fade on a near chunk whose first mesh is still hidden.

Terrain stays byte identical: every enabled terrain mesh's vertex data and indices hashed at the hub, patronus-sf, nologo-ny and the-climb after settling, same hashes as main.

What is left in a chunk call is noa's greedy mesher (up to 16 ms at 4x) plus one chunk fill and the first light slice in worldDataNeeded (up to 11 ms at 4x). Splitting the mesher by section would change its output (quads stop merging across the cut), so it was left alone.

The 58-glowstone-radial order failure was not a settling race. After 18-respawn-render the pad's z < 0 chunks were not loaded, so noa.setBlock dropped half the pad. 58 now stands under the pad and waits for its chunks first.


## Results, real world pass (Retina, 120 Hz, deploy build)

2026-12-29. Evan reported the live site "a bit laggy" on his MacBook. Every pass above measured headless Chromium at 1280x720, DPR 1, 60 Hz. This one measured the `build:deploy` output served by test/helpers/deployServer.js on the real GPU (ANGLE Metal, Apple M4 Pro, which is a 14" MacBook Pro with a 120 Hz ProMotion panel), at 1512x982 and 1728x1117 CSS with DPR 2, 2560x1440 with DPR 1 and the old 1280x720. Headless with vsync off (a frame's gap is its cost, so p95 under 8.3 ms means the work fits 120 Hz), and headed with vsync at a real 120 Hz, with and without 3x CPU throttling. The machine had a load average of about 16 from other agents throughout, so single frames are noisy.

What real conditions cost:

- **Resolution is not the cost.** noa builds Babylon's Engine without `adaptToDeviceRatio`, so the canvas renders at CSS size even on Retina: 1728x1117 draws 1.9 MP, not 7.7 MP. GPU time per frame (timer query) is 0.7 to 1.9 ms at every surface, 2 to 3.4 ms at 2560x1440. MSAA x4 is on.
- **Steady state already fits 120 Hz.** Uncapped p95 is 3.1 to 4.8 ms for idle, mouse look, walking and sprinting across chunk boundaries at every surface. Headed at 120 Hz every phase runs 120 fps with no frame over 16.7 ms, even at 3x CPU throttling. About 110 draw calls at the hub; the main thread's render cost is 1 to 3 ms, dominated by `uniformMatrix4fv` and other per draw GL calls.
- **noa renders every rAF (no cap) and interpolates.** The camera position advances in proportion to each frame's dt between 30 Hz ticks, measured at 120 Hz. Mouse look is applied in render, so it lands on the next frame. WASD to first camera movement is a median of 48 ms (keydown waits for the next 30 Hz tick, plus interpolation), which is in line with vanilla's 20 Hz tick.
- **The real hitches were synchronous GPU readbacks.** Each atlas page becomes a sampler2DArray through `texture._readPixelsSync()` (noa's TerrainMaterialPlugin and terrainAnimation.js's copy). That makes the main thread wait for the GPU. Measured 87 ms for one 16x2048 page, landing about 1.2 s after the travel fade lifted at patronus-sf, and also hit while sprinting into an area with a new page. Worst frames were 95 to 153 ms after arriving and 146 to 200 ms while sprinting. Swapping in a checkFramebufferStatus moved the same stall there (40 ms), so any sync GL query is the problem.
- **120 Hz halves the chunk budget's room.** PLAY_MS was 8 ms a tick, sized for a 16.7 ms frame. On this M4 Pro the extra frame time never showed as a dropped frame, but on a slower laptop at 120 Hz an 8 ms tick plus render overruns 8.3 ms.

What changed:

| Change | File | Effect |
|---|---|---|
| Atlas strips are copied into their texture arrays on the GPU (`copyTexSubImage3D`), with no readback or sync query. noa's plugin is patched on its prototype | src/atlasArray.js, src/terrainAnimation.js, src/main.js | 0 readbacks. All 9 pages verified byte identical to their strips. Worst frame after POI arrival went from 95 to 153 ms to 8 to 17 ms, and worst frame while sprinting from 146 to 200 ms to 5 to 8 ms |
| Chunk play budget = half the display's frame interval, capped at 8 ms (60 Hz unchanged). On faster displays, frames without a tick take a slice too, so throughput holds | src/chunkBudget.js | At 120 Hz world.tick max while sprinting went from 7.4 to 8.8 ms to 2.9 to 5.7 ms |
| frameStats: refresh rate estimate, frame gap p50/p95, render CPU, GPU time (timer query, one in flight), draw calls per frame | src/frameStats.js | Feeds the budget, Auto scale, F3 and /bug |
| Render Scale option (Auto, 50, 75, 100) in Options > Video Settings. Auto starts at 100% and only steps down (85, 70, 55) when the GPU uses over 85% of a frame for 1.5 s, and steps back up after 4 s of headroom with a 3 s cooldown. It is off under automation unless `?autoscale=1` | src/renderScale.js, src/settings.js, src/menu.js | At default settings the picture is unchanged (scale stayed 1 at every surface) |
| `window.game.perfSummary()` (fps p50/p95, frame ms, GPU ms, refresh Hz, render scale and mode, draw calls, active meshes, render size, GPU name, chunk backlog). F3 shows `Render scale: 100% (auto)` | src/main.js, src/debugScreen.js | For the /bug payload |

Before and after, uncapped real GPU, frame gap in ms (p50 / p95 / worst). Before is main for idle, look and walk; the worst frames for sprint and arrival come from the same spec run on the first commit of this pass, which did not touch the readback.

| Surface | idle before | idle after | sprint worst before | sprint worst after | POI arrival worst before | POI arrival worst after |
|---|---|---|---|---|---|---|
| 1512x982 @2 | 1.5 / 3.1 / 3.3 | 2.1 / 3.3 / 4.7 | 146 | 6.1 | 116 | 8.0 |
| 1728x1117 @2 | 1.5 / 3.2 / 3.6 | 1.9 / 3.2 / 6.2 | 148 | 6.3 | 99 | 9.5 |
| 2560x1440 @1 | 2.4 / 3.9 / 4.7 | 2.8 / 4.5 / 6.6 | 200 | 8.1 | 153 | 16.8 |
| 1280x720 @1 | 1.3 / 3.1 / 3.4 | 1.8 / 3.2 / 4.4 | 6.4 | 5.4 | 96 | 9.2 |

Idle p50 differences are within the noise of a loaded machine (the after runs had load average 16). Terrain mesh hashes are unchanged at the hub, patronus-sf, nologo-ny and the-climb.

Spec: `test/99-perf-realworld.spec.js` (PERF=1, NO_GL_FLAGS=1, needs `npm run build:deploy`; `HEADED=1` for a real 120 Hz window). Budgets on the real GPU: uncapped p95 under 8.3 ms in every phase at every surface, p95 under 16.7 ms at DPR 2, worst frame after the POI fade under 50 ms, 0 atlas readbacks and byte identical arrays, render scale 1 at default settings, plus Auto lowering under forced GPU pressure and coming back.

Not done, and worth knowing:

- Main thread render cost is mostly per draw GL calls (110 draws, about 0.6 ms of `uniformMatrix4fv` a frame). Merging static POI meshes or moving the terrain materials onto UBOs would cut it, but there is no frame budget problem to justify the risk today.
- Full Retina resolution (`adaptToDeviceRatio`) would make the world sharper at 4x the pixels. It is a visual change, so it was not made. With Auto scale in place it would be safe to offer as a 200% option.
- Frame cost while AI Evan's reply streams was not measured. His lines are paced by timers and appended as chat DOM rows, so the per frame cost should be small, but nothing here proves that.
- WASD response (median 48 ms) is bounded by the 30 Hz tick. Item 12 above covers it, and it touches movement fidelity.

## Results, boot canvas pass (2026-12-29, late)

Measured on the `build:deploy` output served by test/helpers/deployServer.js, headless Chromium on the real GPU (ANGLE Metal, M4 Pro), 1280x720, load average 2.5 to 3.9 from other agents. Scratch probes, not committed: CPU profiles symbolicated through a `vite build --sourcemap` copy with the same chunk hashes.

What was measured and found already fine:

| What | Number | Verdict |
|---|---|---|
| Heap over 3 rounds of /tp to all six POIs and back (36 trips), after forced GC | 64 MB at the hub, 64 MB after every round | no leak |
| Scene objects over the same 36 trips | meshes 152 to 185, materials 48 to 72, textures 47 to 72 after the first round, then flat | bounded (one set per POI dimension), not a leak |
| Frames after the fade lifts, 2.5 s per arrival, rAF timestamps | 0 missed frames on omaha, harvard and patronus-sf, with and without (faked) pointer lock; one 33 ms frame on 2 of 3 hub returns | clean |
| The long frame of a trip | 130 to 240 ms, starts about 180 ms in, overlay opacity 1 | behind the black fade, by design (80 ms boost) |
| Hub idle, nothing touched | render 0.6 to 0.8 ms CPU p50, 110 draw calls | small; not worth skipping frames (water, clouds and NPCs move) |
| Mobile 4x (154-mobile-perf, before this pass) | worst frame after arrival 16.8 ms on 10 of 12 POI rows, 33.3 ms on the other 2 | already fine |

An earlier version of the trip probe read `getComputedStyle(overlay).opacity` every frame and reported 10 to 20 frames over 20 ms after each arrival. That was the probe forcing a style recalc each frame; with rAF timestamps they are gone. Measure frame gaps from rAF timestamps.

What a warm boot spends its main thread on (deploy build, 3 profiled boots): blockLight seeding and the light `get` (70 to 97 ms), noa's first chunk meshing, shader include processing (15 to 40 ms), and **noa's `doCanvasBugfix`, 50 to 78 ms**. That last one is a beforeRender listener in node_modules/noa-engine/src/lib/container.js that sets `canvas.width` to w + 1 and back on each of the first 12 frames, for an old Chrome on Mac bug. Each write reallocates the WebGL drawing buffer (MSAA x4).

What changed:

| Change | File | Before | After |
|---|---|---|---|
| noa's canvas toggle runs on the first frame only (swapped for a once wrapper right after `new Engine`) | src/main.js | 25 canvas width writes during boot; 50 to 78 ms in container.js | 3 writes; 0 to 47 ms (one toggle, sometimes the first frame's GPU sync lands on it) |
| Warm boot, navigation to playable, 5 runs each | | 518 to 572 ms, median 551 | 492 to 535 ms, median 520 |
| Long tasks during boot | | the second one (52 to 75 ms) in 4 of 5 boots | in 2 of 5 |

The hub screenshot after boot is the same before and after (only the NPC's head pose differs). Guard: 99-perf-budget counts width writes on `#noa-canvas` during boot and fails over 4.

Rejected or not done:

- Deleting the canvas workaround entirely. Nothing here proves the old bug is gone in every Chrome a visitor runs, and one toggle is a few ms once.
- A play budget for touch (phones never hold pointer lock, so chunkBudget gives them the 16 ms idle budget). 154-mobile-perf at 4x already shows 16.8 ms worst frames after arrival on almost every row, so there was no measured win to land.
- Freeing per POI materials. They stop growing after one visit each (72), so it is memory, not a leak or a frame cost.
- Rendering only when something changes. Hub render is under 1 ms CPU, and water, clouds, NPCs and particles change most frames.

Ideas for a second pass:

- Boot light seeding (blockLight.js `get` and the seed walk) is the biggest JS block left in boot, 70 to 97 ms. A chunk-local fast path for `get` (the caller already knows its chunk) could halve it, but it must stay byte identical.
- Shader include processing at boot (15 to 40 ms): Babylon builds the same StandardMaterial effect variants each boot. Fewer distinct defines across the terrain and entity materials would compile fewer programs.
- Measure frame cost while AI Evan's reply streams, still unmeasured.

Specs after the change, chromium: 99-perf-budget, 99-perf-realworld, 154-mobile-perf and 172-prod-never-black with `PERF=1 NO_GL_FLAGS=1` (15 passed), then 21-ai-evan, 18-respawn-render and 99-perf-budget on swiftshader (19 passed). 3 width writes on both paths.

## Results, light seeding pass (2026-12-30)

Measured headless Chromium on the real GPU (ANGLE Metal, M4 Pro), 1280x720, load average 1.7 to 3.0 from other agents. Light time is a new counter, `blockLight.sliceStats().totalMs`: every ms spent in `lightStep`, sliced or forced, which covers all seeding scans and floods. Boot here means navigation until no chunk is requested, pending or waiting to mesh and no flood is running (later than the "playable" gate pass 1 timed). Median of 5 boots each. CPU profiles from scratch probes, not committed.

Where light time went, before (dev build, one profiled boot): `get` 58 ms self, `seedSky` 60 ms, the seeding generator wrapper 50 ms, `seedChunk` 21 ms, `blockAt` 13 ms, `blocksSky` 12 ms, `ckey` 8 ms. Most of `get`, `blockAt` and `ckey` came from seedSky's seam pass, which read one voxel in the new chunk and one in its neighbour per step, so the one chunk memos in `get` and `blockAt` missed on every read and each read built a key string. After POI arrivals the flood (`propagate`) led instead: `get`, `blockAt`, `bufFor` and the key string in every `set`.

What changed, all in src/blockLight.js:

| Change | Why it is identical |
|---|---|
| seedSky's seam pass reads the new chunk's light and voxels by index and looks up the neighbour's light buffer once per row (again after every removal walk, which can allocate it) | the same reads from the same buffers |
| The column descent and the emitter scan run as plain functions per x slab (`skySlab`, `emitSlab`) instead of inside the generators | same loops, same order |
| The emitter scan skips a y layer that noa's `_wholeLayerVoxel` says is one non glowing id | a layer of one non glowing id has no emitter |
| `uniformSky`: a chunk of one id throughout is filled in one go: 0 if the id blocks sky, else the shared top value when every column starts the same (no chunk above, or its bottom plane all 15 or all 0) | no two neighbours differ, so the slabs would push nothing |
| The flood's interior path: a popped voxel one or more voxels inside its chunk has all six neighbours there, so key, light buffer and voxel array are looked up once per chunk, and `set` is inlined with the same snapshot, gate count and dirty marks | same reads, writes and order; voxels on the shell use the general loop |

Before and after, real GPU:

| What | Before | After |
|---|---|---|
| Boot light time, deploy build | 227 to 235 ms, median 232 | 57 to 61 ms, median 58 |
| Boot to settled, deploy build | 1090 to 1154 ms, median 1127 | 682 to 785 ms, median 685 |
| Boot light time, dev build | median 245 ms | 62 ms (hub row of the POI probe) |
| Light time per first arrival, dev build: omaha, harvard, bilibili, nologo-ny, patronus-sf, the-climb | 345, 337, 284, 403, 452, 411 ms | 130, 130, 100, 189, 228, 184 ms |
| Light time, boot plus all six POIs | 2480 ms | 1023 ms |

Light and terrain are byte identical: `blockLight.digest()` (new test seam, an FNV-1a hash per channel over every chunk buffer and gate count) and a hash of every terrain mesh's vertex data match the code before this pass at the hub and all six POIs, on the dev and deploy builds. With the three fast paths switched off (`window.__lightSlowPath = true` before boot) the digests also match. The seam rewrite is not behind the switch; it was checked against the old file directly.

Guard: a new test in 99-perf-budget boots the same world with and without the fast paths and asserts equal digests at the hub and patronus-sf, and that the paths are taken at the hub (uniform sky fills over 50 chunks, skipped emitter layers over 1000, interior flood pops over half). Counts, so it holds on swiftshader. At the hub today: 173 of 255 chunks take the uniform fill, 7907 layers are skipped, 74% of 32,044 flood pops take the interior path (71% over the boot and all six POIs).

Rejected or not done:

- Yielding less often in the seed scans (the generator wrapper showed 50 ms self before). After the plain function split it no longer shows, so the slice granularity stayed as it was.
- noa's `fixCanvas` still shows 48 to 52 ms in a boot profile. Pass 1 cut it to one toggle; what is left is the first frame's GPU sync landing on it.
- Shader include processing (15 to 17 ms in these profiles) and frame cost while AI Evan's reply streams were not worked on in this pass. They stay as the next leads.

test/176-state-leaks had two timing assumptions that the faster hub settle exposed; neither is a leak. It snapshotted 1.5 s after the last command, while menu.js's pointer lock retry (15 tries 150 ms apart, then it clears itself) could still be running, so the interval count was 1 or 0 depending on how fast the hub settled. It now waits 2.5 s. And under webkit, after 138, the start snapshot caught the FOV mid ease; it now waits for the FOV to hold still, as it already did for zoom.

Specs after the change. Chromium with `PERF=1 NO_GL_FLAGS=1`: 99-perf-budget, 99-perf-realworld, 154-mobile-perf, 172-prod-never-black (16 passed). Chromium on swiftshader: 01-world, 21-ai-evan, 174 to 177, the light specs (25-entity-lighting, 56, 58, 65, 67, 96, 138) and 99-perf-budget, plus whatever else the name filters caught (107 run; all passed once 176 was fixed). Webkit: 99-perf-budget, 25-entity-lighting, 56, 58, 65, 96, 138 and 176 (all passed; 176 after the FOV wait).
