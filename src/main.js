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
import { createSkinMaterial } from './playerModel.js'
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
import { itemName, itemId, dropFor, rollDrops, unmappedDrops, stackMax, item as itemDef, foodOf } from './items.js'
import { itemModelStats } from './itemModel.js'
import { installSounds } from './sounds.js'
import { installParticles } from './particles.js'
import { installWeather } from './weather.js'
import { installItemEntities } from './itemEntity.js'
import { installBeams } from './beam.js'
import { installBuckets } from './bucket.js'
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
import { installBlackScreen } from './blackScreen.js'
import { installFreezeLog } from './freezeLog.js'
import { installTickProfile } from './tickProfile.js'
import { installTitles, installTitleCommand } from './titles.js'
import { installDimensions, prepare as prepareDimension } from './dimensions.js'
import { installVista } from './vista.ts'
import { createRoster, GUEST_NAME } from './identity.js'
import { installNPC } from './npc.js'
import { installEvanPunch } from './evanPunch.js'
import { installDebugScreen } from './debugScreen.js'
import { createEvanTools, stubBackend, evanBackend, evanStatus, localVisitorId, LINES } from './aiEvan.js'
import { createPlaceGuide } from './tour.js'
import { navSolidAt } from './evanMind/navSolid.js'
import { createEvanMind } from './evanMind/index.js'
import { createPoiDirectory, registerPoiProvider } from './evanMind/poi.js'
import { hubPoiProvider } from './evanMind/hubPois.js'
import { createMotor } from './evanMind/motor.js'
import { heldTicketHeaders, warmTicket, warmTicketConfig } from './evanTicket.js'
import { createSession, apiEnabled } from './session.js'
import { createVisits, isNewDevice } from './visits.js'
import { loadSave, installPersistence, savedStart } from './persistence.js'
import { installProfile } from './profileScreen.js'
import { installMobileUi } from './mobileUi.js'
import { TOUCH_UI } from './touchUi.js'
import { installTitleScreen } from './titleScreen.js'

// getVoxelID is synchronous, so the hub is built before the Engine exists (behind this await).
const terrainT0 = performance.now()
/*
 * What you left behind, read alongside the terrain. The save is this
 * browser's IndexedDB (persistence.js), so nobody waits on the network here;
 * the guest session (session.js) is fetched in the background.
 */
// Read before the session writes its token: no saved identity means a new device (visits.js).
const newDevice = isNewDevice()
const session = createSession()
const [, loadedSave] = await Promise.all([prepareDimension('overworld'), loadSave()])
const sessionReady = session.start()
console.log(`terrain: ${JSON.stringify(terrainInfo())} in `
  + `${Math.round(performance.now() - terrainT0)}ms`)

const noa = new Engine({
  // Without this noa appends its own container to <body>, over the HUD.
  domElement: document.getElementById('game'),

  texturePath: '/textures/',

  // Minecraft's daytime sky.
  clearColor: [0.47, 0.655, 1.0],

  // noa's debug mode sets airJumps = 999 on the player; dev only. DEV is a build-time literal.
  debug: import.meta.env.DEV,
  showFPS: import.meta.env.DEV && !TOUCH_UI,

  chunkSize: 32,
  // 128 blocks across, 96 tall: the whole column so the underside never pops in.
  chunkAddDistance: [4, 3],
  chunkRemoveDistance: [6, 5],

  playerStart: savedStart(loadedSave, SPAWN),

  playerHeight: MC.PLAYER_HEIGHT,
  playerWidth: MC.PLAYER_WIDTH,

  // Minecraft steps 0.6 blocks; autostep would climb full blocks.
  playerAutoStep: false,

  useAO: true,
  AOmultipliers: [0.92, 0.8, 0.5],
  reverseAOmultiplier: 1.0,

  // Straight down. A tilted vector makes one side of every block brighter (see sky.js).
  lightVector: LIGHT_VECTOR,
  blockTestDistance: 5,
})
// Chunks above sort as nearer so floating roofs arrive before the ground under them (fewer sky light reworks).
noa.world.chunkSortingDistFn = (i, j, k) => i * i + k * k + j * j + 2 * j

