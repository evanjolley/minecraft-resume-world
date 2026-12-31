// Hometown photograph at the Omaha POI: a public-domain photo of the Millard water tower (Dmartin969, Wikimedia Commons) on the lawn before src/builds/poi/millard-north.js. Placement is asserted by coordinates and must stay out of the head-on view of the entrance; whether it looks right is the screenshots' job. Every sample is asserted non-empty before it is read.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { test as base, expect } from './fixtures.js'
import {
  waitFrames, waitTicks, look, teleport, HEADING,
  bootWorld, resetWorld,
} from './helpers/world.js'
import { POI_BY_ID, poiGeometry, POI_GROUND_Y } from '../src/poi.js'
import { CUSTOM_PAINTINGS } from '../src/paintings.js'
import PHOTO_CREDITS from '../paintings-src/credits.json' with { type: 'json' }

// Own page: 87-paintings calls resetPaintings(), which wipes paintings stamped at world generation, and a loaded world cannot be regenerated in one page.
const test = base.extend({
  ownWorld: [async ({ browser }, use) => {
    const page = await browser.newPage()
    await bootWorld(page)
    await use(page)
    await page.close()
  }, { scope: 'worker' }],

  page: async ({ ownWorld }, use) => {
    await resetWorld(ownWorld)
    const r = await ownWorld.evaluate(() => window.game.travel.teleportToPoi('omaha'))
    if (!r.ok) throw new Error(`could not travel to omaha: ${r.error}`)
    await use(ownWorld)
  },
})

const SHOTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'screenshots')

const G = poiGeometry(POI_BY_ID.omaha)
const SURFACE_Y = POI_GROUND_Y

// Plot-local numbers typed here, not imported, so the build is not asked to agree with itself. The picture faces east (-x); the viewer's right is -z.
const WALL = { x: 37, z0: 99, z1: 105, yTop: 3 }
const PIC = { x: 36, y: 1, z: 103, w: 3, h: 2 }
const SIGN = { x: 36, y: 0, z: 102 }
const MID_Z = 102

/** Head-on view of the entrance; nothing hung for comparison may sit inside it. */
const ENTRY_VIEW = { z0: 109, z1: 132 }
const FRONT_X = 44

// Millard North's x offset in the Omaha plot (src/builds/poi/omaha.js MILLARD).
const MX = 340
const W = (lx, ly, lz) => [
  G.plot.x0 + MX + lx - G.originX,
  SURFACE_Y + ly,
  G.plot.z0 + lz - G.originZ,
]

const L = (lx, lz) => [G.plot.x0 + MX + lx - G.originX, G.plot.z0 + lz - G.originZ]
const CELL = (u, h) => W(PIC.x, PIC.y + h, PIC.z - u)

// voxelAt already uses noa coordinates, so do not subtract the origin again.
const keyAt = (page, [x, y, z]) => page.evaluate(
  ([a, b, c]) => window.game.blockKey(window.game.voxelAt(a, b, c)), [x, y, z])

const paintingAt = (page, [x, y, z]) => page.evaluate(
  ([a, b, c]) => window.game.paintings.paintingAt(a, b, c), [x, y, z])

