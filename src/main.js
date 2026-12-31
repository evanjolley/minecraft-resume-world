// First, so /bug can report console errors from every module after it.
import './consoleTap.js'
// Evan-only vanilla assets on the deployed site; must run before any asset loads.
import './vanillaDev.js'
import { Engine } from 'noa-engine'

import { registerBlocks, BLOCK_TYPES, BLOCK_SUPPORT, SUPPORT_RULES, usePart3Block, useHoe, chestCells, setChestLid, isChestId, setPart6Sounds } from './blocks.js'
import { chestView, installChestDrops } from './chests.js'
import {
  installAttachment, shapeBoxesFor, targetShapeBoxesFor,
} from './blockMeshes.js'
import { installSignText, setSignText, clearSignText, signTextStats, signTextAt } from './signText.js'
import {
  installPaintingArt, hangPainting, registerPainting, clearPainting, paintingAt, paintingStats,
  resetPaintings, paintingTextureBytes,
} from './paintingArt.js'
import { installSignScreen } from './signScreen.js'
import { getVoxelID, fillChunk, terrainInfo, SPAWN, currentDimension, spawnFor } from './island.js'
import { installPhysics, installSpeedModes, MC } from './physics.js'
import { installRenderLerp } from './renderLerp.js'
import { createSurvival } from './survival.js'
import { createFluids, installFluids } from './fluids.js'
import { createInventory, installInventoryScreen } from './inventory.js'
import {
  TABS as creativeTabs, CATEGORY_TABS as creativeCategoryTabs, PICKER_ITEMS as pickerItems,
  tabItems, ruleFor as creativeRuleFor, creativeListClick, uncategorisedItems, searchItems,
  blocksWithoutEntry,
} from './creative.js'
import { installInteraction, installHotbarControls } from './interact.js'
import { installRespawn } from './respawn.js'
import { installFloorHold } from './floorHold.js'
import { installHUD } from './hud.js'
import { createInputLock } from './inputLock.js'
import { installMenu, requestLockPersistently } from './menu.js'
import { installChat } from './chat.js'
import { installHeldItem } from './heldItem.js'
import { createSkinMaterial, keepMaterialLive } from './playerModel.js'
import { trackEntityLight } from './entityLight.js'
import { createSwing } from './swing.js'
import { installPerspective } from './perspective.js'
import * as renderOrder from './renderOrder.js'
import { installCrackOverlay } from './crackOverlay.js'
import { installSky, LIGHT_VECTOR } from './sky.js'
import { installUnderwater } from './underwater.js'
import { installTerrainAnimation } from './terrainAnimation.js'
import { installBlockLight } from './blockLight.js'
import { installChunkBudget } from './chunkBudget.js'
import { installFrameStats, frameStats } from './frameStats.js'
import { installRenderScale } from './renderScale.js'
import { patchNoaTerrainPlugin, atlasStats, verifyStrip } from './atlasArray.js'
import { createArmorReduction } from './armor.js'
import { createEffects } from './effects.js'
import { installEffectSwirl } from './effectSwirl.js'
import { itemName, itemId, dropFor, rollDrops, unmappedDrops, stackMax, item as itemDef, foodOf } from './items.js'
import { itemModelStats } from './itemModel.js'
import { installSounds } from './sounds.js'
import { installParticles } from './particles.js'
import { installWeather } from './weather.js'
import { installItemEntities } from './itemEntity.js'
import { installBeams } from './beam.js'
import { installBuckets } from './bucket.js'
import { installPotions } from './potions.js'
/*
 * The potion TABLE, separately from the installed behaviour, and for the same
 * reason `creative` and `inventoryScreen.creative` are two handles: which
 * potions exist and what vanilla says they do is pure data a spec can check
 * without opening a bottle, while `potions` below is the live thing that
 * drinks and throws.
 */
import * as potionData from './potions.js'
import { installFurnaceDrops } from './furnace.js'
import { installMobs } from './mobs.js'
import { installFood } from './food.js'
import { installHighlightStyle } from './highlight.js'
import { createAuthority, OP_PASSPHRASE } from './authority.js'
import { entitiesInBox } from './entityBox.js'
import { installGamemode } from './gamemode.js'
import { installCommands } from './commands.js'
import { installTravel, useTravelSign } from './travel.js'
import { installClimbRun } from './climbRun.js'
import { installRenderWatchdog } from './renderWatchdog.js'
import { HUB, poiOfDimension } from './poi.js'
import { installBugReport, installAutoReport } from './bugReport.js'
import { installTitles, installTitleCommand } from './titles.js'
import { installDimensions, prepare as prepareDimension } from './dimensions.js'
import { installVista } from './vista.ts'
import { createRoster, GUEST_NAME } from './identity.js'
import { installNPC } from './npc.js'
import { installDebugScreen } from './debugScreen.js'
import { createEvanTools, stubBackend, evanBackend, evanStatus, localVisitorId, LINES } from './aiEvan.js'
import { createPlaceGuide } from './tour.js'
import { navSolidAt } from './evanMind/navSolid.js'
import { createEvanMind } from './evanMind/index.js'
import { createPoiDirectory, registerPoiProvider } from './evanMind/poi.js'
import { hubPoiProvider } from './evanMind/hubPois.js'
import { createMotor } from './evanMind/motor.js'
import { heldTicketHeaders, warmTicket, warmTicketConfig } from './evanTicket.js'
import { createAccount, apiEnabled } from './account.js'
import { loadSave, installPersistence, savedStart } from './persistence.js'
import { installProfile } from './profileScreen.js'
import { installMobileUi } from './mobileUi.js'
import { TOUCH_UI } from './touchUi.js'
import { installTitleScreen } from './titleScreen.js'

/*
 * THE BOOT GATE -- still a gate, no longer a download.
 *
 * getVoxelID is synchronous: noa asks for chunks within a tick of the Engine
 * existing and expects an answer on the spot. So the world has to be built
 * before the Engine is, and this is a top-level await -- nothing below runs
 * until it is. The loading card in index.html covers the gap and is torn down
 * at the bottom of this file.
 *
 * WHAT CHANGED: the overworld used to be a 981KB fetch of imported Minecraft
 * terrain, and this line was the thing standing between a visitor and a blank
 * page if it 404'd. It is now generated in a few milliseconds by
 * src/flatworld.js, with no network involved at all. The await is kept anyway
 * -- `prepare` returns a promise for both kinds of dimension, and main.js
 * deliberately does not know which kind the overworld is, so that pointing
 * dimensions.js at an imported world again is a one-line change here of zero
 * lines.
 *
 * The rejections below are kept because they are the reason the gate exists
 * at all, and they will apply again the moment anything here is imported --
 * which, for `/dimension nether`, it still is.
 *
 * REJECTED -- answer air, then invalidate and re-mesh once the data lands.
 * This is the tempting one and it is the wrong one, twice over. noa CACHES the
 * chunk you hand it; a chunk answered "all air" is, as far as the engine is
 * concerned, correct, and getting it back means walking every loaded chunk
 * through invalidateVoxelsInAABB and paying for the mesh a second time. Worse,
 * it costs the property the whole design rests on: getVoxelID would answer air
 * for (0, 135, 0) at t=0 and grass at t=1. Purity is not a nicety here -- it
 * is why the future persistence layer can be a diff against generation, and
 * why noa may ask for a chunk twice in any order. A generator that changes its
 * mind is not a generator.
 *
 * REJECTED -- a synchronous XHR. It would preserve purity, and it freezes the
 * main thread for the length of a network round trip on a file this size,
 * which is the one thing a browser is entitled to shout at you about.
 *
 * REJECTED -- inlining an asset into the bundle as base64. No fetch, no gate,
 * no loading screen. It also adds ~1.3MB to a 1.27MB bundle, moves the cost
 * from a cacheable asset to a parse, and puts Mojang generator output straight
 * into dist/ -- which is precisely what .gitignore and the deploy check are
 * keeping it out of while the licence question is open. That question is what
 * generating the overworld makes moot; it is still open for the Nether.
 */
const terrainT0 = performance.now()
/*
 * Who you are and what you left behind, fetched alongside the terrain.
 * account.js and persistence.js have the full story: a guest never waits on
 * the network here (the save is IndexedDB), and a signed-in visitor waits at
 * most a couple of seconds for the server's copy of their world.
 */
const account = createAccount()
const [, loadedSave] = await Promise.all([prepareDimension('overworld'), loadSave(account)])
account.start()
console.log(`terrain: ${JSON.stringify(terrainInfo())} in `
  + `${Math.round(performance.now() - terrainT0)}ms`)

const noa = new Engine({
  // Without this noa builds its own fixed-position container and appends it
  // to <body>, which then paints over the crosshair and HUD.
  domElement: document.getElementById('game'),

  // Prefixed onto every material's textureURL. Vite serves public/ at root.
  texturePath: '/textures/',

  // Minecraft's daytime sky. noa's default is a paler blue that reads as fog.
  clearColor: [0.47, 0.655, 1.0],

  // Dev only, both of them.
  //
  // `debug: true` runs a block noa itself labels "temp hacks for development",
  // and one of those hacks sets airJumps = 999 on the player -- that was the
  // original infinite-jump bug. physics.js resets it either way, but shipping
  // noa's dev hacks to visitors is asking for the next one to go unnoticed.
  // `showFPS: true` draws a counter in the corner, which visitors don't want.
  // Not on a touch layout even in dev: noa pins it top-right, under the
  // pause/close buttons, and every phone screenshot is taken on the dev
  // server, where "25 6" in the corner read as part of the game.
  //
  // import.meta.env.DEV is replaced with a literal at build time, so the
  // production bundle gets `false` and the branches vanish.
  debug: import.meta.env.DEV,
  showFPS: import.meta.env.DEV && !TOUCH_UI,

  // noa's chunk size is unrelated to Minecraft's 16. It's just how many
  // voxels get meshed into one draw call. The "5x5 chunks" footprint lives
  // in island.js as a count of blocks, which is the part that has to match
  // when we import real Minecraft builds later.
  chunkSize: 32,
  // Horizontal 4 chunks = 128 blocks, comfortably past the 80-block island.
  // Vertical 3 = 96, enough to hold the whole surface-to-bedrock column so
  // the underside never pops in as you fly around it.
  chunkAddDistance: [4, 3],
  chunkRemoveDistance: [6, 5],

  // Where you were standing last time, or spawn. persistence.js moves you
  // back to spawn before the first tick if the landscape changed since.
  playerStart: savedStart(loadedSave, SPAWN),

  // Minecraft's exact player box. These also happen to be noa's defaults.
  // From physics.js rather than written out again: the collision box and
  // the eye height that rides on it are one set of numbers, and noa gets
  // told the box here while physics.js is the only file that reasons about
  // it. Two copies that agree today is how they stop agreeing.
  playerHeight: MC.PLAYER_HEIGHT,
  playerWidth: MC.PLAYER_WIDTH,

  // Minecraft's step height is 0.6, so you can walk onto a slab but never
  // onto a full block. Autostep would let you climb the parkour course by
  // walking into it.
  playerAutoStep: false,

  useAO: true,
  AOmultipliers: [0.92, 0.8, 0.5],
  reverseAOmultiplier: 1.0,

  /*
   * Straight down, from sky.js, which owns it and re-asserts it every tick.
   * A tilted vector lights one side of every block and leaves the opposite
   * side on ambient alone, which is the "east edge is brighter" report;
   * Minecraft's face shading is a fixed symmetric table instead. The reasoning
   * and the table are at the top of sky.js.
   */
  lightVector: LIGHT_VECTOR,
  blockTestDistance: 5, // Minecraft's survival reach is about 4.5 blocks
})
/*
 * CHUNKS ABOVE FIRST. noa loads chunks nearest first, so the ground under a
 * floating roof (the hub's globe and rings) arrived before the roof, was
 * seeded with full daylight, and then had its light walked out and flooded
 * back in when the roof came: 64k sky flood pops at the hub, half of them
 * that rework. Counting a chunk one row above as nearer than one row below
 * (j here is the player's row minus the chunk's) lets most roofs arrive
 * first. The light is the same fixpoint either way (99-perf-budget checks
 * it byte for byte); only the work to reach it changes: 31k sky pops.
 */
