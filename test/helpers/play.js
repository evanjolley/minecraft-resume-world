/*
 * PLAYING LIKE A PERSON, AND CHECKING THE WORLD AFTER EVERY MOVE.
 *
 * Shared by specs 174 to 177. The rest of the suite tests one feature per
 * test, in a fixed order, from a reset world; Evan's bugs came from long
 * mixed sessions (a sign clicked mid-walk, a flight ended over a POI, a void
 * death after a world change). These helpers drive real inputs and then ask
 * the page one question, `invariants()`, that every moment of play must
 * answer yes to.
 *
 * Rejected: asserting invariants from a requestAnimationFrame hook inside the
 * page. It sees every frame, but a frame mid-trip is black on purpose, so
 * every check would need the same "for how long" logic the in-page watch
 * below already keeps, and a failure would carry no step log.
 */
import sharp from 'sharp'

/* Deterministic PRNG (mulberry32): one seed replays the same choices. */
export function mulberry32(seed) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/* How long the travel fade may stay opaque, and the screen black, before it
 * counts as stuck. travel.js lifts its own fade by 6 s (FADE_GUARD_MS). */
export const STUCK_MS = 6000
/* Below this the player should be dead, not falling (island.js VOID_Y -70). */
const VOID_Y = -70

/*
 * A watch inside the page, installed once: what a one-shot check from outside
 * cannot see. When the fade went opaque, when the player went under the void,
 * the longest gap between two rendered frames while the tab was visible.
 * Polled at 100 ms from a timer, like renderWatchdog.js, so a stalled render
 * loop cannot hide its own stall.
 */