// About 15 systems each add one listener; the default limit of 10 warns falsely.
noa.setMaxListeners?.(64)

// noa's doCanvasBugfix resizes the canvas on 12 frames (50 to 78 ms of buffer reallocs). Keep one toggle.
{
  const [canvasFix, ...others] = noa.listeners?.('beforeRender') ?? []
  if (canvasFix && others.length === 0) {
    noa.off('beforeRender', canvasFix)
    const once = () => { noa.off('beforeRender', once); canvasFix() }
    noa.on('beforeRender', once)
  }
}

patchNoaTerrainPlugin(noa.rendering.getScene())

const ids = registerBlocks(noa)

// Must follow registerBlocks directly: noa caches page materials on the first mesh.
const terrainAnim = installTerrainAnimation(noa)

// Position is load-bearing: meshChunk wraps nest in install order (docs/lighting.md section 9).
installBlockLight(noa, { ids })

// Before the first chunk request so the overlay is ready.
const persist = installPersistence(noa, {
  ids, getVoxelID, currentDimension, loaded: loadedSave,
})

// Forgetting setChunkData leaves the chunk missing with no error.
noa.world.on('worldDataNeeded', (id, data, x, y, z) => {
  fillChunk(data, x, y, z, ids)
  persist.overlayChunk(data, x, y, z)
  noa.world.setChunkData(id, data)
})

// frameStats first, so its beforeRender stamp runs before every other listener.
installFrameStats(noa)
const renderScale = installRenderScale(noa)
const chunkBudget = installChunkBudget(noa, { frameInterval: frameStats.interval })

noa.camera.zoomDistance = 0

// Heading 0 is south (+Z). Math.PI faces north, toward the guide.
noa.camera.heading = Math.PI

const LOCAL_ID = 'local'
const EVAN_ID = 'npc:evan'

const roster = createRoster()

roster.add({ id: LOCAL_ID, name: GUEST_NAME, local: true, persist: true })

// [Admin] is a chat rank only, never above his head. Dark red is vanilla dark_red (0xAA0000).
roster.add({
  id: EVAN_ID, name: 'Evan', kind: 'npc',
  prefix: { text: '[Admin] ', color: 0xaa0000 },
})

const move = installPhysics(noa)
installRenderLerp(noa, noa.playerEntity)

// Sensor built here, armed after survival (drowning needs survival).
const fluids = createFluids(noa, move)

// survival precedes installSpeedModes: no sprinting at 6 food or less. Its rules close over the later `authority`.
const inventory = createInventory()

// Armor before resistance, as LivingEntity.actuallyHurt. The other order is a silent buff.
const armorReduction = createArmorReduction(inventory)

const survival = createSurvival(noa, {
  allowDamage: (cause) => {
    if (!authority.caps().damage) return false
    if (cause === 'fall' && !authority.gamerule('fallDamage')) return false
    return true
  },
  allowRegen: () => authority.gamerule('naturalRegeneration'),
  damageReduction: (amount, cause) => armorReduction(amount, cause),
})

const movement = installSpeedModes(noa, move, survival, fluids)
installFluids(noa, { blockIds: ids, fluids, survival })

// Must run before noa meshes its first chunk: frozen materials never pick up a later fogMode.
const underwater = installUnderwater(noa, { fluids })

const skinMaterial = createSkinMaterial(noa, '/skins/default.png')
const inputLock = createInputLock(noa)

const swing = createSwing()


const sky = installSky(noa)
sky.setUnderwaterFog(() => {
  if (!underwater.submerged) return null
  const c = noa.rendering.getScene().fogColor
  return [c.r, c.g, c.b]
})
installHighlightStyle(noa)
const crack = installCrackOverlay(noa)
const held = installHeldItem(noa, inventory, skinMaterial, swing)

const perspective = installPerspective(noa, { skinMaterial, inputLock, inventory, swing, roster, flight: movement.flight })

