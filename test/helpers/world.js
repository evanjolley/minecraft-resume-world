/*
 * The world driver. Everything the throwaway scripts kept re-deriving.
 *
 * Design rule throughout: NO fixed sleeps for readiness. Every wait polls a
 * condition the game itself publishes (noa exists / the body is at rest / this
 * voxel is non-zero). Durations that are genuinely durations -- "hold the key
 * for 500 ms" -- are measured INSIDE the page off the tick loop, so a slow
 * software-GL frame stretches the measurement window instead of corrupting it.
 */

/**
 * Grass under the spawn column. island.js still puts grass at SURFACE_Y - 1
 * and rests your feet at SURFACE_Y -- the relationship is unchanged, the
 * number moved, because the world is now a 128x128 patch of real Minecraft
 * terrain and its dark-forest floor at the spawn column sits at y=135 rather
 * than at sea level.
 */
export const SURFACE_Y = 136
// Standing eye height, MC.EYE_HEIGHT in src/physics.js.
const MC_EYE = 1.62

/*
 * WHERE resetWorld PUTS THE PLAYER: the world origin, again.
 *
 * It was the south end of the road for one day, while the eight-stage
 * timeline WAS the overworld. The timeline moved to its own world
 * (`claude-opus-5-1`, see src/dimensions.js) and the default is bare
 * superflat again, so spawn went back to (0.5, 0.5) -- which is what almost
 * every spec in this suite is written against, and why the move back is
 * smaller than the move out was.
 *
 * Duplicated from src/island.js rather than imported, like the block ids and
 * the passphrase below and for the same reason: if somebody moves spawn,
 * these tests should FAIL rather than quietly follow it. test/01-world.spec.js
 * reads the real value out of src/island.js's WORLDS and asserts the game
 * agrees.
 *
 * NOT the built world's spawn. A spec that wants to stand on the road has to
 * enter claude-opus-5-1 first, and test/70-builds.spec.js and
 * test/71-parkour.spec.js do exactly that.
 */
export const SPAWN = [0.5, SURFACE_Y + 1, 11.5]   // the hub: src/poi.js HUB

/**
 * World bounds, in world coordinates, mirroring island.js. The overworld is a
 * 288 x 400 patch with origin 144/16 (Sprint 1's survey; it was 256 square at
 * 128/16), so x is symmetric (-144..143, spawn in the middle) and z is NOT
 * (-16..383, spawn sixteen blocks in from the north edge with the whole walk
 * in front of it). The asymmetry is asserted in
 * test/25-orientation.spec.js because a stale mental model gets exactly this
 * wrong, and because these numbers and island.js's WORLDS row have to stay in
 * step.
 *
 * These were -87..40 / -56..71 while the overworld was 128 at origin 87/56.
 * THE NETHER IS STILL THAT PATCH, so any spec probing the Nether's edges
 * wants those numbers and not these.
 */
export const MIN_X = -64
export const MAX_X = 63
export const MIN_Z = -64
export const MAX_Z = 63

/*
 * A column with grass at SURFACE_Y - 1 and NOTHING above it, four blocks west
 * of spawn.
 *
 * Every "teleport up and fall" test drops down this column, so all it has to
 * be is grass at the same height as spawn with clear sky over it.
 *
 * THE ARGUMENT FOR THIS COLUMN HAS COLLAPSED INTO NOTHING, and that is the
 * honest note to leave. It was the spawn column until the world was an
 * imported dark forest and leaves hung over it; then world (-4.5, 0.5) until
 * the plot table handed that column to stage 4 and a building went up on it;
 * then patch (72, 122), out in a margin test/70-builds.spec.js asserts is
 * empty, because a drop column inside somebody's roof is a spec that fails
 * for a reason that has nothing to do with what it was testing.
 *
 * It is (-4.5, 0.5) because that is near spawn, which keeps the fall inside
 * chunks a booted world has already meshed, and because the landscape keeps
 * a SPAWN_CLEAR circle round spawn (src/builds/path.js) flat at plot level
 * with nothing standing in it -- the property this column needs, now held
 * on purpose rather than by the world being empty.
 */
export const DROP_X = -8.5
export const DROP_Z = 0.5

/** Block ids, mirroring blocks.js. Duplicated on purpose: if someone
 *  renumbers the table, these tests should fail rather than follow along. */
export const ID = {
  air: 0, grass: 1, dirt: 2, stone: 3, cobblestone: 4, planks: 5, bedrock: 6,
  // The invisible wall around the patch. Last id in the table.
  barrier: 638,
}

/**
 * The OP passphrase, duplicated from src/authority.js for the same reason the
 * block ids above are: if someone changes it, these tests should fail loudly
 * rather than silently follow along. It is not a secret -- authority.js says
 * at length why not.
 */
export const OP_PASSPHRASE = 'diamond-pickaxe'

/*
 * Every game rule resetWorld has to put back. Vanilla defaults are all true.
 *
 * DERIVED FROM THE LIVE TABLE, never listed here. This used to be the literal
 * ['doDaylightCycle', 'fallDamage', 'naturalRegeneration'], which is the
 * contents of the static GAMERULES object in authority.js and NOT the contents
 * of the table at runtime: weather.js:101 registers `doWeatherCycle` when it
 * installs. So reset never put doWeatherCycle back, and a weather spec that
 * failed between disabling it and re-enabling it leaked a frozen weather clock
 * into every spec that followed -- a cross-spec failure whose cause is three
 * files away from the spec that reports it.
 *
 * The other duplicated constants in this file (block ids, the OP passphrase)
 * are duplicated ON PURPOSE, so that a renumber breaks the tests loudly. This
 * one is the opposite case: a NEW rule must be picked up silently, because
 * forgetting to add it here fails as pollution rather than as a red test.
 * That asymmetry is why this one reads the table and those ones do not.
 */
const gameruleNames = (page) =>
  page.evaluate(() => window.game.authority.gameruleNames())

/*
 * Heading in noa is measured so that direction = (sin h, cos h).
 *
 * The cardinal halves of these names USED TO SAY the opposite on X --
 * `eastPlusX` and `westMinusX` -- which was a leftover from when the terrain
 * asset was a mirror image of the Minecraft world it came from. It is not any
 * more (scripts/terrain/extract.mjs, MIRROR_X), and in this engine +X is west:
 * Babylon's scene is left-handed, so facing +Z puts +X on your RIGHT, and
 * Minecraft facing south puts west on your right. Measured in
 * test/25-orientation.spec.js rather than asserted in a comment.
 */
export const HEADING = {
  southPlusZ: 0,
  westPlusX: Math.PI / 2,
  northMinusZ: Math.PI,
  eastMinusX: -Math.PI / 2,
}

/*
 * How long a "tap" holds a key.
 *
 * noa ticks at 30 Hz and its input system is POLLED: receivesInputs copies
 * inputs.state into the movement component once per tick. A keydown+keyup
 * that both land inside one 33 ms tick is therefore invisible -- the engine
 * never sees jump=true. page.keyboard.press() is that fast, so every tap in
 * this suite is an explicit down/wait/up instead.
 *
 * (The double-tap sprint detector is the exception: it hangs off the keydown
 * EVENT rather than the polled state, which is the whole reason it works.)
 */
const TAP_MS = 80

/** Every key this suite ever holds down. reset() releases all of them. */
const ALL_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ControlLeft']

/*
 * THE STUB BRAIN, ASKED FOR BY NAME. AI Evan's default is the memory brain,
 * which falls back to the stub when there is no API (src/main.js, WHICH
 * BRAIN). Under plain vite dev that fallback alone would land on the stub,
 * but only because apiEnabled() is false: run the suite with VITE_WORLD_API=1
 * against a `wrangler dev` holding a real key and the default would talk to a
 * model, which is neither free nor repeatable. Naming the stub in the URL
 * keeps every spec on the deterministic brain however the server is set up,
 * and costs no request. Specs that want the memory route still route
 * /api/evan and call game.useBrain('evan'), which wins over this. `typing=off`
 * makes his lines post at once (src/npc.js, TYPING): specs check what he says.
 * `play` skips the title screen (src/titleScreen.js), which a visitor clicks
 * through; test/170-title-screen.spec.js covers it.
 */
export const BOOT_URL = '/?brain=stub&typing=off&play'

