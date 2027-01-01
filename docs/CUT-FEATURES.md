# Cut features

On 2026-12-31 six features were deleted to make the world and the deploy
lighter. The code was removed, not commented out. Everything is still in git:
the commit before the cuts is tagged `features-before-cut`.

To bring one back, either check its files out of the tag and rewire them

    git checkout features-before-cut -- <paths>

or revert its commit on the `cut-features` branch (`git log --oneline
features-before-cut..` lists them, one per feature). A revert is the
complete route, because each cut also edited shared files (`src/main.js`,
`src/inventory.js` and the specs).

## 1. The claude-opus-5-1 archive world

The old overworld of eight chapter plots along a road, reachable as
`/world claude-opus-5-1`.

- Removed: `src/builds/01-omaha.js` to `08-parkour-sf.js`,
  `src/builds/index.js`, `src/builds/road.js`, specs 70, 71, 71-parkour-shots,
  72, 98, and the archive tests in 01, 74 and 152.
- Kept: `src/builds/plots.js` (its coordinate helpers are used by `stamp.js`)
  and `src/flatworld.js` (test preview helpers).

## 2. The Nether, the imported mountains, and portals

- Removed: `src/portals.js`, `src/terrainFormat.js`, `scripts/terrain/`,
  `scripts/build-terrain.mjs` and the `terrain*` npm scripts, the `nether`
  and `mountains` rows in `src/island.js` and `src/dimensions.js`, the
  skyless sky and the Nether fog in `src/sky.js` and `src/underwater.js`,
  specs 34 and 44, and the `prismarine-nbt` dev dependency.
- Kept: `src/dimensions.js` as a registry of the hub plus one `poi:<id>` row
  per place. `/world` (alias `/dimension`) still works for operators. The
  terrain guards in `scripts/check-deploy-assets.mjs` and
  `scripts/build-deploy.mjs` are left in place; they cost nothing.

## 3. Potions and status effects

- Removed: `src/potions.js`, `src/effects.js`, `src/effectSwirl.js`, the
  `/effect` command, the effect HUD row, the potion, milk and glass bottle
  items, absorption and Health Boost in `src/survival.js`, the Jump Boost,
  Speed, Levitation and Slow Falling hooks in `src/physics.js`, and specs 79,
  84, 92, 93 and 101.
- Kept: the potion sound sets and the potion texture build steps. They are
  data only and `build-sounds.mjs`, `build-textures.mjs` and spec 189 still
  name them.

## 4. Survival crafting and smelting

- Removed: `src/crafting.js`, `src/recipes.js`, `src/furnace.js`, the
  crafting table and furnace screens, the survival inventory's 2x2 grid and
  result slot, furnace tiles in local saves, and specs 42 and 102.
- Kept: the creative picker, the hotbar, armor, the offhand, and chests.
  Crafting tables and furnaces are still placeable decorative blocks. The
  inventory sprite still draws its 2x2 grid, now without slots. The Worker
  (`worker/world/save.js`) still validates furnace tiles so older saves load.

## 5. Fluid flow

- Removed: the flow simulation in `src/fluids.js` (scheduling, spreading,
  levels, water meeting lava, the `setBlock` wake wrap) and the current push,
  and specs 41, 57, 62 and 64, plus the flow tests in 46.
