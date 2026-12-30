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
