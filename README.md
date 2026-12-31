# world

Walkable voxel world for world.evanjolley.com. Evan's resume as places in a
Minecraft world, with AI Evan there to show visitors around. Single player:
every visitor has their own world and their own chat, which other visitors
never see. Chats with AI Evan are saved for Evan to read (`/privacy` in game).

The world is hub and spoke. Everyone lands on the spawn hub (`src/builds/hub.js`),
a stone brick plaza ringed with travel signs, one per place in `src/poi.js`.
A sign, or `/tp <poi>`, takes you to that place. Each place is its own small
generated world: vanilla looking terrain in the place's biome from
`src/builds/terrain.js`, with the build from `src/builds/poi/<id>.js` stamped
onto a flattened plot in the middle. A place is generated the first time
somebody goes there, so boot only pays for the hub. `/hub` comes back, `/pois`
lists the places, and `docs/builds/README.md` is how to build one.

The Nether, the imported mountains, portals, the old road and plot world,
potions, survival crafting, fluid flow and mob combat were cut to keep the
world small. `docs/CUT-FEATURES.md` lists what went and how to bring any of it
back.

## Run it

    npm install
    npm run dev      # http://localhost:5173

Click to enter (that click is what grants pointer lock).

    WASD        move            ctrl    sprint
    space       jump            shift   sneak
    left click  mine (hold)     E       inventory
    right click place           F5      camera perspective
    1-9 / scroll  hotbar slot   esc     release cursor

## Stack, and what we passed on

**noa-engine** for the voxel runtime. Gives us chunking, meshing, swept-AABB
collision and player physics. Passed on raw three.js, which is current and
maintained, but we'd be hand-writing greedy meshing and collision, and collision
feel is exactly what decides whether parkour is any good.

Known tradeoff: noa's last commit is May 2023 and it pins Babylon `^6`, while
Babylon ships 9.x. It boots clean on Node 24 / Vite 8 with no errors, and voxel
collision isn't a domain that rots, but we own it if we hit a bug.

**Pixel Perfection** for textures, by Hugh "XSSheep" Rutland, CC-BY-SA-4.0.
Mojang's own assets can't be redistributed, so this is one of the few genuinely
open 16x packs. The licence requires attribution wherever the work is
distributed, and the only place carrying it is the `NOTICE.txt` the CE build
copies into `public/textures/` -- which also records that `grass_side.png` is
our derivative. Note that a `--source=vanilla` build does not emit it, because
there is nothing to attribute. That file ships in a deploy build, but nothing
in the page points a visitor at it, so an in-game credits surface is a
prerequisite for going live; see `docs/FUTURE.md`.

Passed on ProgrammerArt (CC-BY, but rougher art) and on generating pixel art
procedurally, which dodges licensing but never looks as good as drawn art.

**VoxeLibre's `mcl_sounds`** for audio, plus four sounds from OpenGameArt,
committed in `sounds-src/free/` and built by `npm run sounds:free`. Same constraint
as the textures and a harder one to satisfy: audio is where open packs run out.
VoxeLibre won on paperwork rather than on sound -- it maps every single file to
a named author, a licence and a URL, where Minetest Game ships nearly the same
audio credited to "one of these twelve people". Every licence is recorded in
`sounds-src/free/NOTICE.txt`, which the build copies into `public/sounds/`.

Passed on Sonniss's GDC bundles, which are royalty-free but forbid
redistributing the sounds as standalone files -- exactly what a public repo and
a web server do.

    npm run sounds:free      # the committed free set; what CI and the deploy use
    npm run sounds:vanilla   # your own Minecraft install, better, local-only
    npm run sounds           # rebuild whichever of those is already installed

`sounds:vanilla` is the higher-fidelity build the same way `textures:vanilla`
is, and for the same reason it can never be committed or deployed. It is also
a wider one now: it extracts 149 samples across 14 sound families where the
free set produces 42 across 6.

Which sound a block makes is decided in `src/sounds.js`, by ordered rules
against block names rather than a table of rows -- `blocks.js` generates most
of its 638 blocks, so a hand-written table would be wrong one commit after it
was written. Every block resolves to one of Minecraft's SoundType families,
slabs and stairs inherit from the cube they were built from, and stone is
enumerated rather than left as a catch-all: a block no rule claims fails the
sound build and fails `test/12-sounds.spec.js` instead of quietly sounding
like rock. Families the installed set does not carry fall back through a
`from` chain to one it does, which is how the free set plays six families
without any block going silent.

## Minecraft fidelity

Movement uses real Java Edition constants, verified by measuring in-browser
rather than by trusting the arithmetic:

| thing            | Minecraft | measured here |
|------------------|-----------|---------------|
| jump apex        | 1.2522 b  | 1.2521 b      |
| walk speed       | 4.317 b/s | 4.288 b/s     |
| sprint speed     | 5.612 b/s | 5.575 b/s     |
| sneak speed      | 1.295 b/s | 1.286 b/s     |
| player box       | 0.6x1.8   | 0.6x1.8       |
| fall damage      | >3 blocks | >3 blocks     |

The apex is the number that matters most: it's why you clear a 1-block step
and never a 2-block one, and every parkour jump is designed around it.

Every horizontal figure in that table sits about 0.66% under Minecraft's, and
that is one cause rather than three. noa's movement component pushes with
`responsiveness * (target - v)` while the physics engine drags with
`drag * v`, so the two balance at `target * 15/15.1` instead of at `target`.
`src/fluids.js` already solves for that and inflates its own cap to
compensate; `src/physics.js` does not. It is one line, it moves a calibrated
constant, and it is recorded in `docs/FUTURE.md` as Evan's call rather than
taken.

Two traps found while calibrating, both worth knowing if you retune:

- `debug: true` runs a block noa itself labels "temp hacks for development",
  and one of those hacks sets `airJumps = 999`. That was the infinite jump,
  not a physics setting.
- noa ships the player body with `gravityMultiplier = 2`, so the global
  gravity silently doubles. Jump impulse is therefore *calibrated*, not
  derived; re-run the binary search if you change gravity or air drag.

Each space (the hub and every place) is bounded by barrier blocks.
`src/dimensions.js` is the registry: the hub row and one `poi:<id>` row per
place, each naming a `generate` thunk. The consequence of the engine's
left-handed scene a player can see is that **+X is west here**: the axes
cannot carry Minecraft's cardinal names and turn like a compass at the same
time. `docs/TERRAIN.md` has the argument.

`src/island.js` still answers `(x, y, z) => blockID` and is still pure.

Pixel Perfection CE predates Caves & Cliffs, and the palette reaches past it:
95 of 427 materials have no CE original
(copper, deepslate, tuff, sculk, the newer wood sets), so the build derives
those by colour-shifting the nearest CE texture rather than dropping the
blocks. Dropping them would make block ids mean different things depending on
which texture source you happened to build with, and ids are world data.

Sprint follows Minecraft's real rules: double-tap forward within 7 ticks, or
hold Ctrl, cancelled by releasing forward / sneaking / dropping to 6 food.
Base FOV is Minecraft's 70 degrees, kicking to 77 while sprinting -- without
that cue a 30% speed change is nearly imperceptible.

Day/night runs Minecraft's clock: 24000 ticks at 20/sec, measured at 19.95,
so a 20.1 minute day against Minecraft's 20.

Tools work: mining time is `ceil(rawHardness * (canHarvest ? 30 : 100) /
destroySpeed)` quantised to whole ticks, which reproduces the wiki's stone row
exactly across all seven tiers. Mined blocks drop on the floor as item
entities and are picked up by walking over them, rather than teleporting into
the inventory.

Also implemented: hold-to-break with per-block times and the destroy-stage
crack overlay, Minecraft's drop rules (grass gives dirt, stone gives
cobblestone), placement blocked when it would trap the player, stack-merging
inventory with left/right click semantics, hearts and hunger in half-units,
XP bar, fall damage, void death with a proper death screen, sneak
edge-protection, first-person held item with view bob and swing, a geometry
cloud layer, the sun, Minecraft's black wireframe block outline, and the
Monocraft typeface.

Water and lava are in, static, with Minecraft's real sinking and swimming
speeds, the air and bubble meter, drowning, and burning on the way out of
lava. See `src/fluids.js`, which also documents which of noa's fluid options
are dead code in 0.33 and what has to be done instead. A source's surface sits
at vanilla's 8/9 (`src/fluidGeometry.js`). Buckets carry a source block and
only a source block.

Cows, pigs, sheep and chickens wander, follow wheat and lay eggs, but cannot
be hurt. Deliberately NOT implemented: combat, durability, enchanting. Hunger
*drain* is written but switched off via `HUNGER_DRAIN_ENABLED` in
`survival.js`, because a visitor walking round a resume shouldn't starve while
doing it.

Multiplayer presence is cancelled. Deployment status is in `docs/STATUS.md`.

The browser suite is **924 tests across 50 spec files**, run with `npm test`.
It drives real browsers against a real engine rather than mocking noa, which is
why it catches the things that only go wrong once Babylon is involved -- and
why it is slow. Every spec runs twice, once in Chromium and once in WebKit, and
`workers: 1` is deliberate because the world is global mutable state. That is
about two hours end to end, so run the files you touched and use
`npx playwright test -c test/playwright.config.js --list` when you want a
count. WebKit was added in `docs/browsers.md`'s pass, which found that Safari
had never rendered any terrain at all: one undeclared uniform, and it is also
faster than the Chromium this suite had always used.

