// Shared by specs 174 to 177: drive real inputs through long mixed sessions and check `invariants()` after every step.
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

/* travel.js lifts its own fade by 6 s (FADE_GUARD_MS). */
export const STUCK_MS = 6000
/* island.js VOID_Y */
const VOID_Y = -70

/* In-page watch polled at 100 ms from a timer, like renderWatchdog.js, so a stalled render loop cannot hide its stall. */
export function installPlayWatch(page) {
  return page.evaluate(() => {
    if (window.__playWatch) return
    const w = window.__playWatch = {
      fadeSince: 0, voidSince: 0, lastFrame: performance.now(), maxGap: 0, gapAt: 0,
    }
    const frame = () => {
      const now = performance.now()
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

export const pageNow = (page) => page.evaluate(() => Math.round(performance.now()))

export const resetFrameGap = (page) =>
  page.evaluate(() => { const w = window.__playWatch; if (w) { w.maxGap = 0; w.lastFrame = performance.now() } })

export function readInvariants(page, { since = 0 } = {}) {
  return page.evaluate(([stuckMs, voidY, since]) => {
    const { noa, game } = window
    const bad = []
    const now = performance.now()
    const pd = noa.ents.getPositionData(noa.playerEntity)
    const p = [...pd.position]
    const finite = (a) => a.every(Number.isFinite)
    if (!finite(p) || !finite([...pd._renderPosition])) bad.push(`player position not finite ${JSON.stringify(p)}`)

    // Shaped blocks register as not solid with noa, so a solid voxel at the body is a full cube overlap.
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
    /* A tick clock resync can come from one slow software-GL frame, so it is not failed on. */
    const repairs = rs.repairs.filter(r => r.t >= since && !/tick clock/.test(r.what))
    if (rs.contextLost) bad.push('WebGL context lost')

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

export async function darkShare(page) {
  const { data, info } = await sharp(await page.screenshot({ type: 'jpeg', quality: 40 }))
    .resize(160, 90, { fit: 'fill' }).greyscale().raw().toBuffer({ resolveWithObject: true })
  let dark = 0
  for (let i = 0; i < data.length; i += info.channels) if (data[i] < 14) dark++
  return dark / (data.length / info.channels)
}

/* A trip is black on purpose briefly; 0.9 because hotbar and chat draw over a black canvas. */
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

/* Headless pages are always visible, so document.hidden is shadowed and events fired by hand. */
export async function emulateHidden(page, hidden) {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h })
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') })
    document.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event(h ? 'blur' : 'focus'))
  }, hidden)
}

export const restoreVisibility = (page) => page.evaluate(() => {
  delete document.hidden
  delete document.visibilityState
  document.dispatchEvent(new Event('visibilitychange'))
  window.dispatchEvent(new Event('focus'))
})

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