/**
 * Boot a page to a genuinely playable world.
 *
 * Three gates, in order, because each can pass while the next is still false:
 *   1. window.noa / window.game exist  (the module graph evaluated -- which
 *      now also means the terrain asset has been fetched and decoded, because
 *      main.js awaits that before it constructs the Engine)
 *   2. chunks around spawn are meshed  (getBlock lies with 0 for an unloaded
 *      chunk, so "is this voxel solid" is also the load check)
 *   3. the player body is at rest      (it spawns 2 blocks up and falls)
 */
export async function bootWorld(page) {
  await muteHmr(page)
  await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
  return waitForWorld(page)
}

/**
 * The three gates on their own, so a test that RELOADS the page can wait the
 * same way instead of re-deriving them. Persistence tests need exactly this:
 * localStorage only proves anything across a real navigation.
 */
export async function waitForWorld(page, { deploy = false } = {}) {
  await page.waitForFunction(() => !!(window.noa && window.game), null,
    { timeout: 30_000, polling: 100 })
  /* The deploy build (154-mobile-perf serves dist/) has no __src, and the
   * specs that boot it never ask for one. */
  // Specs reach src modules through window.__src (src/main.js), never a bare
  // import('/src/...'), which a long-lived dev server can answer with a second,
  // stale module instance. Without the hook every such spec would fail on a
  // TypeError far from the cause, so say it here once.
  if (!deploy && !await page.evaluate(() => typeof window.__src === 'function')) {
    throw new Error('window.__src is missing: the suite needs a vite DEV server (see src/main.js)')
  }

  await page.waitForFunction(([y, maxX]) => {
    const g = window.noa.getBlock.bind(window.noa)
    /*
     * The ground under spawn, a column 20 blocks out on the far diagonal, and
     * the invisible wall 41 blocks west. Three probes rather than one because
     * noa loads chunks in a box and the corners of that box land last.
     *
     * The wall probe is MAX_X + 1 rather than MIN_X - 1, which is a change of
     * sign and not of intent. The patch's long side swapped ends when the
     * terrain asset stopped being mirrored in X, so MIN_X - 1 is now 88 blocks
     * out instead of 41 -- and a boot gate that waits on a chunk near the edge
     * of noa's load range is a boot gate that hangs the day the range changes.
     * MAX_X + 1 is the same 41 blocks the original probed.
     *
     * The old gate also probed the BEDROCK FLOOR at y=0, which cannot work any
     * more and is worth saying why: the world is 250 blocks tall now, bedrock
     * is at y=-64, and noa's chunkAddDistance is [4, 3] -- three chunks of 32
     * is 96 blocks, so standing at y=136 the floor is not merely unmeshed, it
     * is permanently out of range. Any test that wants to read bedrock has to
     * go there.
     */
    return g(0, y, 0) !== 0 && g(-20, y - 2, -20) !== 0 && g(maxX + 1, y, 0) !== 0
  }, [SURFACE_Y - 1, MAX_X], { timeout: 45_000, polling: 100 })

  await page.waitForFunction(() => {
    const noa = window.noa
    return noa.ents.getPhysics(noa.playerEntity).body.atRestY() < 0
  }, null, { timeout: 30_000, polling: 50 })

  await enableScriptedCamera(page)
  await installVoxelRecorder(page)
  await installSprintWatch(page)
  await page.evaluate(() => document.getElementById('game').focus())
  return page
}

/**
 * Record every voxel a test writes, so resetWorld can put them back.
 *
 * WHY this exists when `terrain.keep` already does: `terrain.keep` is opt-in,
 * and the six known cross-spec failures in this suite are all a spec that
 * forgot it. A spec cannot forget this one. The `terrain` fixture stays --
 * it undoes at the END of the test that made the mess, which is where a
 * screenshot taken by the NEXT test in the same file wants it -- and this is
 * the net underneath it. By the time reset runs, anything `terrain.keep`
 * already restored reads as unchanged here and costs a comparison.
 *
 * `noa.setBlock` is the single funnel: src/authority.js:13 says nothing in
 * the game writes a voxel behind it, and five modules in src/ already wrap it
 * the same way (blockMeshes, fluids, paintingArt, signText). This wrap is
 * installed LAST, so it sees every write including the ones those layers make
 * on their own account -- a flowing fluid's spread, a painting's backing.
 *
 * Keyed by worldName, because a voxel written in the Nether is not a voxel in
 * the overworld and restoring it by coordinate alone would punch a hole in a
 * world that never had one.
 */
function installVoxelRecorder(page) {
  return page.evaluate(() => {
    if (window.__voxelLog) return
    const noa = window.noa
    const log = new Map()
    window.__voxelLog = log
    // A flag rather than uninstalling: resetWorld's own restore writes go
    // through this same wrapper, and recording them would refill the map with
    // the values we just put back.
    window.__voxelLogOff = false
    const inner = noa.setBlock.bind(noa)
    noa.setBlock = (id, x, y, z) => {
      if (window.__voxelLogOff) return inner(id, x, y, z)
      const key = `${noa.worldName}|${x}|${y}|${z}`
      const prev = noa.getBlock(x, y, z)
      const out = inner(id, x, y, z)
      /*
       * RECORD ONLY WHAT ACTUALLY CHANGED, and this is the whole safety of
       * the thing.
       *
       * `noa.getBlock` answers 0 for a chunk that is not resident, and
       * `noa.setBlock` into one is a silent no-op. Recording the read alone
       * therefore files "this coordinate used to be air" about terrain nobody
       * could see, and the restore later writes that air into solid ground
       * once the chunk has loaded -- which is a hole punched by the thing
       * whose job is to fill them. Comparing the voxel before and after the
       * write costs one more read and reports the truth: a dropped write
       * changes nothing and is not recorded, and neither is a write of the id
       * that was already there.
       *
       * It also survives the five src/ wrappers underneath this one, which
       * are free to store something other than the id they were handed.
       * "Different afterwards" is true of those; "equals the id I passed" is
       * not.
       *
       * FIRST change only: the original is what we want back, not the
       * second-to-last state a test passed through.
       */
      if (noa.getBlock(x, y, z) !== prev && !log.has(key)) log.set(key, prev)
      return out
    }
  })
}

/*
 * `window.__sprintMaybe`: false only when the sprint latch in src/physics.js
 * is PROVABLY off, so resetWorld can skip the tick it used to spend on it.
 *
 * physics.js sets `sprinting` in exactly two places, a forward keydown (the
 * double tap) and a tick that sees sprint+forward held, and clears it on any
 * tick that sees forward released. So: a forward or sprint keydown sets the
 * flag, and a tick that sees forward released clears it. Inputs only change
 * between ticks, so this tick listener and the physics tick read the same
 * `forward`, and flag false implies latch false. Not exposed by the game
 * (physics returns isSprinting, main.js does not publish it), hence derived.
 */
function installSprintWatch(page) {
  return page.evaluate(() => {
    if (window.__sprintWatch) return
    window.__sprintWatch = true
    const noa = window.noa
    window.__sprintMaybe = true
    const on = () => { window.__sprintMaybe = true }
    noa.inputs.down.on('forward', on)
    noa.inputs.down.on('sprint', on)
    noa.on('tick', () => { if (!noa.inputs.state.forward) window.__sprintMaybe = false })
  })
}

/**
 * Put back every voxel written since the last reset, and report how many were
 * still wrong -- which is the count of blocks a spec leaked.
 *
 * Restored in REVERSE insertion order for the same reason the `terrain`
 * fixture unwinds its snapshots in reverse: two tests that touched the same
 * coordinate have to be undone newest-first or the older original loses.
 */
function restoreVoxels(page) {
  return page.evaluate(() => {
    const noa = window.noa
    const log = window.__voxelLog
    if (!log) return 0
    const world = noa.worldName
    let leaked = 0
    window.__voxelLogOff = true
    try {
      for (const [key, id] of [...log].reverse()) {
        const [w, x, y, z] = key.split('|')
        // Another world's edits are dropped rather than applied here: changing
        // worldName re-requests every chunk from the generator (see
        // src/dimensions.js), so they are already gone.
        if (w !== world) continue
        const [a, b, c] = [+x, +y, +z]
        if (noa.getBlock(a, b, c) === id) continue
        leaked++
        noa.setBlock(id, a, b, c)
      }
    } finally {
      window.__voxelLogOff = false
      log.clear()
    }
    return leaked
  })
}

/** Reload and wait it out. The whole point is that the module graph is rebuilt
 *  from scratch, so anything that survives came out of storage. */
