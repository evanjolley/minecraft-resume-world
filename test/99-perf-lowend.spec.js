/*
 * LOW END PERFORMANCE: the world on an average laptop and a phone, not on
 * the M4 Pro it is built on.
 *
 * OPT IN. `PERF=1` runs it; `npm test` skips it, because it boots four fresh
 * pages and walks every POI under CPU throttling, minutes of wall time.
 *
 *   npm run build && npx vite preview --port 5242 --strictPort &
 *   PERF=1 NO_GL_FLAGS=1 WORLD_PORT=5242 npx playwright test \
 *     -c test/playwright.config.js --project=chromium test/99-perf-lowend.spec.js
 *
 * Against a PRODUCTION preview, not the dev server: dev serves hundreds of
 * unbundled modules and its boot says nothing about what a visitor loads.
 * The config reuses a server already listening on WORLD_PORT.
 *
 * HOW A WEAK MACHINE IS FAKED. Chromium's CDP `Emulation.setCPUThrottlingRate`
 * slows the renderer's main thread by the given factor (4 is Lighthouse's
 * "mid tier mobile"; 6 is a low end phone). The GPU is the real one
 * (NO_GL_FLAGS=1, ANGLE Metal) and is NOT throttled, so these profiles model
 * a slow CPU in front of a decent GPU. That is the right lever here: the
 * measured cost of this world is main thread work (chunk meshing, light),
 * while rendering is about 1 ms of CPU a frame. The mobile profile adds an
 * 844x390 LANDSCAPE viewport at deviceScaleFactor 3 with touch and Pixel 7's
 * Android Chrome user agent, which is what triples the pixels the GPU fills.
 * Landscape because portrait is the 'Rotate to play' overlay: a 390x844
 * page measured a paused world behind a card, not play. The UA is Android's,
 * not an iPhone's, because the engine underneath is Chromium either way and
 * an iOS UA would switch on IS_IOS paths WebKit owns.
 *
 * WHAT IS MEASURED, per profile:
 *   bootMs        navigation to a playable world (waitForWorld's gates)
 *   firstFrameMs  navigation to the first frame Babylon rendered
 *   hub p50/p95   120 frames standing at the hub once boot settled
 *   per POI       travel promise time (fade + build + hold), then rAF frame
 *                 deltas for the 3 s after arrival: p95 and worst, plus the
 *                 slowest single chunk call (chunkBudget.stats.worstCall)
 *   heapMB        used JS heap after the last POI
 *
 * BUDGETS, and why these numbers:
 *   - 4x throttle, boot under 6 s: GOAL.md's 4 s is a real-network desktop
 *     budget; 4x CPU on a local server is roughly a 2019 mid range laptop,
 *     where 6 s is the edge of "it loaded". 6x and mobile get 9 s.
 *   - hub p95 under 33.4 ms: never below 30 fps standing still at the hub
 *     (one dropped vsync allowed, two not).
 *   - worst frame in the 3 s after arrival under 100 ms (4x, mobile) /
 *     134 ms (6x). 100 ms is where a hitch starts to read as a freeze.
 *     chunkBudget.js stops a frame before a call that would overrun it, so
 *     the worst frame is set by the single heaviest chunk call (worstCall).
 *     That used to be 55 to 100 ms at 4x on a POI, half vertex light and
 *     half noa's greedy mesher, plus a 30 ms sky seeding scan. Light seeding
 *     and the vertex light write now run as sliced chunkBudget work
 *     (blockLight.js), so a call is noa's greedy mesher plus a chunk fill:
 *     16 to 21 ms at 4x, 25 to 32 ms at 6x, and the worst frame measured
 *     33 ms (4x) and 50 ms (6x) on 2026-12-28.
 *   - worstCall under 40 ms (4x, mobile) / 60 ms (6x): the target is about
 *     25 ms at 4x (6 ms unthrottled). A light write or seed scan creeping
 *     back into one call shows here before it shows in frames.
 *   - without throttling the 1x row only records; 99-perf-budget.spec.js
 *     already owns the desktop budgets.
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
      /* The point of the landscape viewport: measure play, not the card. */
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

    /* Let the boot backlog drain, then stand still. */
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