What no browser can test, in either engine: pointer lock and real user
activation are not granted to an automated window, so mouse-look, the Escape
menu's cursor handover, and the first sound after a click are untested. See
`docs/browsers.md` section 5 and `docs/REPORTED.md` item 4.

The block palette is 355 full cubes on a paged texture atlas (128 layers per
page, 5 pages) -- paged because WebGL2 only guarantees 256 array layers, so a
single page would cap the palette.

Fog was investigated and rejected once, on the grounds that noa's terrain
shader has no fog handling at all and Babylon scene fog would tint the sky and
leave the world untouched. **That was wrong about the cause and it is fixed.**
Babylon bakes a `FOG` define into a material the first time it compiles, so fog
turned on later works everywhere except the terrain -- which looks exactly like
"the terrain shader has no fog". `src/underwater.js` sets `scene.fogMode` to
EXP2 once at boot and never changes it, and switches the effect with
`fogDensity` instead. Underwater fog is the caller today; a per-dimension fog
would be free.

Past the cubes there are 280 non-cube blocks: slabs and stairs for 28 material
families, drawn through noa's `blockMesh` (see `blockMeshes.js`). They add no
atlas layers -- they reuse their parent cube's texture through a plain Babylon
material, one draw call per block id.

**noa has no sub-voxel collision, and this is the part worth knowing.** Its
physics asks `testSolid(x, y, z)` over integer coordinates and nothing else: a
voxel is a whole cube or it is nothing. So slabs and stairs are registered
non-solid, noa's sweep ignores them entirely, and `blockMeshes.js` resolves
them itself after each physics step -- a swept test vertically so a fast fall
can't tunnel through half a block, penetration depth horizontally, and
Minecraft's 0.6 step height so you walk up a slab or a staircase without
jumping. Full cubes are untouched by all of it and still refuse to be stepped
onto, which is what keeps the parkour honest. Measured: falling onto a bottom
slab rests at exactly y+0.5, and a five-step staircase is climbed from 71.5 to
76.0 with no jump.

Two sharp edges came out of that work. The terrain mesher draws a cube for any
block with a face material, `blockMesh` or not, so non-cube blocks must
register with no material at all. And noa hands Babylon its thin-instance
matrix buffer before filling it and then relies on
`thinInstanceBufferUpdated()`, which does nothing on Babylon 6.49 -- so any
non-cube block placed fewer than nine at a time was invisible until
`installThinInstanceUploadFix()` started re-uploading the buffer.

Not modelled: fences, walls, panes and bars, and stair corner shapes. All of
them pick their geometry from their neighbours, and noa's thin instances can
vary a transform per voxel but not vertices. See the bottom of
`blockMeshes.js` for the three ways out and why each is a bigger job than this
one was.

## Layout

- `island.js` — pure `(x,y,z) => blockID`, a lookup into the generated or
  imported patch for the current world. Pure because noa requests chunks in
  arbitrary order, possibly twice, possibly off-thread.
- `terrainFormat.js` — the VOX1 decoder, shared with `scripts/terrain/`.
- `fluids.js` — water and lava, and what being in one does to you.
- `blocks.js` — one table driving registration, icons, names, hardness, drops.
- `physics.js` — Minecraft movement constants and the calibrated jump.
- `survival.js` — health, hunger, XP, fall damage, death.
- `inventory.js` — 36-slot model plus the inventory screen.
- `interact.js` — mining, placing, hotbar and camera controls.
- `hud.js` — hotbar, hearts, hunger, XP, coordinates.
- `blockIcon.js` — CSS-cube inventory icons.
- `respawn.js` — void death and respawn.
- `poi.js` — the table of places; `travel.js` moves you between them.
- `builds/hub.js`, `builds/poi/`, `builds/terrain.js` — the hub, the places, the land round them.
- `main.js` — engine options, chunk callback, wiring.

## Gotcha for the scripted flythrough

`noa.camera.getDirection()` is only recomputed inside `applyInputsToCamera()`,
which early-returns when there's no pointer lock. Setting `noa.camera.pitch`
programmatically therefore does nothing until an input tick runs under lock.
The mobile flythrough will hit this. Workaround is
`noa.camera.sensitivityMultOutsidePointerlock = 1`.

## Next

`docs/GOAL.md` is the spec and `docs/STATUS.md` says where things stand.
`docs/FUTURE.md` keeps the longer roadmap and the reasoning behind it.
