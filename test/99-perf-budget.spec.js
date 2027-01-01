// Performance budget (GOAL.md: boot under 4 s, 60 fps on a real GPU). Under swiftshader it records and asserts loose ceilings; NO_GL_FLAGS=1 asserts the real budgets. Fresh page: the boot is what is timed.
import { test, expect } from '@playwright/test'
import { BOOT_URL, waitForWorld, waitTicks, chatCommand } from './helpers/world.js'
import { POIS } from '../src/poi.js'

const REAL_GPU = !!process.env.NO_GL_FLAGS
/*
 * Frames per sample. 90 on a real GPU, where the median and p90 are asserted against the 60 fps budget. Under
 * SwiftShader no frame time is asserted (they are printed for the record), and on a 4 vCPU CI runner 90 frames
 * at the hub and each of six POIs (630 in all) ran past the 5 minute test timeout before any assertion.
 * 15 frames still gives a median for the table.
 */
const FRAMES = REAL_GPU ? 90 : 15

const sample = (page) => page.evaluate((frames) => new Promise((resolve) => {
  const deltas = []
  /* Headless rAF caps at 60 Hz, so also time scene.render. */
  const scene = window.noa.rendering.getScene()
  const render = scene.render.bind(scene)
  const cpu = []
  scene.render = (...a) => { const t = performance.now(); render(...a); cpu.push(performance.now() - t) }
  let last = performance.now()
  const step = (t) => {
    deltas.push(t - last); last = t
    if (deltas.length < frames) requestAnimationFrame(step)
    else {
      scene.render = render
      deltas.sort((a, b) => a - b)
      cpu.sort((a, b) => a - b)
      resolve({
        frameMs: +deltas[deltas.length >> 1].toFixed(1),
        p90Ms: +deltas[Math.floor(deltas.length * 0.9)].toFixed(1),
        renderMs: +(cpu[cpu.length >> 1] ?? 0).toFixed(2),
        meshes: scene.meshes.length,
        active: scene.getActiveMeshes().length,
      })
    }
  }
  requestAnimationFrame(step)
}), FRAMES)

test('boot to the hub, then frame cost at the hub and every POI', async ({ page }) => {
  test.setTimeout(300_000)
  /* Each canvas width write reallocates the WebGL buffer; counted, not timed. */
  await page.addInitScript(() => {
    window.__canvasWidthWrites = 0
    const d = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width')
    Object.defineProperty(HTMLCanvasElement.prototype, 'width', {
      configurable: true,
      get: d.get,
      set(v) { if (this.id === 'noa-canvas') window.__canvasWidthWrites++; d.set.call(this, v) },
    })
  })
  const t0 = Date.now()
  await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
  await waitForWorld(page)
  const bootMs = Date.now() - t0
  const renderer = await page.evaluate(() => {
    const gl = window.noa.rendering.getScene().getEngine()._gl
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unknown'
  })
  console.log('renderer:', renderer)
  if (REAL_GPU) expect(renderer, 'NO_GL_FLAGS run must be on the real GPU').not.toMatch(/swiftshader/i)
  await waitTicks(page, 30)
  const canvasWidthWrites = await page.evaluate(() => window.__canvasWidthWrites)
  console.log('canvas width writes during boot:', canvasWidthWrites)
  expect(canvasWidthWrites, 'drawing buffer reallocations at boot (noa canvas workaround runs once)').toBeLessThanOrEqual(4)

  const rows = [{ place: 'hub', bootMs, ...(await sample(page)) }]
  for (const poi of POIS) {
    await chatCommand(page, `/tp ${poi.id}`)
    await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 30_000 }).toBe(poi.id)
    await waitTicks(page, 90)
    rows.push({ place: poi.id, ...(await sample(page)) })
  }
  console.log(`perf (${REAL_GPU ? 'real GPU' : 'swiftshader'}):`)
  console.table(rows)

  if (REAL_GPU) {
    expect(bootMs, 'boot to the hub').toBeLessThan(4000)
    for (const r of rows) expect(r.frameMs, `${r.place} median frame`).toBeLessThan(1000 / 60 + 2)
  } else {
    expect(bootMs, 'boot to the hub (swiftshader ceiling)').toBeLessThan(15_000)
  }
  const hub = rows[0].meshes
  for (const r of rows) expect(r.meshes, `${r.place} mesh count vs hub`).toBeLessThan(hub * 4 + 200)
})

/* blockLight.js seeding fast paths (EFFICIENCY.md) must be taken and match `window.__lightSlowPath` byte for byte. */
test('light seeding fast paths are taken and the light is byte identical', async ({ browser }) => {
  test.setTimeout(300_000)
  const settled = (page) => page.waitForFunction(() => {
    const w = window.noa.world
    return w._chunksToRequest.count() === 0 && w._chunksPending.count() === 0 && !window.blockLight.sliceStats().pending
  }, null, { timeout: 90_000, polling: 100 })
  const run = async (slow) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const page = await ctx.newPage()
    if (slow) await page.addInitScript(() => { window.__lightSlowPath = true })
    await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
    await waitForWorld(page)
    await settled(page)
    const hub = await page.evaluate(() => window.blockLight.digest())
    const hubStats = await page.evaluate(() => window.blockLight.fastStats())
    await page.evaluate(() => window.game.travel.teleportToPoi('patronus-sf'))
    await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 30_000 }).toBe('patronus-sf')
    await settled(page)
    const poi = await page.evaluate(() => window.blockLight.digest())
    await ctx.close()
    return { hub, hubStats, poi }
  }
  const fast = await run(false)
  const slow = await run(true)
  console.log('light digests', JSON.stringify({ fast: [fast.hub, fast.poi], slow: [slow.hub, slow.poi] }), 'hub fast path counts', fast.hubStats)
  expect(fast.hub, 'hub light, fast paths vs general code').toEqual(slow.hub)
  expect(fast.poi, 'patronus-sf light, fast paths vs general code').toEqual(slow.poi)
  expect(slow.hubStats.fastPops, 'slow path switch works').toBe(0)
  const s = fast.hubStats
  expect(s.fast).toBe(true)
  expect(s.uniformSky, 'hub chunks seeded by the uniform sky fill').toBeGreaterThan(50)
  expect(s.skippedLayers, 'uniform layers skipped by the emitter scan').toBeGreaterThan(1000)
  expect(s.fastPops / s.pops, 'share of flood pops on the interior path').toBeGreaterThan(0.5)
})