const gamemode = installGamemode({ flight: movement.flight, perspective, held })

// movePlayer is ungated; /tp is gated in authority.js, arriving in a dimension is not.
let climbRun = null
const floorHold = installFloorHold(noa, {
  isFlying: () => movement.flight.flying, isDead: () => survival.dead,
})
const movePlayer = (x, y, z) => {
  noa.ents.setPosition(noa.playerEntity, [x, y, z])
  const body = noa.ents.getPhysics(noa.playerEntity).body
  body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  // Otherwise you are billed fall damage for the height you left.
  survival.clearFallTracking()
  floorHold.hold()
}

const authority = createAuthority({
  world: {
    // A getter: the name changes after set_player_name.
    get playerName() { return roster.displayNameOf(LOCAL_ID) },
    applyGamemode: (mode) => gamemode.apply(mode),
    // Commands place the default state, as vanilla's BlockStateArgument.
    setBlock: (id, x, y, z, opts) => (opts?.defaultState && noa.withDefaultState
      ? noa.withDefaultState(() => noa.setBlock(id, x, y, z))
      : noa.setBlock(id, x, y, z)),
    getBlock: (x, y, z) => noa.getBlock(x, y, z),
    entitiesInBox: (min, max) => entitiesInBox(noa, min, max),
    blockIsSolid: (id) => noa.registry.getBlockSolidity(id),
    getTime: () => sky.getTime(),
    setTime: (t) => sky.setTime(t),
    getDayTime: () => sky.dayTime,
    getGameTime: () => sky.gameTime,
    teleport: movePlayer,
    // Overflow drops at your feet, as vanilla's GiveCommand.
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
    playerEntity: () => noa.playerEntity,
  },
})

const entityAim = { targeted: () => false }
const interaction = installInteraction(noa, inventory,
  // Editing a sign is building, so it checks mayBuild; opening a chest is not.
  {
    crack, held, swing, inputLock, entityTargeted: () => entityAim.targeted(),
    useBlock: (id, pos) => useTravelSign(pos)
      || (climbRun?.use(pos) ?? false)
      || (authority.caps().mayBuild && usePart3Block(noa, id, pos))
      || openChest(id, pos)
      // HoeItem.useOn
      || (authority.caps().mayBuild && useHoe(noa, id, pos,
        itemDef(inventory.selectedStack()?.id)?.key, noa.targetedBlock?.normal))
      || (authority.caps().mayBuild && signScreen.open(...pos)),
  },
  authority)

noa.on('tick', () => { sky.setRunning(!!authority.gamerule('doDaylightCycle')) })

const dimensions = installDimensions(noa, { authority, teleport: movePlayer })

const vista = installVista(noa, { dimensions, sky })
const beams = installBeams(noa, { dimensions })

installHotbarControls(noa, inventory, inputLock)
const inventoryScreen = installInventoryScreen(noa, inventory, inputLock, gamemode)

// A solid block above keeps a chest shut (vanilla isChestBlockedAt, cats left out).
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
inventoryScreen.openChestAt = (pos) => openChest(noa.getBlock(...pos), pos)
installRespawn(noa, survival, inputLock, {
  playerName: () => roster.displayNameOf(LOCAL_ID), floorHold,
})
installHUD(noa, { inventory, survival })

const sounds = installSounds(noa, { interaction, movement, survival, fluids })
setPart6Sounds(sounds)

const travel = installTravel({ noa, dimensions, teleport: movePlayer, sounds,
  floorHold, flying: () => movement.flight.flying })
const tickProfile = installTickProfile(noa)
const renderWatchdog = installRenderWatchdog(noa, { travel, tickProfile })
const particles = installParticles(noa, { interaction, movement })
// After sounds (rain uses its AudioContext), before installCommands (registers doWeatherCycle).
const weather = installWeather(noa, { sky, authority, sounds })

const drops = installItemEntities(noa, { inventory, authority, sounds, inputLock })

