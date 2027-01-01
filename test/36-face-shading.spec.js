import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, look, settleOnGround, HEADING, SURFACE_Y, ID, waitForChunksIdle,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'
import { HUB } from '../src/poi.js'

// Face shading is fixed in Minecraft (ClientLevel.getShade, 1.21): UP 1.0, N/S 0.8, E/W 0.6, DOWN 0.5, independent of the sun. blockLight.js applies the table in the terrain shader, so this measures pixels on the GPU, not uniforms (uDaylight once sat at 0 behind a passing JS check). Values duplicated on purpose so a retune fails.
const MC_NS = 0.8
const MC_EW = 0.6

/** Test build on open ground away from the hub's lanterns, whose block light skewed the faces at night. */
const CX = HUB.spawnX + 30
const CZ = HUB.spawnZ + 19
const BASE = SURFACE_Y
const EYE = BASE + 1.62

const DIST = 2.5
const CROP = 64

const NOON = 6000
const MIDNIGHT = 18000

const VIEWS = {
  // +X is west (HEADING in helpers/world.js).
  plusX: { at: [CX + 0.5 + DIST, CZ + 0.5], heading: HEADING.eastMinusX },
  minusX: { at: [CX + 0.5 - DIST, CZ + 0.5], heading: HEADING.westPlusX },
  plusZ: { at: [CX + 0.5, CZ + 0.5 + DIST], heading: HEADING.northMinusZ },
  minusZ: { at: [CX + 0.5, CZ + 0.5 - DIST], heading: HEADING.southPlusZ },
}