noa.world.chunkSortingDistFn = (i, j, k) => i * i + k * k + j * j + 2 * j

/*
 * noa's Engine is an EventEmitter, and Node's default warning threshold of ten
 * listeners is a leak detector for handlers added in a loop. Every listener
 * here is added exactly once at startup by a different system, and there are
 * about fifteen of them, so the warning is a false positive -- and a
 * misleading one, because it names whichever system happened to be the
 * eleventh rather than anything actually wrong.
 *
 * 64, because 'tick' passed 32 listeners (the warning named paintingArt.js
 * as the 33rd) and every boot printed it.
 */
noa.setMaxListeners?.(64)

/*
 * ONE CANVAS POKE AT BOOT, NOT TWENTY-FOUR. noa's Container registers
 * doCanvasBugfix (node_modules/noa-engine/src/lib/container.js), a
 * beforeRender listener that sets canvas.width to w + 1 and back on each of
 * the first 12 frames, for an old Chrome on Mac bug where the page started
 * zoomed into the canvas's lower left quadrant. Every width write reallocates
 * the WebGL drawing buffer (MSAA x4 here), so the 24 writes cost 50 to 78 ms
 * of main thread during boot (CPU profile of the deploy build, real GPU,
 * three runs). One toggle on the first frame keeps the workaround; the other
 * eleven are dropped.
 *
 * It is the only beforeRender listener noa adds in its constructor, so it is
 * the only one registered at this point. Optional throughout: if a noa
 * upgrade drops it, nothing is removed.
 * Rejected: deleting the workaround outright. Nothing here proves the old bug
 * is gone on every Chrome a visitor runs, and one toggle costs a few ms once.
 */
{
  const [canvasFix, ...others] = noa.listeners?.('beforeRender') ?? []
  if (canvasFix && others.length === 0) {
    noa.off('beforeRender', canvasFix)
    const once = () => { noa.off('beforeRender', once); canvasFix() }
    noa.on('beforeRender', once)
  }
}

// Atlas pages become texture arrays by a GPU copy instead of a synchronous
// readback that stalled up to ~90 ms after a POI arrival. See atlasArray.js.
patchNoaTerrainPlugin(noa.rendering.getScene())

const ids = registerBlocks(noa)

/*
 * Animated block textures. On the line after registerBlocks, and that is not
 * cosmetic: it re-registers each atlas page's materials with a `renderMat`
 * that carries the layer-remap shader, and noa caches the page material the
 * first time a chunk containing it is meshed. Late means never.
 */
const terrainAnim = installTerrainAnimation(noa)

/*
 * Block light. After installTerrainAnimation because it attaches a second
 * material plugin to the same terrain materials, and before any chunk is
 * meshed because it wraps the mesher. Block light only -- see blockLight.js
 * for what sky light would still add.
 *
 * THIS LINE'S POSITION IS LOAD-BEARING. Each meshChunk wrap captures whatever
 * `mesher.meshChunk` is at the moment it installs, so this ordering IS the
 * nesting order of the three stacked wraps -- noa's, this one's, and
 * fluidGeometry's (installed later, from fluids.js). Moving it moves a layer
 * of that stack. docs/lighting.md section 9 is the contract.
 */
installBlockLight(noa, { ids })

/*
 * The saved block diff. Installed before the first chunk is requested so the
 * overlay below is ready for it, and after installBlockLight so its wrap of
 * world.setBlockID sits outside block light's (order does not matter for
 * correctness: it records what actually landed).
 */
const persist = installPersistence(noa, {
  ids, getVoxelID, currentDimension, loaded: loadedSave, account,
})

// noa asks for chunk contents whenever its loader decides it needs them and
// expects setChunkData in response. Forget that call and the chunk simply
// never appears, with no error.
noa.world.on('worldDataNeeded', (id, data, x, y, z) => {
  // Column by column into the fresh (all air) typed array; the same answers
  // as getVoxelID per voxel at about a tenth of the cost. See island.js.
  fillChunk(data, x, y, z, ids)
  // The visitor's saved edits, over the generated chunk. See persistence.js.
  persist.overlayChunk(data, x, y, z)
  noa.world.setChunkData(id, data)
})

// noa meshes one chunk per tick whatever its budget says; see chunkBudget.js.
// frameStats first, so its beforeRender stamp runs before every other
// listener's. The chunk budget sizes itself to the display's refresh rate.
installFrameStats(noa)
const renderScale = installRenderScale(noa)
const chunkBudget = installChunkBudget(noa, { frameInterval: frameStats.interval })

/*
 * The player is drawn by perspective.js as a real Minecraft model wearing a
 * skin. It replaced a plain white box.
 */
noa.camera.zoomDistance = 0

/*
 * WHICH WAY A VISITOR IS FACING ON THEIR FIRST FRAME, and it is not a detail.
 *
 * noa's default heading is 0, which in this world is SOUTH (+Z; see the
 * compass note in debugScreen.js). Math.PI is NORTH, and north is where the
 * guide stands -- three blocks up whatever the world in front of you is (see
 * EVAN_XZ below), so you arrive looking at the one thing there is to talk to
 * rather than past it.
 *
 * It was set for a stronger reason and the reason survives the world it was
 * written for: in claude-opus-5-1 spawn is the south end of the road and the
 * timeline runs north from it, so heading 0 put every visitor looking at the
 * patch edge behind them with the entire world at their back. The camera is
 * boot state, not per-world state, so one heading has to serve both; north
 * is right in the built world and not wrong in a flat one.
 *
 * Set here rather than passed to the Engine because noa takes no such option
 * -- playerStart places the body, the camera is its own object -- and it is
 * one assignment at boot rather than a system. test/helpers/world.js resets
 * the camera to heading 0 between specs on purpose: the suite measures the
 * renderer, which did not move, and every spec that cares sets its own.
 */
noa.camera.heading = Math.PI

/* ---- systems ---- */

/*
 * WHO IS IN THE WORLD. See identity.js -- a roster, not a name, because there
 * are already two characters here and one of them is not you.
 *
 * You arrive as Guest. That is the visible half of docs/FUTURE.md 1b: a
 * visitor gets into the world without an account, under a name that is
 * obviously a placeholder, and the way they stop being a placeholder is by
 * telling the NPC their name, typing /nick, or the Profile screen in the
 * pause menu. Signing in (a passkey, optional) is src/account.js and
 * src/profileScreen.js; it keeps this same entry and only changes where the
 * name is also stored.
 *
 * It used to say `const PLAYER_NAME = 'Evan'`, which conflated the visitor
 * with the person whose resume this is -- a confusion that only became
 * visible once Evan was standing in the world as someone else.
 */
const LOCAL_ID = 'local'
const EVAN_ID = 'npc:evan'

const roster = createRoster()

roster.add({ id: LOCAL_ID, name: GUEST_NAME, local: true, persist: true })

/*
 * `[Admin]` is a CHAT RANK. It lives in the chat line's format and nowhere
 * else, so it renders as `[Admin] <Evan> ...` in chat and does NOT appear
 * above his head -- see chat.js for the format and for the one that was
 * tried and reverted, and identity.js for why the roster refuses to
 * concatenate it onto the name. Dark red is vanilla's `dark_red` (0xAA0000),
 * the colour an admin rank conventionally gets.
 */
roster.add({
  id: EVAN_ID, name: 'Evan', kind: 'npc',
  prefix: { text: '[Admin] ', color: 0xaa0000 },
})

const move = installPhysics(noa)
// The camera is drawn between ticks by a true lerp (see renderLerp.js).
installRenderLerp(noa, noa.playerEntity)

/*
 * Fluid sensing is split from fluid EFFECTS because nothing else can sit in
 * both places: installSpeedModes needs the sensor to know your swim speed, and
 * drowning needs survival, which needs to exist first. So the sensor is built
 * here and armed (block ids, damage) after survival, below.
 */
const fluids = createFluids(noa, move)

/*
 * survival is created before installSpeedModes because sprinting depends on
 * the food level: Minecraft refuses to sprint at 6 food or less.
 *
 * The two rules it is handed reach FORWARD to `authority`, which is built
 * about forty lines below. That is deliberate rather than sloppy ordering:
 * survival must not import the authority (it would then have an opinion about
 * game modes and operators), and the authority must be able to kill you, so
 * one of the two has to be a closure. Arrow functions read the binding when
 * they run, and neither runs before the first tick.
 */
// Declared before survival, which now reads armor out of it. Nothing else
// changed order; this is the only new dependency between the two.
const inventory = createInventory()

/*
 * ARMOR FIRST, THEN RESISTANCE, and the order is not a style choice.
 *
 * LivingEntity.actuallyHurt is two consecutive lines:
 *     f = this.getDamageAfterArmorAbsorb(damageSource, f);
 *     f = this.getDamageAfterMagicAbsorb(damageSource, f);
 * and Resistance lives in the second. armor.js's formula subtracts
 * `damage / f` from your armor points before counting them, so it is not a
 * flat percentage -- shrink the hit before armor sees it and armor's points
 * count for proportionally MORE, and a resisted player in iron ends up taking
 * less than vanilla gives them. Composing the other way round is a silent
 * buff, not an error.
 *
 * armor.js stays pure and untouched; the composition is here because this is
 * the file that knows both halves exist.
 */
const armorReduction = createArmorReduction(inventory)

const survival = createSurvival(noa, {
  allowDamage: (cause) => {
    if (!authority.caps().damage) return false
    if (cause === 'fall' && !authority.gamerule('fallDamage')) return false
    return true
  },
  allowRegen: () => authority.gamerule('naturalRegeneration'),
  damageReduction: (amount, cause) =>
    effects.damageTaken(noa.playerEntity, armorReduction(amount, cause), cause),
  /*
   * The three effect gates, as forward closures for the same reason the two
   * authority ones above are: survival.js must not import effects.js, and
   * effects.js already calls into survival to heal and hurt. An arrow reads
   * its binding when it runs, and none of these run before the first tick.
   */
  safeFallBlocks: () => effects.safeFallBlocks(noa.playerEntity),
  canBreathe: () => effects.breathes(noa.playerEntity),
  fireproof: () => effects.fireproof(noa.playerEntity),
})