// After drops: chest spill reuses drops.popResource.
const buckets = installBuckets(noa, { inventory, authority, inputLock })
installChestDrops(inventory.chests, authority, drops.popResource, isChestId)

const mobs = installMobs(noa, { ids, inventory, sounds, drops })
const food = installFood(noa, { inventory, survival, inputLock, authority, sounds })

// After drops, so a torch losing its wall drops via the decorated authority path.
installAttachment(noa, BLOCK_SUPPORT, (x, y, z) => {
  authority.requestBlockChange({ id: 0, position: [x, y, z], cause: 'break' })
}, SUPPORT_RULES)

// Last-but-one setBlock wrap: the id is final only after placement and attachment wraps.
installSignText(noa)

// Last setBlock wrap: teardown writes through the innermost setBlock so exactly one item drops.
installPaintingArt(noa)

const debug = installDebugScreen(noa, {
  particles, drops, inputLock,
  blockName: (id) => itemName(id),
})

const menu = installMenu(noa, { inputLock, inventory, inventoryScreen, sounds })

const chat = installChat(noa, {
  inputLock,
  speaker: () => roster.get(LOCAL_ID),
  send: (text) => {
    chat.addMessage({ text, from: roster.get(LOCAL_ID) })
    if (aiEvan.hear(text)) void visits.talked()
    evanMind.heard(text)
  },
  requestPointerLock: () => requestLockPersistently(noa),
  onOpen: () => warmChat(),
})

survival.onDeath((detail) => chat.announceDeath(roster.displayNameOf(LOCAL_ID), detail))

// From onBlockPlace, not setBlock, so builds and /setblock do not open the screen (vanilla SignItem).
const signScreen = installSignScreen(noa, {
  inputLock,
  requestPointerLock: () => requestLockPersistently(noa),
})
interaction.onBlockPlace(({ position }) => signScreen.open(...position, 'front'))

const commands = installCommands(chat, authority, {
  noa, playerName: () => roster.displayNameOf(LOCAL_ID), mobs, travel,
})

const titles = installTitles(noa)
installTitleCommand(chat, titles, {
  playerName: () => roster.displayNameOf(LOCAL_ID), isOperator: () => authority.isOperator(),
})

climbRun = installClimbRun(noa, {
  dimensions, travel, teleport: movePlayer, survival, floorHold,
  flying: () => movement.flight.flying, gamemode: () => authority.gamemode,
  titles, sounds, particles,
})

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

let resumedHere = false
const placeNow = () => travel.currentPlace?.() ?? poiOfDimension(noa.worldName)?.id ?? (noa.worldName === 'overworld' ? 'hub' : null)
const bugReport = installBugReport(chat, {
  visitorId: () => visitorId(),
  where: () => ({
    position: [...noa.entities.getPosition(noa.playerEntity)],
    dimension: noa.worldName, poi: placeNow(), gamemode: authority.gamemode,
  }),
  perf: () => ({ ...(window.game?.perfSummary?.() ?? quickPerf()), render: renderWatchdog.state() }),
})
const autoReport = installAutoReport(bugReport, { holdWhile: () => renderWatchdog.stalled() })
renderWatchdog.onRepair((kind, what) => autoReport.repair(kind, what))
// Sent at once, not on autoReport's timer: the stuck trip it reports was a page whose timers had stopped.
const travelStuck = { sent: false }
travel.onStuck((what) => {
  if (travelStuck.sent || !autoReport.enabled) return
  travelStuck.sent = true
  void bugReport.send(`[auto] travel stuck: ${what}`)
})
const blackScreen = installBlackScreen(noa, { watchdog: renderWatchdog, bug: bugReport })
const freezeLog = installFreezeLog({
  send: bugReport.send,
  probe: () => ({ world: noa.worldName, backlog: chunkBudget.backlog(), slowTicks: tickProfile.slowest(3) }),
  enabled: !navigator.webdriver || new URLSearchParams(location.search).get('freeze') === '1',
})

