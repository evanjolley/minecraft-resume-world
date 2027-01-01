import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, settleOnGround, look, measureFps, HEADING, SURFACE_Y, ID,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Entities are lit by vanilla's two fixed lights (Lighting.java DIFFUSE_LIGHT_0 (0.2, 1.0, -0.7) and DIFFUSE_LIGHT_1 (-0.2, 1.0, 0.7), summed by light.glsl as min(1, (d0 + d1) * 0.6 + 0.4)). A face along Z gets 0.568, along X 0.162.
// Measured with gl.readPixels in onAfterRenderObservable: the canvas is not preserveDrawingBuffer, and frozen materials can hide a correct JS value.

const NOON = 6000

const DIST = 2.2
const CROP = 48

// Fraction of frame height from the bottom (gl.readPixels order); his shirt is near black, so sample the face.
const FACE_Y = 0.63

const D0 = [0.2, 1.0, -0.7]
const D1 = [-0.2, 1.0, 0.7]
const FLOOR = 0.4
const POWER = 0.6

const median = (xs) => xs.toSorted((a, b) => a - b)[xs.length >> 1]

const unit = (v) => {
  const n = Math.hypot(v[0], v[1], v[2])
  return [v[0] / n, v[1] / n, v[2] / n]
}
const mixLight = (n) => {
  const dot = (a) => Math.max(0, a[0] * n[0] + a[1] * n[1] + a[2] * n[2])
  return Math.min(1, (dot(unit(D0)) + dot(unit(D1))) * POWER + FLOOR)
}

const VIEWS = {
  // +X is west in this engine; see HEADING in helpers/world.js.
  plusX: { off: [DIST, 0], heading: HEADING.eastMinusX, normal: [1, 0, 0] },
  minusX: { off: [-DIST, 0], heading: HEADING.westPlusX, normal: [-1, 0, 0] },
  plusZ: { off: [0, DIST], heading: HEADING.northMinusZ, normal: [0, 0, 1] },
  minusZ: { off: [0, -DIST], heading: HEADING.southPlusZ, normal: [0, 0, -1] },
}

async function faceBrightness(page) {
  const s = await page.evaluate(([crop, faceY]) => new Promise((resolve) => {
    const scene = window.noa.rendering.getScene()
    const gl = scene.getEngine()._gl
    scene.onAfterRenderObservable.addOnce(() => {
      const W = gl.drawingBufferWidth, H = gl.drawingBufferHeight
      const buf = new Uint8Array(crop * crop * 4)
      gl.readPixels((W - crop) >> 1, Math.round(H * faceY) - (crop >> 1),
        crop, crop, gl.RGBA, gl.UNSIGNED_BYTE, buf)
      let sum = 0, n = 0
      for (let i = 0; i < buf.length; i += 4) {
        sum += (buf[i] + buf[i + 1] + buf[i + 2]) / 3
        n++
      }
      resolve({ mean: sum / n / 255, n })
    })
  }), [CROP, FACE_Y])
  expect(s.n, 'read no pixels at all -- this measurement proved nothing')
    .toBe(CROP * CROP)
  return s.mean
}

async function circle(page, tag) {
  const at = await page.evaluate(() => [...window.game.aiEvan.position])
  /* Seed his look dice so he always turns to the camera. */
  await page.evaluate(() => window.game.aiEvan._setLookRandom(() => 0))
  const out = {}
  for (const [name, v] of Object.entries(VIEWS)) {
    await teleport(page, at[0] + v.off[0], at[1] + 1, at[2] + v.off[1])
    await settleOnGround(page)
    await look(page, { heading: v.heading, pitch: 0.12 })
    await waitTicks(page, 45)
    out[name] = await faceBrightness(page)
    if (tag) await shot(page, `${tag}-${name}`)
  }
  await page.evaluate(() => window.game.aiEvan._setLookRandom(null))
  return out
}

