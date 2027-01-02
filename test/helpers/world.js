// World driver for the suite. No fixed sleeps for readiness: every wait polls a condition the game publishes, and real durations are measured in the page off the tick loop.

/** Grass under spawn is at SURFACE_Y - 1; feet rest at SURFACE_Y. */
export const SURFACE_Y = 136
// Standing eye height, MC.EYE_HEIGHT in src/physics.js.
const MC_EYE = 1.62

// Duplicated from src/island.js on purpose so a spawn move fails these tests (01-world checks the real value).
export const SPAWN = [0.5, SURFACE_Y + 1, 11.5]   // the hub: src/poi.js HUB

/** World bounds mirroring island.js WORLDS (z is asymmetric, asserted in 25-orientation). The Nether keeps the old -87..40 / -56..71 patch. */
export const MIN_X = -64
export const MAX_X = 63
export const MIN_Z = -64
export const MAX_Z = 63

// A clear grass column near spawn for teleport-and-fall tests, inside the SPAWN_CLEAR circle (src/builds/path.js).
export const DROP_X = -8.5
export const DROP_Z = 0.5

/** Block ids, duplicated from blocks.js on purpose so a renumber fails the tests. */
export const ID = {
  air: 0, grass: 1, dirt: 2, stone: 3, cobblestone: 4, planks: 5, bedrock: 6,
  // The invisible wall around the patch. Last id in the table.
  barrier: 638,
}

/** OP passphrase from src/authority.js, duplicated for the same reason. Not a secret. */
export const OP_PASSPHRASE = 'diamond-pickaxe'

// Read from the live table, not listed, so a missed rule cannot leak into later specs.
const gameruleNames = (page) =>
  page.evaluate(() => window.game.authority.gameruleNames())

// Heading: direction = (sin h, cos h). +X is west (left-handed scene), measured in 25-orientation.
export const HEADING = {
  southPlusZ: 0,
  westPlusX: Math.PI / 2,
  northMinusZ: Math.PI,
  eastMinusX: -Math.PI / 2,
}

// noa polls input at 30 Hz, so a keydown+keyup inside one 33 ms tick is never seen. Taps hold for TAP_MS.
const TAP_MS = 80

const ALL_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ControlLeft']

// Stub brain by name so specs never reach a real model; typing=off posts NPC lines at once; play skips the title screen.
export const BOOT_URL = '/?brain=stub&typing=off&play'

/** Boot to a playable world: modules loaded, spawn chunks meshed, player at rest. */
export async function bootWorld(page) {
  await muteHmr(page)
  await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
  return waitForWorld(page)
}

