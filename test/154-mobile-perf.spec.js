// Mobile performance on landscape phones with live touch input. Opt in with PERF=1; needs the deploy build:
// npm run build:deploy
// PERF=1 NO_GL_FLAGS=1 WORLD_PORT=5255 npx playwright test -c test/playwright.config.js --project=chromium test/154-mobile-perf.spec.js
// Serves dist/ via test/helpers/deployServer.js on WORLD_PORT + 2 (vite preview ignores _headers).
// Pixel 7 and iPhone 15 surfaces, both on Chromium since WebKit has no CDP CPU throttling. Real GPU; CPU at 1x and 4x.
// Budgets (4x, real GPU): hub p95 < 33.4 ms, worst frame after POI arrival < 100 ms, touch < 1 ms per frame, as in test/99-perf-lowend.spec.js.
import { test, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BOOT_URL, waitForWorld, waitTicks } from './helpers/world.js'
import { startDeployServer } from './helpers/deployServer.js'
import { POIS } from '../src/poi.js'

test.skip(!process.env.PERF, 'opt in with PERF=1 (slow, throttled, needs the deploy build)')
test.skip(({ browserName }) => browserName !== 'chromium', 'CPU and network throttling are CDP, Chromium only')

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const PORT = (Number(process.env.WORLD_PORT) || 5173) + 2
const ORIGIN = `https://127.0.0.1:${PORT}`
const REAL_GPU = !!process.env.NO_GL_FLAGS

const PHONES = {
  'pixel7': { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2.6 },
  'iphone15': { viewport: { width: 852, height: 393 }, deviceScaleFactor: 3 },
}
const PROFILES = []
for (const phone of Object.keys(PHONES)) for (const rate of [1, 4]) PROFILES.push({ phone, rate })

const BUDGET = { hubP95: 33.4, worst: 100, touchPerFrame: 1 }
const NET_4G = { latency: 165, downloadThroughput: 9 * 1024 * 1024 / 8 * 0.9, uploadThroughput: 1.5 * 1024 * 1024 / 8 * 0.9 }

const pct = (a, p) => a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1) : 0

const INIT = () => {
  window.__perf = { touchMs: 0, touchCalls: 0 }
  const iv = setInterval(() => {
    const scene = window.noa?.rendering?.getScene?.()
    if (!scene) return
    clearInterval(iv)
    scene.onAfterRenderObservable.addOnce(() => { window.__perf.firstFrame = performance.now() })
  }, 5)
  const add = EventTarget.prototype.addEventListener
  EventTarget.prototype.addEventListener = function (type, fn, opts) {
    if (this instanceof Element && this.id === 'touch-ui' && typeof fn === 'function') {
      const inner = fn
      fn = function (e) {
        const t = performance.now()
        try { return inner.call(this, e) } finally { window.__perf.touchMs += performance.now() - t; window.__perf.touchCalls++ }
      }
    }
    return add.call(this, type, fn, opts)
  }
  addEventListener('touchstart', (e) => { window.__perf.lastStart = e.timeStamp }, { capture: true, passive: true })
  addEventListener('touchmove', (e) => { window.__perf.lastMove = e.timeStamp }, { capture: true, passive: true })
}

// CDP wants the full set of live points each time.
function touches(cdp) {
  const live = new Map()
  const send = (type) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: [...live].map(([id, p]) => ({ id, x: p.x, y: p.y })),
  })
  return {
    async down(id, x, y) { live.set(id, { x, y }); await send('touchStart') },
    async move(id, x, y) { live.set(id, { x, y }); await send('touchMove') },
    async up(id) { live.delete(id); await send('touchEnd') },
    async releaseAll() { for (const id of [...live.keys()]) await this.up(id) },
  }
}

const centreOf = (page, sel) => page.evaluate((s) => {
  const r = document.querySelector(s).getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}, sel)