test.describe('an entity is shaded by two fixed lights, not one', () => {
  test.beforeEach(async ({ page }) => {
    await page.evaluate((t) => window.game.sky.setTime(t), NOON)
    await waitTicks(page, 3)
  })

  test('the rig exists, is two lights, and points where vanilla points',
    async ({ page }) => {
      const rig = await page.evaluate(() => {
        const scene = window.noa.rendering.getScene()
        return scene.lights
          .filter((l) => /^entity-rig-/.test(l.name))
          .map((l) => ({
            name: l.name,
            dir: [l.direction.x, l.direction.y, l.direction.z],
            intensity: l.intensity,
            included: l.includedOnlyMeshes.length,
          }))
      })
      expect(rig.length, `lights found: ${JSON.stringify(rig)}`).toBe(2)
      // Babylon direction is the way light travels; Minecraft points at the source, so negated.
      for (const [i, want] of [unit(D0), unit(D1)].entries()) {
        for (const [c, axis] of ['x', 'y', 'z'].entries()) {
          expect(rig[i].dir[c], `${rig[i].name}.${axis}`).toBeCloseTo(-want[c], 4)
        }
      }
      // Babylon sums ndl*intensity, so both must carry full intensity.
      expect(rig[0].intensity).toBeCloseTo(rig[1].intensity, 5)
      expect(rig[0].included, 'the rig lights nothing -- no entity mesh was'
        + ' ever adopted, so every pixel test below is measuring the floor')
        .toBeGreaterThan(0)
    })

  test('no entity mesh is left on the sun light as well', async ({ page }) => {
    const n = await page.evaluate(() => {
      const scene = window.noa.rendering.getScene()
      const rig = scene.lights.filter((l) => /^entity-rig-/.test(l.name))
      const sun = scene.lights.find((l) => l.name === 'light')
      const onRig = new Set(rig.flatMap((l) => l.includedOnlyMeshes))
      const excluded = new Set(sun.excludedMeshes)
      return { rig: onRig.size, alsoOnSun: [...onRig].filter((m) => !excluded.has(m)).length }
    })
    expect(n.rig, 'no meshes on the rig at all').toBeGreaterThan(0)
    expect(n.alsoOnSun, `${n.alsoOnSun} of ${n.rig} rig meshes still take the`
      + ' sun light too').toBe(0)
  })

  test('walking in a circle around Evan changes how brightly he is lit',
    async ({ page }) => {
      const s = await circle(page, 'entity-rig-noon')
      const label = Object.entries(s)
        .map(([k, v]) => `${k} ${v.toFixed(4)}`).join(', ')
      console.log(`[circle] ${label}`)

      const zPair = (s.plusZ + s.minusZ) / 2
      const xPair = (s.plusX + s.minusX) / 2
      expect(zPair / xPair, `Z-facing ${zPair.toFixed(4)} vs X-facing`
        + ` ${xPair.toFixed(4)}, ratio ${(zPair / xPair).toFixed(3)}`)
        .toBeGreaterThan(1.12)
    })

  test('opposite sides of the circle still match, which is report #6 again',
    async ({ page }) => {
      const s = await circle(page)
      const rel = (a, b) => Math.abs(a - b) / Math.max(a, b)
      expect(rel(s.plusX, s.minusX), `+X ${s.plusX.toFixed(4)} vs -X`
        + ` ${s.minusX.toFixed(4)}`).toBeLessThan(0.06)
      expect(rel(s.plusZ, s.minusZ), `+Z ${s.plusZ.toFixed(4)} vs -Z`
        + ` ${s.minusZ.toFixed(4)}`).toBeLessThan(0.06)
    })

  test('the arithmetic this rig is supposed to implement', async ({ page }) => {
    // Read the live floor so a retune of ENTITY_FLOOR in entityLight.js fails this test.
    const diffuse = await page.evaluate(() => window.game.skinMaterial.diffuseColor.r)
    expect(diffuse, 'the rig no longer splits the light the way POWER says')
      .toBeCloseTo(POWER, 5)
    expect(1 - diffuse, 'the rig no longer leaves the floor FLOOR says')
      .toBeCloseTo(FLOOR, 5)

    // Expected: 0.7395 (Z face) vs 0.4970 (X face), ratio 1.488 before texture.
    expect(mixLight([0, 0, 1])).toBeCloseTo(0.7395, 4)
    expect(mixLight([0, 0, -1])).toBeCloseTo(0.7395, 4)
    expect(mixLight([1, 0, 0])).toBeCloseTo(0.4970, 4)
    expect(mixLight([-1, 0, 0])).toBeCloseTo(0.4970, 4)
    expect(mixLight([0, 0, 1]) / mixLight([1, 0, 0])).toBeCloseTo(1.488, 3)
    expect(mixLight([1, 0, 0])).toBeGreaterThan(FLOOR)
    expect(mixLight([0, 1, 0])).toBeGreaterThan(mixLight([0, 0, 1]))
  })

  test('the payoff, in six frames: Evan from every side, from above, and the'
    + ' things that did NOT change', async ({ page, terrain }) => {
    const at = await page.evaluate(() => [...window.game.aiEvan.position])

    await teleport(page, at[0] + 0.6, at[1] + 5, at[2] + 0.6)
    await look(page, { heading: HEADING.northMinusZ, pitch: 1.2 })
    await waitTicks(page, 3)
    await shot(page, 'entity-rig-from-above')

    const CX = 30, CZ = 30, BASE = SURFACE_Y
    await terrain.keep([CX - 4, BASE, CZ - 4], [CX + 4, BASE + 6, CZ + 4])
    await page.evaluate(([cx, cz, y, stone, air]) => {
      for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 4; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
      for (let dy = 1; dy <= 2; dy++) window.noa.setBlock(stone, cx, y + dy, cz)
    }, [CX, CZ, BASE, ID.stone, ID.air])
    await waitTicks(page, 5)
    await teleport(page, CX + 3.2, BASE + 1, CZ + 3.2)
    await settleOnGround(page)
    await look(page, { heading: HEADING.northMinusZ + Math.PI / 4, pitch: 0.12 })
    await waitTicks(page, 3)
    await shot(page, 'entity-rig-terrain-faces')

    // Non-cube meshes keep noa's vertical light and must be unchanged.
    await page.evaluate(async ([cx, cz, y]) => {
      const { BLOCK_TYPES } = await window.__src('blocks.js')
      const id = (k) => BLOCK_TYPES.find((d) => d.key === k)?.id
      const slab = id('stone_slab') ?? id('oak_slab') ?? id('cobblestone_slab')
      const torch = id('torch')
      if (slab) window.noa.setBlock(slab, cx + 2, y + 1, cz)
      if (torch) window.noa.setBlock(torch, cx - 2, y + 1, cz)
    }, [CX, CZ, BASE])
    await waitTicks(page, 5)
    await teleport(page, CX + 0.5, BASE + 1, CZ + 3.2)
    await settleOnGround(page)
    await look(page, { heading: HEADING.northMinusZ, pitch: 0.28 })
    await waitTicks(page, 3)
    await shot(page, 'entity-rig-noncube')
  })

  test('two more lights do not cost a frame', async ({ page }) => {
    // Cost is measured relative: rig off, on, off in the same scene.
    const rigLights = () => page.evaluate(() => window.noa.rendering.getScene().lights
      .filter((l) => /^entity-rig-/.test(l.name)).length)
    expect(await rigLights(), 'no rig to measure').toBe(2)
    const setRig = (on) => page.evaluate((v) => {
      for (const l of window.noa.rendering.getScene().lights) {
        if (/^entity-rig-/.test(l.name)) l.setEnabled(v)
      }
    }, on)
    // Interleaved off/on pairs compared by median. One 1.5 s window per state was noise at software
    // GL rates: at 7 to 15 fps a window with nothing changed swings 30% (GC, chunk work), and the
    // first window after a toggle also carries the material rebuild. Each window waits a few frames
    // past the toggle, and the median of four drops the odd slow one either way.
    try {
      const off = [], on = []
      for (let i = 0; i < 4; i++) {
        await setRig(false)
        await waitFrames(page, 5)
        off.push(await measureFps(page, 1000))
        await setRig(true)
        await waitFrames(page, 5)
        on.push(await measureFps(page, 1000))
      }
      const f = (xs) => xs.map((x) => x.toFixed(1)).join(' ')
      console.log(`[budget] fps without the rig ${f(off)}, with it ${f(on)}`)
      expect(median(on) / median(off), `median fps ${f(off)} -> ${f(on)} with the rig`).toBeGreaterThan(0.85)
    } finally {
      await setRig(true)
    }
  })
})