/** The boot gates alone, for specs that reload the page. */
export async function waitForWorld(page, { deploy = false } = {}) {
  await page.waitForFunction(() => !!(window.noa && window.game), null,
    { timeout: 30_000, polling: 100 })
  // Specs reach src through window.__src, never a bare import (a long-lived dev server can serve a stale second instance). The deploy build has no __src.
  if (!deploy && !await page.evaluate(() => typeof window.__src === 'function')) {
    throw new Error('window.__src is missing: the suite needs a vite DEV server (see src/main.js)')
  }

  await page.waitForFunction(([y, maxX]) => {
    const g = window.noa.getBlock.bind(window.noa)
    // Three probes because noa loads chunks in a box and its corners land last. Bedrock is out of chunk range from spawn.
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

// Records every voxel a test writes so resetWorld can put it back, keyed by world. Wraps noa.setBlock last so it sees every write.
function installVoxelRecorder(page) {
  return page.evaluate(() => {
    if (window.__voxelLog) return
    const noa = window.noa
    const log = new Map()
    window.__voxelLog = log
    // Off while resetWorld restores, so restore writes are not recorded.
    window.__voxelLogOff = false
    const inner = noa.setBlock.bind(noa)
    noa.setBlock = (id, x, y, z) => {
      if (window.__voxelLogOff) return inner(id, x, y, z)
      const key = `${noa.worldName}|${x}|${y}|${z}`
      const prev = noa.getBlock(x, y, z)
      const out = inner(id, x, y, z)
      // Record only real changes, first change only: getBlock reads 0 in an unloaded chunk and setBlock there is a no-op, so recording reads alone would punch holes later.
      if (noa.getBlock(x, y, z) !== prev && !log.has(key)) log.set(key, prev)
      return out
    }
  })
}

// window.__sprintMaybe is false only when the physics.js sprint latch is provably off, so resetWorld can skip a tick.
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

/** Restore every voxel written since the last reset, newest first. Returns the leaked count. */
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
        // Other worlds' edits are already gone: changing worldName regenerates every chunk.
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

/** Reload and wait; anything that survives came out of storage. */
export async function reloadWorld(page) {
  await page.reload({ waitUntil: 'domcontentloaded' })
  return waitForWorld(page)
}

// Mute Vite HMR: concurrent src/ edits would full-reload the page mid-test. The socket opens and stays silent so no error is logged.
function muteHmr(page) {
  return page.routeWebSocket(/^wss?:\/\/localhost:\d+\//, () => {})
}

// noa only recomputes the camera direction when pointer-lock sensitivity is nonzero, and headless never has pointer lock.
async function enableScriptedCamera(page) {
  await page.evaluate(() => { window.noa.camera.sensitivityMultOutsidePointerlock = 1 })
}

/** Point the camera. Pitch is positive looking down. Waits a render so targetedBlock is fresh. */
export async function look(page, { heading = 0, pitch = 0 } = {}) {
  await page.evaluate(([h, p]) => {
    const c = window.noa.camera
    // Clear queued mouse deltas, or they add onto the heading.
    window.noa.inputs.pointerState.dx = 0
    window.noa.inputs.pointerState.dy = 0
    c.heading = ((h % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)
    c.pitch = p
  }, [heading, pitch])
  // Frames, then ticks: the direction updates on render, the target raycast on the next tick.
  await waitFrames(page, 2)
  await waitTicks(page, 2)
}

/** Every chunk job done, including block light and sliced mesh passes (src/chunkBudget.js settled). */
export const worldSettled = (page, timeout = 30_000) =>
  page.evaluate((t) => window.noa.world.settled({ timeout: t }), timeout)

/** Wait `ms` of game time (sum of tick dt), which does not drift under catch-up ticks. */
export function waitGameMs(page, ms) {
  return page.evaluate((want) => new Promise((resolve) => {
    let t = 0
    const fn = (dt) => { t += dt; if (t >= want) { window.noa.off('tick', fn); resolve() } }
    window.noa.on('tick', fn)
  }), ms)
}

/** Every chunk in the box is resident; writes into a missing chunk are lost. */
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

/** Wait until read(page) holds within eps for `ticks` ticks. `changedFrom` must be left first. */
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

const CHUNK_QUEUES = ['_chunksToRequest', '_chunksPending', '_chunksToMesh', '_chunksToMeshFirst']

/**
 * Wait until noa's chunk queues are empty. On timeout this throws, naming `where`, every non-empty
 * queue with its size and a few of its chunk ids, and where the player stands. Never swallow it:
 * a stuck queue is the finding.
 */
export async function waitForChunksIdle(page, timeout = 20_000, where = '') {
  try {
    await page.waitForFunction((qs) => {
      const w = window.noa.world
      return qs.every((q) => (w[q]?.count?.() ?? 0) === 0)
    }, CHUNK_QUEUES, { timeout, polling: 50 })
  } catch (error) {
    const at = where ? ` at ${where}` : ''
    throw new Error(`chunks not idle after ${timeout} ms${at}: ${await readState(page, chunkQueueState)}`, { cause: error })
  }
  await waitFrames(page, 2)
}

/** JSON of a state read for a failure message; a failed read is reported, not thrown, so the real failure stays on top. */
async function readState(page, read, arg) {
  try {
    return JSON.stringify(await read(page, arg))
  } catch (error) {
    return `state unreadable: ${error}`
  }
}

/** Read-only snapshot of noa's chunk queues for failure messages: every non-empty queue with its size and first chunk ids. */
export function chunkQueueState(page) {
  return page.evaluate((qs) => {
    const { noa, game } = window
    const w = noa.world
    const queues = {}
    for (const q of qs) {
      const arr = w[q].arr
      if (arr.length > 0) queues[q] = { n: arr.length, first: arr.slice(0, 4).map((c) => c.slice(0, 3).join(',')) }
    }
    return {
      queues,
      invalidated: w._chunksInvalidated.arr.length,
      world: game.dimensions.active,
      place: game.travel.currentPlace(),
      player: noa.ents.getPosition(noa.playerEntity).map((v) => Math.round(v)),
      hidden: document.hidden,
    }
  }, CHUNK_QUEUES)
}

/**
 * page.waitForFunction that fails saying `what` did not happen, with an optional page-side `state` read in the message.
 * Use it instead of swallowing a wait: if the wait is needed, its timeout is a failure.
 */
export async function waitOrFail(page, what, fn, { arg = null, timeout, polling = 50, state } = {}) {
  try {
    await page.waitForFunction(fn, arg, { timeout, polling })
  } catch (error) {
    const s = state ? `: ${await readState(page, (p, a) => p.evaluate(state, a), arg)}` : ''
    throw new Error(`${what} within ${timeout} ms${s}`, { cause: error })
  }
}

export function waitFrames(page, n = 1) {
  return page.evaluate((count) => new Promise((resolve) => {
    let left = count
    const step = () => (--left <= 0 ? resolve() : requestAnimationFrame(step))
    requestAnimationFrame(step)
  }), n)
}

/** Reset between tests on one shared page (boot costs ~8 s). Anything global a test can reach is reset here; derive state lists rather than enumerate them. NPC state and paintings are not restored. /deop also restores flight and gravity via gamemode.js. */
export async function resetWorld(page, { home = 'overworld' } = {}) {
  for (const k of ALL_KEYS) await page.keyboard.up(k).catch(() => {})
  await page.mouse.up({ button: 'left' }).catch(() => {})
  await page.mouse.up({ button: 'right' }).catch(() => {})

  // Escape is the only way to close the inventory.
  if (await page.evaluate(() => window.game.inventory.open)) {
    await page.keyboard.press('Escape')
  }

  // Go home first, here rather than in afterEach, which a failing test skips. cancelPersistentLock stops menu.js's lock retry loop, which would otherwise leak into the next spec (WebKit).
  await page.evaluate(async () => (await window.__src('menu.js')).cancelPersistentLock?.())
    .catch(() => {})
  await page.evaluate(() => window.game.climb?._reset?.()).catch(() => {})

  if (home === 'overworld') await leaveWorld(page)
  else if (await page.evaluate(() => window.game.dimensions.active) !== home) {
    await leaveWorld(page)
    await enterWorld(page, home)
  }

  // Before repositioning, so a leftover pillar cannot catch the player.
  await restoreVoxels(page)

  // Op first, since only an op can restore the rest; /deop drops to adventure.
  await page.evaluate(async ([pass, rules]) => {
    const a = window.game.authority
    await a.requestOp(pass)
    for (const rule of rules) await a.requestGamerule(rule, 'true')
    await a.requestDeop()
  }, [OP_PASSPHRASE, await gameruleNames(page)])

  await page.evaluate((spawn) => {
    const { noa, game } = window
    if (game.chat.isOpen) game.chat.close()
    // A full scrollback stops count-based chat waits.
    game.chat.clearMessages?.()
    if (game.menu.isOpen) game.menu.close()

    game.survival.clearFallTracking()
    game.survival.reset()

    // 90-sign-crispness zeroes blockTestDistance; restore the boot value.
    window.__bootReach ??= noa.blockTestDistance
    noa.blockTestDistance = window.__bootReach

    const inv = game.inventory
    inv.slots.fill(null)
    inv.armor?.fill(null)
    inv.offhand?.fill(null)
    inv.carried = null
    inv.selected = 0
    inv.emitChange()

    // Leftover drops get picked up by the next spec. Meshes are pooled and stay.
    game.drops.list.length = 0

    game.mobs?.clear?.()

    game.terrainAnim?.setPaused?.(false)

    // Closing F3 also turns off chunk borders and hitboxes, which add geometry.
    if (game.debug?.isOpen) game.debug.toggle()

    // Skip when already resting at spawn; a reset otherwise costs a physics tick.
    const body = noa.ents.getPhysics(noa.playerEntity).body
    const pos = noa.ents.getPosition(noa.playerEntity)
    const still = pos[0] === spawn[0] && pos[1] === spawn[1] && pos[2] === spawn[2]
      && body.velocity.every((v) => v === 0) && body.resting[1] < 0
    if (!still) {
      noa.ents.setPosition(noa.playerEntity, spawn)
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      // A dead body was frozen with zero gravity and sleeps until woken.
      body.resting[0] = body.resting[1] = body.resting[2] = 0
    }
    body.applyImpulse([0, 0, 0])

    noa.camera.heading = 0
    noa.camera.pitch = 0
    noa.camera.sensitivityMultOutsidePointerlock = 1
    noa.inputs.pointerState.dx = 0
    noa.inputs.pointerState.dy = 0

    // Fixed noon so screenshots do not drift with wall time.
    game.sky.setTime(6000)
    game.sky.clouds?.resetDrift?.()
  }, home === 'overworld' ? [SPAWN[0], SURFACE_Y, SPAWN[2]]
    : await page.evaluate(async (n) => (await window.__src('island.js')).spawnFor(n), home))

  // Back to first person: perspective.js has no setter, so press F5 (three modes at most).
  for (let i = 0; i < 3; i++) {
    if (await page.evaluate(() => window.game.perspective.isFirstPerson)) break
    await page.keyboard.press('F5')
    await waitFrames(page, 2)
  }

  // Wait a tick only if the body moved or the sprint latch might be on.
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
  // Wait out a sneak eye ease (physics.js, 14/s).
  await page.waitForFunction((eye) => Math.abs(window.noa.ents
    .getState(window.noa.camera.cameraTarget, 'followsEntity').offset[1] - eye) < 0.001,
  MC_EYE, { timeout: 5_000, polling: 'raf' })
}

export async function settleOnGround(page, timeout = 10_000) {
  // Wake the body with a zero impulse: a body sleeps after ten still ticks without gravity and its resting flags stop updating.
  await page.evaluate(() => {
    window.noa.ents.getPhysics(window.noa.playerEntity).body.applyImpulse([0, 0, 0])
  })
  return page.waitForFunction(() => {
    const noa = window.noa
    return noa.ents.getPhysics(noa.playerEntity).body.atRestY() < 0
  }, null, { timeout, polling: 20 })
}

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

/** Ground speed of the current gear in blocks/s (move.maxSpeed is set above it to offset noa drag). */
export const gearSpeed = (page) => page.evaluate(async () => {
  const { landSpeed } = await window.__src('physics.js')
  const { noa, game: { move } } = window
  const { body } = noa.ents.getPhysics(noa.playerEntity)
  return move.maxSpeed / landSpeed(noa, body, move, 1)
})

export const eyeHeight = (page) =>
  page.evaluate(() => window.noa.ents
    .getState(window.noa.camera.cameraTarget, 'followsEntity').offset[1])

export const fovDegrees = (page) =>
  page.evaluate(() => (window.noa.rendering.camera.fov * 180) / Math.PI)

/** Snapshot a voxel box and return a restore function. */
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
    // Restore in the snapshot's own world.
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

/**
 * Jump apex above rest, sampled every tick in the page (CDP polling misses it).
 * @param holdMs how long Space is held.
 */
export async function measureJumpApex(page, { holdMs = TAP_MS } = {}) {
  await armApexSampler(page)
  await tapKey(page, 'Space', holdMs)
  return readApex(page)
}

export async function tapKey(page, code, ms = TAP_MS) {
  await page.keyboard.down(code)
  await page.waitForTimeout(ms)
  await page.keyboard.up(code)
}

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

/** Steady speed in blocks/s while `keys` are held. Both endpoints are read inside a tick, and the denominator is simulated ticks, not wall clock (micro-game-shell drops backlog ticks). Valid because noa's tick dt is fixed; recheck if noa is upgraded. */
export async function measureSpeed(page, keys, { warmupMs = 900, sampleMs = 700 } = {}) {
  for (const k of keys) await page.keyboard.down(k)
  try {
    await page.waitForTimeout(warmupMs)

    return await page.evaluate((ms) => new Promise((resolve) => {
      const noa = window.noa
      const p = () => noa.ents.getPositionData(noa.playerEntity).position
      const want = Math.max(1, Math.round((ms / 1000) * noa.tickRate))
      const tickSecs = (1000 / noa.tickRate) * (noa.timeScale || 1) / 1000

      let x0 = 0, z0 = 0
      // -1 until the window opens; the opening tick is the fencepost.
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

/** Rendered fps over a real window via rAF (the tick loop keeps 30 Hz while rendering dies). Compare two readings; swiftshader numbers are machine-dependent. */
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

export async function measureClockRate(page, sampleMs = 3000) {
  return page.evaluate((ms) => new Promise((resolve) => {
    const sky = window.game.sky
    const t0 = sky.getTime()
    const start = performance.now()
    setTimeout(() => {
      const elapsed = (performance.now() - start) / 1000
      let d = sky.getTime() - t0
      if (d < 0) d += 24000
      resolve(d / elapsed)
    }, ms)
  }), sampleMs)
}

/** Park the mouse at canvas centre before aiming: a mouse move feeds dx into the heading on the next render. */
async function centreMouse(page) {
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 2, height / 2)
}

export async function aim(page, angles) {
  await centreMouse(page)
  await look(page, angles)
}

export const targetedBlock = (page) =>
  page.evaluate(() => {
    const t = window.noa.targetedBlock
    return t ? { position: [...t.position], adjacent: [...t.adjacent], blockID: t.blockID } : null
  })

export async function holdMouse(page, ms, button = 'left') {
  await page.mouse.down({ button })
  await page.waitForTimeout(ms)
  await page.mouse.up({ button })
  await waitTicks(page, 2)
}

/**
 * Run a command through the real chat UI so the whole path is tested.
 * @returns the chat lines the command produced: [{ kind, text }]
 */
export async function chatCommand(page, text) {
  const before = await markChat(page)

  await page.keyboard.press('Slash')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  await page.keyboard.type(text.replace(/^\//, ''))
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })

  // Commands resolve asynchronously, after Enter.
  await waitTicks(page, 2)

  return chatLinesSince(page, before)
}

// Mark the line elements present, not a count: chat trims to SCROLLBACK (100) lines.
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

export const visibleCommands = (page) =>
  page.evaluate(() => window.game.chat.visibleCommands)

// Read, not pinned: the display name is world state (Guest, NPC renames, localStorage).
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

export async function useGamemode(page, mode) {
  await page.evaluate(async ([pass, m]) => {
    const a = window.game.authority
    await a.requestOp(pass)
    await a.requestGamemode(m)
  }, [OP_PASSPHRASE, mode])
  await waitTicks(page, 2)
}

export const grantOp = (page) =>
  page.evaluate((pass) => window.game.authority.requestOp(pass), OP_PASSPHRASE)

/** Double-tap jump inside 350 ms; each tap must outlast a 30 Hz tick. */
/*
 * Both taps go in one page task, through window key events (the path src/touch/index.js drives), so they land
 * well inside physics.js's 350 ms DOUBLE_TAP_MS. Four separate Playwright key commands each wait for the
 * renderer to take the event; under software GL on a CI runner a frame can take long enough that the second
 * press arrived over 350 ms after the first, flight never toggled, and a "land" waited 30 s for nothing.
 * A person's taps queued behind a slow frame are handled back to back, so this is the visitor's case too.
 */
export async function doubleTapFly(page) {
  await page.evaluate(() => {
    for (let i = 0; i < 2; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true }))
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true }))
    }
  })
  await waitTicks(page, 2)
}

// A flat stone pad in mid-air at y=200 for walking measurements: real terrain has no flat ground, and the build leaves nothing to scar. Close enough that spawn chunks stay loaded.
export const PAD_Y = 200
export const PAD_Z = 0
/** The pad runs +X (west). Hold W from PAD_START. */
export const PAD_X0 = 0

export const padEdgeX = (length) => PAD_X0 + length - 1

/**
 * Build a `length` x 3 stone pad and stand the player on it.
 * @returns a restore function that takes it all back to air.
 */
export async function usePad(page, { length = 44 } = {}) {
  await page.evaluate(([x0, y, z, len, stone]) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body

    // Player first with gravity frozen: setBlock is a no-op until the chunk loads around the player.
    noa.ents.setPosition(noa.playerEntity, [x0 + 0.5, y, z + 0.5])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.__padGravity = body.gravityMultiplier
    body.gravityMultiplier = 0
  }, [PAD_X0, PAD_Y, PAD_Z, length, ID.stone])

  // Probe with the write itself until it sticks.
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

// World floor from the game (terrainInfo().yMin); it differs per world.
const worldFloor = (page) => page.evaluate(() => window.game.terrain.yMin)

/**
 * Stand in a carved pocket on bedrock. Teleports first because a deep floor is outside chunk range, where getBlock reads 0 and setBlock is a no-op.
 * @param terrain the fixture, so the pocket is filled back in afterwards.
 * @returns the floor y.
 */
export async function standOnBedrock(page, terrain) {
  const floor = await worldFloor(page)

  await page.evaluate((f) => {
    const noa = window.noa
    noa.ents.setPosition(noa.playerEntity, [0.5, f + 9, 0.5])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    // Gravity off while chunks stream in.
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

/** Enter a world and wait for its chunks: the switch invalidates every chunk and getBlock reads the old cache until re-meshed. */
async function enterWorld(page, name) {
  const res = await page.evaluate(n => window.game.dimensions.enter(n), name)
  // Already there is fine for a helper (dimensions.enter refuses it).
  if (!res.ok && /^Already in the /.test(res.error ?? '')) return res
  if (!res.ok) throw new Error(`enterWorld(${name}): ${res.error}`)
  await waitTicks(page, 20)
  await waitFrames(page, 10)
  // Wait for the refill so a later setBlock is not overwritten.
  await waitForChunksIdle(page, 15_000, `enterWorld(${name})`)
  return res
}

/** Go home. resetWorld calls this; a no-op when already home. */
export async function leaveWorld(page) {
  if (await page.evaluate(() => window.game.dimensions.active) === 'overworld') return
  await enterWorld(page, 'overworld')
}

/**
 * Empty the hotbar, put one `key` (item key or numeric id; null for bare hand) in slot 0 and select it,
 * then wait until the held mesh is built. waitEquip also waits out the equip dip (about seven ticks).
 */
export async function holdOnly(page, key, { waitEquip = false } = {}) {
  await page.evaluate((k) => {
    const g = window.game
    g.inventory.slots.fill(null)
    if (k !== null && k !== undefined) g.inventory.add(typeof k === 'number' ? k : g.itemId(k), 1)
    g.inventory.select(0)
    g.inventory.emitChange()
  }, key)
  if (waitEquip) {
    await page.waitForFunction(() => {
      const e = window.game.held.equip
      const slot = window.game.inventory.slots[window.game.inventory.selected]
      return e.shownId === (slot?.id ?? null) && e.progress <= 1e-6
    }, null, { timeout: 10_000, polling: 20 })
  }
  // Sprite pixels load async the first time; wait on the mesh.
  await page.waitForFunction(() => {
    const g = window.game
    return g.held.mode !== 'item' || g.held.item.getTotalVertices() > 0
  }, null, { timeout: 10_000, polling: 20 })
  await waitTicks(page, 3)
  await waitFrames(page, 3)
}

/** Say a line in chat (T, type, Enter) and wait for the box to close. */
export async function chatSay(page, text) {
  await page.keyboard.press('KeyT')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })
}

/** Chat line elements on screen (capped by scrollback; markChat for a robust mark). */
export const chatLineCount = (page) => page.evaluate(() => document.querySelectorAll('#chat-lines .chat-line').length)

/** How many of item `id` the inventory holds across all slots. */
export const invCount = (page, id) => page.evaluate((want) => window.game.inventory.slots
  .filter(s => s && s.id === want)
  .reduce((n, s) => n + s.count, 0), id)

export const waitForDeath = (page) =>
  page.waitForFunction(() => window.game.survival.dead, null, { timeout: 15_000, polling: 20 })

/** A closed stone box of half-width r around (cx, cz), floor and ceiling included, air inside. */
export async function stoneRoom(page, { cx, cz, floor, ceil, r }) {
  await page.evaluate(([x0, z0, lo, hi, half, stone, air]) => {
    for (let dx = -half - 1; dx <= half + 1; dx++) {
      for (let dz = -half - 1; dz <= half + 1; dz++) {
        for (let y = lo; y <= hi; y++) {
          const wall = dx === -half - 1 || dx === half + 1 || dz === -half - 1 || dz === half + 1
          const cap = y === lo || y === hi
          window.noa.setBlock(wall || cap ? stone : air, x0 + dx, y, z0 + dz)
        }
      }
    }
  }, [cx, cz, floor, ceil, r, ID.stone, ID.air])
  await waitTicks(page, 4)
}

/** Hold the player at (x, y, z) every tick, velocity zeroed, until unpinPlayer. The handler lives on noa. */
export const pinPlayer = (page, x, y, z) => page.evaluate(([a, b, c]) => {
  const noa = window.noa
  if (noa.testPin) noa.off('tick', noa.testPin)
  noa.testPin = () => {
    noa.ents.setPosition(noa.playerEntity, [a, b, c])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
  }
  noa.on('tick', noa.testPin)
}, [x, y, z])

export const unpinPlayer = (page) => page.evaluate(() => {
  const noa = window.noa
  if (!noa.testPin) return
  noa.off('tick', noa.testPin)
  noa.testPin = null
})