// An offset from spawn, not an address, so he stays by spawn in every world (npc.js).
const EVAN_XZ = [SPAWN[0] + 2, SPAWN[2] - 3]

// Leaves are not a floor, so the scan skips them (same as pickSpawn in scripts/build-terrain.mjs).
const LEAF_IDS = new Set(
  Object.entries(ids).filter(([key]) => key.endsWith('_leaves')).map(([, id]) => id))

const evanY = (() => {
  for (let y = SPAWN[1] + 4; y > SPAWN[1] - 8; y--) {
    const under = getVoxelID(Math.floor(EVAN_XZ[0]), y - 1, Math.floor(EVAN_XZ[1]), ids)
    if (under !== 0 && !LEAF_IDS.has(under)) return y
  }
  return SPAWN[1]
})()
const EVAN_DROP = [EVAN_XZ[0], evanY, EVAN_XZ[1]]

// Minecraft's compass, from noa's heading (direction = sin h, cos h).
const FACING = ['south', 'west', 'north', 'east']
const facingName = (heading) =>
  FACING[(Math.round(heading / (Math.PI / 2)) % 4 + 4) % 4]

const blockAt = (x, y, z) => getVoxelID(x, y, z, ids)

const visitorId = () => session.state.visitor ?? localVisitorId()
// One visit-count row per load, sent once the session has its id; a mock under automation (visits.js).
const visits = createVisits({ visitorId, newDevice, enabled: apiEnabled() || navigator.webdriver })
void visits.start(sessionReady)
travel.onTravel(({ to }) => { void visits.poi(to) })
// The memory brain is the default; a failed boot status check swaps in the stub silently. useBrain overrides it.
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
const useBrain = (name) => { brainChosen = true; brainIs = brainName(name); brain = BRAINS[brainIs]() }
const warmChat = () => { if (brainIs === 'evan') warmTicket(visitorId()) }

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

const TOOL_LINGER_MS = { walk_to: 1500, take_to_place: 8000 }
const aiEvan = installNPC(noa, {
  roster,
  id: EVAN_ID,
  position: EVAN_DROP,
  // The cape is a separate file for licensing (Mojang art); `--no-cape` builds without it.
  skin: '/skins/evan.png',
  cape: '/skins/evan-cape.png',
  chat,
  caps: authority.caps,
  script: { greet: LINES.greet },
  agent: {
    announce: { take_to_place: LINES.tourStart },
    backend: async (request) => {
      await bootCheck
      const reply = await brain(request)
      if (reply?.evan === 'left') setTimeout(() => aiEvan.afterSaid(evanLeaves), 0)
      for (const b of reply?.content ?? []) {
        if (b?.type === 'tool_use' && b.name === 'take_to_place') travel.prewarm(b.input?.place)
      }
      return reply
    },
    tools: createEvanTools({
      playerId: () => LOCAL_ID,
      setName: (id, name) => roster.setName(id, name),
      nameOf: (id) => roster.displayNameOf(id),
      walkTo: ({ x, z }) => evanMind.during('walk_to', () => aiEvan.walkTo([x, z]), { linger: TOOL_LINGER_MS.walk_to }),
      leadTo: (place, feature, opts) => evanMind.during('take_to_place', () => guide.leadTo(place, feature, opts), { linger: TOOL_LINGER_MS.take_to_place }),
      playerState: () => {
        const [x, y, z] = noa.ents.getPosition(noa.playerEntity)
        const target = noa.targetedBlock
        return {
          position: [x, y, z],
          facing: facingName(noa.camera.heading),
          lookingAt: target ? itemName(target.blockID) : null,
          distanceToEvan: Math.hypot(x - aiEvan.position[0], z - aiEvan.position[2]),
          yourName: roster.displayNameOf(LOCAL_ID),
          ...placeFacts(),
        }
      },
    }),
  },
})

const evanPunch = installEvanPunch(noa, { npc: aiEvan, survival, authority, inputLock, perspective, sounds, movement })
entityAim.targeted = evanPunch.targeted
chat.announceJoin(roster.displayNameOf(EVAN_ID))
chat.announceJoin(roster.displayNameOf(LOCAL_ID))
if (BOOT_BRAIN === 'evan') bootCheck = checkEvanAtBoot()