export async function reloadWorld(page) {
  await page.reload({ waitUntil: 'domcontentloaded' })
  return waitForWorld(page)
}

/*
 * Cut Vite's HMR socket before the page loads.
 *
 * Several agents edit src/ while this suite runs, and every save pushes an
 * HMR update that full-reloads the page mid-test -- which reads as
 * "Execution context was destroyed" or, worse, as `window.noa is undefined`
 * halfway through a physics measurement. That is not a flaky test, it is a
 * different build being measured, and no retry count fixes it.
 *
 * The handler deliberately never calls connectToServer, so the page gets a
 * socket that opens and stays silent instead of a connection error the error
 * collector would then have to whitelist. Scoped to the dev server's own
 * origin so a future multiplayer socket still works.
 */
function muteHmr(page) {
  return page.routeWebSocket(/^wss?:\/\/localhost:\d+\//, () => {})
}

/*
 * THE camera gotcha, wrapped once so nobody rediscovers it.
 *
 * noa recomputes the camera direction vector only inside
 * applyInputsToCamera(), which multiplies sensitivity by
 * sensitivityMultOutsidePointerlock (default 0) when there is no pointer lock
 * -- and returns early at 0. Headless never has pointer lock, so without this
 * every write to camera.pitch is real but invisible: getDirection() keeps
 * returning the old vector and raycasts still target whatever was under the
 * crosshair at load.
 */
async function enableScriptedCamera(page) {
  await page.evaluate(() => { window.noa.camera.sensitivityMultOutsidePointerlock = 1 })
}

/**
 * Point the camera. Pitch is POSITIVE looking down (noa's convention).
 * Waits for one render so getDirection() has been recomputed before any
 * caller reads noa.targetedBlock.
 */
export async function look(page, { heading = 0, pitch = 0 } = {}) {
  await page.evaluate(([h, p]) => {
    const c = window.noa.camera
    // Any mouse the test moved (inventory clicks) has left dx/dy queued, and
    // applyInputsToCamera would add it on top of the heading we just set.
    window.noa.inputs.pointerState.dx = 0
    window.noa.inputs.pointerState.dy = 0
    c.heading = ((h % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
    c.pitch = p
  }, [heading, pitch])
  // Frames first, then ticks: applyInputsToCamera runs on RENDER and is what
  // recomputes the direction vector, while updateBlockTargets raycasts along
  // that vector on the next TICK. Waiting only on ticks reads a stale target.
  await waitFrames(page, 2)
  await waitTicks(page, 2)
}

/** Wait for n engine ticks. The unit the game actually runs in. */
/**
 * Every piece of chunk work finished: noa's request and mesh queues, block
 * light's sliced flood, and the sliced mesh passes that keep a chunk's old
 * mesh on screen until its new one is lit (src/chunkBudget.js `settled`).
 * Checking noa's mesh queues alone races the other two: a reading taken in
 * that gap sees the previous mesh, and which one depends on test order.
 */
export const worldSettled = (page, timeout = 30_000) =>
  page.evaluate((t) => window.noa.world.settled({ timeout: t }), timeout)

/**
 * Wait for `ms` of GAME time: the sum of the dt noa hands each tick. Under
 * load noa runs catch-up ticks in a burst, so wall-clock sleeps and
 * performance.now() windows drift against what the physics actually did.
 */
export function waitGameMs(page, ms) {
  return page.evaluate((want) => new Promise((resolve) => {
    let t = 0
    const fn = (dt) => { t += dt; if (t >= want) { window.noa.off('tick', fn); resolve() } }
    window.noa.on('tick', fn)
  }), ms)
}

/**
 * Every chunk overlapping the box is in noa's store and not disposed. A
 * setBlock or fill into a chunk that is not resident is silently lost, so a
 * rig built before its chunks arrive is a rig that is not there.
 */
export function waitForResident(page, min, max, timeout = 20_000) {
  return page.waitForFunction(([a, b]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    for (let i = Math.floor(a[0] / CS); i <= Math.floor(b[0] / CS); i++) {
      for (let j = Math.floor(a[1] / CS); j <= Math.floor(b[1] / CS); j++) {
        for (let k = Math.floor(a[2] / CS); k <= Math.floor(b[2] / CS); k++) {
          const c = w._storage.getChunkByIndexes(i, j, k)
          if (!c || c.isDisposed) return false
        }
      }
    }
    return true
  }, [min, max], { timeout, polling: 50 })
}

export function waitTicks(page, n = 1) {
  return page.evaluate((count) => new Promise((resolve) => {
    let left = count
    const off = () => window.noa.off('tick', fn)
    const fn = () => { if (--left <= 0) { off(); resolve() } }
    window.noa.on('tick', fn)
  }), n)
}

/**
 * Wait until a value read from the page stops moving: `read(page)` returns a
 * number or an array of numbers, and it has to hold within `eps` for `ticks`
 * engine ticks in a row. Replaces "sleep long enough for the ease to finish".
 *
 * NOT TAUTOLOGICAL for an eased value. The wait only says the value stopped,
 * the caller still asserts WHERE it stopped, so an ease that plateaus at the
 * wrong number fails exactly as it did after a fixed sleep.
 *
 * `changedFrom`: the value it must first move away from. Without it a read
 * taken before the key press reaches a tick looks settled at the old value.
 */
export async function waitSettled(page, read, {
  eps = 1e-3, ticks = 4, timeout = 10_000, changedFrom,
} = {}) {
  const flat = (v) => [v].flat()
  const near = (a, b) => flat(a).every((x, i) => Math.abs(x - flat(b)[i]) <= eps)
  const end = Date.now() + timeout
  let moved = changedFrom === undefined
  let last = await read(page), still = 0
  while (Date.now() < end) {
    await waitTicks(page, 1)
    const v = await read(page)
    if (!moved) { moved = !near(v, changedFrom); last = v; continue }
    still = near(v, last) ? still + 1 : 0
    last = v
    if (still >= ticks) return v
  }
  throw new Error(`waitSettled: still moving after ${timeout}ms (last ${JSON.stringify(last)})`)
}

/** Wait until noa has no chunk left to request, generate or mesh, then two frames. */
export async function waitForChunksIdle(page, timeout = 20_000) {
  await page.waitForFunction(() => {
    const w = window.noa.world
    return ['_chunksToRequest', '_chunksPending', '_chunksToMesh', '_chunksToMeshFirst']
      .every((q) => (w[q]?.count?.() ?? 0) === 0)
  }, null, { timeout, polling: 50 })
  await waitFrames(page, 2)
}

/** Wait for n whole rendered frames -- for anything that only updates on render. */
export function waitFrames(page, n = 1) {
  return page.evaluate((count) => new Promise((resolve) => {
    let left = count
    const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step))
    requestAnimationFrame(step)
  }), n)
}

/**
 * Put the world back to a known state between tests.
 *
 * This is the price of sharing one booted page: booting costs ~8 s under
 * software GL, and 30 tests x 8 s is a suite nobody runs.
 *
 * THE CONTRACT, in the order it runs. Anything global a test can reach is
 * listed here, and the rule for adding to it is that state which leaks
 * invisibly must be DERIVED rather than enumerated -- see gameruleNames,
 * which exists because a hardcoded list of three rules silently missed
 * `doWeatherCycle` for as long as weather has existed.
 *
 *   held keys and mouse buttons   the open inventory screen
 *   the world you are standing in (leaveWorld)
 *   every voxel any test wrote    (installVoxelRecorder / restoreVoxels)
 *   op, every gamerule, weather, game mode
 *   chat, the pause menu, the F3 overlay and its two sub-toggles
 *   health/hunger/fall tracking, inventory, carried stack, dropped items
 *   the fluid queue AND the fluid engine's on switch
 *   status effects, the terrain animation's pause flag, furnace contents
 *   position, velocity, camera, pointer state and the lock retry loop,
 *   time of day, cloud drift,
 *   perspective
 *
 * Flight, no-clip and gravityMultiplier are restored transitively: /deop
 * drops you to adventure, and gamemode.js hands the new capability row to
 * flight.setAbilities, which cancels a flight and puts gravity back. Worth
 * knowing, because it means the deop line is load-bearing for physics and
 * not only for privilege.
 *
 * STILL NOT RESTORED, and each is a live handoff rather than an oversight:
 * `weather.rainLevel` fades over five seconds instead of snapping (no seam
 * in src/weather.js), NPC state, and paintings.
 */
export async function resetWorld(page, { home = 'overworld' } = {}) {
  for (const k of ALL_KEYS) await page.keyboard.up(k).catch(() => {})
  await page.mouse.up({ button: 'left' }).catch(() => {})
  await page.mouse.up({ button: 'right' }).catch(() => {})

  // Escape closes the inventory (inventory.js owns that keydown). Sent as a
  // real key because that is the only path that exists -- there is no
  // programmatic close exposed on window.game.
  if (await page.evaluate(() => window.game.inventory.open)) {
    await page.keyboard.press('Escape')
  }

  /*
   * HOME, first, because everything below it is measured in a world.
   *
   * This used to be every spec's own job via `leaveWorld` in an afterEach,
   * and three specs -- 01-world, 85-millard-north, 91-biomes -- either never
   * wrote one or skipped it on a failed assertion, which is what left
   * test/51-worlds.spec.js standing in the archive asserting the overworld.
   * An afterEach cannot be the contract here: a failing test skips it, and
   * the whole reason reset runs BEFORE rather than after is that teardown
   * that only runs on success is not teardown.
   *
   * Free when you are already home -- one property read -- and it has to be,
   * since it runs before all ~900 tests in the suite.
   *
   * `home` (the `homeWorld` fixture option) lets a describe that lives in
   * another world stay there between its tests instead of paying a ~5 s
   * leave-and-enter per test. Everything below still runs, in that world, so
   * nothing but the dimension carries over from the test before.
   */
  /*
   * The pointer-lock retry loop. Closing any screen starts menu.js's
   * requestLockPersistently, which re-asks for the lock every 150 ms for up
   * to ~2.1 s -- and headless WebKit never grants it, so a loop started by
   * the last test of one spec is still asking during the first test of the
   * next. 83-sign-edit's Escape test installs a fake pointer lock that
   * grants 20 ms after a request; a leaked request landing just after the
   * sign screen released the lock gave it back ("the edit screen kept the
   * mouse captured", full WebKit run 2026-12-29). Same module instance as
   * main.js's, the way spawnFor is imported below.
   */
  await page.evaluate(async () => (await window.__src('menu.js')).cancelPersistentLock?.())
    .catch(() => {})
  /* The climb's run (mode, checkpoint) is in localStorage; a fresh visitor
   * has none (src/climbRun.js). */
  await page.evaluate(() => window.game.climb?._reset?.()).catch(() => {})

  if (home === 'overworld') await leaveWorld(page)
  else if (await page.evaluate(() => window.game.dimensions.active) !== home) {
    await leaveWorld(page)
    await enterWorld(page, home)
  }

  /*
   * Every voxel any test wrote, back where it was. See installVoxelRecorder.
   * Before the player is repositioned, so a spec that left a pillar under
   * spawn does not get to catch the next player on the way down.
   */
  await restoreVoxels(page)

  /*
   * Privilege, game mode and game rules, back to what a stranger gets.
   *
   * All three are page-lifetime state that outlives a test: OP is in
   * localStorage, the mode is in the authority's closure, and the rules are a
   * module singleton. A creative flyer leaking into the next spec would break
   * it in a way that reads as a physics bug.
   *
   * Op first, because only an operator can put any of it back -- and /deop
   * drops you to adventure on its way out, which is why the mode is not set
   * explicitly here.
   */
  await page.evaluate(async ([pass, rules]) => {
    const a = window.game.authority
    await a.requestOp(pass)
    for (const rule of rules) await a.requestGamerule(rule, 'true')
    /*
     * Weather, which is op-gated and therefore has to happen inside this
     * window. A duration is passed rather than letting `/weather clear`
     * sample RAIN_DELAY, because a sampled 10-to-150 minute countdown is a
     * suite that rains on somebody eventually and nobody can reproduce it.
     * 180000 ticks is the top of vanilla's own range.
     *
     * KNOWN GAP, deliberate: this clears the weather STATE. `rainLevel` fades
     * over five seconds rather than snapping, so a spec that runs immediately
     * after a thunderstorm spec still sees a fraction of a storm on screen.
     * Closing it needs a seam in src/weather.js that does not exist -- see
     * the handoff note in the commit.
     */
    await a.requestWeather('clear', 180000)
    await a.requestDeop()
  }, [OP_PASSPHRASE, await gameruleNames(page)])

  await page.evaluate((spawn) => {
    const { noa, game } = window
    if (game.chat.isOpen) game.chat.close()
    // A full scrollback trims a line per line added, which freezes every
    // count-based chat wait (21, 112, 113) once earlier files filled it.
    game.chat.clearMessages?.()
    if (game.menu.isOpen) game.menu.close()

    game.survival.clearFallTracking()
    game.survival.reset()

    /*
     * Reach. 90-sign-crispness sets blockTestDistance to 0 so no outline is
     * drawn in its pictures, and nothing put it back: every spec after it
     * targeted nothing until a page reload, which is how 97-painting-outline
     * failed at the same index in every full run. Captured on the first
     * reset of a page, which runs before any test can have touched it.
     */
    window.__bootReach ??= noa.blockTestDistance
    noa.blockTestDistance = window.__bootReach

    const inv = game.inventory
    inv.slots.fill(null)
    /*
     * And the containers this reset predates. A helmet 35-item-affordances
     * equips stayed on for the rest of the run and took 6% off every hit,
     * which is how 79-effects' poison floor read 0.24 instead of 1 only in
     * full runs. Optional for worlds built before these existed.
     */
    inv.armor?.fill(null)
    inv.offhand?.fill(null)
    inv.craft?.cells?.fill(null)
    inv.carried = null
    inv.refreshResult?.()
    inv.selected = 0
    inv.emitChange()

    /*
     * Dropped items are page-lifetime world state, same as the game mode: one
     * left lying on the floor gets picked up by the NEXT spec's player the
     * moment they walk, and reads there as an inventory that filled itself.
     * Emptying the live array is the whole reset -- the meshes are pooled per
     * item type and are meant to outlive it.
     */
    game.drops.list.length = 0

    /*
     * Scheduled fluid updates, for exactly the reason dropped items are
     * cleared above -- and this one is newer and bites harder.
     *
     * Until fluids flowed, a pool a spec left behind was inert: the terrain
     * fixture put the voxels back and that was the whole of it. A flowing
     * fluid also leaves a QUEUE, and that queue keeps running after the undo
     * restores the blocks, so the next spec's pool spreads on a schedule the
     * previous spec set. It reads as a flake because it only appears when one
     * fluid spec follows another, and `30-water-entry` passes 18/18 alone.
     *
     * Optional-chained on purpose: this helper boots worlds built from older
     * commits during a bisect, and a missing seam should not take the harness
     * down with it.
     */
    game.fluids?.flow?.reset?.()

    /*
     * Status effects, for exactly the reason the fluid queue above is cleared.
     * They are page-lifetime state on an entity that survives a reset --
     * infinite ones survive it forever -- and Speed II leaking into the next
     * spec would break a movement measurement three files away from the spec
     * that set it. Optional-chained like its neighbours so the harness still
     * boots worlds from before effects.js existed.
     */
    game.effects?.clearAll?.()

    /*
     * Mobs. Natural spawning is off under automation (src/mobs.js), so any
     * here were summoned by a spec, and a cow left standing at spawn is a
     * body the next spec's block placement is refused against.
     */
    game.mobs?.clear?.()

    /*
     * The fluid engine RUNNING, not merely empty.
     *
     * `flow.reset()` above drops the queue; this drops the off switch. Six
     * specs (41, 46, 57, 62, and the two that wrote their own teardown
     * because of them) call `setEnabled(false)` to freeze a pour they want to
     * photograph, and three of them never turn it back on -- 62 turns it on
     * inside the body of its LAST test, which is a re-enable that a failure
     * anywhere above skips. Everything downstream then measures a fluid
     * simulation that is not running and reads it as "water does not spread".
     */
    game.fluids?.flow?.setEnabled?.(true)

    /*
     * The layer-remap animation, for the same reason: a spec that wants to
     * prove a texture MOVED has to stop it to get two comparable frames, and
     * a paused animation handed to the next spec makes "this texture moves"
     * false without making anything red in the file that paused it.
     */
    game.terrainAnim?.setPaused?.(false)

    /*
     * Furnaces are a side table keyed by POSITION, so the terrain fixture
     * putting a furnace block back does not put its contents back -- and a
     * furnace that is still burning goes on advancing on its own tick.
     * test/42-furnace.spec.js clears them before its own tests and never
     * after; test/45-buckets.spec.js clears them defensively, which is the
     * tell that 42 leaks.
     */
    game.inventory?.furnaces?.clear?.()

    /*
     * The F3 overlay. Closing it is also what turns chunk borders and
     * hitboxes off (src/debugScreen.js), so this is three toggles, and two of
     * them put extra geometry in the scene -- which is exactly the input to
     * the vertex-count and photograph assertions that half this suite makes.
     */
    if (game.debug?.isOpen) game.debug.toggle()

    /*
     * Skipped when the body is ALREADY where this would put it: at spawn,
     * still, and resting on the ground. Resetting it then only clears
     * `resting`, which costs a physics tick to come back (settleOnGround
     * below), and before ~1,170 tests that tick was most of the reset.
     * A body that died is not at rest (see below), so it never skips.
     */
    const body = noa.ents.getPhysics(noa.playerEntity).body
    const pos = noa.ents.getPosition(noa.playerEntity)
    const still = pos[0] === spawn[0] && pos[1] === spawn[1] && pos[2] === spawn[2]
      && body.velocity.every((v) => v === 0) && body.resting[1] < 0
    if (!still) {
      noa.ents.setPosition(noa.playerEntity, spawn)
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      /*
       * Awake, and not resting on whatever it last touched. A body that died
       * was frozen with zero gravity, and the physics engine sleeps a body
       * with no gravity until something wakes it; placed exactly on the grass
       * below, it would never move and never report touching ground. The old
       * 2-block drop woke it by accident.
       */
      body.resting[0] = body.resting[1] = body.resting[2] = 0
    }
    body.applyImpulse([0, 0, 0])

    noa.camera.heading = 0
    noa.camera.pitch = 0
    noa.camera.sensitivityMultOutsidePointerlock = 1
    noa.inputs.pointerState.dx = 0
    noa.inputs.pointerState.dy = 0

    // Deterministic noon. Without it the sky colour, the sun position and
    // every screenshot drift with wall-clock time between runs.
    game.sky.setTime(6000)
    // ...and the clouds, which drift on their own clock and are in the same
    // screenshots. Optional for worlds built before the seam.
    game.sky.clouds?.resetDrift?.()
    /*
     * ON the grass, not two blocks over it. SPAWN's +2 is where a teleport
     * lands safely, and from there every reset spent a 2-block fall, about
     * 0.3 s of game time, waiting in settleOnGround below. Before ~900 tests
     * that was the largest single cost of resetting. The fall also hid other
     * state settling, which the eye-height wait below now waits for by name.
     */
  }, home === 'overworld' ? [SPAWN[0], SURFACE_Y, SPAWN[2]]
    // The world's own spawn, the one dimensions.enter would have put you at.
    : await page.evaluate(async (n) => (await window.__src('island.js')).spawnFor(n), home))

  /*
   * First person, again.
   *
   * Third person draws the player model and the nametag INTO THE FRAME, which
   * every screenshot assertion in the suite is written against the absence
   * of. src/perspective.js publishes a getter and no setter, so the only way
   * back is the key a player would press -- three at most, since F5 cycles
   * three modes. Guarded by the getter rather than pressed blindly so the
   * common case (already first person) costs one property read.
   */
  for (let i = 0; i < 3; i++) {
    if (await page.evaluate(() => window.game.perspective.isFirstPerson)) break
    await page.keyboard.press('F5')
    await waitFrames(page, 2)
  }

  /*
   * On the ground, and the sprint latch off. Sprint latches until a tick sees
   * `forward` released; this used to be a flat waitTicks(2) before every
   * test (about 53 of a 67 ms reset). Now it waits for the tick only when
   * one is needed: the body was moved above, or __sprintMaybe (see
   * installSprintWatch) cannot prove the latch is off. Checked right after a
   * tick, in the page, so there is no polling interval on top. The watch is
   * installed here too (a no-op after the first) for pages that booted
   * without waitForWorld.
   */
  await installSprintWatch(page)
  await page.evaluate(() => new Promise((resolve) => {
    const noa = window.noa
    const ok = () => noa.ents.getPhysics(noa.playerEntity).body.atRestY() < 0 && window.__sprintMaybe === false
    if (ok()) return resolve()
    const end = performance.now() + 10_000
    const fn = () => {
      if (ok() || performance.now() > end) { noa.off('tick', fn); resolve() }
    }
    noa.on('tick', fn)
  }))
  await settleOnGround(page)
  /*
   * The eye eases back from a sneak over about 0.3 s (physics.js, rate 14/s).
   * The 2-block fall this reset used to make covered that by accident; now it
   * is waited for, and only when a previous spec actually crouched.
   */
  await page.waitForFunction((eye) => Math.abs(window.noa.ents
    .getState(window.noa.camera.cameraTarget, 'followsEntity').offset[1] - eye) < 0.001,
  MC_EYE, { timeout: 5_000, polling: 'raf' })
}

/** Poll until the body is resting on terrain again after a teleport. */
export async function settleOnGround(page, timeout = 10_000) {
  /*
   * Wake the body first. voxel-physics-engine puts a body to sleep after ten
   * still ticks with gravity off, and a sleeping body is never iterated, so
   * its `resting` flags are never written. A spec that parks the player with
   * gravityMultiplier 0 while it builds (20-slope-jump) and then hands
   * gravity back left a body hovering 0.002 above stone, asleep, reading
   * atRestY() === 0 forever. A zero impulse is the public way to wake it.
   */
  await page.evaluate(() => {
    window.noa.ents.getPhysics(window.noa.playerEntity).body.applyImpulse([0, 0, 0])
  })
  return page.waitForFunction(() => {
    const noa = window.noa
    return noa.ents.getPhysics(noa.playerEntity).body.atRestY() < 0
  }, null, { timeout, polling: 20 })
}

/* ---------------- world / player readers ---------------- */

export const getBlock = (page, x, y, z) =>
  page.evaluate(([a, b, c]) => window.noa.getBlock(a, b, c), [x, y, z])

export const setBlock = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => window.noa.setBlock(i, a, b, c), [id, x, y, z])