test.describe('the hometown photograph', () => {
  test('hangs on a wall of its own, on the lawn', async ({ page }) => {
    await waitTicks(page, 5)

    // Census from the generator, not meshed chunks (unmeshed chunks read 0).
    const [x0, , z0] = W(0, 0, 0)
    const [x1, , z1] = W(60, 0, POI_BY_ID.omaha.size.d - 1)
    const cells = await page.evaluate(([y0, x0, x1, z0, z1]) => {
      const v = window.game.voxelAt
      const out = []
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          for (let y = y0 - 4; y <= y0 + 22; y++) {
            const id = v(x, y, z)
            if (id === 0) continue
            const k = window.game.blockKey(id)
            if (k === 'painting' || k.startsWith('painting_wall_')) out.push({ x, y, z, key: k })
          }
        }
      }
      return out
    }, [SURFACE_Y, x0, x1, z0, z1])

    expect(cells.length, 'six painting cells in front of the school building').toBe(PIC.w * PIC.h)

    expect([...new Set(cells.map(c => c.key))], 'all six face east')
      .toEqual(['painting_wall_east'])

    // Derived from the anchor so a mirror flip fails.
    const want = []
    for (let u = 0; u < PIC.w; u++) {
      for (let h = 0; h < PIC.h; h++) want.push(CELL(u, h).join(','))
    }
    expect(cells.map(c => `${c.x},${c.y},${c.z}`).sort()).toEqual(want.sort())

    // Not in front of the entrance.
    const maxZ = Math.max(...cells.map(c => c.z))
    expect(maxZ, 'the picture is clear of the head-on view of the entrance')
      .toBeLessThan(W(0, 0, ENTRY_VIEW.z0)[2])
    expect(Math.max(...cells.map(c => c.x)), 'in front of the school')
      .toBeLessThan(W(FRONT_X, 0, 0)[0])
  })

  test('the art is registered on the frame, and the frame has a wall behind it',
    async ({ page }) => {
      await waitTicks(page, 5)

      // The registration at the anchor: hangPainting writes blocks plot-local and art at s.toWorld().
      const anchor = CELL(0, 0)
      const hung = await paintingAt(page, anchor)
      expect(hung, `a painting is registered at ${anchor}`).not.toBeNull()
      expect(hung.name).toBe('millard_north')
      const row = CUSTOM_PAINTINGS.find(p => p.name === hung.name)
      expect(row?.title, 'captioned as the hometown').toBe('Millard, Omaha')
      expect(PHOTO_CREDITS.find(c => c.painting === hung.name)?.licence,
        'and the photo is credited, public domain').toBe('public domain')
      expect(hung.facing, 'the picture looks east, at the street').toBe('east')
      expect(hung.anchor, 'and the anchor is the bottom-left cell')
        .toBe(anchor.join(','))
      expect([hung.w, hung.h], 'three wide, two high').toEqual([PIC.w, PIC.h])

      const far = await paintingAt(page, CELL(PIC.w - 1, PIC.h - 1))
      expect(far, 'the far corner is covered too').not.toBeNull()
      expect(far.anchor).toBe(anchor.join(','))

      // Every block behind must be solid or installAttachment pops the picture.
      for (let u = 0; u < PIC.w; u++) {
        for (let h = 0; h < PIC.h; h++) {
          const [cx, cy, cz] = CELL(u, h)
          const key = await keyAt(page, [cx + 1, cy, cz])
          expect(key, `the wall behind cell ${u},${h}`).toBe('bricks')
        }
      }

      // Still there after the attachment sweep.
      await waitTicks(page, 20)
      expect(await paintingAt(page, anchor), 'still hanging').not.toBeNull()
    })

  test('the wall it hangs on is built, capped and lit', async ({ page }) => {
    await waitTicks(page, 5)

    const column = {}
    for (let lz = WALL.z0; lz <= WALL.z1; lz++) {
      column[lz] = []
      for (let ly = -1; ly <= WALL.yTop; ly++) column[lz].push(await keyAt(page, W(WALL.x, ly, lz)))
    }

    const all = Object.values(column).flat()
    expect(all.length, 'seven columns of five').toBe(7 * 5)
    expect(all.filter(k => k === 'air').length, 'the wall is solid').toBe(0)

    expect(column[MID_Z], 'the middle column, ground to cap').toEqual(
      ['polished_deepslate', 'polished_deepslate', 'bricks', 'bricks', 'polished_andesite'])

    // Lanterns light the wall; object meshes take no block light.
    expect(column[WALL.z0].at(-1), 'a lantern in the north end of the cap')
      .toBe('sea_lantern')
    expect(column[WALL.z1].at(-1), 'and one in the south end').toBe('sea_lantern')
  })

  test('the label is a real sign and its words reached the renderer',
    async ({ page }) => {
      expect(await keyAt(page, W(SIGN.x, SIGN.y, SIGN.z)))
        .toBe('oak_wall_sign_east')

      // Sign text is keyed by world coordinate; whether it reads forwards is a screenshot check (docs/builds/README.md).
      const [sx, sy, sz] = W(SIGN.x, SIGN.y, SIGN.z)
      await teleport(page, sx - 2.5, SURFACE_Y + 1, sz + 0.5)
      await waitTicks(page, 14)
      const text = await page.evaluate(([a, b, c]) => {
        const mesh = window.noa.rendering.getScene().getMeshByName(`sign-text-${a},${b},${c}`)
        if (!mesh) return null
        const p = mesh.getVerticesData('position')
        return { vertices: p ? p.length / 3 : 0 }
      }, [sx, sy, sz])
      expect(text, `the sign at ${sx},${sy},${sz} has words on it`).not.toBeNull()
      expect(text.vertices, 'and they are drawn').toBeGreaterThan(20)
    })
})