- Kept: static water and lava, swimming, buoyancy, drowning, lava damage and
  fire, `src/fluidGeometry.js` (a source still renders at vanilla's 8/9 height),
  and buckets, which pick up and pour static sources. The flow-level block ids
  stay registered because block ids are positional and later ids would shift.

## 6. Mob combat

- Removed: hurting and killing animals (the attack and its cooldown, the
  weapon damage table, knockback, panic, the red flash and death roll), mob
  fall damage, `src/mobLoot.js`, the crosshair seam that let a click hit a mob
  rather than the block behind it, the touch tap-to-attack, and the combat
  tests in 121 and 150.
- Kept: cows, pigs, sheep and chickens with their models, wandering, wheat
  tempting, ambient sounds, eggs and natural spawning. `/summon` still works,
  and `/kill @e[type=...]` removes the matching animals.

## 7. Logins (passkeys, accounts, saved worlds on the server)

Cut on 2026-12-31 as its own change, after the six above. The commit before it
is tagged `accounts-before-cut`. Evan's call: a resume site does not need
logins, and every login path was attack surface and stored data to look after.

- Removed: passkey sign up and sign in (`worker/account/passkey.js`,
  `webauthn.js`, `rp.js`), sign out and session revocation, the account
  profile (`/api/profile`), the server copy of the world (`/api/world`,
  `worker/world/store.js`, `sync.js`, `save.js`) with the 30 second sync and
  the "Which world?" choice, moving a guest's AI Evan memory into an account
  (`/api/account/memory/adopt`, the memory export/import), the "signed in is
  permanent" rule in AI Evan's standing, the `VISITOR` binding, the
  `PASSKEY_RP_ID`, `PASSKEY_ORIGINS`, `PASSKEY_ORIGIN` and `LOGIN` vars, the
  Create Passkey, Sign In and Sign Out buttons and the Guest/Signed in line on
  the profile screen, `src/account.js`, spec 63 and the account parts of 60,
  61, 132, 140, 113 and 152.
- Routes removed: `POST /api/session/logout`, `GET`/`PUT /api/profile`,
  `GET`/`PUT /api/world`, `POST /api/account/memory/adopt`, and
  `POST /api/auth/passkey/{register,login}/{options,verify}`. They are no
  longer routed by the Worker, so they fall through to the asset server's 404.
- Kept: the signed guest identity (`worker/session/`, was `worker/account/`):
  `POST /api/session` mints or refreshes a guest token under `SESSION_SECRET`,
  so AI Evan remembers a visitor's name and conversation on that device.
  `token.js` and `b64.js` are unchanged and still sign Turnstile tickets.
  Forget Me is `POST /api/forget` (the old `/api/account/forget` path still
  answers, for a page loaded before the deploy) and wipes AI Evan's memory of
  the caller, then the browser wipes its IndexedDB save and keys. The world is
  still saved in IndexedDB on the device. Nicknames are still checked by
  `src/nickname.js` in the browser. Turnstile, tickets, rate limits, spend caps
  and the admin routes are untouched. `src/session.js` replaces the client
  half.
- Old sessions: a token with `a: 1` (an account token) now reads as no session.
  `/api/session` answers it with a fresh guest, `/api/forget` with a 401, which
  sends the browser down the local wipe path. `src/session.js` deletes the old
  `world:v1:account` key on boot. Specs 60, 61 and 132 cover this.
- Stored data: the retired `Visitor` Durable Object class still holds the old
  accounts' passkeys, nicknames and saved worlds. Nothing can reach it (no
  binding, no routes). `worker/world/visitor.js` is an empty stub kept only
  because Cloudflare refuses a deploy that drops a class with stored data. To
  delete that data for good, remove the export and add a `deleted_classes`
  migration (the comment in `wrangler.toml` has the lines). That cannot be
  undone, so it is left for Evan. AI Evan memory rows for old account ids are
  unreachable too and age out with the usual 30 day expiry. The D1 `who`
  column keeps its `account` value in old rows; new rows are always `guest`
  or an API principal, and no migration was needed.

To restore: `git revert` the cut commit, or
`git checkout accounts-before-cut -- worker/account worker/world src/account.js src/profileScreen.js src/persistence.js test/60-accounts-worker.spec.js test/63-login-e2e.spec.js`
and rewire `worker/main.js`, `src/main.js`, the `VISITOR` binding in
`wrangler.toml` and the guard imports. The old docs are `docs/ACCOUNTS.md` at
that tag. The `Visitor` class keeps its `v2` migration, so restoring it brings
back the old data as long as no `deleted_classes` migration has run.

## 8. Weather

Cut on 2027-01-01 as its own change. The commit before it is tagged
`weather-before-cut`. Evan's call: the sky is always clear, with no rain,
thunder or lightning.

- Removed: `src/weather.js` (the vanilla rain and thunder cycle, lightning
  bolts and `requestWeather` on the authority), `src/rainAudio.js` (the
  synthesised rain bed), the rain volume in `src/particles.js`, the rain and
  thunder tint, fog dimming, star fade, sky darkening, cloud tint and
  lightning flash in `src/celestial.js`, `src/sky.js` and `src/vista.ts`, the
  `doWeatherCycle` gamerule, the `/weather` command and its completion, the
  Weather volume slider and the `weather` sound category (`src/menu.js`,
  `src/settings.js`, `src/sounds.js`), the `weather` field of AI Evan's world
  context (`worker/agent/worldContext.js`), `window.game.weather`, spec 16,
  and the weather tests in 11, 122, 131 and 141.
- Kept: the day and night cycle, the sun, moon, stars, clouds and sunrise
  glow, all exactly as a clear vanilla sky. No sound files in `public/` were
  touched. Weathered copper blocks have nothing to do with weather and stay.
- Old settings: a saved `weather` volume in localStorage is loaded and
  ignored.

To restore: `git revert` the cut commit, or
`git checkout weather-before-cut -- src/weather.js src/rainAudio.js src/particles.js src/celestial.js src/sky.js src/vista.ts src/commands.js test/16-weather.spec.js`
and rewire `installWeather` in `src/main.js` (after sounds, before
`installCommands`), the `weather` sound category and slider, the
`requestWeather('clear', 180000)` reset in `test/helpers/world.js`, and the
`weather` enum in `worker/agent/worldContext.js`.

## Also: the globe room

The hub globe was a shell round an empty room reached by swimming up the
fountain column. It is solid quartz inside now and looks the same from
outside. Spec 198 runs the room audit on the hub, and spec 200 asserts the
solid centre.

## Survival and adventure modes

Both stay. Survival still has real threats in the POIs: falls (the climb),
drowning and lava (the river, the pool, Bilibili, the dome) and the void, with
hearts, the death screen, `/kill` and regeneration. Adventure is the default
mode for visitors and is what stops them breaking the builds. Hunger drain was
already off (`HUNGER_DRAIN_ENABLED = false` in `src/survival.js`), so the food
bar stays full, much like Peaceful. The bar and eating stay for the look.
Armor stays because it was not on the cut list.