export const position = (page) =>
  page.evaluate(() => [...window.noa.ents.getPositionData(window.noa.playerEntity).position])

export const teleport = async (page, x, y, z) => {
  await page.evaluate(([a, b, c]) => {
    const noa = window.noa
    noa.ents.setPosition(noa.playerEntity, [a, b, c])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.game.survival.clearFallTracking()
  }, [x, y, z])
  await waitTicks(page, 2)
}

/** Eye height: noa points the camera at a follower entity, so this is where
 *  the sneak crouch actually shows up. */
/**
 * The ground speed the current gear settles at, in blocks/second.
 *
 * `move.maxSpeed` itself is set slightly above Minecraft's number so that
 * noa's drag brings the player down onto it, so this divides that back out.
 */
export const gearSpeed = (page) => page.evaluate(async () => {
  const { landSpeed } = await window.__src('physics.js')
  const { noa, game: { move } } = window
  const { body } = noa.ents.getPhysics(noa.playerEntity)
  return move.maxSpeed / landSpeed(noa, body, move, 1)
})

export const eyeHeight = (page) =>
  page.evaluate(() => window.noa.ents
    .getState(window.noa.camera.cameraTarget, 'followsEntity').offset[1])

/** Vertical FOV in degrees. noa/Babylon store radians. */
export const fovDegrees = (page) =>
  page.evaluate(() => (window.noa.rendering.camera.fov * 180) / Math.PI)