/*
 * WHOSE HEALTH IS WHOSE.
 *
 * effects.js never touches health directly -- it asks for a vitals adapter and
 * gets survival.js for the player. Everything that flows through here
 * (poison, regeneration, instant damage, absorption) therefore passes
 * survival's ONE GATE, so a creative player is immune to poison for exactly
 * the same reason they are immune to lava, in exactly the same line of code.
 *
 * EVAN GETS NULL, and that is the right answer rather than a gap: he is a body
 * with no health model at all, so there is nothing for poison to reduce. He
 * still gets Speed, Jump Boost, Slow Falling, Levitation and the particle
 * swirl, all of which are properties of a BODY and all of which work on him
 * today -- see the report. The day npc.js grows health, this is one more case
 * in this switch and nothing in effects.js changes.
 */
const vitalsFor = (entity) => (entity === noa.playerEntity ? {
    get health() { return survival.health },
    get maxHealth() { return survival.maxHealth },
    get absorption() { return survival.absorption },
    heal: (n) => survival.heal(n),
    damage: (n, cause) => survival.damage(n, cause),
    setAbsorption: (n) => survival.setAbsorption(n),
    setBonusMaxHealth: (n) => survival.setBonusMaxHealth(n),
} : null)

/*
 * Named rather than inlined into createEffects, because potions.js needs the
 * SAME adapter. A splashed Instant Damage at half potency cannot go through
 * `effects.give` (there is nowhere to put the magnitude scale -- see the note
 * in potions.js), so it reaches survival.js through this instead. One adapter
 * means one gate: creative and spectator invulnerability is decided in exactly
 * the same line for a thrown Potion of Harming as for a lava dip.
 */
const effects = createEffects(noa, { vitalsFor })

const movement = installSpeedModes(noa, move, survival, fluids)
// Speed, Slowness, Jump Boost, Slow Falling and Levitation, handed to the
// movement system rather than reached for from inside it -- see the seam at
// the top of installSpeedModes.
movement.setEffects(effects)
installFluids(noa, { blockIds: ids, fluids, survival })

/*
 * What being under water LOOKS like -- fog and the murk overlay. Installed
 * here, next to the rest of the fluid wiring, and not later: it sets
 * `scene.fogMode` once at construction, and it has to do that before noa
 * meshes its first chunk. noa's terrain materials are frozen the moment they
 * are built, and a frozen Babylon material never recompiles its shader, so a
 * fog mode set after the first mesh would never reach the world. See
 * underwater.js for the whole trap.
 */
const underwater = installUnderwater(noa, { fluids })

// One material shared by the third-person model and the first-person arm, so
// a custom skin later only has to be swapped in one place. Declared before
// anything that uses it -- const is not hoisted.
const skinMaterial = createSkinMaterial(noa, '/skins/default.png')
const inputLock = createInputLock(noa)

// One swing drives both the first-person arm and the third-person model.
const swing = createSwing()


const sky = installSky(noa)
// Under water the sky is all fog (sky.js's note). underwater.js owns the fog.
sky.setUnderwaterFog(() => {
  if (!underwater.submerged) return null
  const c = noa.rendering.getScene().fogColor
  return [c.r, c.g, c.b]
})
installHighlightStyle(noa)
const crack = installCrackOverlay(noa)
const held = installHeldItem(noa, inventory, skinMaterial, swing)

const perspective = installPerspective(noa, { skinMaterial, inputLock, inventory, swing, roster, flight: movement.flight })

/*
 * Game modes, then the authority, then everything that asks it for permission.
 *
 * gamemode.js only APPLIES a mode -- what flies, what collides, what is drawn.
 * It is installed first because the authority is what decides which mode you
 * are in, and it needs something to apply.
 */
const gamemode = installGamemode({ flight: movement.flight, perspective, held })

/*
 * THE trust boundary. See authority.js: this is the module a Cloudflare
 * Durable Object replaces the decision half of, and the object below is the
 * half that survives that swap -- how a change that has already been approved
 * actually reaches the game.
 */
/*
 * Moving the player, without asking permission.
 *
 * Lifted out of the authority adapter below because two callers now need the
 * same move and only one of them is a command: /tp is operator-gated by
 * authority.js, and arriving in a dimension is not (see the note on
 * /dimension in commands.js). Hoisting the closure rather than routing
 * dimensions.js through requestTeleport keeps the gate exactly where it was
 * -- on the command -- instead of forcing a second caller to be an operator
 * to be allowed to stand somewhere.
 */
/* Every far move ends held in the air until the floor under it is live
 * (src/floorHold.js); respawn.js uses the same hold. */
/* src/climbRun.js, installed once titles exist; read by the right-click seam. */
let climbRun = null
const floorHold = installFloorHold(noa, {
  isFlying: () => movement.flight.flying, isDead: () => survival.dead,
})
const movePlayer = (x, y, z) => {
  noa.ents.setPosition(noa.playerEntity, [x, y, z])
  const body = noa.ents.getPhysics(noa.playerEntity).body
  body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  // Same trap as respawn.js: without this you land at the destination and
  // are immediately billed for the height you were teleported from.
  survival.clearFallTracking()
  floorHold.hold()
}

const authority = createAuthority({
  world: {
    /*
     * A getter, not a copy. /tp and /give quote your name in their success
     * message, and yours changes the moment AI Evan calls set_player_name --
     * a value read here at construction would have been frozen at 'Guest'.
     */
    get playerName() { return roster.displayNameOf(LOCAL_ID) },
    applyGamemode: (mode) => gamemode.apply(mode),
    /* `defaultState`: a command write (/setblock, /fill) places the block's
     * default state, as vanilla's BlockStateArgument does, instead of asking
     * the placement hook which way the camera faces. */
    setBlock: (id, x, y, z, opts) => (opts?.defaultState && noa.withDefaultState
      ? noa.withDefaultState(() => noa.setBlock(id, x, y, z))
      : noa.setBlock(id, x, y, z)),
    /*
     * Read-only, and the authority's only window on the world. It needs it to
     * say WHAT it just destroyed -- see onBlockDestroyed there. A server
     * reading its own copy of the chunk is the same call with a different
     * backing store, which is why this sits in the apply half rather than
     * being threaded through the request.
     */
    getBlock: (x, y, z) => noa.getBlock(x, y, z),
    /*
     * The authority's SECOND read-only window, and it is the same kind of
     * thing as getBlock above: a question about the world that the decision
     * needs and that a server would answer off its own copy. Placement asks
     * it -- a block may not appear inside a body -- and the punching that
     * docs/FUTURE.md is heading for will ask it with a different box.
     *
     * entityBox.js rather than a closure here, because "what is standing in
     * this box" is not main.js's idea and combat is going to want it too.
     */
    entitiesInBox: (min, max) => entitiesInBox(noa, min, max),
    /*
     * "Would this block stop somebody", straight off noa's registry. The
     * placement rule needs it to tell a wall from a bucket of water, and
     * blocks.js is where the answer is already written down.
     */
    blockIsSolid: (id) => noa.registry.getBlockSolidity(id),
    getTime: () => sky.getTime(),
    setTime: (t) => sky.setTime(t),
    getDayTime: () => sky.dayTime,
    getGameTime: () => sky.gameTime,
    teleport: movePlayer,
    /*
     * What does not fit is dropped at your feet, as vanilla's GiveCommand
     * does, rather than refused. `drops` is declared further down; give only
     * ever runs from a command, long after it exists.
     */
    give: (id, count) => {
      const left = inventory.add(id, count)
      if (left > 0) {
        const p = noa.ents.getPositionData(noa.playerEntity).position
        for (let n = left, max = stackMax(id); n > 0; n -= max) {
          drops.spawn(id, Math.min(n, max), [p[0], p[1] + 0.5, p[2]], [0, 0, 0], 0)
        }
      }
      return 0
    },
    stackMax: (id) => stackMax(id),
    blockName: (id) => itemName(id),
    kill: () => survival.kill(),
    /*
     * /effect's two verbs, as the authority's window on the status system.
     * They sit in the apply half next to kill() and give() for the same
     * reason: the DECISION (are you an operator, is that a real effect) is
     * made in authority.js, and this is only how it reaches the world.
     */
    giveEffect: (entity, key, seconds, amplifier, hidden) =>
      effects.give(entity, key, seconds, amplifier, hidden),
    clearEffect: (entity, key) => effects.clear(entity, key),
    playerEntity: () => noa.playerEntity,
  },
})

/*
 * What the crosshair is on when it is a mob rather than a block. Filled in
 * once src/mobs.js is installed further down; interact.js asks it so a click
 * on a cow hits the cow instead of mining the grass behind it.
 */
const entityAim = { targeted: () => null }

const interaction = installInteraction(noa, inventory,
  // useBlock is a thunk because inventoryScreen is declared further down; it
  // only ever runs on a right-click, long after everything is constructed.
  // `effects` is here for ONE reason: the dig-speed multiplier. Haste and
  // Mining Fatigue had no consumer until this line -- see interact.js.
  /*
   * ...and the SECOND thing a right-click can open is a sign.
   *
   * A placed sign opened its screen once, from `onBlockPlace`, and then could
   * never be edited again -- you could write a typo into the world and the
   * only fix was to mine the sign. Vanilla re-opens the same screen from
   * `SignBlock.useWithoutItem`, which is a right-click on the block, and
   * `useBlock` is this world's right-click-on-a-block seam. So it is one more
   * clause here rather than a second listener on alt-fire, which would race
   * interact.js exactly as inventory.js's own note warns.
   *
   * AND THE RULE FOR WHEN IT MAY NOT FIRE. Opening a crafting table is not
   * building, which is why interact.js asks `useBlock` BEFORE it asks the
   * authority for `mayBuild`. Editing a sign IS building -- it writes text
   * into the world -- so this clause asks for the permission the surrounding
   * code has not asked for yet. Adventure and spectator right-click a sign and
   * read it, which is vanilla's behaviour and this world's rule stated once.
   *
   * Order matters only in that `inventoryScreen.useBlock` gets first refusal;
   * no id is both a sign and a furnace, so the || is a sequence and not a
   * priority.
   */
  {
    crack, held, swing, inputLock, effects,
    entityTargeted: () => entityAim.targeted() !== null,
    useBlock: (id, pos) => inventoryScreen.useBlock(id, pos)
      // A hub travel sign is a door, not text to edit: it goes first.
      || useTravelSign(pos)
      // The climb's Easy and Hard signs and its checkpoint anchors.
      || (climbRun?.use(pos) ?? false)
      // Fence gates and wooden trapdoors open and close (blocks.js part 3).
      || (authority.caps().mayBuild && usePart3Block(noa, id, pos))
      // A chest opens its 27 or 54 slots, and its lid with them.
      || openChest(id, pos)
      // A hoe tills grass and dirt into farmland (HoeItem.useOn).
      || (authority.caps().mayBuild && useHoe(noa, id, pos,
        itemDef(inventory.selectedStack()?.id)?.key, noa.targetedBlock?.normal))
      || (authority.caps().mayBuild && signScreen.open(...pos)),
  },
  authority)

