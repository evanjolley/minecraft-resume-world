/*
 * PERFORMANCE BUDGET: boot to the hub, and frame cost at the hub and every POI.
 *
 * GOAL.md's budgets are "boot under 4 s, 60 fps on a real GPU". This suite
 * usually runs under swiftshader (test/helpers/launch.js GL_FLAGS), where
 * every frame is CPU-rasterised and neither number means anything absolute.
 * So the spec does two things:
 *
 *   - under swiftshader it RECORDS (boot ms, median frame ms, meshes, active
 *     meshes, draw calls per place) and asserts only loose ceilings that a
 *     regression would blow through: boot under 15 s, no place drawing more
 *     than 4x the hub's meshes
 *   - with NO_GL_FLAGS=1 (a real GPU) it asserts the real budgets: boot under
 *     4 s, median frame under 1000/60 ms (plus 2 ms of rAF jitter)
 *
 * A fresh page, not the shared fixture: the boot is the thing being timed.
 */
import { test, expect } from '@playwright/test'
import { BOOT_URL, waitForWorld, waitTicks, chatCommand } from './helpers/world.js'
import { POIS } from '../src/poi.js'

const REAL_GPU = !!process.env.NO_GL_FLAGS

const sample = (page) => page.evaluate(() => new Promise((resolve) => {
  const deltas = []
  /* The CPU cost of a frame too (scene.render), because headless rAF is
   * capped at 60 Hz: a median of 16.7 ms says "on budget" but not by how
   * much. */
  const scene = window.noa.rendering.getScene()
  const render = scene.render.bind(scene)
  const cpu = []
  scene.render = (...a) => { const t = performance.now(); render(...a); cpu.push(performance.now() - t) }
  let last = performance.now()
  const step = (t) => {
    deltas.push(t - last); last = t
    if (deltas.length < 90) requestAnimationFrame(step)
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
}))

test('boot to the hub, then frame cost at the hub and every POI', async ({ page }) => {
  test.setTimeout(300_000)
  /* Every write to the game canvas's width reallocates its WebGL drawing
   * buffer. noa's canvas workaround used to do 24 of them in the first 12
   * frames (50 to 78 ms of boot, real GPU); main.js keeps one toggle. Babylon's
   * own sizing makes the third. Counted, not timed, so it holds on swiftshader. */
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

/*
 * LIGHT SEEDING FAST PATHS (EFFICIENCY.md, light seeding pass). blockLight.js
 * seeds a uniform chunk's sky light in one fill, skips emitter scans of
 * uniform layers, and floods interior voxels with their chunk in hand. Two
 * things must hold: the paths are taken (counts, so this holds on
 * swiftshader), and the light is byte identical to the general code, which
 * `window.__lightSlowPath` switches back on for a second boot of the same
 * world. Compared at the hub and at patronus-sf (roofs, glass, lamps).
 */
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
