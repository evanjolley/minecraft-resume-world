/*
 * REAL WORLD PERFORMANCE: the deploy build on the real GPU at the sizes a
 * visitor actually plays at, not 1280x720 at DPR 1.
 *
 * OPT IN. `PERF=1` runs it, and it needs the real GPU:
 *
 *   npm run build:deploy
 *   PERF=1 NO_GL_FLAGS=1 WORLD_PORT=5267 npx playwright test \
 *     -c test/playwright.config.js --project=chromium test/99-perf-realworld.spec.js
 *
 * It serves dist/ itself through test/helpers/deployServer.js (HTTP/2,
 * brotli, deploy/_headers), so no vite server is involved; WORLD_PORT only
 * satisfies the config's webServer, and DEPLOY_PORT (default 5268) is where
 * dist/ is served. `HEADED=1` launches a visible window, which on a ProMotion
 * MacBook runs rAF at 120 Hz; headless Chromium is capped at 60 Hz, so the
 * 120 Hz budget is checked there as "frame work fits 8.3 ms" with vsync off
 * (UNCAPPED, the default headless mode), where a frame's gap IS its cost.
 *
 * SURFACES: 1512x982 and 1728x1117 CSS at DPR 2 (14" and 16" MacBook Pro,
 * fullscreen), 2560x1440 at DPR 1 (a 27" monitor), 1280x720 for the old
 * baseline.
 *
 * PHASES, each sampled with rAF: idle at the hub, mouse look (camera heading
 * turned every frame), walking, a long sprint across chunk boundaries with
 * the pointer lock faked (the chunk budget reads document.pointerLockElement
 * to pick its play budget), and the 3 s after arriving at patronus-sf.
 *
 * BUDGETS (real GPU only):
 *   - uncapped frame p95 under 8.3 ms at every surface, idle/look/walk/sprint:
 *     the frame's work fits a 120 Hz display
 *   - never above 16.7 ms p95 at DPR 2 fullscreen in any phase
 *   - render scale stays 1 at default settings (the GPU has headroom, so Auto
 *     must not have touched the picture)
 *   - perfSummary() has the fields /bug reads
 * Plus a forced-pressure check: Auto lowers the scale when told the GPU is
 * over budget and raises it back after, and a fixed Render Scale setting is
 * honoured.
 */
import { test, expect, chromium } from '@playwright/test'
import { startDeployServer } from './helpers/deployServer.js'
import { existsSync } from 'node:fs'

test.skip(!process.env.PERF, 'opt in with PERF=1 (needs npm run build:deploy and the real GPU)')

const REAL_GPU = !!process.env.NO_GL_FLAGS
const DIST = new URL('../dist/', import.meta.url).pathname
const PORT = Number(process.env.DEPLOY_PORT) || 5268
const BASE = `https://127.0.0.1:${PORT}`
const HEADED = !!process.env.HEADED

const SURFACES = [
  { name: 'mbp14-dpr2', width: 1512, height: 982, dpr: 2, fullscreenRetina: true },
  { name: 'mbp16-dpr2', width: 1728, height: 1117, dpr: 2, fullscreenRetina: true },
  { name: 'qhd-dpr1', width: 2560, height: 1440, dpr: 1 },
  { name: 'baseline-720p', width: 1280, height: 720, dpr: 1 },
]

const pct = (a, p) => a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(2) : 0

let server, browser
test.beforeAll(async () => {
  if (!existsSync(DIST + 'index.html')) throw new Error('run `npm run build:deploy` first')
  server = await startDeployServer(DIST, PORT)
  const args = ['--mute-audio']
  if (process.platform === 'darwin') args.push('--use-angle=metal', '--ignore-gpu-blocklist')
  if (!HEADED) args.push('--disable-gpu-vsync', '--disable-frame-rate-limit')
  if (!REAL_GPU) args.push('--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader')
  browser = await chromium.launch({ headless: !HEADED, args })
})
test.afterAll(async () => { await browser?.close(); server?.close() })