/*
 * The doDaylightCycle game rule.
 *
 * WAS a hack, and the comment here said so: sky.js owned the clock, had no
 * off switch, and the rule was enforced by letting the clock advance and then
 * pinning it back from out here every tick. That comment named the honest
 * version -- a `running` flag inside sky.js -- and the flag now exists, so
 * this is that.
 *
 * The difference is not tidiness. Pinning from outside was correct only while
 * this tick listener ran AFTER sky.js's, which was true only because
 * installSky happens to be called earlier in this file. Registration order is
 * not a contract, and the failure mode of getting it wrong is a clock that
 * advances one tick per tick and is put back one tick late -- which looks
 * exactly like it working.
 *
 * Still a tick listener rather than a hook on /gamerule, because the rule can
 * change from anywhere (a command, the console, a future server message) and
 * GAMERULES is a plain table with no change event. One boolean comparison a
 * tick is cheaper than an event bus.
 */
noa.on('tick', () => { sky.setRunning(!!authority.gamerule('doDaylightCycle')) })

/*
 * The Nether, and the seam that made it possible.
 *
 * Installed after `sky` and `underwater` because it drives both, and handed
 * `authority` to decorate -- see the note in dimensions.js, and weather.js
 * for the same pattern. `teleport` is the one used by /tp, passed rather than
 * re-implemented so that arriving in a dimension clears fall tracking the way
 * arriving anywhere else does.
 */
const dimensions = installDimensions(noa, {
  sky, underwater, authority,
  teleport: movePlayer,
})

/* Far landmarks past the chunks, per POI (src/vista.ts). */
const vista = installVista(noa, { dimensions, sky })
/* The hub gates' beacon beams: one draw for all of them. src/beam.js. */
const beams = installBeams(noa, { dimensions })

installHotbarControls(noa, inventory, inputLock)
// `gamemode` decides which screen E opens: the survival inventory or the
// creative item picker. See playerScreen() in inventory.js.
const inventoryScreen = installInventoryScreen(noa, inventory, inputLock, gamemode)

/*
 * Right-click on a chest (ChestBlock.useWithoutItem). Resolves the double
 * chest here because that needs blocks.js and inventory.js stays free of it.
 * A solid block above the chest keeps it shut, vanilla's isChestBlockedAt
 * (cats left out). No build permission asked: opening is not building, and
 * adventure mode opens chests in vanilla.
 */
function openChest(id, pos) {
  if (!isChestId(id)) return false
  const cells = chestCells(noa, pos)
  if (cells.some(([x, y, z]) => noa.registry.getBlockOpacity(noa.getBlock(x, y + 1, z)))) return true
  const view = chestView(...cells.map((p) => inventory.chests.at(p)))
  view.onClose = () => setChestLid(noa, cells, false)
  setChestLid(noa, cells, true)
  inventoryScreen.openChest(view)
  return true
}
/** For the console and the test suite: the right-click path minus the aiming. */
inventoryScreen.openChestAt = (pos) => openChest(noa.getBlock(...pos), pos)
// The name is passed as a thunk, not a string: it changes while the page is
// open, and the death screen has to say whatever you are called NOW.
installRespawn(noa, survival, inputLock, {
  playerName: () => roster.displayNameOf(LOCAL_ID), floorHold,
})
const hud = installHUD(noa, { inventory, survival, effects })

/*
 * Feedback listens to interact.js and physics.js rather than reaching into the
 * world itself, so it installs after both. Sounds need `npm run sounds` to
 * have been run; without a manifest they stay silent rather than throwing.
 */
// `fluids` joins the list so sounds.js can hear the water. It reads the
// sensor directly rather than subscribing, because fluids.js emits nothing
// and giving it events is a change to a file this pass does not own.
const sounds = installSounds(noa, { interaction, movement, survival, fluids })
setPart6Sounds(sounds)

/* Hub-and-spoke travel: hub signs, /hub, /tp <poi>, and AI Evan's trips. */
const travel = installTravel({ noa, dimensions, teleport: movePlayer, sounds,
  floorHold, flying: () => movement.flight.flying })
/* Never a black screen with the game still running (src/renderWatchdog.js). */
const renderWatchdog = installRenderWatchdog(noa, { travel })
const particles = installParticles(noa, { interaction, movement })
/*
 * The effect swirl. Still its own file, but only for the SPAWN RULES now --
 * where on a body a mote appears, how often, and what colour. Every pooled
 * mesh, billboard and buffer it used to own moved into particles.js the day
 * that file grew a `vertexColor` spec flag, which is why it takes `particles`
 * as a dependency rather than a scene.
 */
const effectSwirl = installEffectSwirl(noa, effects, particles)

/*
 * Weather. After `sounds` because the rain bed hangs off its AudioContext, and
 * before installCommands because it registers doWeatherCycle into GAMERULES --
 * /gamerule builds its help line from that table when the command registers.
 */
const weather = installWeather(noa, { sky, authority, sounds })

/*
 * Dropped items. Installed after `sounds` because it plays the pickup, and
 * after `interaction` for no reason at all -- it does not listen to breaks, it
 * decorates `authority.requestBlockChange`, which is the only place a break
 * can happen. That decoration is why nothing above had to change: interact.js
 * stopped adding to the inventory, and the drop appeared in the world instead.
 */
const drops = installItemEntities(noa, { inventory, authority, sounds, inputLock })

/*
 * Buckets, and a furnace that stops haunting its own coordinate.
 *
 * Both hang off block CHANGES rather than off the inventory, which is why
 * they are wired here together and after `drops`:
 *
 *   installBuckets    right-click, its own fluid raycast, and two calls to
 *                     requestBlockChange. It reads the inputLock rather than
 *                     being ordered against interact.js -- see the note there.
 *   installFurnaceDrops  subscribes to authority.onBlockDestroyed, which is
 *                     new and is the general "this coordinate is gone" event.
 *                     `drops.popResource` is the same scatter a broken block's
 *                     own drop uses, so a furnace's contents land like ore.
 */
const buckets = installBuckets(noa, { inventory, authority, inputLock, effects })
/*
 * Potions: the fourth listener on 'alt-fire', and the ordering rule is
 * bucket.js's unchanged -- interact.js runs first and takes the inputLock if
 * it opened a screen, so everything after it is already guarded. A potion's
 * `places` is 0, so interact.js's placement path ignores it as well.
 */
/*
 * `sounds.potions` is the adapter sounds.js exports for the three hooks
 * potions.js already calls. It was shipped taking `sounds = null` and was
 * never handed one, which is why drinking a potion made no noise.
 */
const potions = installPotions(noa, {
  inventory, effects, inputLock, authority, vitalsFor, sounds: sounds.potions,
  aimRay: () => window.game?.touch?.aimRay ?? null,
  // The shatter burst. Same shape as `sounds`: breakPotion has always known
  // the colour vanilla sends as level event 2002's data int and had nowhere
  // to send it.
  swirl: effectSwirl,
  light: { trackEntityLight, keepMaterialLive },
})
installFurnaceDrops(inventory.furnaces, authority, drops.popResource)
installChestDrops(inventory.chests, authority, drops.popResource, isChestId)

/*
 * Passive mobs: cows, pigs, sheep and chickens (src/mobs.js), and eating the
 * food they drop (src/food.js). After `drops`, which their loot lands in, and
 * after `sky`, whose tick sets the entity light the hurt flash tints.
 */
const mobs = installMobs(noa, { ids, inventory, authority, sounds, drops, survival })
entityAim.targeted = mobs.targeted
const food = installFood(noa, { inventory, survival, inputLock, authority, effects, sounds })

/*
 * A torch falls off a wall you mine, and lands as a torch.
 *
 * Installed HERE, after `drops`, and that ordering is the whole point: the
 * break is handed to the authority's own request path, which itemEntity.js
 * has already decorated, so a torch that loses its wall pops exactly the way
 * a mined one does -- same loot table, same scatter, same creative rule that
 * a player with infinite resources gets nothing. blockMeshes.js knows when a
 * block has lost its support and deliberately does not know how to remove one
 * politely; that is the authority's job and the authority is assembled here.
 *
 * The promise is dropped on purpose. Nothing is waiting on it: the world has
 * already changed, the drop spawns when the request resolves a microtask
 * later, and there is no caller to tell.
 */
installAttachment(noa, BLOCK_SUPPORT, (x, y, z) => {
  authority.requestBlockChange({ id: 0, position: [x, y, z], cause: 'break' })
}, SUPPORT_RULES)

/*
 * And signs say something, which is the other half of blockMeshes.js's sign.
 *
 * LAST of the three setBlock wraps on purpose. installPlacementOrientation
 * turns a canonical `oak_sign` into one of twenty rotation/facing variants and
 * installAttachment can take it straight back off a wall that is not there;
 * only after both have run is the id at a coordinate the id that is really
 * going to be there, and the id is what tells the text which way to face.
 */
installSignText(noa)

/*
 * And paintings show something, which is the other half of blockMeshes.js's
 * painting frame.
 *
 * FOURTH AND LAST of the setBlock wraps, one place after installSignText, for
 * signText's reason plus one of its own. The shared reason is that only after
 * placement and attachment have run is the id at a coordinate the id that is
 * really going to be there. The extra one is that a painting's teardown
 * WRITES -- it erases the other cells of a broken painting -- and it writes
 * through the innermost setBlock deliberately, so that exactly one item drops
 * (see the teardown note in paintingArt.js). Installing it last means its
 * unwrapped handle is the real one rather than another wrap.
 */
installPaintingArt(noa)

/*
 * F3. Installed after `drops` and `particles` because it counts both, and it
 * is handed `inputLock` to READ rather than to take: F3 is an overlay, not a
 * screen -- the world keeps ticking and you keep walking with it open. All the
 * lock does here is tell the key handler that the current keystroke belongs to
 * the chat bar rather than to the game, which is the same guard the hotbar
 * number keys use.
 */
const debug = installDebugScreen(noa, {
  particles, drops, inputLock,
  /*
   * The block's display name, so "Targeted Block" reads "Grass Block" rather
   * than an integer. items.js already owns the id -> name map the held-item
   * label uses, so this is the same answer rather than a second one.
   *
   * NOT vanilla's form: F3 prints the IDENTIFIER (minecraft:grass_block).
   * blocks.js keys blocks by a shorthand -- 'grass', 'planks' -- that is not
   * the Minecraft id, so `minecraft:${key}` would be confidently wrong for
   * every block whose shorthand was abbreviated. A real identifier field on
   * BLOCK_TYPES is what this wants, and that is blocks.js's call to make.
   */
  blockName: (id) => itemName(id),
})