export function installPlayWatch(page) {
  return page.evaluate(() => {
    if (window.__playWatch) return
    const w = window.__playWatch = {
      fadeSince: 0, voidSince: 0, lastFrame: performance.now(), maxGap: 0, gapAt: 0,
    }
    const frame = () => {
      const now = performance.now()
      /* A hidden tab draws nothing by design; only a visible stall counts. */
      if (!document.hidden && now - w.lastFrame > w.maxGap) { w.maxGap = now - w.lastFrame; w.gapAt = now }
      w.lastFrame = now
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    setInterval(() => {
      const now = performance.now()
      const el = document.getElementById('travel-fade')
      const opaque = !!el && parseFloat(getComputedStyle(el).opacity) > 0.5
      w.fadeSince = opaque ? (w.fadeSince || now) : 0
      const y = window.noa.ents.getPosition(window.noa.playerEntity)[1]
      const under = y < -70 && !window.game.survival.dead
      w.voidSince = under ? (w.voidSince || now) : 0
    }, 100)
  })
}

/* The page clock, for readInvariants' `since`. */
export const pageNow = (page) => page.evaluate(() => Math.round(performance.now()))

/* Forget the longest frame gap so far: for steps that stall on purpose. */
export const resetFrameGap = (page) =>
  page.evaluate(() => { const w = window.__playWatch; if (w) { w.maxGap = 0; w.lastFrame = performance.now() } })

/*
 * Every invariant that needs only the page, in one round trip. Returns a list
 * of broken rules (empty when all hold) plus the facts behind them.
 */
export function readInvariants(page, { since = 0 } = {}) {
  return page.evaluate(([stuckMs, voidY, since]) => {
    const { noa, game } = window
    const bad = []
    const now = performance.now()
    const pd = noa.ents.getPositionData(noa.playerEntity)
    const p = [...pd.position]
    const finite = (a) => a.every(Number.isFinite)
    if (!finite(p) || !finite([...pd._renderPosition])) bad.push(`player position not finite ${JSON.stringify(p)}`)

    /*
     * INSIDE A BLOCK: the voxel at the body's centre column, at the shins and
     * at the chest. Shaped blocks (slabs, stairs, panes) register as NOT
     * solid with noa (blockMeshes.js, shapeBoxesFor), so a solid answer is a
     * full cube the body is overlapping. Skipped for spectator, which flies
     * through walls by design, and while dead.
     */
    const noclip = game.authority.caps?.().noClip
    if (finite(p) && !noclip && !game.survival.dead) {
      const solidAt = (y) => {
        const id = noa.getBlock(Math.floor(p[0]), Math.floor(y), Math.floor(p[2]))
        return id !== 0 && noa.registry.getBlockSolidity(id) ? id : 0
      }
      const shin = solidAt(p[1] + 0.3), chest = solidAt(p[1] + 1.2)
      if (shin || chest) bad.push(`player inside a block (${game.blockKey(shin || chest)}) at ${p.map(v => v.toFixed(2))}`)
    }

    const w = window.__playWatch
    if (w?.voidSince && now - w.voidSince > 3000) bad.push(`below y=${voidY} for ${Math.round(now - w.voidSince)} ms and not dead`)
    if (w?.fadeSince && now - w.fadeSince > stuckMs) bad.push(`travel fade opaque for ${Math.round(now - w.fadeSince)} ms`)
    if (w && w.maxGap > 2500) bad.push(`no frame drawn for ${Math.round(w.maxGap)} ms while visible`)

    const rs = game.renderState()
    /* The watchdog repairing something means something broke first. The tick
     * clock resync is the one repair a slow software-GL frame can cause on
     * its own, so it is reported in the facts but not failed on. */
    const repairs = rs.repairs.filter(r => r.t >= since && !/tick clock/.test(r.what))
    if (rs.contextLost) bad.push('WebGL context lost')

    /*
     * UI STATE AGREES WITH ITSELF. A screen the input lock still counts with
     * nothing on screen is the "keys stopped working" bug; two screens at
     * once is the one before it.
     */
    const inv = !!game.inventory.open
    const open = { chat: game.chat.isOpen, menu: game.menu.isOpen, inventory: inv,
      sign: !!game.signScreen?.isOpen, dead: !!game.survival.dead }
    const shown = Object.entries(open).filter(([, v]) => v).map(([k]) => k)
    if (shown.filter(k => k !== 'dead').length > 1) bad.push(`two screens open at once: ${shown}`)
    if (!shown.length && game.inputLock.anyScreenOpen()) bad.push('input lock holds a screen with none on screen')

    return {
      bad, repairs, at: p.map(v => +v.toFixed(2)), open: shown,
      place: game.travel.currentPlace?.(), busy: game.travel.busy,
      render: { framePart: rs.framePart, fade: rs.fade, msSinceRender: rs.msSinceRender, paused: rs.paused },
    }
  }, [STUCK_MS, VOID_Y, since])
}

/* The share of near-black pixels on the whole page, overlay included: what
 * the visitor actually sees. JPEG and a downscale keep it to tens of ms. */
export async function darkShare(page) {
  const { data, info } = await sharp(await page.screenshot({ type: 'jpeg', quality: 40 }))
    .resize(160, 90, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  let dark = 0
  for (let i = 0; i < data.length; i += info.channels) if (data[i] < 14) dark++
  return dark / (data.length / info.channels)
}

/*
 * NOT BLACK FOR LONG. A trip is black on purpose for a second or so, so a
 * black screen is polled until it clears; still black after STUCK_MS is the
 * bug Evan reported. 0.9 rather than 1: the hotbar and chat are drawn on top
 * of a black canvas and are not "a picture".
 */
export async function expectNotStuckBlack(page, label) {
  const t0 = Date.now()
  let d = await darkShare(page)
  while (d > 0.9 && Date.now() - t0 < STUCK_MS) {
    await page.waitForTimeout(250)
    d = await darkShare(page)
  }
  if (d > 0.9) {
    const state = await page.evaluate(() => window.game.renderState())
    throw new Error(`${label}: screen ${(d * 100).toFixed(0)}% black for over ${STUCK_MS} ms ${JSON.stringify(state)}`)
  }
}

/* Chat as a visitor types it. `submit: false` leaves the line unsent. */
export async function typeCommand(page, line, { submit = true } = {}) {
  await page.keyboard.press(line.startsWith('/') ? 'Slash' : 'KeyT')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  await page.keyboard.type(line.replace(/^\//, ''))
  if (!submit) return
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })
}

export async function arrivedAt(page, id, timeout = 15_000) {
  try {
    await page.waitForFunction(
      (id) => window.game.travel.currentPlace() === id && !window.game.travel.busy, id,
      { timeout, polling: 100 })
  } catch (e) {
    const s = await page.evaluate(() => ({ place: window.game.travel.currentPlace(), busy: window.game.travel.busy,
      world: window.game.dimensions.active, at: [...window.noa.ents.getPosition(window.noa.playerEntity)],
      chat: [...document.querySelectorAll('#chat-lines .chat-line')].slice(-4).map(l => l.textContent) }))
    throw new Error(`never arrived at ${id}: ${JSON.stringify(s)}\n${e.message}`)
  }
}

export const tripDone = (page, timeout = 15_000) => page.waitForFunction(
  () => !window.game.travel.busy, null, { timeout, polling: 50 })

/*
 * Stand in front of a hub sign, put the crosshair on it and right-click with
 * the real mouse. Same search as 172-prod-never-black's clickSign, including
 * its fallback to the seam the click calls when noa's ray misses a thin wall
 * sign. Returns how the trip was started.
 */
export async function clickSign(page, id, { mouse = true } = {}) {
  const aimed = await page.evaluate(async (id) => {
    const { noa, game } = window
    const s = game.travel.signs().find(s => s.id === id)
    const [sx, sy, sz] = s.at
    const ticks = (n) => new Promise(r => setTimeout(r, n * 60))
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (noa.getBlock(sx + dx, sy, sz + dz) !== 0) continue
      const x = sx + dx * 2.5, z = sz + dz * 2.5
      let y = sy + 1
      while (y > sy - 4 && noa.getBlock(Math.floor(x), y - 1, Math.floor(z)) === 0) y--
      noa.ents.setPosition(noa.playerEntity, x + 0.5, y, z + 0.5)
      await ticks(3)
      const eye = noa.ents.getPositionData(noa.camera.cameraTarget).position
      const d = [sx + 0.5 - eye[0], sy + 0.5 - eye[1], sz + 0.5 - eye[2]]
      for (const sign of [-1, 1]) {
        noa.inputs.pointerState.dx = noa.inputs.pointerState.dy = 0
        noa.camera.heading = Math.atan2(d[0], d[2])
        noa.camera.pitch = sign * Math.atan2(d[1], Math.hypot(d[0], d[2]))
        await ticks(4)
        const t = noa.targetedBlock?.position
        if (t && t[0] === sx && t[1] === sy && t[2] === sz) return true
      }
    }
    return false
  }, id)
  if (!aimed || !mouse) {
    const used = await page.evaluate((id) => {
      const s = window.game.travel.signs().find(s => s.id === id)
      return window.game.travel.useTravelSign(s.at)
    }, id)
    if (!used) throw new Error(`the ${id} sign did not start a trip`)
    return 'seam'
  }
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  return 'mouse'
}

/*
 * Pretend the tab went to the background and came back. A headless page is
 * always "visible", so document.hidden and visibilityState are shadowed on
 * the document and the events fired by hand; the timers keep their real
 * speed, which is the case Evan hits only when the browser does not throttle.
 */
export async function emulateHidden(page, hidden) {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') })
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event(h ? 'blur' : 'focus'))
  }, hidden)
}