// Off under automation by default (older specs assume he stays put). `?mind=on|off` overrides.
const evanPois = createPoiDirectory({ spawn: () => SPAWN })
registerPoiProvider(hubPoiProvider({ travel, spawnFor }), { standing: true })
const liveBlockAt = (x, y, z) => {
  const chunk = noa.world._getChunkByCoords?.(x, y, z)
  return chunk ? noa.getBlock(x, y, z) : blockAt(x, y, z)
}
// Non-cube blocks count as walls; the registry alone calls them air.
const evanSolidAt = navSolidAt({ blockAt: liveBlockAt, isSolid: (id) => noa.registry.getBlockSolidity(id) })
const evanMind = createEvanMind({
  npc: aiEvan,
  playerPos: () => noa.ents.getPosition(noa.playerEntity),
  solidAt: evanSolidAt,
  fluidAt: (x, y, z) => noa.registry.getBlockFluidity(liveBlockAt(x, y, z)),
  pois: evanPois,
  planner: apiEnabled() ? 'remote' : 'local',
  plannerOptions: { visitorId, headers: heldTicketHeaders },
})
const guide = createPlaceGuide({
  npc: { get position() { return aiEvan.position }, walkTo: (xz, opts) => aiEvan.walkTo(xz, opts) },
  visitor: () => noa.ents.getPosition(noa.playerEntity),
  pois: evanPois,
  joinVisitor: () => evanMind.joinPlayer(),
  solidAt: evanSolidAt,
  fluidAt: (x, y, z) => noa.registry.getBlockFluidity(liveBlockAt(x, y, z)),
})
aiEvan.useMotor(createMotor({
  npc: aiEvan,
  solidAt: evanSolidAt,
  fluidAt: (x, y, z) => noa.registry.getBlockFluidity(liveBlockAt(x, y, z)),
}))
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

const { restored } = persist.attach({
  inventory, sky, authority, dimensions, teleport: movePlayer, spawn: SPAWN,
  playerEntity: () => noa.playerEntity, camera: noa.camera,
  placeOverride: () => climbRun?.savedPlace() ?? null,
})
if (!restored) {
  noa.camera.heading = HUB.facing * Math.PI / 180
  noa.camera.pitch = (HUB.pitch ?? 0) * Math.PI / 180
}
resumedHere = restored
travel.onTravel(() => { resumedHere = false })

const profile = installProfile({
  roster, localId: LOCAL_ID, session, persist, chat,
  menuButtons: document.getElementById('pause-buttons'),
})

if (!restored) {
  inventory.add(ids.planks, 64)
  inventory.add(ids.cobblestone, 64)
  inventory.add(ids.dirt, 32)
}

// Browsers grant pointer lock only from a user gesture.
const gameEl = document.getElementById('game')
gameEl.addEventListener('mousedown', () => {
  if (inputLock.anyScreenOpen()) return
  if (!noa.container.hasPointerLock) requestLockPersistently(noa)
})

// Keyboard events reach noa only through a focused container.
gameEl.focus()

// Browsers swallow Escape to exit pointer lock, so the pause menu hangs off lostPointerLock.
const SCREEN_CLOSE_GRACE_MS = 250

let wasLocked = false
noa.container.on('gainedPointerLock', () => { wasLocked = true })

noa.container.on('lostPointerLock', () => {
  // A failed lock request also fires this, so require a real locked to unlocked transition.
  if (!wasLocked) return
  wasLocked = false
  if (inputLock.anyScreenOpen()) return
  // Firefox may deliver Escape and exit lock, closing a screen first (docs/REPORTED.md #4).
  if (inputLock.screenClosedWithin(SCREEN_CLOSE_GRACE_MS)) return
  menu.open()
})

