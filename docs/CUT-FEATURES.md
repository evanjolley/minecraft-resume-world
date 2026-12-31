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