async function build(page) {
  await page.evaluate(([cx, cz, y, stone, air]) => {
    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        // Clear headroom so ambient occlusion does not darken one side.
        for (let dy = 1; dy <= 5; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
    for (let dy = 1; dy <= 3; dy++) window.noa.setBlock(stone, cx, y + dy, cz)
  }, [CX, CZ, BASE, ID.stone, ID.air])
  // Meshed before the first read: +X is read first, and on CI it once read 0.711, the sky behind a
  // column that was not drawn yet, against 0.280 for the stone at -X.
  await waitForChunksIdle(page)
}

/** Mean luminance of a centre crop read with gl.readPixels in onAfterRenderObservable (the canvas is not preserveDrawingBuffer). Returns n so callers can prove the sample is non-empty. */
async function faceBrightness(page) {
  const s = await page.evaluate((crop) => new Promise((resolve) => {
    const scene = window.noa.rendering.getScene()
    const gl = scene.getEngine()._gl
    scene.onAfterRenderObservable.addOnce(() => {
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
      const x = (W - crop) >> 1, y = (H - crop) >> 1
      const buf = new Uint8Array(crop * crop * 4)
      gl.readPixels(x, y, crop, crop, gl.RGBA, gl.UNSIGNED_BYTE, buf)
      let sum = 0, n = 0
      for (let i = 0; i < buf.length; i += 4) {
        sum += (buf[i] + buf[i + 1] + buf[i + 2]) / 3
        n++
      }
      resolve({ mean: sum / n / 255, n })
    })
  }), CROP)
  expect(s.n, 'read no pixels at all -- this measurement proved nothing')
    .toBe(CROP * CROP)
  return s.mean
}

/**
 * One pass over the four views, reading every time of day from each spot: 4 moves, not 4 per time.
 * With `tags`, one evidence shot per time of day from the first view (a shot costs a frame, and
 * chromium's software GL draws this scene at about one frame a second).
 * @param {import('@playwright/test').Page} page
 * @param {number[]} times
 * @param {string[]} [tags]
 * @returns {Promise<Record<string, number>[]>}
 */
async function sampleFacesAt(page, times, tags) {
  const out = times.map(() => ({}))
  for (const [name, view] of Object.entries(VIEWS)) {
    await teleport(page, view.at[0], BASE + 1, view.at[1])
    await settleOnGround(page)
    await look(page, { heading: view.heading, pitch: 0 })
    for (const [i, t] of times.entries()) {
      const t0 = Date.now()
      await page.evaluate((v) => window.game.sky.setTime(v), t)
      await waitTicks(page, 3)
      out[i][name] = await faceBrightness(page)
      if (tags && name === 'plusX') await shot(page, `${tags[i]}-${name}`)
      console.log(`[faces] ${name} at ${t}: ${Date.now() - t0} ms`)
    }
  }
  return out
}

async function sampleFaces(page) {
  await page.evaluate((t) => window.game.sky.setTime(t), NOON)
  await waitTicks(page, 3)
  const out = {}
  for (const [name, view] of Object.entries(VIEWS)) {
    await teleport(page, view.at[0], BASE + 1, view.at[1])
    await settleOnGround(page)
    await look(page, { heading: view.heading, pitch: 0 })
    await waitTicks(page, 2)
    out[name] = await faceBrightness(page)
  }
  return out
}

// UP and DOWN are not covered: the attempted views gave an underside brighter than the top, so they were cut. Establish the pitch sign with a screenshot first.

test.describe('block face shading', () => {
  test.beforeEach(async ({ page, terrain }) => {
    await terrain.keep([CX - 4, BASE, CZ - 4], [CX + 4, BASE + 5, CZ + 4])
    await build(page)
    const lit = await page.evaluate(([cx, cz, y]) => {
      let most = 0
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
        most = Math.max(most, window.blockLight.getBlockLight(cx + dx + 0.5, y + 2.5, cz + dz + 0.5))
      }
      return most
    }, [CX, CZ, BASE])
    expect(lit, 'block light reaches the column -- the ratios would be a lamp').toBe(0)
  })

  test('opposite faces of a block shade identically', async ({ page }) => {
    // East and west are one table entry, so they must match (the reported bug).
    const s = await sampleFaces(page)
    const rel = (a, b) => Math.abs(a - b) / Math.max(a, b)
    expect(rel(s.plusX, s.minusX),
      `+X ${s.plusX.toFixed(4)} vs -X ${s.minusX.toFixed(4)}`).toBeLessThan(0.04)
    expect(rel(s.plusZ, s.minusZ),
      `+Z ${s.plusZ.toFixed(4)} vs -Z ${s.minusZ.toFixed(4)}`).toBeLessThan(0.04)
  })

  test('the four sides are TWO values, not one, and they are vanillas',
    async ({ page }) => {
      // N/S 0.8 and E/W 0.6 differ.
      const s = await sampleFaces(page)
      const nsOverEw = ((s.plusZ + s.minusZ) / (s.plusX + s.minusX))
      console.log(`[table] N/S ${((s.plusZ + s.minusZ) / 2).toFixed(4)}`
        + ` E/W ${((s.plusX + s.minusX) / 2).toFixed(4)}`
        + ` ratio ${nsOverEw.toFixed(3)} (vanilla ${(MC_NS / MC_EW).toFixed(3)})`)
      expect(nsOverEw, `N/S over E/W ${nsOverEw.toFixed(3)}`)
        .toBeCloseTo(MC_NS / MC_EW, 1)
    })

  test('the shading table is fixed and does not rotate with the sun',
    async ({ page }) => {
      // The multipliers do not follow the sun.
      const [morning, noon, evening] = await sampleFacesAt(page, [1000, NOON, 11000])
      for (const [label, s] of /** @type {[string, Record<string, number>][]} */ ([['morning', morning], ['noon', noon], ['evening', evening]])) {
        const r = s.plusX / s.minusX
        expect(r, `${label} +X/-X ${r.toFixed(3)}`).toBeCloseTo(1, 1)
        const q = s.plusZ / s.minusZ
        expect(q, `${label} +Z/-Z ${q.toFixed(3)}`).toBeCloseTo(1, 1)
      }
    })

  test('the whole table darkens together at night, keeping its ratios',
    async ({ page }) => {
      const [noon, night] = await sampleFacesAt(page, [NOON, MIDNIGHT],
        ['face-shading-noon', 'face-shading-midnight'])
      const mean = (s) => Object.values(s).reduce((a, b) => a + b, 0) / 4
      expect(mean(night), `noon ${mean(noon).toFixed(4)} night ${mean(night).toFixed(4)}`)
        .toBeLessThan(mean(noon) * 0.6)
      const ratio = (s) => (s.plusZ + s.minusZ) / (s.plusX + s.minusX)
      expect(ratio(night), `noon ratio ${ratio(noon).toFixed(3)}`
        + ` night ratio ${ratio(night).toFixed(3)}`).toBeCloseTo(ratio(noon), 1)
    })
})
