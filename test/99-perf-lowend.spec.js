/*
 * Low-end performance. Opt in with PERF=1, against a production preview (dev serves unbundled modules):
 *   npm run build && npx vite preview --port 5242 --strictPort &
 *   PERF=1 NO_GL_FLAGS=1 WORLD_PORT=5242 npx playwright test -c test/playwright.config.js --project=chromium test/99-perf-lowend.spec.js
 * CDP setCPUThrottlingRate slows the main thread (4 = Lighthouse mid-tier mobile, 6 = low-end phone); the GPU is real and unthrottled.
 * Mobile is 844x390 landscape at DPR 3 with an Android UA (portrait shows the rotate card; an iOS UA flips IS_IOS paths).
 * Budgets: boot < 6 s at 4x (9 s at 6x and mobile); hub p95 < 33.4 ms; worst frame after arrival < 100 ms (134 ms at 6x);
 * chunkBudget worstCall < 40 ms (60 ms at 6x). The 1x row only records; 99-perf-budget owns desktop budgets.
 */
import { test, expect, devices } from '@playwright/test'
import { BOOT_URL, waitForWorld, waitTicks } from './helpers/world.js'
import { POIS } from '../src/poi.js'

test.skip(!process.env.PERF, 'opt in with PERF=1 (slow, throttled, needs a production preview)')

const REAL_GPU = !!process.env.NO_GL_FLAGS

const PROFILES = [
  { name: 'desktop-1x', rate: 1 },
  { name: 'desktop-4x', rate: 4, boot: 6000, hubP95: 33.4, worst: 100, call: 40 },
  { name: 'desktop-6x', rate: 6, boot: 9000, hubP95: 33.4, worst: 134, call: 60 },
  { name: 'mobile-4x', rate: 4, mobile: true, boot: 9000, hubP95: 33.4, worst: 100, call: 40 },
]

const pct = (a, p) => a.length ? +a[Math.min(a.length - 1, Math.floor(a.length * p))].toFixed(1) : 0

/* rAF deltas for `ms` or `n` frames, sorted. */
const frames = (page, { ms = 0, n = 0 }) => page.evaluate(({ ms, n }) => new Promise((resolve) => {
  const d = []
  let last = performance.now()
  const t0 = last
  const step = (t) => {
    d.push(t - last); last = t
    if ((n && d.length < n) || (ms && t - t0 < ms)) requestAnimationFrame(step)
    else resolve(d.sort((a, b) => a - b))
  }
  requestAnimationFrame(step)
}), { ms, n })

for (const prof of PROFILES) {
  test(`low end profile ${prof.name}`, async ({ browser }) => {
    test.setTimeout(600_000)
    const ctx = await browser.newContext(prof.mobile
      ? { viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
        userAgent: devices['Pixel 7'].userAgent }
      : { viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
    const page = await ctx.newPage()
    const cdp = await ctx.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: prof.rate })
    /* The first frame Babylon renders, stamped from inside the page. */
    await page.addInitScript(() => {
      const iv = setInterval(() => {
        const scene = window.noa?.rendering?.getScene?.()
        if (!scene) return
        clearInterval(iv)
        scene.onAfterRenderObservable.addOnce(() => { window.__firstFrame = performance.now() })
      }, 5)
    })

    const t0 = Date.now()
    await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
    await waitForWorld(page)
    const bootMs = Date.now() - t0
    if (prof.mobile) {
      // Landscape so play is measured, not the rotate card.
      await expect(page.locator('#m-rotate')).toBeHidden()
      expect(await page.evaluate(() => document.documentElement.classList.contains('touch'))).toBe(true)
    }
    const firstFrameMs = Math.round(await page.evaluate(() => window.__firstFrame ?? -1))
    const renderer = await page.evaluate(() => {
      const gl = window.noa.rendering.getScene().getEngine()._gl
      const ext = gl.getExtension('WEBGL_debug_renderer_info')
      return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'
    })
    if (REAL_GPU) expect(renderer, 'NO_GL_FLAGS run must be on the real GPU').not.toMatch(/swiftshader/i)

    await page.waitForFunction(() => window.game.chunkBudget.backlog() === 0, null, { timeout: 60_000, polling: 200 })
    await waitTicks(page, 30)
    const hub = await frames(page, { n: 120 })
    const hubInfo = await page.evaluate(() => ({
      scaling: window.noa.rendering.getScene().getEngine().getHardwareScalingLevel(),
      add: window.noa.world._chunkAddDistance.join('/'),
    }))
    const rows = [{ place: 'hub', bootMs, firstFrameMs, p50: pct(hub, 0.5), p95: pct(hub, 0.95),
      worst: pct(hub, 1), scaling: hubInfo.scaling, add: hubInfo.add }]

    for (const poi of POIS) {
      await page.evaluate(() => { window.game.chunkBudget.stats.worstCall = 0; window.game.chunkBudget.stats.worstWhat = '' })
      const travelMs = await page.evaluate(async (id) => {
        const t = performance.now()
        const r = await window.game.travel.teleportToPoi(id)
        if (!r?.ok) throw new Error(`travel to ${id} failed: ${r?.error}`)
        return Math.round(performance.now() - t)
      }, poi.id)
      const after = await frames(page, { ms: 3000 })
      const { worstCall, worstWhat } = await page.evaluate(() => {
        const s = window.game.chunkBudget.stats
        return { worstCall: +s.worstCall.toFixed(1), worstWhat: s.worstWhat }
      })
      rows.push({ place: poi.id, travelMs, p50: pct(after, 0.5), p95: pct(after, 0.95), worst: pct(after, 1), worstCall, worstWhat })
    }
    const heapMB = await page.evaluate(() => Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1048576))
    rows[0].heapMB = heapMB
    console.log(`low end ${prof.name} (rate ${prof.rate}, ${renderer}):`)
    console.table(rows)
    await ctx.close()

    if (!prof.boot || !REAL_GPU) return
    expect(bootMs, `${prof.name} boot`).toBeLessThan(prof.boot)
    expect(rows[0].p95, `${prof.name} hub p95`).toBeLessThan(prof.hubP95)
    for (const r of rows.slice(1)) {
      expect(r.worst, `${prof.name} ${r.place} worst frame after arrival`).toBeLessThan(prof.worst)
      expect(r.worstCall, `${prof.name} ${r.place} slowest chunk call (${r.worstWhat})`).toBeLessThan(prof.call)
    }
  })
}