/* Back to the real properties (deleting the shadow exposes the prototype's). */
export const restoreVisibility = (page) => page.evaluate(() => {
  delete document.hidden
  delete document.visibilityState
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('focus'))
})

/* Where AI Evan stands and whether that is sane: feet in a non-solid voxel,
 * a full block somewhere in the 0.6 under him, at rest. Read from the live
 * voxels, since what matters is what the engine is colliding him against. */
export const evanFooting = (page) => page.evaluate(async () => {
  const { noa, game } = window
  const p = game.EVAN_POS
  const id = (y) => noa.getBlock(Math.floor(p[0]), Math.floor(y), Math.floor(p[2]))
  const solid = (y) => { const i = id(y); return i !== 0 && !!noa.registry.getBlockSolidity(i) }
  return {
    at: [...p].map(v => +v.toFixed(3)),
    feetIn: game.blockKey(id(p[1] + 0.05)),
    feetSolid: solid(p[1] + 0.05),
    chestSolid: solid(p[1] + 1.2),
    floorBelow: solid(p[1] - 0.05) || solid(p[1] - 0.6),
    resident: id(p[1] - 1) !== 0 || game.voxelAt(p[0], p[1] - 1, p[2]) === 0,
    grounded: game.aiEvan.grounded,
    world: game.dimensions.active,
  }
})
