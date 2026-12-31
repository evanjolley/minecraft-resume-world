import { test, expect } from './fixtures.js'
import { MIN_X, MAX_X, MIN_Z, MAX_Z, SURFACE_Y, ID, look, waitTicks, HEADING } from './helpers/world.js'
import { CHAPTERS, LAND_ORIGIN_X, LAND_ORIGIN_Z } from '../src/builds/plots.js'

// World handedness. Each test is a claim a mirrored world cannot satisfy: the engine's own projection, and the plot table's LEFT/RIGHT as seen walking south. See the compass note in src/debugScreen.js for why +X is west.

const W = (px, pz) => [px - LAND_ORIGIN_X, pz - LAND_ORIGIN_Z]

const surfaceY = (page, x, z) => page.evaluate(([x, z]) => {
  for (let y = 185; y >= -64; y--) if (window.game.voxelAt(x, y, z) !== 0) return y
  return null
}, [x, z])

const press = async (page, code) => {
  await page.keyboard.down(code)
  await page.keyboard.up(code)
  await waitTicks(page, 2)
}

test.describe('world orientation', () => {
  test('facing +Z, the +X axis is on the right of the screen', async ({ page }) => {
    await look(page, { heading: 0, pitch: 0 })
    const { rightHanded, camDir, ndcPlusX, ndcMinusX } = await page.evaluate(() => {
      const noa = window.noa
      const scene = noa.rendering.getScene()
      const eye = scene.activeCamera.globalPosition
      const m = scene.getTransformMatrix().m
      // Babylon stores row-major with a row-vector convention: v' = v * M.
      const ndcX = (px, py, pz) => {
        const x = px * m[0] + py * m[4] + pz * m[8] + m[12]
        const w = px * m[3] + py * m[7] + pz * m[11] + m[15]
        return x / w
      }
      return {
        rightHanded: scene.useRightHandedSystem,
        camDir: [...noa.camera.getDirection()],
        ndcPlusX: ndcX(eye.x + 10, eye.y, eye.z + 20),
        ndcMinusX: ndcX(eye.x - 10, eye.y, eye.z + 20),
      }
    })

    expect(rightHanded).toBe(false)
    expect(camDir[2]).toBeCloseTo(1, 3)

    // Facing south, west is on your right, hence +X is west.
    expect(ndcPlusX).toBeGreaterThan(0)
    expect(ndcMinusX).toBeLessThan(0)
  })

  test('the hub patch runs -64..63 in x and in z', async ({ page }) => {
    expect([MIN_X, MAX_X, MIN_Z, MAX_Z]).toEqual([-64, 63, -64, 63])
    expect(await page.evaluate(() => window.game.terrain.originX)).toBe(64)
    expect(await page.evaluate(() => window.game.terrain.originZ)).toBe(64)

    expect(await page.evaluate(([x, y, z]) => window.game.voxelAt(x, y, z),
      [MIN_X, SURFACE_Y - 1, 0])).not.toBe(ID.barrier)
    expect(await page.evaluate(([x, y, z]) => window.game.voxelAt(x, y, z),
      [MAX_X + 1, SURFACE_Y - 1, 0])).toBe(ID.barrier)
  })

  test('the plot table\'s LEFT and RIGHT are the visitor\'s, walking south',
    async ({ page }) => {
      await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
      const mid = (c) => W(Math.round((c.x0 + c.x1) / 2), Math.round((c.z0 + c.z1) / 2))
      const ch1 = CHAPTERS.find(c => c.id === 'ch1')
      const ch2 = CHAPTERS.find(c => c.id === 'ch2')
      expect(ch1.side, 'the table stopped saying what this test reads').toBe('LEFT')
      expect(ch2.side).toBe('RIGHT')

      const ndc = await page.evaluate(([a, b, y]) => {
        const noa = window.noa
        const scene = noa.rendering.getScene()
        const m = scene.getTransformMatrix().m
        // noa renders on a floating origin, so convert with globalToLocal before projecting.
        const at = ([px, pz]) => {
          const [lx, ly, lz] = noa.globalToLocal([px, y, pz], null, [])
          const x = lx * m[0] + ly * m[4] + lz * m[8] + m[12]
          const w = lx * m[3] + ly * m[7] + lz * m[11] + m[15]
          return { ndc: x / w, w }
        }
        return { left: at(a), right: at(b) }
      }, [mid(ch1), mid(ch2), SURFACE_Y])

      // A point behind the camera has w < 0 and a flipped x.
      expect(ndc.left.w, 'ch1 is behind the camera').toBeGreaterThan(0)
      expect(ndc.right.w, 'ch2 is behind the camera').toBeGreaterThan(0)
      expect(ndc.left.ndc, `ch1 is labelled LEFT and projected to ${ndc.left.ndc}`)
        .toBeLessThan(0)
      expect(ndc.right.ndc, `ch2 is labelled RIGHT and projected to ${ndc.right.ndc}`)
        .toBeGreaterThan(0)
    })

  // Lower patch x is east in this engine. The peak is found by scanning, not copied from biomes.js.
  test('the massif stands east of the climb, and the compass agrees',
    async ({ page }) => {
      const climb = CHAPTERS.find(c => c.id === 'ch6')
      const plots = CHAPTERS.map(c => [c.x0, c.x1, c.z0, c.z1])
      const peak = await page.evaluate(([ox, oz, floor, plots]) => {
        const v = window.game.voxelAt
        let best = { h: -999, px: -1, pz: -1 }
        let sampled = 0
        for (let pz = 300; pz < 400; pz += 2) {
          for (let px = 0; px < 288; px += 2) {
            if (plots.some(([x0, x1, z0, z1]) => px >= x0 && px <= x1 && pz >= z0 && pz <= z1)) continue
            sampled++
            for (let y = 199; y >= floor; y--) {
              if (v(px - ox, y, pz - oz) === 0) continue
              if (y > best.h) best = { h: y, px, pz }
              break
            }
          }
        }
        return { ...best, sampled }
      }, [LAND_ORIGIN_X, LAND_ORIGIN_Z, SURFACE_Y - 4, plots])

      expect(peak.sampled).toBeGreaterThan(3_000)
      expect(peak.px, 'nothing solid in the southern quarter').toBeGreaterThan(-1)
      expect(peak.h - (SURFACE_Y - 1),
        `the highest column in the south is only ${peak.h - SURFACE_Y + 1} above the ground`)
        .toBeGreaterThan(8)
      expect(peak.px,
        `the peak is at patch x ${peak.px}, the climb runs ${climb.x0}..${climb.x1}`)
        .toBeLessThan(climb.x0)

      await press(page, 'F3')
      await look(page, { heading: HEADING.eastMinusX, pitch: 0 })
      const s = await page.evaluate(() => window.game.debug.sample())
      expect(s.facing).toBe('east')
      await press(page, 'F3')
    })

  test('spawn is on the plaza, with nothing standing over it',
    async ({ page }) => {
      /* Spawn is (0, 11) on the plaza; specs that build at spawn need open air above it. */
      const under = await page.evaluate(([y]) => window.game.voxelAt(0, y, 11),
        [SURFACE_Y - 1])
      expect(under).not.toBe(ID.air)
      expect(under).not.toBe(ID.grass)
      expect(await surfaceY(page, 0, 11)).toBe(SURFACE_Y - 1)
    })
})