/**
 * Snapshot a voxel box and hand back a restore function. Mining tests destroy
 * terrain, and the next test in the shared page inherits the hole.
 */
export async function snapshotRegion(page, [x0, y0, z0], [x1, y1, z1]) {
  const cells = await page.evaluate(([a, b, c, d, e, f]) => {
    const out = []
    for (let x = a; x <= d; x++)
      for (let y = b; y <= e; y++)
        for (let z = c; z <= f; z++) out.push([x, y, z, window.noa.getBlock(x, y, z)])
    return out
  }, [x0, y0, z0, x1, y1, z1])
  const world = await page.evaluate(() => window.game.dimensions?.active ?? null)

  return async () => {
    /*
     * Undo in the world the snapshot came from. A test that ends on the far
     * side of a portal (44-portals' trip to the nether) used to have its
     * overworld box "restored" into the nether's coordinates, leaving the lit
     * overworld portal standing for the next test's frame to collide with.
     */
    if (world && await page.evaluate(() => window.game.dimensions?.active ?? null) !== world) {
      await enterWorld(page, world)
    }
    await page.evaluate((list) => {
      for (const [x, y, z, id] of list) {
        if (window.noa.getBlock(x, y, z) !== id) window.noa.setBlock(id, x, y, z)
      }
    }, cells)
  }
}