/*
 * No Tab player list. This world is single player (docs/SPRINT-1.md item 6),
 * and vanilla hides the list in singleplayer too: PlayerTabOverlay is only
 * shown when the connection is not a local server or more than one player is
 * listed. tabList.js was removed with multiplayer presence.
 */

const menu = installMenu(noa, { inputLock, inventory, inventoryScreen, sounds })

/*
 * Chat. Local only for now -- there is no transport, so your messages come
 * straight back to you.
 */
const chat = installChat(noa, {
  // No inventory, menu or survival here any more: chat asked them "are you
  // open" and inputLock answers that for every screen at once now.
  inputLock,
  // Read at send time, so the echo follows a rename. See chat.js.
  speaker: () => roster.get(LOCAL_ID),
  /*
   * The transport, and the one place a typed line becomes two things.
   *
   * It echoes to the log exactly as the default loopback did, then offers the
   * line to AI Evan -- who takes it only if you are standing near him. So
   * chat is still chat: nothing is swallowed, nothing is intercepted, and
   * there is no second input box. When the real transport lands this becomes
   * `socket.send(text)` and the NPC hand-off moves to the server, which is
   * where a shared world has to do it anyway.
   */
  send: (text) => {
    chat.addMessage({ text, from: roster.get(LOCAL_ID) })
    aiEvan.hear(text)
    evanMind.heard(text)
  },
  // Chat has to give the mouse back so you can see what you type, and take it
  // again on close. requestLockPersistently is menu.js's workaround for the
  // browser cooldown that follows an Escape -- reused rather than reinvented.
  requestPointerLock: () => requestLockPersistently(noa),
  onOpen: () => warmChat(),
})

/*
 * Death messages. The seam, stated plainly: survival publishes a CAUSE, the
 * roster answers WHO, and chat renders the sentence. None of the three knows
 * about the other two.
 *
 * This subscribes for the local player only because the local player is the
 * only one who can die yet. On a server the socket handler makes the same
 * call with the name of whoever died, and this line stays as the local case --
 * which is why announceDeath takes a name instead of reading the roster itself.
 *
 * It lives here rather than inside installChat because chat is a VIEW; wiring
 * it to survival there would make the overlay reach into game state, and the
 * only reason it currently holds `survival` at all is to know not to open
 * while you are dead.
 */
survival.onDeath((detail) => chat.announceDeath(roster.displayNameOf(LOCAL_ID), detail))

/*
 * The sign edit screen, and where it hangs off is the decision.
 *
 * `onBlockPlace` and NOT a setBlock wrap. Vanilla opens this from `SignItem`
 * -- the ITEM being used, not the block appearing -- and interaction's event
 * is the only seam here that means the same thing. Hooking setBlock (where
 * installPlacementOrientation and signText.js both live) would stop the world
 * and ask for four lines when a build stamps a plot or a `/setblock` runs.
 *
 * Wired here rather than inside installSignScreen for the reason the death
 * message above is: the screen is a VIEW, and a view that subscribes to the
 * interaction model reaches into game state it has no business holding.
 */
const signScreen = installSignScreen(noa, {
  inputLock,
  requestPointerLock: () => requestLockPersistently(noa),
})
interaction.onBlockPlace(({ position }) => signScreen.open(...position, 'front'))

// The whole command set is one call. /tp <plot> for the resume plots goes in
// commands.js once the plots exist.
// `playerName` is back, as a getter on the roster: /tp and /give accept your
// own name as a target, the way vanilla does.
const commands = installCommands(chat, authority, {
  noa, playerName: () => roster.displayNameOf(LOCAL_ID), mobs, travel,
})

// /title and the action bar. Separate from commands.js so the HUD owns it.
const titles = installTitles(noa)
installTitleCommand(chat, titles, {
  playerName: () => roster.displayNameOf(LOCAL_ID), isOperator: () => authority.isOperator(),
})

/* The climb's easy and hard modes, checkpoints and fall resets
 * (src/climbRun.js). Assigned to the `let` the right-click seam reads. */
climbRun = installClimbRun(noa, {
  dimensions, travel, teleport: movePlayer, survival, floorHold,
  flying: () => movement.flight.flying, gamemode: () => authority.gamemode,
  titles, sounds, particles,
})

/*
 * The fallback perf snapshot for /bug, when window.game.perfSummary is not
 * there: Babylon's fps sampled once a second over the last ~5 s, the canvas
 * size and the hardware scaling level. A one-second interval, so it costs
 * nothing per frame.
 */
const fpsRing = []
setInterval(() => {
  const fps = noa.rendering.getScene()?.getEngine?.()?.getFps?.()
  if (Number.isFinite(fps)) { fpsRing.push(Math.round(fps)); if (fpsRing.length > 5) fpsRing.shift() }
}, 1000)
const quickPerf = () => {
  const engine = noa.rendering.getScene()?.getEngine?.()
  const canvas = engine?.getRenderingCanvas?.()
  return {
    source: 'quick', fps: fpsRing.slice(),
    fpsAvg: fpsRing.length ? Math.round(fpsRing.reduce((a, b) => a + b, 0) / fpsRing.length) : null,
    canvasW: canvas?.width ?? null, canvasH: canvas?.height ?? null,
    dpr: devicePixelRatio, hardwareScaling: engine?.getHardwareScalingLevel?.() ?? null,
  }
}

/* /bug and /privacy (src/bugReport.js). `where` is read when /bug runs. The
 * visitor id getter is hoisted from the AI Evan section below. */
/* Set once persistence has restored (or not); see worldNow. */
let resumedHere = false
/* travel.currentPlace reads the dimension registry, which says 'overworld'
 * for the hub even where noa's own world name differs (the specs' world). */
const placeNow = () => travel.currentPlace?.() ?? poiOfDimension(noa.worldName)?.id ?? (noa.worldName === 'overworld' ? 'hub' : null)
const bugReport = installBugReport(chat, {
  visitorId: () => visitorId(),
  where: () => ({
    position: [...noa.entities.getPosition(noa.playerEntity)],
    dimension: noa.worldName, poi: placeNow(), gamemode: authority.gamemode,
  }),
  perf: () => ({ ...(window.game?.perfSummary?.() ?? quickPerf()), render: renderWatchdog.state() }),
})
/* Every watchdog repair files its own report (rate limited in bugReport.js). */
const autoReport = installAutoReport(bugReport, { holdWhile: () => renderWatchdog.stalled() })
renderWatchdog.onRepair((kind, what) => autoReport.repair(kind, what))

/* ------------------------------------------------------------------ *
 * AI Evan
 * ------------------------------------------------------------------ */

/*
 * Where he stands: THREE BLOCKS AHEAD OF WHERE YOU LAND, WHICHEVER WORLD
 * THAT IS.
 *
 * AN OFFSET FROM SPAWN, not an address, and that is the whole of this line.
 * He is the guide, and a guide is a person you meet at the door -- so the
 * fact worth writing down is "two across and three up the way you are
 * facing", and the coordinate is derived from it. Written as the address
 * instead (it was `[-21.5, 61.5]` this morning) it is only correct for one
 * world, and the day the world under it changed he was left standing sixty
 * blocks out in an empty field, which is worse than no guide at all.
 *
 * AND IT IS ALREADY PER-WORLD. src/npc.js takes exactly one thing out of
 * this array -- `spawnOffset`, this minus spawnFor() of the boot world -- and
 * re-drops him at the new world's spawn plus that offset every time
 * noa.worldName changes. So deriving it here is not a new mechanism, it is
 * the difference between the offset being a fact and being an accident of
 * whichever world happened to boot. In the bare overworld it puts him three
 * north and two east of the origin; in claude-opus-5-1 it puts him at patch
 * (65, 117), the far lane of the paving under the arch, facing the eight
 * stages he is there to explain. Both are "in frame the moment you arrive,
 * not standing in the lane you walk up".
 *
 * The ground is still found by SCANNING rather than hardcoded, and the scan
 * still earns its place: in claude-opus-5-1 the road is a build
 * (src/builds/road.js) stamped after the terrain is generated, so the column
 * he stands in is one somebody else may repave. Ask the world.
 */
const EVAN_XZ = [SPAWN[0] + 2, SPAWN[2] - 3]

/*
 * LEAVES ARE NOT A FLOOR, and this is the one thing the scan below has to
 * know that "the first block that is not air" does not.
 *
 * It is the same blind spot `pickSpawn` in scripts/build-terrain.mjs writes up
 * at length: in a dark forest the first solid block from the top is a leaf, so
 * the obvious implementation stands its subject twenty blocks up in a canopy.
 * That function is not imported because it is the wrong side of the build --
 * it runs in node against `minecraft:` ids and this runs in the browser
 * against engine ids. Shared intent, not shared code; coupling main.js to a
 * build script to save four lines is a worse trade than saying it twice.
 */
const LEAF_IDS = new Set(
  Object.entries(ids).filter(([key]) => key.endsWith('_leaves')).map(([, id]) => id))

const evanY = (() => {
  for (let y = SPAWN[1] + 4; y > SPAWN[1] - 8; y--) {
    const under = getVoxelID(Math.floor(EVAN_XZ[0]), y - 1, Math.floor(EVAN_XZ[1]), ids)
    if (under !== 0 && !LEAF_IDS.has(under)) return y
  }
  return SPAWN[1]
})()
/*
 * WHERE HE IS DROPPED, not where he stands.
 *
 * The scan above still earns its place -- gravity does not know a leaf from a
 * floor, so a drop into a treetop lands ON the treetop and the leaf rule is
 * what keeps the column honest. What changed is what this array MEANS: it is
 * a column handed to installNPC, which releases him a little above it and
 * lets the collision solver settle him. `aiEvan.position` is where he
 * actually is, and it moves when he walks.
 */
const EVAN_DROP = [EVAN_XZ[0], evanY, EVAN_XZ[1]]

/** Minecraft's compass, from noa's heading (direction = sin h, cos h). */
const FACING = ['south', 'west', 'north', 'east']
const facingName = (heading) =>
  FACING[(Math.round(heading / (Math.PI / 2)) % 4 + 4) % 4]

/* The patch (unedited world), readable for chunks that are not meshed yet. */
const blockAt = (x, y, z) => getVoxelID(x, y, z, ids)

/*
 * The visitor id AI Evan's memory is keyed by: the signed session's id when
 * the Worker has issued one (account.js), else aiEvan.js's local id. The
 * Worker prefers the session cookie over this value anyway (route.js asks
 * getVisitor first), so this is only what an unsigned deploy falls back to.
 */