async function boot(surface, qs = '') {
  const ctx = await browser.newContext({ viewport: { width: surface.width, height: surface.height },
    deviceScaleFactor: surface.dpr, ignoreHTTPSErrors: true })
  const page = await ctx.newPage()
  /* A playing visitor has the pointer locked; the chunk budget reads it. */
  await page.addInitScript(() => {
    Object.defineProperty(Document.prototype, 'pointerLockElement', {
      get() { return window.__locked ? document.querySelector('canvas') : null }, configurable: true })
  })
  await page.goto(`${BASE}/?brain=stub&typing=off${qs}`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => !!(window.noa && window.game), null, { timeout: 60_000, polling: 100 })
  await page.waitForFunction(() => window.game.chunkBudget.backlog() === 0, null, { timeout: 90_000, polling: 200 })
  await page.waitForTimeout(1000)
  await page.evaluate(() => {
    window.__locked = true
    const scene = window.noa.rendering.getScene()
    window.__perf = { tick: [], calls: [] }
    const wt = window.noa.world.tick
    window.noa.world.tick = function () { const t = performance.now(); const r = wt.apply(this, arguments); window.__perf.tick.push(performance.now() - t); return r }
    scene.onAfterRenderObservable.add(() => { window.__perf.calls.push(window.game.frameStats.drawCalls) })
  })
  return { ctx, page }
}

/* rAF gaps over `ms`, with an optional action per frame. */
const sample = (page, ms, phase) => page.evaluate(async ({ ms, phase }) => {
  const noa = window.noa
  window.__perf.tick.length = 0
  window.__perf.calls.length = 0
  if (phase === 'walk' || phase === 'sprint') noa.inputs.state.forward = true
  if (phase === 'sprint') noa.inputs.state.sprint = true
  const d = []
  let last = performance.now()
  const t0 = last
  await new Promise((res) => {
    const step = (t) => {
      d.push(t - last); last = t
      if (phase === 'look') noa.camera.heading += 0.03
      if (t - t0 < ms) requestAnimationFrame(step); else res()
    }
    requestAnimationFrame(step)
  })
  noa.inputs.state.forward = false
  noa.inputs.state.sprint = false
  const s = (a) => a.slice().sort((x, y) => x - y)
  return { d: s(d.slice(2)), tick: s(window.__perf.tick), calls: s(window.__perf.calls) }
}, { ms, phase })

const row = (surface, phase, x, extra = {}) => ({
  surface: surface.name, phase, p50: pct(x.d, 0.5), p95: pct(x.d, 0.95), p99: pct(x.d, 0.99), worst: pct(x.d, 1),
  fps: Math.round(1000 / (pct(x.d, 0.5) || 1)), tickP95: pct(x.tick, 0.95), tickMax: pct(x.tick, 1),
  drawCalls: pct(x.calls, 0.5), ...extra,
})