/* ---------------- measurement ---------------- */

/**
 * Jump apex in blocks above the resting position.
 *
 * The sampler is armed BEFORE the key press and samples every tick, because
 * the apex is a single instant: polling from the test side over CDP would
 * sample maybe four times across a 0.5 s arc and miss it by centimetres.
 *
 * @param holdMs how long Space is held. The tapped-vs-held pair is the
 *        regression test for noa's Mario-style variable jump.
 */
export async function measureJumpApex(page, { holdMs = TAP_MS } = {}) {
  await armApexSampler(page)
  await tapKey(page, 'Space', holdMs)
  return readApex(page)
}

/** A key press the tick loop can actually see. See TAP_MS. */
export async function tapKey(page, code, ms = TAP_MS) {
  await page.keyboard.down(code)
  await page.waitForTimeout(ms)
  await page.keyboard.up(code)
}

/** Start recording. Split out so a test can press Space more than once
 *  (the air-jump case) inside a single measured arc. */
export function armApexSampler(page) {
  return page.evaluate(() => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body
    const y = () => noa.ents.getPositionData(noa.playerEntity).position[1]

    window.__apex = new Promise((resolve, reject) => {
      const start = y()
      let apex = start
      let leftGround = false
      let ticks = 0
      const fn = () => {
        const cur = y()
        if (cur > apex) apex = cur
        const airborne = body.atRestY() >= 0
        if (airborne) leftGround = true
        if (leftGround && !airborne) { noa.off('tick', fn); resolve(apex - start) }
        if (++ticks > 300) { noa.off('tick', fn); reject(new Error('never landed')) }
      }
      noa.on('tick', fn)
    })
  })
}

export async function readApex(page) {
  const apex = await page.evaluate(() => window.__apex)
  await settleOnGround(page)
  return apex
}

/**
 * Steady-state horizontal speed in blocks/second while `keys` are held.
 *
 * Two-phase on purpose: `warmupMs` burns the acceleration ramp (noa pushes
 * toward maxSpeed with a force, it does not snap), then displacement is
 * divided by the SIMULATED time the engine spent covering it.
 *
 * BOTH ENDPOINTS ARE READ INSIDE A TICK, which is half the trick and was the
 * first bug. noa runs its physics and THEN emits 'tick', so the end position
 * is a post-tick value. Reading the start position when the handler is armed
 * -- between ticks -- picks up the PREVIOUS tick's position, so the distance
 * covered up to one extra tick (33 ms) of travel that the elapsed time knew
 * nothing about. At sampleMs=700 that is up to 4.7% fast, random per run
 * depending where the arming moment fell in the tick cycle, against a 1.5%
 * tolerance. Measured: the error tracked (33.3 - phase)/elapsed with
 * correlation -1.000 across twelve samples, and the same sprint read 5.564 to
 * 5.820 b/s on one machine from one build.
 *
 * THE DENOMINATOR IS TICKS, NOT WALL CLOCK, which is the other half and was
 * the second bug. Dividing by performance.now() elapsed asks "how far did the
 * player get per second of the laptop's life", and the honest answer includes
 * every tick the engine failed to run. micro-game-shell issues ticks from a
 * setInterval and, when it falls more than maxTickTime behind, does
 * `lastTickStarted = now` and DISCARDS the backlog: simulated time is
 * permanently lost while wall clock keeps going. Run the other way, its
 * lookAhead can issue ticks slightly early, so the sample can also read fast.
 * Either way the reading moves and the game did not.
 *
 * Measured over 5 runs x 4 samples with both denominators logged side by side:
 * every wall-clock reading was exactly pertick x (ticks / expectedTicks), so
 * corr(tick shortfall, error) is -1 by construction and -1 in the data. The
 * wall-clock numbers ranged walk 4.249..4.311 and sprint 5.534..5.668; the
 * per-tick numbers were 4.2883 and 5.5747 in ALL FIVE runs, to four decimals.
 * The measurement noise was not noise, it was the shell's clock drift.
 *
 * This is safe only because noa's tick dt is FIXED. micro-game-shell calls
 * onTick(1000 / tickRate) -- a constant, never an observed delay -- and noa's
 * tick() scales it by timeScale before handing it to the physics step, which
 * is why timeScale is in the sum below. Verify that again before trusting
 * this if noa is ever upgraded; a variable-dt engine would need the engine to
 * publish its own accumulated sim time instead.
 *
 * Removed with it: a `healthy` guard plus a three-attempt retry, which
 * rejected windows where ticks came in under 85% of expected and re-rolled.
 * Its insight was right -- a stalled window measures the laptop, not the game
 * -- but it was a threshold guarding a broken ruler, and it only ever caught
 * the top 15% of an error that was continuous. A 1% shortfall sailed through
 * and read as 1% slow, which is what failed 2 runs in 5. Counting simulated
 * time makes the stall arithmetically irrelevant rather than merely rare, so
 * there is nothing left to retry.
 *
 * Rejected: widening TOL in the spec. The residual after this fix is a real
 * -0.664% on every ground speed, not noise, and physics.js now corrects it.
 */
export async function measureSpeed(page, keys, { warmupMs = 900, sampleMs = 700 } = {}) {
  for (const k of keys) await page.keyboard.down(k)
  try {
    await page.waitForTimeout(warmupMs)

    return await page.evaluate((ms) => new Promise((resolve) => {
      const noa = window.noa
      const p = () => noa.ents.getPositionData(noa.playerEntity).position
      // The window is a COUNT OF TICKS, so no clock is consulted at all --
      // sampleMs is just the caller's way of saying how long they want it.
      const want = Math.max(1, Math.round((ms / 1000) * noa.tickRate))
      const tickSecs = (1000 / noa.tickRate) * (noa.timeScale || 1) / 1000

      let x0 = 0, z0 = 0
      // -1 until the window opens. `ticks` then counts the intervals that
      // actually elapsed inside it -- the opening tick is the fencepost, not
      // an interval.
      let ticks = -1
      const fn = () => {
        if (ticks < 0) {
          const [x, , z] = p()
          x0 = x; z0 = z; ticks = 0
          return
        }
        if (++ticks < want) return
        noa.off('tick', fn)
        const [x1, , z1] = p()
        resolve(Math.hypot(x1 - x0, z1 - z0) / (ticks * tickSecs))
      }
      noa.on('tick', fn)
    }), sampleMs)
  } finally {
    for (const k of keys) await page.keyboard.up(k)
  }
}

/**
 * Rendered frames per second, counted in the page over a real window.
 *
 * requestAnimationFrame rather than noa's tick: the tick loop is fixed at
 * 30 Hz and will happily keep that rate while rendering dies, which is exactly
 * the failure this measures. Under swiftshader the absolute number is low and
 * machine-dependent, so callers should compare two measurements rather than
 * assert an absolute floor.
 */
export function measureFps(page, ms = 1500) {
  return page.evaluate((window_ms) => new Promise((resolve) => {
    let frames = 0
    const t0 = performance.now()
    const step = () => {
      const dt = performance.now() - t0
      if (dt >= window_ms) return resolve((frames * 1000) / dt)
      frames++
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }), ms)
}

/** Sky clock rate in Minecraft ticks per real second. */
export async function measureClockRate(page, sampleMs = 3000) {
  return page.evaluate((ms) => new Promise((resolve) => {
    const sky = window.game.sky
    const t0 = sky.getTime()
    const start = performance.now()
    setTimeout(() => {
      const elapsed = (performance.now() - start) / 1000
      // The clock wraps at 24000; the sample is far too short to wrap, but be
      // explicit rather than silently negative if someone lengthens it.
      let d = sky.getTime() - t0
      if (d < 0) d += 24000
      resolve(d / elapsed)
    }, ms)
  }), sampleMs)
}

/* ---------------- pointer ---------------- */

/**
 * Park the mouse over the middle of the canvas.
 *
 * Order matters and is the reason this is separate from `look`: a mouse MOVE
 * feeds noa's pointerState dx/dy, and with scripted camera control enabled
 * that dx is applied to the camera heading on the next render. So move the
 * mouse first, aim second.
 */
export async function centreMouse(page) {
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 2, height / 2)
}