const visitorId = () => account.state.visitor ?? localVisitorId()
/*
 * WHICH BRAIN. The memory brain is the default: /api/evan, the Worker with
 * per-visitor memory, on Haiku 5.5 (worker/agent/upstream.js). The stub (no
 * key, no Worker, works on a plane) is what a visitor gets whenever that
 * brain is not really there, and `?brain=stub` asks for it outright.
 *
 * NOT THERE is decided once, at boot, by the status request the boot check
 * already sends (aiEvan.js evanStatus): no answer, an error, a 404, or a
 * Worker that says `brain: 'none'` because it has no key or only the stub
 * prompt. Any of those swaps the stub in silently, before anyone has spoken,
 * because a missing brain is a deploy problem and not the visitor's. The
 * backend below waits on that check, so the first message can never reach
 * a brain the check is about to replace.
 *
 * A build with no API at all (plain `vite dev`, where account.js's
 * apiEnabled() is false) skips the question and boots the stub: there is
 * nothing to ask, and a 404 on every dev boot would be noise.
 *
 * useBrain is an explicit choice, so it wins over the boot check even if the
 * check lands afterwards. Specs rely on that (112, 113 route /api/evan and
 * then useBrain('evan')).
 */
/*
 * WHERE WE ARE, sent with every turn (aiEvan.js evanBackend `world`). The
 * place id, the named spot they are near if any (a build's meta.places or a
 * hub sign, from his own POI directory), and whether this page picked up a
 * saved game and has not travelled since, i.e. they are where they left off
 * last visit and did not start at the hub. Read at send time, after boot,
 * so the later-declared evanPois and resumedHere are set.
 */
const AREA_NEAR = 20
const worldNow = () => {
  const place = placeNow()
  if (!place) return null
  const out = { place, resumed: resumedHere }
  const p = noa.ents.getPosition(noa.playerEntity)
  let best = null
  let bestD = AREA_NEAR
  for (const f of evanPois.get(place)?.features ?? []) {
    const d = Math.hypot(f.x - p[0], f.z - p[2])
    if (d < bestD) { bestD = d; best = f }
  }
  if (best) out.area = best.id
  return out
}
/** The place part of get_player_state: id, name, nearby spot, resumed. */
const placeFacts = () => {
  const w = worldNow()
  if (!w) return {}
  const row = evanPois.get(w.place)
  return {
    place: w.place, placeName: w.place === 'hub' ? 'the hub' : row?.label ?? w.place,
    near: w.area ? row?.features?.find((f) => f.id === w.area)?.label ?? w.area : null,
    resumedHere: w.resumed,
  }
}
const BRAINS = { stub: () => stubBackend, evan: () => evanBackend({ visitorId, place: placeNow, world: worldNow }) }
const brainName = (name) => (BRAINS[name] ? name : 'stub')
const askedBrain = new URLSearchParams(location.search).get('brain')
const BOOT_BRAIN = BRAINS[askedBrain] ? askedBrain : apiEnabled() ? 'evan' : 'stub'
let brain = BRAINS[BOOT_BRAIN]()
let brainIs = BOOT_BRAIN
let brainChosen = false
let bootCheck = Promise.resolve()
/** Switch brains at runtime, from the console or a spec: game.useBrain('evan'). */
const useBrain = (name) => { brainChosen = true; brainIs = brainName(name); brain = BRAINS[brainIs]() }
/*
 * Mint the chat ticket while the visitor types, not after they press Enter
 * (evanTicket.js warmTicket). Only for the real brain: the stub never sends
 * one, and a visitor who never opens chat never pops a challenge.
 */
const warmChat = () => { if (brainIs === 'evan') warmTicket(visitorId()) }

/*
 * EVAN LEAVES THE GAME. worker/agent/conduct.js has the rule: one friendly
 * warning, and a visitor who keeps at it after it sees him go. The SERVER
 * decides that and says so with `evan: 'left'` on a reply; this is only the
 * part a server cannot do, which is the body and the chat line. Yellow and in
 * vanilla's words because it is vanilla's event: announceLeave is the same
 * call a real server's disconnect would make.
 *
 * Nothing in the browser brings him back. The server refuses the visitor for
 * the rest of the session (a guest) or for good (signed in), so a reload or a
 * hand-made request finds him gone too, and checkEvanAtBoot below keeps a
 * reload from showing him standing there in the meantime.
 */
const evanLeaves = () => {
  if (aiEvan.leave()) chat.announceLeave(roster.displayNameOf(EVAN_ID))
}
const checkEvanAtBoot = () => evanStatus({ visitorId }).then((st) => {
  if (st.brain === 'none') {
    if (!brainChosen) { brain = BRAINS.stub(); brainIs = 'stub' }
    return
  }
  if (brainIs === 'evan') (globalThis.requestIdleCallback ?? setTimeout)(() => warmTicketConfig())
  if (st.evan === 'left') evanLeaves()
})

/* How long his mind stays held after a tool walk ends (see evanMind hold):
 * a tour stop is where he talks about the place, so he stays put for it. */
const TOOL_LINGER_MS = { walk_to: 1500, take_to_place: 8000 }
const aiEvan = installNPC(noa, {
  roster,
  id: EVAN_ID,
  position: EVAN_DROP,
  /*
   * Slow Falling and Levitation reach Evan too, and that is the only reason
   * npc.js takes this: its fall-through-the-floor guard writes gravity every
   * tick, so a bare 1 there silently defeated the effect. The freeze still
   * wins -- see the note at the write site.
   */
  gravityFor: (e) => effects.gravityMultiplier(
    e, noa.ents.getPhysics(e).body.velocity[1] <= 0),
  /*
   * Evan's real appearance, converted from his account's pre-1.8 64x32 sheet
   * by scripts/build-textures.mjs. Only HE wears it -- the player above
   * keeps /skins/default.png -- because this is one person's face, not the
   * skin of whoever happens to be standing here.
   *
   * The cape is a separate file for a licensing reason, not a technical one:
   * it is Mojang art granted to an account, a deploy may have to ship
   * without it, and `--no-cape` builds exactly that. A missing cape image is
   * handled at runtime rather than being an error (playerModel.js).
   */
  skin: '/skins/evan.png',
  cape: '/skins/evan-cape.png',
  chat,
  /*
   * The game mode's capability flags, not the mode. He needs exactly one of
   * them -- `noClip` -- because spectator swaps the physics solver's solidity
   * test out from under every body in the world and his gate has to know the
   * difference between that and a floor somebody mined.
   */
  caps: authority.caps,
  script: { greet: LINES.greet },
  agent: {
    /* Said when he starts the tour walk without a word (agent.js). */
    announce: { take_to_place: LINES.tourStart },
    /*
     * THE SWAP POINT. `stubBackend` is a deterministic state machine with no
     * model behind it; replacing this one line with a fetch to the Worker is
     * the whole of "make AI Evan real". See agent.js for the request shape
     * and for why the API key cannot be on this side of that fetch.
     */
    backend: async (request) => {
      await bootCheck
      const reply = await brain(request)
      /* After his last lines are up, not over them: the reply's own text is
       * queued just after this returns, so the leave goes in behind it. */
      if (reply?.evan === 'left') setTimeout(() => aiEvan.afterSaid(evanLeaves), 0)
      /* A take_to_place in the reply: the destination is known now, before
       * the line is said and the trip's fade starts, so its world starts
       * building now (travel.js prewarm; anything not a POI id is ignored). */
      for (const b of reply?.content ?? []) {
        if (b?.type === 'tool_use' && b.name === 'take_to_place') travel.prewarm(b.input?.place)
      }
      return reply
    },
    tools: createEvanTools({
      playerId: () => LOCAL_ID,
      setName: (id, name) => roster.setName(id, name),
      nameOf: (id) => roster.displayNameOf(id),
      /*
       * The one tool whose side effect is in the WORLD rather than in the
       * roster. It is a thin forward on purpose: the walking lives in npc.js
       * where the body is, and this file's job is to hand the tool layer a
       * function, not to know how legs work.
       */
      /* Both hold his mind (src/evanMind) for the whole call, so it cannot
       * walk him off between the tour's legs; a tour stop lingers while the
       * reply about it is being said. */
      walkTo: ({ x, z }) => evanMind.during('walk_to', () => aiEvan.walkTo([x, z]), { linger: TOOL_LINGER_MS.walk_to }),
      leadTo: (place, feature, opts) => evanMind.during('take_to_place', () => guide.leadTo(place, feature, opts), { linger: TOOL_LINGER_MS.take_to_place }),
      playerState: () => {
        const [x, y, z] = noa.ents.getPosition(noa.playerEntity)
        const target = noa.targetedBlock
        return {
          position: [x, y, z],
          facing: facingName(noa.camera.heading),
          lookingAt: target ? itemName(target.blockID) : null,
          // Live, because he moves now. Reading the drop column here would
          // report a distance to a place he left.
          distanceToEvan: Math.hypot(x - aiEvan.position[0], z - aiEvan.position[2]),
          yourName: roster.displayNameOf(LOCAL_ID),
          /* Which place, so "where are we" has an answer and not a readout. */
          ...placeFacts(),
        }
      },
    }),
  },
})

// The join notice, yellow, exactly as a server would announce it. Emitting it
// locally keeps that path real rather than something to be written later.
// Evan is announced too, because on a real server he would be a connected
// client and this is what you would see.
chat.announceJoin(roster.displayNameOf(EVAN_ID))
chat.announceJoin(roster.displayNameOf(LOCAL_ID))
// Only the memory brain has a server to ask. The stub has no standing to lose.
// Once, at boot: a runtime useBrain('evan') is a console and spec switch, and
// the server refuses a visitor he left whichever way the page got there.
// Here rather than up at BRAINS because evanLeaves needs aiEvan to exist.
if (BOOT_BRAIN === 'evan') bootCheck = checkEvanAtBoot()

/*
 * HIS MIND (src/evanMind): goals every few seconds, Minecraft movement every
 * tick. The remote planner (a cheap model at /api/evan/goal) only when the
 * Worker is there; the local rules otherwise, and always as the fallback.
 *
 * OFF under automation by default, like natural mob spawning (mobs.js): a
 * man who wanders off would move under every older spec that walks up to
 * where he was dropped. Specs that test him call game.evanMind.start().
 * `?mind=on|off` overrides either way.
 */
const evanPois = createPoiDirectory({ spawn: () => SPAWN })
/* The hub's places (src/poi.js) and its trips (src/travel.js), so guide_to
 * and inspect go to real builds. Standing: a spec that swaps in test POIs and
 * clears them gets these back. */
registerPoiProvider(hubPoiProvider({ travel, spawnFor }), { standing: true })
/* LIVE voxels where the chunk is loaded, so a wall the visitor just built or
 * a hole they just dug is in his map; the patch (unedited world) beyond. */
const liveBlockAt = (x, y, z) => {
  const chunk = noa.world._getChunkByCoords?.(x, y, z)
  return chunk ? noa.getBlock(x, y, z) : blockAt(x, y, z)
}
/* Non-cube blocks (fences, panes, closed doors) count as walls to his A*
 * and motor; the registry alone calls them air (src/evanMind/navSolid.js). */