// Screenshots: the assertions above cannot judge the comparison.

async function frameAt(page, name, [lx, lz], { heading = HEADING.southPlusZ, pitch = 0 }) {
  const [x, z] = L(lx, lz)
  await teleport(page, x + 0.5, SURFACE_Y + 1, z + 0.5)
  await waitTicks(page, 14)
  const under = await page.evaluate(() => {
    const noa = window.noa
    const [a, b, c] = noa.ents.getPositionData(noa.playerEntity).position.map(Math.floor)
    return window.game.blockKey(noa.getBlock(a, b - 1, c))
  })
  expect(under, `nothing meshed under omaha local (${lx}, ${lz})`).not.toBe('air')
  await look(page, { heading, pitch })
  await waitFrames(page, 12)
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) })
}

test.describe('what a visitor sees', () => {
  test('the approach, the picture, and both in one frame', async ({ page }) => {
    test.setTimeout(180_000)
    await waitTicks(page, 8)

    await frameAt(page, '88-approach', [5, 122], { heading: HEADING.westPlusX, pitch: -0.05 })

    await frameAt(page, '88-comparison', [20, 96], { heading: 0.97, pitch: -0.08 })

    await frameAt(page, '88-head-on', [26, MID_Z], { heading: HEADING.westPlusX, pitch: -0.05 })
    await frameAt(page, '88-close', [32, MID_Z], { heading: HEADING.westPlusX, pitch: -0.05 })

    await frameAt(page, '88-label', [34, MID_Z], { heading: HEADING.westPlusX, pitch: 0.28 })

    // The picture's own mesh, three by two, once drawn.
    const anchor = CELL(0, 0)
    const mesh = await page.evaluate(([a, b, c]) => {
      const m = window.noa.rendering.getScene().getMeshByName(`painting-${a},${b},${c}`)
      if (!m) return null
      const p = m.getVerticesData('position')
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity]
      for (let i = 0; i < p.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], p[i + k]); hi[k] = Math.max(hi[k], p[i + k])
        }
      }
      return { lo, hi, vertices: p.length / 3, texture: m.material?.diffuseTexture?.name }
    }, anchor)
    expect(mesh, `the picture draws at ${anchor}`).not.toBeNull()
    expect(mesh.vertices, 'one quad').toBe(4)
    expect(Math.max(mesh.hi[0] - mesh.lo[0], mesh.hi[2] - mesh.lo[2]),
      'three blocks across').toBeCloseTo(PIC.w, 5)
    expect(mesh.hi[1] - mesh.lo[1], 'two blocks up').toBeCloseTo(PIC.h, 5)
    expect(mesh.texture, "and it is the Millard photograph")
      .toContain('paintings/millard_north.png')
  })
})