/** Aim the crosshair, mouse parked, ready for a click. */
export async function aim(page, angles) {
  await centreMouse(page)
  await look(page, angles)
}

/** What the crosshair is currently on, or null. */
export const targetedBlock = (page) =>
  page.evaluate(() => {
    const t = window.noa.targetedBlock
    return t ? { position: [...t.position], adjacent: [...t.adjacent], blockID: t.blockID } : null
  })

/** Hold a mouse button for a real duration -- mining is a hold-to-break timer. */
export async function holdMouse(page, ms, button = 'left') {
  await page.mouse.down({ button })
  await page.waitForTimeout(ms)
  await page.mouse.up({ button })
  await waitTicks(page, 2)
}

/* ---------------- chat, commands and privilege ---------------- */

/**
 * Run a command the way a player does: press `/`, type it, press Enter.
 *
 * Deliberately NOT `chat.command(...)` or a direct authority call. The thing
 * under test is the whole path -- the capture-phase key handler, the parser,
 * the permission predicate, the authority and the message that comes back --
 * and every one of those has been broken at some point by a change that left
 * the underlying function working perfectly.
 *
 * @returns the chat lines the command produced: [{ kind, text }]
 */
export async function chatCommand(page, text) {
  const before = await markChat(page)

  await page.keyboard.press('Slash')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  // The slash is already in the box -- chat.js prefills it -- so type the rest.
  await page.keyboard.type(text.replace(/^\//, ''))
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })

  // Commands are async all the way down (authority.js returns promises), so a
  // granted request lands a microtask after Enter, not during it.
  await waitTicks(page, 2)

  return chatLinesSince(page, before)
}

/*
 * Chat lines added since `markChat`. NOT a line count: chat.js trims its log
 * to SCROLLBACK (100) lines, so once a long run has filled it, the count stops
 * growing and `slice(countBefore)` returns nothing however many lines arrived.
 * That made every chatCommand late in a full-suite run come back empty. So the
 * mark is the set of line ELEMENTS present before, and "new" means not in it.
 */
export const markChat = (page) => page.evaluate(() => {
  const key = `m${(window.__chatMarkSeq = (window.__chatMarkSeq || 0) + 1)}`
  ;(window.__chatMarks ||= {})[key] = new WeakSet(document.querySelectorAll('#chat-lines .chat-line'))
  return key
})

export const chatLinesSince = (page, key) => page.evaluate((k) => {
  const seen = window.__chatMarks?.[k]
  return [...document.querySelectorAll('#chat-lines .chat-line')]
    .filter(el => !seen?.has(el))
    .map(el => ({ kind: el.dataset.kind, text: el.textContent }))
}, key)

/** Every command the caller is allowed to see, which is what /help lists. */
export const visibleCommands = (page) =>
  page.evaluate(() => window.game.chat.visibleCommands)

/**
 * What the local player is currently called, formatted exactly as anything
 * that prints a name would print it -- team prefix included.
 *
 * READ, not pinned, and that is deliberate. The block ids and the OP
 * passphrase above are duplicated on purpose so a renumbering breaks this
 * suite instead of being silently followed; those are FIDELITY CONSTANTS,
 * facts about the world that the tests are asserting. A display name is not
 * one of them. It is world state -- it starts as `Guest`, an NPC can rename
 * you mid-session through a tool call, and a returning visitor loads a name
 * out of localStorage. A spec for `/kill` is asserting that the command
 * reports killing THE PLAYER; which player that is, is not its claim to make.
 * Hardcoding `'Evan'` here is what broke these four tests when the default
 * changed, so please do not "fix" this back into a string literal.
 *
 * This is not a tautology, because it is not the same read the command does:
 * the command formats a message and this reads the roster, so a command that
 * prints the wrong name still fails. (Verified by breaking one on purpose.)
 */
export const playerName = (page) =>
  page.evaluate(() => window.game.roster.displayNameOf(window.game.LOCAL_ID))

export const isOperator = (page) =>
  page.evaluate(() => window.game.authority.isOperator())

export const gamemode = (page) =>
  page.evaluate(() => window.game.authority.gamemode)

export const caps = (page) =>
  page.evaluate(() => window.game.authority.caps())

export const isFlying = (page) =>
  page.evaluate(() => window.game.flight.flying)

/** Setup, not assertion: op and switch modes without exercising the UI. */
export async function useGamemode(page, mode) {
  await page.evaluate(async ([pass, m]) => {
    const a = window.game.authority
    await a.requestOp(pass)
    await a.requestGamemode(m)
  }, [OP_PASSPHRASE, mode])
  await waitTicks(page, 2)
}

/** Setup: become an operator without going through /op. */
export const grantOp = (page) =>
  page.evaluate((pass) => window.game.authority.requestOp(pass), OP_PASSPHRASE)

/**
 * Minecraft's flight toggle: two jump presses inside 350 ms.
 *
 * Both taps have to be long enough for a 30 Hz tick to see them (see TAP_MS)
 * and the pair has to fit inside the double-tap window, which leaves very
 * little room -- this is the measurement, not a magic number.
 */
export async function doubleTapFly(page) {
  await tapKey(page, 'Space', 60)
  await page.waitForTimeout(40)
  await tapKey(page, 'Space', 60)
  await waitTicks(page, 2)
}

/* ---------------- test ground ---------------- */

/*
 * A flat pad, built in mid-air, for the tests that measure walking.
 *
 * WHY THIS EXISTS. The world used to be a hand-built island with a perfectly
 * level grass top, so "measure sprint speed over 1.6 seconds" could just be
 * done wherever the player happened to be standing. Real Minecraft terrain has
 * no such place: a scan of the whole 128x128 patch found exactly one flat
 * three-wide corridor longer than ten blocks, and it is made of packed ice at
 * the far edge of the map. Everything else steps, slopes, or has a tree in it.
 *
 * That is a fact about the world, not about the code under test. Sprint speed
 * is 5.612 b/s on flat ground in Minecraft and it must still be 5.612 b/s
 * here; what changed is that the suite now has to PROVIDE the flat ground
 * instead of assuming it. So these tests build their own, exactly as the
 * brief's "give the test the ground it needs rather than relax the assertion"
 * asks.
 *
 * WHY IN MID-AIR, at y=200, rather than levelling a patch of forest:
 *   - nothing is destroyed, so the restore is "set it all back to air" and
 *     cannot leave a scar if a test dies halfway
 *   - the terrain has trees in it; clearing a 40-block corridor through a dark
 *     forest is several hundred more setBlock calls and several more remeshes
 *   - the pad's own edge is a genuine ledge with a 200-block drop under it,
 *     which is what the sneak tests need now that the world has no rim
 *
 * y=200 is 23 above the highest terrain in the patch (y=177) and 64 above
 * spawn -- close enough that noa never evicts the spawn chunks while a test is
 * up there, which would cost a full re-mesh on the way back.
 */
export const PAD_Y = 200
export const PAD_Z = 0
/** The pad runs +X from here, which is the direction this world calls west.
 *  Start a walk at PAD_START and hold W; the camera is aimed for you. */
export const PAD_X0 = 0

/** The x of the pad's last block -- its far lip, and the ledge you can walk
 *  off. Two blocks of the pad run back the other way from PAD_X0 so you can
 *  back up before the run starts. */
export const padEdgeX = (length) => PAD_X0 + length - 1

/**
 * Build a `length` x 3 stone pad at y = PAD_Y - 1 with clear air over it, and
 * stand the player on the end it starts from.
 *
 * @returns a restore function that takes it all back to air.
 */