const evanSolidAt = navSolidAt({ blockAt: liveBlockAt, isSolid: (id) => noa.registry.getBlockSolidity(id) })
const evanMind = createEvanMind({
  npc: aiEvan,
  playerPos: () => noa.ents.getPosition(noa.playerEntity),
  solidAt: evanSolidAt,
  fluidAt: (x, y, z) => noa.registry.getBlockFluidity(liveBlockAt(x, y, z)),
  pois: evanPois,
  planner: apiEnabled() ? 'remote' : 'local',
  /* The guarded /api/evan/goal wants chat's visitor and chat's ticket. */
  plannerOptions: { visitorId, headers: heldTicketHeaders },
})
/*
 * THE TOUR (src/tour.js): take_to_place travels with the visitor to a POI
 * and walks them to its features. Planned over live voxels like his mind.
 */
const guide = createPlaceGuide({
  npc: { get position() { return aiEvan.position }, walkTo: (xz, opts) => aiEvan.walkTo(xz, opts) },
  visitor: () => noa.ents.getPosition(noa.playerEntity),
  pois: evanPois,
  joinVisitor: () => evanMind.joinPlayer(),
  solidAt: evanSolidAt,
  fluidAt: (x, y, z) => noa.registry.getBlockFluidity(liveBlockAt(x, y, z)),
})
/* Chat tool walks (walk_to, and the tour's legs through walkTo) use the same
 * A* and Minecraft movement as his mind, with a motor of their own so a tool
 * walk and a goal never fight over one route. */
aiEvan.useMotor(createMotor({
  npc: aiEvan,
  solidAt: evanSolidAt,
  fluidAt: (x, y, z) => noa.registry.getBlockFluidity(liveBlockAt(x, y, z)),
}))
/*
 * HE COMES ALONG. A trip to another place's world already brings him (npc.js
 * relocates him beside that world's spawn when the dimension changes); this
 * covers the rest -- /hub or a link inside the same world -- and tells his
 * mind, which may want to react to the new place. A beat after the trip so
 * the dimension switch has been noticed first.
 */
travel.onTravel(() => {
  evanMind.event('player_teleported')
  setTimeout(() => {
    const p = noa.ents.getPosition(noa.playerEntity)
    const e = aiEvan.position
    if (Math.hypot(p[0] - e[0], p[2] - e[2]) > 24) evanMind.joinPlayer()
  }, 250)
})
{
  const asked = new URLSearchParams(location.search).get('mind')
  if (asked === 'on' || (asked !== 'off' && !navigator.webdriver)) evanMind.start()
}

/*
 * Your saved inventory, time, game mode and place in the world, if there is
 * a save. After every system it touches exists. See persistence.js.
 */
const { restored } = persist.attach({
  inventory, sky, authority, dimensions, teleport: movePlayer, spawn: SPAWN,
  playerEntity: () => noa.playerEntity, camera: noa.camera,
  placeOverride: () => climbRun?.savedPlace() ?? null,
})
// A fresh visitor lands in the hub looking at the globe and the gates, tilted
// up so the beams are in frame, not at the grass.
if (!restored) {
  noa.camera.heading = HUB.facing * Math.PI / 180
  noa.camera.pitch = (HUB.pitch ?? 0) * Math.PI / 180
}
/* Back where they left off (worldNow above), until their first trip. */
resumedHere = restored
travel.onTravel(() => { resumedHere = false })

/*
 * Name, sign-in and /nick. The profile entry sits in the pause menu, above
 * Save and Quit; nothing about identity stands between a visitor and play.
 */
const profile = installProfile({
  roster, localId: LOCAL_ID, account, persist, chat,
  menuButtons: document.getElementById('pause-buttons'),
})

// Starter kit. Minecraft survival starts you empty-handed, but this world is
// meant to be poked at within seconds of arriving, so seed the hotbar. Only
// on a first visit: a returning visitor gets back exactly what they had.
if (!restored) {
  inventory.add(ids.planks, 64)
  inventory.add(ids.cobblestone, 64)
  inventory.add(ids.dirt, 32)
}

/*
 * Pointer lock. The title screen's Play asks for it; otherwise (or if that
 * was refused) the first click on the world captures the mouse. A click is required
 * because browsers only grant pointer lock from a real user gesture; there is
 * no way to have it on page load.
 */
const gameEl = document.getElementById('game')
gameEl.addEventListener('mousedown', () => {
  // "Is a screen up" is inputLock's to answer, not a list of screens kept
  // here -- see the note on `screens` in inputLock.js.
  if (inputLock.anyScreenOpen()) return
  if (!noa.container.hasPointerLock) requestLockPersistently(noa)
})

// Keyboard events reach noa through its container, which has to be focused.
// Without this, WASD does nothing until the player happens to click.
gameEl.focus()

/*
 * Escape opens the pause menu. It cannot be done with a keydown listener:
 * the browser handles Escape itself to exit pointer lock and does NOT
 * deliver the key to the page. The resulting lostPointerLock is the only
 * signal we get, so the menu hangs off that.
 *
 * The guards matter -- the inventory, the menu and death all release pointer
 * lock deliberately, and without them each would immediately stack the pause
 * menu on top of itself.
 */
/* How long after a screen closes a lost lock still belongs to that close. */
const SCREEN_CLOSE_GRACE_MS = 250

let wasLocked = false
noa.container.on('gainedPointerLock', () => { wasLocked = true })

noa.container.on('lostPointerLock', () => {
  // Only a real locked -> unlocked transition should open the menu. A FAILED
  // lock request also emits this, so without the guard the retry loop that
  // works around Chrome's post-Escape cooldown would keep popping the menu
  // back open while it retried.
  if (!wasLocked) return
  wasLocked = false
  /*
   * Any open screen released the lock on purpose, and without this guard each
   * one would immediately stack the pause menu on top of itself.
   *
   * This used to name the four of them. It asks inputLock now, which is where
   * "a screen is up" already lives -- and which every screen tells on the way
   * in, BEFORE it touches pointer lock, so the answer is already true by the
   * time this event fires synchronously off their setPointerLock(false).
   * inputLock.js has the full argument.
   */
  if (inputLock.anyScreenOpen()) return
  /*
   * ...and the same question about a moment ago, which is the half a boolean
   * cannot answer. UNVERIFIED, and deliberately so: on a browser that DELIVERS
   * the Escape keydown as well as exiting pointer lock, the screen's own
   * synchronous handler closes it first and this event arrives afterwards to
   * find nothing open -- so the pause menu opens on top of the world the
   * player just got back. inventory.js's Escape comment records Firefox doing
   * exactly that. Firefox is not in the suite's projects and nothing here has
   * ever run in it, so this is read from a source comment and NOT confirmed
   * fixed; see docs/REPORTED.md #4, which stays open.
   *
   * Nothing legitimate is swallowed by the grace window. A screen closing asks
   * for the lock straight back; if that request is granted the event here is
   * gainedPointerLock, and if it is refused `wasLocked` is already false above.
   * The one path this cancels is the Firefox double-handle. 250 ms is many
   * times the gap between a keydown handler and the task after it, and a small
   * fraction of the ~1.25 s the browser then refuses to re-lock for, so the
   * deliberate second Escape that DOES open the menu is nowhere near it.
   */
  if (inputLock.screenClosedWithin(SCREEN_CLOSE_GRACE_MS)) return
  menu.open()
})

/*
 * Take the loading card down.
 *
 * On the first RENDER, not here and not on a timer: the systems above are all
 * constructed by now, but noa has not yet meshed a single chunk, so removing
 * the card synchronously hands you a blue void for the half second it takes to
 * build the first terrain meshes. One frame of rendering is the cheapest
 * signal that there is something behind the card.
 */
noa.on('beforeRender', function dropLoadingCard() {
  noa.off('beforeRender', dropLoadingCard)
  document.getElementById('loading')?.classList.add('hidden')
})