async function framesWithTouch(page, t, { ms = 0, n = 0 }) {
  const up = await centreOf(page, '.tc-dpad .tc-btn:nth-child(2)')
  const jump = await centreOf(page, '.tc-right')
  const vw = page.viewportSize()
  const lx = vw.width * 0.6, ly = vw.height * 0.4
  await page.evaluate(() => { window.__perf.touchMs = 0; window.__perf.touchCalls = 0 })
  const sampling = page.evaluate(({ ms, n }) => new Promise((resolve) => {
    const d = []
    let last = performance.now()
    const t0 = last
    const step = (now) => {
      d.push(now - last); last = now
      if ((n && d.length < n) || (ms && now - t0 < ms)) requestAnimationFrame(step)
      else resolve({ d: d.sort((a, b) => a - b), touchMs: window.__perf.touchMs, calls: window.__perf.touchCalls })
    }
    requestAnimationFrame(step)
  }), { ms, n })
  let done = false
  sampling.then(() => { done = true }, () => { done = true })
  await t.down(1, up.x, up.y)
  await t.down(2, lx, ly)
  let i = 0
  while (!done) {
    i++
    const x = lx + 120 * Math.sin(i / 10)
    await t.move(2, x, ly + 20 * Math.sin(i / 7))
    if (i % 25 === 0) { await t.down(3, jump.x, jump.y); await t.up(3) }
    await page.waitForTimeout(16)
  }
  await t.releaseAll()
  const r = await sampling
  return { frames: r.d, touchMs: r.touchMs, calls: r.calls }
}