export async function usePad(page, { length = 44 } = {}) {
  await page.evaluate(([x0, y, z, len, stone]) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body

    /*
     * Order matters and this is the subtle part. noa.setBlock is a no-op on a
     * chunk that is not loaded, and chunks only load around the player -- so
     * the player has to be up here BEFORE the pad exists. Which means a moment
     * of standing on nothing, hence the gravity freeze (the same trick
     * respawn.js uses on a corpse, and for the same reason).
     */
    noa.ents.setPosition(noa.playerEntity, [x0 + 0.5, y, z + 0.5])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.__padGravity = body.gravityMultiplier
    body.gravityMultiplier = 0
  }, [PAD_X0, PAD_Y, PAD_Z, length, ID.stone])

  /*
   * Poll until a write STICKS. There is no public "is this chunk loaded" on
   * noa that is worth trusting here, and the thing we actually care about is
   * precisely whether setBlock takes -- so probe with the write itself.
   */
  await page.waitForFunction(([x0, y, z, stone]) => {
    window.noa.setBlock(stone, x0, y - 1, z)
    return window.noa.getBlock(x0, y - 1, z) === stone
  }, [PAD_X0, PAD_Y, PAD_Z, ID.stone], { timeout: 15_000, polling: 100 })

  await page.evaluate(([x0, y, z, len, stone]) => {
    const noa = window.noa
    for (let i = -2; i < len; i++) {
      for (let dz = -1; dz <= 1; dz++) {
        noa.setBlock(stone, x0 + i, y - 1, z + dz)
        for (let dy = 0; dy < 4; dy++) noa.setBlock(0, x0 + i, y + dy, z + dz)
      }
    }
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.gravityMultiplier = window.__padGravity ?? 1
    delete window.__padGravity
  }, [PAD_X0, PAD_Y, PAD_Z, length, ID.stone])

  await settleOnGround(page)
  await page.evaluate(() => window.game.survival.clearFallTracking())

  /*
   * Aim along the pad, because W walks wherever the camera looks. Without
   * this the default heading of 0 (south, +z) marches the player off the
   * three-block width inside one block, and the failure reads as a
   * mysteriously slow walk rather than as a fall.
   *
   * The pad runs +X, which this world calls WEST -- it read "east" until the
   * terrain stopped being mirrored in X and the cardinal names stopped being
   * mirrored with it. Nothing about the rig moved: it is built in mid-air at
   * y=200, clear of the terrain entirely, so which way it points was never
   * load-bearing and is not now.
   */
  await look(page, { heading: HEADING.westPlusX })

  return async () => {
    await page.evaluate(([x0, y, z, len]) => {
      const noa = window.noa
      for (let i = -2; i < len; i++) {
        for (let dz = -1; dz <= 1; dz++) noa.setBlock(0, x0 + i, y - 1, z + dz)
      }
    }, [PAD_X0, PAD_Y, PAD_Z, length])
  }
}

/**
 * The bottom layer of the world you are standing in, asked of the game.
 *
 * NOT A CONSTANT, and this is the third time that lesson has cost a spec. It
 * was y=0 on the old noise island, y=-64 on the imported patch, and it is
 * y=132 in the superflat -- four blocks under your feet -- which is how
 * `bedrock never breaks` turned into a 45-second timeout at b5e2255. There
 * are now THREE worlds with two different floors, switchable at runtime, so
 * any number written here is a number that is wrong in at least one of them.
 *
 * island.js publishes it on `game.terrain` (terrainInfo().yMin), which is per
 * world by construction because it is read off the loaded patch.
 */
const worldFloor = (page) => page.evaluate(() => window.game.terrain.yMin)

/*
 * Stand the player in a carved pocket on the world floor, on bedrock.
 *
 * Two specs want to punch bedrock, and doing it by mining down is 200 blocks
 * of holding a button. The trick is to carve a four-block pocket at the floor
 * and stand in it -- but the floor's depth is a property of the world (see
 * worldFloor), and reaching it is only a TRIP in some of them.
 *
 * WHY THE TELEPORT IS STILL HERE when the superflat's floor is four blocks
 * under spawn and needs no travel at all: an imported world's floor is 200
 * blocks down, permanently outside noa's vertical chunkAddDistance of 96, and
 * down there BOTH halves of the trick fail silently -- getBlock answers 0
 * (which the terrain fixture would then faithfully "restore" as air) and
 * setBlock is a no-op. Teleporting to a floor that is already loaded is
 * harmless; not teleporting to one that is not is a 45-second timeout. The
 * cheap half of the asymmetry is the one to keep.
 *
 * @param terrain the fixture, so the pocket is filled back in afterwards.
 * @returns the floor y, because every caller wants to assert about it.
 */
export async function standOnBedrock(page, terrain) {
  const floor = await worldFloor(page)

  await page.evaluate((f) => {
    const noa = window.noa
    noa.ents.setPosition(noa.playerEntity, [0.5, f + 9, 0.5])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    // Possibly embedded in solid rock for a moment. Gravity off so the body is
    // not fighting its way out of the stone while the chunks stream in.
    body.gravityMultiplier = 0
    window.game.survival.clearFallTracking()
  }, floor)

  await page.waitForFunction((f) => window.noa.getBlock(0, f, 0) !== 0,
    floor, { timeout: 45_000, polling: 100 })

  await terrain.keep([0, floor + 1, 0], [0, floor + 4, 0])
  for (let y = floor + 1; y <= floor + 4; y++) await setBlock(page, ID.air, 0, y, 0)

  await page.evaluate((f) => {
    const noa = window.noa
    noa.ents.setPosition(noa.playerEntity, [0.5, f + 1, 0.5])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    body.gravityMultiplier = 1
    window.game.survival.clearFallTracking()
  }, floor)
  await settleOnGround(page)
  return floor
}

/* ---------------- worlds ---------------- */

/**
 * The world the model built: eight stages down one road, a parkour course at
 * the end of it. `/world claude-opus-5-1`.
 *
 * NAMED HERE ONCE so that the specs which need to stand in it -- 70-builds,
 * 71-parkour, and the switching test in 01-world -- do not each carry the
 * string. Duplicated from src/dimensions.js rather than imported, like the
 * block ids and the passphrase above: importing dimensions.js into a node
 * test process drags Babylon in behind it, and a renamed world should fail
 * these tests loudly rather than have them follow it.
 *
 * THE SUFFIX IS A SERIES NUMBER, not a version. The next world a model builds
 * is -2; a different model starts its own count at 1. See the WORLDS table in
 * src/island.js.
 */
export const BUILT_WORLD = 'claude-opus-5-1'

/**
 * Go to a world and wait for its chunks to actually be there.
 *
 * THE WAIT IS THE POINT. A world change is two assignments and a promise that
 * resolves immediately; noa then invalidates every chunk and re-meshes them
 * over the following second or two (see the header of src/dimensions.js). A
 * spec that reads noa.getBlock on the next line reads the OLD world's cache,
 * which is the exact bug a world switch invites, so every caller gets the
 * settle for free rather than remembering it.
 *
 * Ticks AND frames, in that order: the chunk queue is drained on the tick and
 * the mesh is built for the render, and a spec that screenshots needs both.
 */
export async function enterWorld(page, name) {
  const res = await page.evaluate(n => window.game.dimensions.enter(n), name)
  /*
   * ALREADY THERE IS NOT A FAILURE, and this line is why it has to be said.
   *
   * `dimensions.enter` refuses a move to the world you are standing in, which
   * is right for a chat command and wrong for a helper whose job is "be in
   * this world when I return". Half a dozen specs open or close a test with
   * `enterWorld(page, 'overworld')` to come home, and the moment resetWorld
   * started bringing them home first, every one of those lines threw on a
   * post-condition that was already true.
   */
  if (!res.ok && /^Already in the /.test(res.error ?? '')) return res
  if (!res.ok) throw new Error(`enterWorld(${name}): ${res.error}`)
  await waitTicks(page, 20)
  await waitFrames(page, 10)
  /*
   * AND THE NEW WORLD'S CHUNKS HAVE LANDED. A dimension switch invalidates
   * every chunk and noa re-fills them over the following ticks; twenty ticks
   * covered that on Chromium, not on a loaded WebKit. A test that came home
   * through resetWorld and then wrote a block (44-portals' creative test,
   * straight after the nether trip) had its setBlock overwritten by a fill
   * that landed after it. Soft, because a world that never goes quite idle
   * is still a world to test in; the wait only has to outlast the refill.
   */
  await waitForChunksIdle(page, 15_000).catch(() => {})
  return res
}

/**
 * Put the world back.
 *
 * resetWorld CALLS THIS NOW, which is the change: it used to be every spec's
 * own afterEach, and an afterEach is skipped by the assertion failure that
 * most needs it. Specs may still call it mid-test -- coming home before a
 * second measurement is a thing a test body legitimately wants -- but they no
 * longer have to remember it at the end.
 *
 * A no-op when you are already home: one property read, which is what lets it
 * sit in front of every test in the suite.
 */
export async function leaveWorld(page) {
  if (await page.evaluate(() => window.game.dimensions.active) === 'overworld') return
  await enterWorld(page, 'overworld')
}