window.noa = noa
window.game = {
  /* src/climbRun.js: mode, checkpoint, layout(), reset(), _reset(). */
  climb: climbRun,
  /* src/beam.js: list() of the beacon beams drawn now. */
  beams,
  /* src/floorHold.js: { hold, floorLive, holding }, for the specs. */
  floorHold,
  /*
   * A compact perf snapshot for /bug reports and the perf spec: fps p50/p95,
   * frame and GPU ms, refresh rate, render scale, draw calls, GPU name.
   * See src/frameStats.js and src/renderScale.js.
   */
  perfSummary: () => ({
    ...frameStats.summary(),
    renderScale: renderScale.get(),
    renderScaleMode: renderScale.mode(),
    renderScaleChanges: renderScale.changes().length,
    chunkBacklog: chunkBudget.backlog(),
  }),
  renderScale,
  frameStats,
  atlasStats,
  /* For the perf spec: every atlas texture array against its strip, byte
   * for byte (sync readbacks, slow, never in play). */
  verifyAtlasArrays: () => noa.rendering.getScene().materials.flatMap((m) => {
    const p = m.pluginManager?._plugins?.find?.(x => x._atlasTextureArray)
    return p && m.diffuseTexture ? [{ mat: m.name, ...verifyStrip(m.diffuseTexture, p._atlasTextureArray) }] : []
  }),
  travel,
  /* Camera, fade, pause and last-frame snapshot; also sent with /bug. */
  renderState: () => renderWatchdog.state(),
  renderWatchdog,
  autoReport,
  titles,
  // `fluids` is exposed for the same reason `move` is: the test suite asserts
  // measured swim speeds and breath durations, and both need to know which
  // fluid the player is actually registering as in.
  fluids, chunkBudget, mobs, food,
  inventory, survival, move, sky, menu, chat, inputLock, perspective,
  skinMaterial, sounds, particles, drops, weather, underwater,
  /*
   * The rendering-group table and the depth-policy writer, exposed so
   * 80-nametag-order.spec.js can arm the clear on the nametag's group by hand
   * -- the exact line heldItem.js used to ship -- watch the name punch through
   * a mountain, and then prove that ANY installer's policy call puts it back.
   * That is the assertion that makes the fix independent of install order, and
   * it cannot be written from outside the page.
   */
  renderOrder,
  // The layer-remap animation driver. A spec that wants to prove a texture is
  // MOVING has to be able to stop it, which is what `setPaused` is for.
  terrainAnim,
  /*
   * The viewmodel and the extrusion counters, for the console and the test
   * suite. `held` was not exposed before because nothing outside main.js
   * needed it; asserting that a tool is actually drawn needs to reach the
   * meshes, and `itemModelStats` is how a test proves the geometry cache is
   * real rather than rebuilt every frame.
   */
  held, itemModelStats,
  // The one arm swing both views share, so a spec can time it (test/134).
  swing,
  /*
   * Signs, for builds and for the test suite. `setSignText` is the call a
   * build makes to label a plot; `signTextStats` is how a spec proves the
   * per-sign cost is a vertex buffer and not a texture -- it reports ONE
   * atlas however many signs are in the world, which is the claim.
   */
  signs: { setSignText, clearSignText, signTextStats, signTextAt },
  /*
   * Paintings, for the console and for the suite. `registerPainting` rather
   * than `hangPainting` is what is exposed here: hangPainting takes a
   * STAMPER and is a build-time call, and a spec has a live world and world
   * coordinates rather than a plot.
   */
  paintings: { hangPainting, registerPainting, clearPainting, paintingAt, paintingStats,
    resetPaintings, paintingTextureBytes },
  /*
   * The edit screen, for the console and for the test suite. A spec cannot
   * type into a screen it cannot find, and `editingAt`/`lines` are how it
   * asserts WHICH sign has the keyboard rather than that a div is visible.
   */
  signScreen,
  /*
   * The two views of the non-cube box table, for the test suite. Exposed
   * because the BEHAVIOUR they produce cannot always tell them apart: a spec
   * that proved "you walk through a sign" by dropping a player on one passed
   * unchanged when signs were taken OUT of PASS_THROUGH_SHAPES, which makes
   * it evidence and not an assertion. Asking the table directly is the only
   * check that discriminates.
   */
  shapes: { shapeBoxesFor, targetShapeBoxesFor },
  /*
   * Buckets, for the console and for the test suite: `ray` is the fluid pick
   * on its own, which is how a spec proves flowing water is refused without
   * owning a bucket, and fill/pour are the two actions with the input layer
   * taken out of the way.
   */
  buckets,
  /*
   * The debug screen, for the console and for the test suite. `sample()` is
   * the numbers BEFORE they are formatted, which is how a spec asserts that
   * the position is live rather than that a div exists.
   */
  debug,
  /* Identity and the saved world, for the console and test/61-62. */
  account, persist, profile,
  authority, gamemode, commands, interaction, flight: movement.flight,
  /*
   * Status effects, for the console and for the test suite. The specs measure
   * against vanilla's numbers -- a Speed I walk speed, a Regeneration
   * interval -- and every one of those needs to hand an effect to an entity
   * without typing a command, which is what `give` is here for.
   */
  effects, effectSwirl,
  /*
   * The bottles. `potions.applyPotion` and `potions.drinkNow` are the two
   * seams a spec measures a duration through without waiting 1.6 real seconds
   * per potion, and `potions.throwSplash` / `potions.splashed` are the same
   * for the thrown half.
   */
  potions, potionData,
  /* The icon row, so a spec can assert which ROW an effect landed in --
     something a screenshot of two coloured squares cannot report. */
  effectHud: hud?.effects ?? null,
  /*
   * The container screens and the creative picker's tab rules, for the
   * console and for the test suite. `creative` is the RULES -- which tab
   * claims a key, what nothing claims, what a click on the list does -- all
   * of which are pure and answerable without opening anything;
   * `inventoryScreen.creative` is the open screen's state. Two different
   * questions, so two different handles.
   */
  inventoryScreen,
  creative: {
    TABS: creativeTabs, CATEGORY_TABS: creativeCategoryTabs, PICKER_ITEMS: pickerItems,
    tabItems, ruleFor: creativeRuleFor, listClick: creativeListClick,
    uncategorised: uncategorisedItems, blocksWithoutEntry,
    // The Search tab's own matcher, which is pure and is the only way a spec
    // can assert "typing swiftness finds all six bottles" without a keyboard.
    searchItems,
  },
  /*
   * Identity and the agent, for the console and for the test suite. `roster`
   * is the only way to ask who anyone is; `aiEvan.session.transcript` is the
   * Anthropic message array the loop actually built, which is how a spec
   * proves the rename went through a TOOL CALL rather than through a regex
   * in a chat handler.
   */
  roster, aiEvan, LOCAL_ID, EVAN_ID,
  // The tour: the guide that takes visitors to places (src/tour.js).
  guide, useBrain, evanLeaves,
  // His mind and its POI directory (src/evanMind).
  evanMind, evanPois, registerPoiProvider,
  /*
   * A GETTER, and it has to be. This used to be a frozen `[x, y, z]` written
   * at boot; he has a physics body now, so the constant would go stale the
   * first time he fell an inch and wrong the first time he walked. The name
   * stays because it is what everything already asks for, and the question it
   * answers -- where is Evan standing -- is the same one.
   */
  get EVAN_POS() { return aiEvan.position },
  EVAN_DROP,
  // Key -> item id, for the console and for the test suite. Item ids above
  // ITEM_BASE are positional, so anything outside this module that wants an
  // iron pickaxe has to ask rather than hardcode 1040-something.
  itemId, itemName,
  /*
   * The drop tables, for the console and for the test suite. `dropFor` is pure
   * and returns a distribution, so a spec can assert "lapis ore drops 4 to 9
   * lapis" outright instead of breaking ten thousand blocks and squinting at a
   * histogram; `roll` takes its generator, so a scripted one makes a 10% flint
   * deterministic. `unmapped` is every block no drop rule claims, which should
   * always be empty.
   */
  loot: { dropFor, roll: rollDrops, unmapped: unmappedDrops },
  // What actually loaded: size, palette, origin, and any palette key with no
  // block in blocks.js (which should always be empty).
  //
  // A GETTER now, not a value. It used to be `terrainInfo()` evaluated once
  // here, which was true for as long as there was one world; with a second
  // dimension a frozen snapshot would go on reporting the overworld's palette
  // from inside the Nether -- a debug handle that lies is worse than one that
  // is missing. A getter and not a function so that every existing reader
  // (`game.terrain.originX`) keeps working unchanged.
  get terrain() { return terrainInfo() },
  /*
   * The dimension switcher, for the console and for the test suite. `enter`
   * is the whole feature; `active`, `islandDimension` and `worldName` are the
   * three pieces of state that must agree, exposed separately so a spec can
   * catch them disagreeing rather than take dimensions.js's word for it.
   */
  dimensions, vista,
  /*
   * The generator itself, for the console and the test suite.
   *
   * Deliberately NOT the same question as noa.getBlock: that reads the live
   * voxel array and answers 0 for any chunk that is not currently loaded,
   * which in a world 250 blocks tall is most of it. This answers what the
   * world IS at a coordinate, resident or not, mined or not.
   */
  //
  // FLOORED, because a coordinate is a POINT and a voxel query about a point
  // means the voxel containing it -- which is what `noa.getBlock` does one
  // paragraph up, and what this quietly did not. It answered `undefined` for
  // a fractional y, and `undefined !== 0` is true, so "is there something
  // solid here" came back YES for a coordinate in mid-air. That surfaced the
  // moment Evan got a physics body: noa nudges every entity 0.002 off a
  // voxel boundary when it rebases the world origin, so his feet stopped
  // being at exactly 136 after the player had travelled, and a spec asserting
  // air at his feet started reporting him buried in the floor.
  voxelAt: (x, y, z) => getVoxelID(Math.floor(x), Math.floor(y), Math.floor(z), ids),
  /*
   * key -> engine block id, and the inverse. Exposed because a spec that wants
   * to know what it is standing on can otherwise only assert a NUMBER, and the
   * numbers are positional -- they change whenever blocks.js gains an entry,
   * which turns a real assertion into a landmine for whoever adds a block.
   * Doubly so across dimensions, where the same palette INDEX means different
   * things in each patch.
   */
  ids,
  blockKey: (id) => BLOCK_TYPES.find(b => ids[b.key] === id)?.key ?? 'air',
}

/*
 * Dev only: the LIVE instance of any src module, for specs that read or
 * mutate module state from page.evaluate (`await window.__src('blocks.js')`).
 *
 * A bare `import('/src/blocks.js')` from the page is not that. Once a dev
 * server has seen a file change, vite serves the game's copy as
 * `/src/blocks.js?t=<edit time>`, and the bare URL is a SECOND module with its
 * own state; a spec that mutates it tests nothing. The glob's loaders are
 * rewritten in the same pass as this file's static imports, so they carry
 * the same `?t=` the game's do. test/00-live-modules.spec.js keeps bare
 * imports out of the suite. The DEV branch is dropped from production builds.
 */
if (import.meta.env.DEV) {
  const srcModules = import.meta.glob(['./**/*.js', '!./**/*.generated.js'])
  window.__src = (path) => {
    const load = srcModules[`./${path}`]
    if (!load) throw new Error(`window.__src: no module src/${path}`)
    return load()
  }
}

// Phones only; a no-op on desktop. See src/mobileUi.js.
window.game.mobileUi = installMobileUi(window.game)

// The title screen over the booting world; `?play` skips it. src/titleScreen.js.
window.game.title = installTitleScreen(noa, { inputLock, menu, held, persist })

/*
 * Touch controls (src/touch): movement, looking, breaking and using.
 * Lazy-loaded behind touchUi.js's phone test so desktop never fetches them.
 */
if (TOUCH_UI) {
  import('./touch/index.js').then((m) => m.installTouch(noa, {
    inputLock, chat, aiEvan, mobs, flight: movement.flight, haptic: window.game.mobileUi?.haptic,
    // What a held finger USES rather than breaks with: eating and drinking.
    holdUses: () => {
      const s = inventory.selectedStack()
      return !!s && (!!foodOf(s.id) || potions.potionOf(s)?.form === 'drink')
    },
  }))
}

/*
 * DEV CONVENIENCE, AND MEANT TO BE DELETED.
 *
 * Evan asked to spawn with operator and creative while he is terraforming --
 * "will switch this back eventually". This is the whole of it: one flag, one
 * block, no defaults touched.
 *
 * Deliberately a boot-time REQUEST rather than a change to DEFAULT_GAMEMODE or
 * to authority's initial `operator`. Three reasons:
 *
 *   - It goes through the real paths. `requestOp` still checks the passphrase
 *     and `requestGamemode` still goes through the grant, so nothing here
 *     bypasses the trust boundary -- it just knocks on the door with the key.
 *     The day the authority is a server, this line stops working on its own,
 *     which is exactly what should happen.
 *   - Defaults are load-bearing. `DEFAULT_GAMEMODE` is 'adventure' because
 *     that is what a STRANGER gets, and a dozen specs assert the front door
 *     from it -- the guest command list, what a visitor may place, whether a
 *     portal can be lit. Changing it to flatter the owner would quietly
 *     rewrite what every visitor experiences.
 *   - Reverting is deleting this block, not hunting for a constant someone
 *     changed in a file that had other reasons to change.
 *
 * Tests are unaffected: resetWorld() in the spec helpers ops, sets gamerules
 * and deops on the way out, and /deop drops you to adventure -- so every spec
 * normalises past this before its first assertion.
 */
const DEV_SPAWN_AS_OPERATOR = true

/*
 * ...but never under automation, and that is not a hack to dodge red tests.
 *
 * The suite drives the real page, and two specs legitimately assert the FRONT
 * DOOR: that you arrive as a non-operator (`operator status survives a reload`
 * needs a before-and-after), and that fall damage applies (creative turns it
 * off). Granting privilege at boot does not break those tests, it changes the
 * thing they exist to check. A visitor is still a guest; only this browser is
 * not, and a driven browser is not this browser.
 *
 * `navigator.webdriver` is the standard signal every automation stack sets,
 * rather than sniffing for Playwright specifically.
 */
if (DEV_SPAWN_AS_OPERATOR && !navigator.webdriver) {
  await authority.requestOp(OP_PASSPHRASE)
  await authority.requestGamemode('creative')
}