// Latency from the touchstart's own timestamp to the first rAF showing the change.
async function latency(page, t, kind) {
  const target = kind === 'dpad'
    ? await centreOf(page, '.tc-dpad .tc-btn:nth-child(2)')
    : (() => { const v = page.viewportSize(); return { x: v.width * 0.6, y: v.height * 0.4 } })()
  await waitTicks(page, 10)
  const watch = page.evaluate((k) => new Promise((resolve) => {
    const noa = window.noa
    const read = () => k === 'dpad'
      ? [...noa.ents.getPositionData(noa.playerEntity).position]
      : [noa.camera.heading, noa.camera.pitch]
    const base = read()
    const key = k === 'dpad' ? 'lastStart' : 'lastMove'
    window.__perf[key] = null
    const t0 = performance.now()
    const step = (now) => {
      const cur = read()
      const moved = cur.some((v, i) => Math.abs(v - base[i]) > 1e-4)
      if (moved && window.__perf[key] != null) return resolve(+(now - window.__perf[key]).toFixed(1))
      if (now - t0 > 3000) return resolve(-1)
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
  }), kind)
  await page.waitForTimeout(50)
  await t.down(4, target.x, target.y)
  if (kind === 'look') { await t.move(4, target.x + 40, target.y) }
  const ms = await watch
  await t.up(4)
  await waitTicks(page, 10)
  return ms
}

test.describe('mobile performance (PERF=1)', () => {
  let server
  test.beforeAll(async () => {
    if (!existsSync(join(DIST, 'index.html'))) throw new Error('no dist/: run `npm run build:deploy` first')
    server = await startDeployServer(DIST, PORT)
  })
  test.afterAll(() => server?.close())

  for (const prof of PROFILES) {
    test(`${prof.phone} at ${prof.rate}x CPU, touch in use`, async ({ browser }) => {
      test.setTimeout(600_000)
      const ctx = await browser.newContext({ ...PHONES[prof.phone], isMobile: true, hasTouch: true, ignoreHTTPSErrors: true })
      const page = await ctx.newPage()
      const cdp = await ctx.newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.rate })
      await page.routeWebSocket(/^wss?:\/\//, () => {})
      await page.addInitScript(INIT)

      const t0 = Date.now()
      await page.goto(ORIGIN + BOOT_URL, { waitUntil: 'domcontentloaded' })
      await waitForWorld(page, { deploy: true })
      const bootMs = Date.now() - t0
      await page.waitForFunction(() => !!window.game.touch, null, { timeout: 30_000 })
      const info = await page.evaluate(() => {
        const gl = window.noa.rendering.getScene().getEngine()._gl
        const ext = gl.getExtension('WEBGL_debug_renderer_info')
        return {
          renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown',
          firstFrameMs: Math.round(window.__perf.firstFrame ?? -1),
          scaling: window.noa.rendering.getScene().getEngine().getHardwareScalingLevel(),
          canvas: `${window.noa.container.canvas.width}x${window.noa.container.canvas.height}`,
        }
      })
      if (REAL_GPU) expect(info.renderer, 'NO_GL_FLAGS run must be on the real GPU').not.toMatch(/swiftshader/i)

      await page.waitForFunction(() => window.game.chunkBudget.backlog() === 0, null, { timeout: 90_000, polling: 200 })
      await waitTicks(page, 30)
      const t = touches(cdp)

      const hub = await framesWithTouch(page, t, { n: 150 })
      const hubFrames = hub.frames.length
      const dpadMs = await latency(page, t, 'dpad')
      const lookMs = await latency(page, t, 'look')
      const rows = [{
        place: 'hub', firstFrameMs: info.firstFrameMs, bootMs, p50: pct(hub.frames, 0.5), p95: pct(hub.frames, 0.95),
        worst: pct(hub.frames, 1), touchMsPerFrame: +(hub.touchMs / hubFrames).toFixed(3), dpadMs, lookMs,
      }]

      for (const poi of POIS) {
        const travelMs = await page.evaluate(async (id) => {
          const s = performance.now()
          const r = await window.game.travel.teleportToPoi(id)
          if (!r?.ok) throw new Error(`travel to ${id} failed: ${r?.error}`)
          return Math.round(performance.now() - s)
        }, poi.id)
        const after = await framesWithTouch(page, t, { ms: 3000 })
        rows.push({ place: poi.id, travelMs, p50: pct(after.frames, 0.5), p95: pct(after.frames, 0.95),
          worst: pct(after.frames, 1), touchMsPerFrame: +(after.touchMs / after.frames.length).toFixed(3) })
      }
      console.log(`mobile ${prof.phone} ${prof.rate}x (${info.renderer}, canvas ${info.canvas}, scaling ${info.scaling}):`)
      console.table(rows)
      await ctx.close()

      if (prof.rate < 4 || !REAL_GPU) return
      expect(rows[0].p95, 'hub p95').toBeLessThan(BUDGET.hubP95)
      for (const r of rows) expect(r.touchMsPerFrame, `${r.place} touch ms per frame`).toBeLessThan(BUDGET.touchPerFrame)
      for (const r of rows.slice(1)) expect(r.worst, `${r.place} worst frame after arrival`).toBeLessThan(BUDGET.worst)
    })
  }

  test('pixel7 4G cold boot, lazy touch chunk included', async ({ browser }) => {
    test.setTimeout(300_000)
    const ctx = await browser.newContext({ ...PHONES.pixel7, isMobile: true, hasTouch: true, ignoreHTTPSErrors: true })
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
    await cdp.send('Network.enable')
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true })
    await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NET_4G })
    await page.routeWebSocket(/^wss?:\/\//, () => {})
    await page.addInitScript(INIT)
    let bytes = 0
    cdp.on('Network.loadingFinished', (e) => { bytes += e.encodedDataLength })
    await page.goto(ORIGIN + BOOT_URL, { waitUntil: 'commit' })
    await page.waitForFunction(() => !!window.game?.touch, null, { timeout: 240_000, polling: 50 })
    const touchReadyMs = await page.evaluate(() => Math.round(performance.now()))
    await waitForWorld(page, { deploy: true })
    const r = await page.evaluate(() => {
      const chunk = performance.getEntriesByType('resource').find((e) => /\/assets\/touch-[\w-]+\.js$/.test(e.name))
      return {
        firstFrameMs: Math.round(window.__perf.firstFrame ?? -1),
        interactiveMs: Math.round(performance.now()),
        touchChunk: chunk ? `${Math.round(chunk.startTime)}-${Math.round(chunk.responseEnd)} ms, ${(chunk.encodedBodySize / 1024).toFixed(1)} KB` : 'not fetched',
      }
    })
    console.log('mobile 4G cold boot (pixel7, 4x CPU):')
    console.table([{ ...r, touchReadyMs, kbTotal: Math.round(bytes / 1024) }])
    await ctx.close()
    expect(r.touchChunk).not.toBe('not fetched')
  })
})
