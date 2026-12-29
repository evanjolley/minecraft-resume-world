/*
 * BOOT ON A SLOW NETWORK, on the build that ships. Opt-in: PERF=1.
 *
 *   npm run build:deploy
 *   PERF=1 WORLD_PORT=5243 npx playwright test -c test/playwright.config.js \
 *     test/150-boot-network.spec.js --project=chromium
 *
 * Add NO_GL_FLAGS=1 for the real GPU; under swiftshader the "first frame" and
 * "interactive" marks include CPU rasterising, which a phone does not pay.
 *
 * It serves dist/ with test/helpers/deployServer.js (deploy/_headers applied,
 * brotli, 304s, HTTP/2) rather than vite preview, because the warm-cache numbers are
 * only true if the caching rules are the deployed ones. Throttling is Chrome's
 * own (CDP Network.emulateNetworkConditions, the DevTools presets), so it is
 * Chromium only.
 *
 * Three marks per run, all from navigation start:
 *   card        first contentful paint, which is the loading card
 *   frame       the loading card hidden, which main.js does on the first render
 *   textured    the last terrain atlas page downloaded
 *   interactive ground under spawn and at the corners loaded, player at rest
 *               (the same gate test/helpers/world.js waitForWorld uses)
 * plus the bytes on the wire and the request count up to `frame`.
 *
 * It records, it does not budget. The numbers go to the console as a table.
 */
import { test, expect } from '@playwright/test'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDeployServer } from './helpers/deployServer.js'

const DIST = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const PORT = (Number(process.env.WORLD_PORT) || 5173) + 1

/* Chrome DevTools presets. Throughput in bytes per second. */
const PROFILES = {
  'Fast 3G': { latency: 562.5, downloadThroughput: 1.6 * 1024 * 1024 / 8 * 0.9, uploadThroughput: 750 * 1024 / 8 * 0.9 },
  '4G': { latency: 165, downloadThroughput: 9 * 1024 * 1024 / 8 * 0.9, uploadThroughput: 1.5 * 1024 * 1024 / 8 * 0.9 },
}

const MARKS = () => {
  window.__boot = {}
  const mark = (k) => { if (window.__boot[k] == null) window.__boot[k] = performance.now() }
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) if (e.name === 'first-contentful-paint') window.__boot.card = e.startTime
  }).observe({ type: 'paint', buffered: true })
  /* The atlas pages load after the first frame; until the last one lands,
   * terrain is drawn untextured. `textured` is when the last one finished. */
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) if (/\/textures\/atlas\d+\.png/.test(e.name)) {
      window.__boot.atlasCount = (window.__boot.atlasCount || 0) + 1
      window.__boot.textured = Math.max(window.__boot.textured || 0, e.responseEnd)
    }
  }).observe({ type: 'resource', buffered: true })
  const poll = setInterval(() => {
    const card = document.getElementById('loading')
    if (card?.classList.contains('hidden')) mark('frame')
    const noa = window.noa
    if (!noa || !window.game) return
    try {
      const g = noa.getBlock.bind(noa)
      if (g(0, 135, 0) && g(-20, 133, -20) && g(64, 135, 0) &&
          noa.ents.getPhysics(noa.playerEntity).body.atRestY() < 0) { mark('interactive'); clearInterval(poll) }
    } catch { /* not built yet */ }
  }, 20)
}

test.describe('boot on a throttled network (PERF=1)', () => {
  test.skip(!process.env.PERF, 'opt-in: PERF=1')
  test.skip(({ browserName }) => browserName !== 'chromium', 'CDP throttling is Chromium only')

  let server
  test.beforeAll(async () => {
    if (!existsSync(join(DIST, 'index.html'))) throw new Error('no dist/: run `npm run build:deploy` first')
    server = await startDeployServer(DIST, PORT)
  })
  test.afterAll(() => server?.close())

  test('cold and warm boot on Fast 3G and 4G', async ({ browser }) => {
    test.setTimeout(600_000)
    const rows = []
    for (const [name, cond] of Object.entries(PROFILES)) {
      const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 720 } })
      const page = await context.newPage()
      await page.addInitScript(MARKS)
      const cdp = await context.newCDPSession(page)
      await cdp.send('Network.enable')
      await cdp.send('Network.emulateNetworkConditions', { offline: false, ...cond })
      for (const cache of ['cold', 'warm']) {
        let bytes = 0, requests = 0, counting = true
        const onDone = (e) => { if (counting) { bytes += e.encodedDataLength; requests++ } }
        cdp.on('Network.loadingFinished', onDone)
        await page.goto(`https://127.0.0.1:${PORT}/?brain=stub&typing=off`, { waitUntil: 'commit' })
        await page.waitForFunction(() => window.__boot?.frame != null, null, { timeout: 180_000, polling: 50 })
        counting = false
        await page.waitForFunction(() => window.__boot?.interactive != null, null, { timeout: 180_000, polling: 50 })
        cdp.off('Network.loadingFinished', onDone)
        /* Atlas pages: done once the count has held still for 1.5 s. */
        let last = -1, still = 0
        while (still < 1500) {
          const n = await page.evaluate(() => window.__boot.atlasCount || 0)
          still = n === last ? still + 250 : 0; last = n
          await page.waitForTimeout(250)
        }
        const b = await page.evaluate(() => window.__boot)
        rows.push({ network: name, cache, cardMs: Math.round(b.card), frameMs: Math.round(b.frame),
          texturedMs: Math.round(b.textured), atlases: b.atlasCount,
          interactiveMs: Math.round(b.interactive), kbToFrame: Math.round(bytes / 1024), requests })
      }
      await context.close()
    }
    console.log(`boot on the deploy build (${process.env.NO_GL_FLAGS ? 'real GPU' : 'swiftshader'}):`)
    console.table(rows)
    for (const r of rows) expect(r.interactiveMs).toBeGreaterThan(0)
  })
})