// Wait for the first render so the card never reveals an empty void.
noa.on('beforeRender', function dropLoadingCard() {
  noa.off('beforeRender', dropLoadingCard)
  document.getElementById('loading')?.classList.add('hidden')
})

window.noa = noa
window.game = {
  climb: climbRun,
  beams,
  floorHold,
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
  verifyAtlasArrays: () => noa.rendering.getScene().materials.flatMap((m) => {
    const p = m.pluginManager?._plugins?.find?.(x => x._atlasTextureArray)
    return p && m.diffuseTexture ? [{ mat: m.name, ...verifyStrip(m.diffuseTexture, p._atlasTextureArray) }] : []
  }),
  travel,
  renderState: () => renderWatchdog.state(),
  renderWatchdog,
  tickProfile,
  autoReport,
  blackScreen,
  freezeLog,
  titles,
  fluids, chunkBudget, mobs, food,
  inventory, survival, move, sky, menu, chat, inputLock, perspective,
  skinMaterial, sounds, particles, drops, weather, underwater,
  renderOrder,
  terrainAnim,
  held, itemModelStats,
  swing,
  signs: { setSignText, clearSignText, signTextStats, signTextAt },
  paintings: { hangPainting, registerPainting, clearPainting, paintingAt, paintingStats,
    resetPaintings, paintingTextureBytes },
  signScreen,
  shapes: { shapeBoxesFor, targetShapeBoxesFor },
  buckets,
  debug,
  session, persist, profile,
  authority, gamemode, commands, interaction, flight: movement.flight,
  inventoryScreen,
  creative: {
    TABS: creativeTabs, CATEGORY_TABS: creativeCategoryTabs, PICKER_ITEMS: pickerItems,
    tabItems, ruleFor: creativeRuleFor, listClick: creativeListClick,
    uncategorised: uncategorisedItems, blocksWithoutEntry,
    searchItems,
  },
  roster, aiEvan, evanPunch, LOCAL_ID, EVAN_ID,
  guide, useBrain, evanLeaves,
  evanMind, evanPois, registerPoiProvider,
  get EVAN_POS() { return aiEvan.position },
  EVAN_DROP,
  itemId, itemName,
  loot: { dropFor, roll: rollDrops, unmapped: unmappedDrops },
  get terrain() { return terrainInfo() },
  dimensions, vista,
  // Floored: a fractional y would answer undefined, which reads as solid.
  voxelAt: (x, y, z) => getVoxelID(Math.floor(x), Math.floor(y), Math.floor(z), ids),
  ids,
  blockKey: (id) => BLOCK_TYPES.find(b => ids[b.key] === id)?.key ?? 'air',
}

// Dev only. vite serves changed modules as ?t=..., so a bare import would be a second module instance.
if (import.meta.env.DEV) {
  const srcModules = import.meta.glob(['./**/*.js', '!./**/*.generated.js'])
  window.__src = (path) => {
    const load = srcModules[`./${path}`]
    if (!load) throw new Error(`window.__src: no module src/${path}`)
    return load()
  }
}

window.game.mobileUi = installMobileUi(window.game)

window.game.title = installTitleScreen(noa, { inputLock, menu, held, persist, onPlay: () => { void visits.entered() } })
// ?play skips the title, which is entering too.
if (!window.game.title.isOpen) void visits.entered()
window.game.visits = visits

if (TOUCH_UI) {
  import('./touch/index.js').then((m) => m.installTouch(noa, {
    inputLock, chat, aiEvan, flight: movement.flight, haptic: window.game.mobileUi?.haptic,
    holdUses: () => {
      const s = inventory.selectedStack()
      return !!s && !!foodOf(s.id)
    },
  }))
}

// Dev convenience, meant to be deleted. Goes through requestOp and the grant, not the defaults.
const DEV_SPAWN_AS_OPERATOR = true

// Never under automation: specs assert the guest front door.
if (DEV_SPAWN_AS_OPERATOR && !navigator.webdriver) {
  await authority.requestOp(OP_PASSPHRASE)
  await authority.requestGamemode('creative')
}