for (const surface of SURFACES) {
  test(`real world frames ${surface.name}`, async () => {
    test.setTimeout(300_000)
    const { ctx, page } = await boot(surface)
    const info = await page.evaluate(() => window.game.perfSummary())
    if (REAL_GPU) expect(info.gpu, 'NO_GL_FLAGS run must be on the real GPU').not.toMatch(/swiftshader/i)
    for (const k of ['fpsP50', 'fpsP95', 'renderScale', 'drawCalls', 'gpu', 'refreshHz', 'frameMsP95'])
      expect(info, `perfSummary().${k}`).toHaveProperty(k)

    const rows = []
    rows.push(row(surface, 'idle', await sample(page, 3000, 'idle')))
    rows.push(row(surface, 'look', await sample(page, 3000, 'look')))
    rows.push(row(surface, 'walk', await sample(page, 3000, 'walk')))
    rows.push(row(surface, 'sprint', await sample(page, 10_000, 'sprint')))
    await page.evaluate(() => window.game.travel.teleportToPoi('patronus-sf'))
    rows.push(row(surface, 'poi-arrival', await sample(page, 3000, 'idle')))
    const after = await page.evaluate(() => window.game.perfSummary())
    const atlas = await page.evaluate(() => ({ stats: window.game.atlasStats, verify: window.game.verifyAtlasArrays() }))
    console.log(`real world ${surface.name} ${surface.width}x${surface.height}@${surface.dpr} `
      + `render ${after.renderWidth}x${after.renderHeight} scale ${after.renderScale} (${after.renderScaleMode}) `
      + `gpu ${after.gpuMs ?? 'n/a'} ms, ${after.gpu}, refresh ${after.refreshHz} Hz${HEADED ? ' (headed)' : ' (uncapped)'}`)
    console.table(rows)
    await ctx.close()

    if (!REAL_GPU) return
    /* Default settings and a GPU with headroom: the picture is untouched. */
    expect(after.renderScale, 'Auto must not lower the scale with GPU headroom').toBe(1)
    expect(after.hardwareScaling).toBe(1)
    /* The atlas pages became texture arrays by a GPU copy, never by the
     * synchronous readback that froze a frame for up to ~90 ms after
     * arriving (src/atlasArray.js), and the arrays are byte identical. */
    expect(atlas.stats.readbacks, 'atlas readbacks').toBe(0)
    expect(atlas.stats.gpuCopies).toBeGreaterThan(0)
    for (const v of atlas.verify) expect(v.diff, `${v.mat} array vs strip`).toBe(0)
    const arrival = rows.find(r => r.phase === 'poi-arrival')
    expect(arrival.worst, `${surface.name} worst frame after the POI fade lifted`).toBeLessThan(50)
    for (const r of rows) {
      if (r.phase === 'poi-arrival') continue    // chunk work still landing; worst is checked above
      if (!HEADED) expect(r.p95, `${surface.name} ${r.phase} frame work p95 fits 120 Hz`).toBeLessThan(8.3)
      if (surface.fullscreenRetina) expect(r.p95, `${surface.name} ${r.phase} p95 under 60 Hz`).toBeLessThan(16.7)
    }
  })
}

test('render scale: fixed setting and Auto under pressure', async () => {
  test.setTimeout(120_000)
  const surface = SURFACES[0]
  const { ctx, page } = await boot(surface, '&autoscale=1')
  const eng = () => page.evaluate(() => window.noa.rendering.getScene().getEngine().getHardwareScalingLevel())
  expect(await eng()).toBe(1)

  /* A fixed choice applies at once, is saved, and Auto stays out of it. */
  const fixed = await page.evaluate(() => {
    window.game.renderScale.set(50)
    return { scale: window.game.renderScale.get(), mode: window.game.renderScale.mode(),
      saved: JSON.parse(localStorage.getItem('mc-options-v1') || '{}').renderScale }
  })
  expect(fixed).toEqual({ scale: 0.5, mode: 50, saved: 50 })
  expect(await eng()).toBeCloseTo(2, 5)
  await page.evaluate(() => window.game.renderScale.set(0))
  expect(await eng()).toBe(1)

  /* Auto under forced pressure: GPU time reported over a whole frame. */
  const lowered = await page.evaluate(async () => {
    const fs = window.game.frameStats
    const realAvail = fs.gpuAvailable
    fs.gpuAvailable = true
    const stop = Date.now() + 6000
    while (Date.now() < stop && window.game.renderScale.get() === 1) {
      fs.gpuMs = fs.interval() * 2
      await new Promise((r) => requestAnimationFrame(r))
    }
    const scale = window.game.renderScale.get()
    fs.gpuAvailable = realAvail
    return scale
  })
  expect(lowered, 'Auto lowers the scale under sustained GPU pressure').toBeLessThan(1)
  expect(await eng()).toBeCloseTo(1 / lowered, 5)

  /* Pressure gone: back to 1 (hysteresis: 3 s cooldown, 4 s of relief). */
  const raised = await page.evaluate(async () => {
    const fs = window.game.frameStats
    fs.gpuAvailable = true
    const stop = Date.now() + 15000
    while (Date.now() < stop && window.game.renderScale.get() < 1) {
      fs.gpuMs = 0.5
      await new Promise((r) => requestAnimationFrame(r))
    }
    return window.game.renderScale.get()
  })
  expect(raised, 'Auto raises the scale back when the GPU has headroom').toBe(1)
  expect(await page.evaluate(() => window.game.renderScale.changes().length)).toBeGreaterThanOrEqual(2)
  await ctx.close()
})
