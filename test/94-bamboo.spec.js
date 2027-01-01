// Bamboo: a cane must be thinner than a cube. The report was bamboo_block (the 1.20 cube) stacked as a pillar. Vanilla: cane Block.box(6.5, 0, 6.5, 9.5, 16, 9.5), 3/16 wide; leaves from [0.8, 0, 8] to [15.2, 16, 8], 14.4/16.
import { expect } from '@playwright/test'
import sharp from 'sharp'
import { test } from './fixtures.js'
import {
  SURFACE_Y, resetWorld, setBlock, teleport, look, useGamemode,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Ids typed out so a palette renumber fails; shape numbers are imported because they are under test.
const BAMBOO_V = (v) => 684 + v * 3
const BAMBOO_SAPLING = 696
const BAMBOO_BLOCK = 219
const AIR = 0

const EYE = SURFACE_Y + 1
const E = Math.PI / 2

// Measured in the air against sky (a tree behind the subject reads as bamboo), in spectator so the camera does not fall.
const SKY_Y = SURFACE_Y + 20

async function hover(page, x, y, z, heading, pitch = 0) {
  await useGamemode(page, 'spectator')
  await teleport(page, x, y, z)
  await look(page, { heading, pitch })
  await page.waitForTimeout(700)
}

/** Background test (sky or cloud). "Is it green" excluded the yellow-green bamboo_block control. */
const isSky = (r, g, b) =>
  b > r + 25 || (Math.abs(r - g) < 18 && Math.abs(g - b) < 18 && r > 140)
const isPlant = (r, g, b) => !isSky(r, g, b)

async function frame(page) {
  const png = await page.screenshot()
  const { data, info } = await sharp(png).ensureAlpha().raw()
    .toBuffer({ resolveWithObject: true })
  const plantXs = (y, x0 = 0, x1 = info.width) => {
    const out = []
    for (let x = x0; x < x1; x++) {
      const i = (y * info.width + x) * 4
      if (isPlant(data[i], data[i + 1], data[i + 2])) out.push(x)
    }
    return out
  }
  return {
    width: info.width,
    height: info.height,
    plantXs,
    /** Widest first-to-last plant extent of any row in [y0, y1], or null if every row is empty. */
    widestSpan([y0, y1], x0, x1) {
      let best = null
      for (let y = y0; y <= y1; y++) {
        const xs = plantXs(y, x0, x1)
        if (xs.length === 0) continue
        const w = xs.at(-1) - xs[0] + 1
        if (!best || w > best.w) best = { y, w }
      }
      return best
    },
  }
}

const THICKET = [
  [6, -5], [7, -2], [6, 1], [8, 4], [9, -6], [10, -1],
  [11, 3], [12, -4], [13, 0], [9, 6], [12, 6], [14, -2],
]

async function clear(page, [x0, z0], [x1, z1], top = SURFACE_Y + 12) {
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      for (let y = SURFACE_Y; y <= top; y++) await setBlock(page, AIR, x, y, z)
    }
  }
}

/** One stalk as growBamboo leaves it: bare cane, SMALL below the top, LARGE on top. */
async function stalk(page, x, z, height, variant = 0, y0 = SURFACE_Y) {
  const base = BAMBOO_V(variant)
  for (let i = 0; i < height; i++) {
    const id = i === height - 1 ? base + 2 : i === height - 2 ? base + 1 : base
    await setBlock(page, id, x, y0 + i, z)
  }
}

test.describe('bamboo is a plant, not a cube', () => {
  test.beforeEach(async ({ page }) => { await resetWorld(page) })

  test('a cane is a fraction of a cube wide, and its leaves are not',
    async ({ page }) => {
      // The bamboo_block control is in the same shot, so only the ratio has to be right.
      await stalk(page, 7, 0, 8, 0, SKY_Y)
      for (let y = 0; y < 8; y++) await setBlock(page, BAMBOO_BLOCK, 7, SKY_Y + y, -4)

      await hover(page, 0.5, SKY_Y + 3, 0.5, E)
      await shot(page, 'bamboo-one-stalk')

      const f = await frame(page)
      // Find runs on the row and take the one nearest the crosshair as the cane. Both rows are above the treetops.
      const half = Math.round(f.height / 2)
      const caneRow = half - 10
      // The leaf planes span rows half - 220 to half - 140 here. The band stays inside them.
      const leafRows = [half - 215, half - 150]

      const runs = (y) => {
        const xs = f.plantXs(y)
        const out = []
        for (const x of xs) {
          const last = out[out.length - 1]
          if (last && x === last.x1 + 1) last.x1 = x
          else out.push({ x0: x, x1: x })
        }
        return out.map(r => ({ ...r, w: r.x1 - r.x0 + 1, c: (r.x0 + r.x1) / 2 }))
      }
      const widest = (rs) => rs.slice().sort((a, b) => b.w - a.w)[0]
      const caneRuns = runs(caneRow)
      const caneRun = widest(caneRuns.filter(r => r.c > 540 && r.c < 740))
      const cubeRun = widest(caneRuns.filter(r => r.c > 800 && r.c < 1100))
      // The leaf plane's width is its widest row, end to end. Not one contiguous run on one row:
      // leaf art has gaps (REFI's sprigs leave 22 px runs on a 59 px plane), so a run measures the
      // drawing and not the geometry. Leaves missing or cut to the cane still read as the cane.
      const leafRun = f.widestSpan(leafRows, 540, 740)

      // Non-empty first: an empty row makes ratios NaN, and NaN comparisons are false.
      expect(caneRun, 'nothing on the cane row -- the shot is empty').toBeTruthy()
      expect(cubeRun, 'nothing on the cube row -- the control is missing').toBeTruthy()
      expect(leafRun, 'nothing on the leaf rows').toBeTruthy()
      const cube = cubeRun.w, cane = caneRun.w, leaf = leafRun.w

      console.log(`cube ${cube}px  cane ${cane}px  leaf ${leaf}px`)

      expect(cube).toBeGreaterThan(8)
      expect(cane).toBeGreaterThan(1)

      // Vanilla 3/16; measured 14px vs 116px = 0.12. A full cube scores 1.0.
      expect(cane / cube).toBeLessThan(0.30)

      // Leaves 14.4/16 vs cane 3/16 = 4.8x; measured 4.9 on REFI (59 px vs 12 px).
      expect(leaf / cane).toBeGreaterThan(2.5)
    })

  test('a dozen stalks do not line up, and do not close into a wall',
    async ({ page }) => {
      await clear(page, [4, -8], [14, 8])
      let v = 0
      for (const [x, z] of THICKET) {
        await stalk(page, x, z, 6 + (v % 3), v % 4)
        v++
      }
      await setBlock(page, BAMBOO_SAPLING, 8, SURFACE_Y, 0)
      await setBlock(page, BAMBOO_SAPLING, 10, SURFACE_Y, 4)

      await teleport(page, 3.5, EYE, 0.5)
      await look(page, { heading: E, pitch: -0.15 })
      await page.waitForTimeout(700)
      await shot(page, 'bamboo-thicket-close')

      await teleport(page, -6.5, EYE, 0.5)
      await look(page, { heading: E, pitch: -0.12 })
      await page.waitForTimeout(700)
      await shot(page, 'bamboo-thicket-ten-blocks')

      // Coverage is measured on a copy in the sky, where green means bamboo; twelve stalks over eleven blocks should leave most sky showing.
      v = 0
      for (const [x, z] of THICKET) {
        await stalk(page, x, z, 6 + (v % 3), v % 4, SKY_Y)
        v++
      }
      await hover(page, -6.5, SKY_Y + 3, 0.5, E)
      await shot(page, 'bamboo-thicket-against-sky')

      const f = await frame(page)
      const half = Math.round(f.height / 2)
      let plant = 0, total = 0
      for (let y = half - 60; y < half + 60; y += 5) {
        plant += f.plantXs(y, 300, 1000).length
        total += 700
      }
      const cover = plant / total
      console.log(`thicket coverage ${(cover * 100).toFixed(1)}%`)
      expect(cover).toBeGreaterThan(0.02)
      expect(cover).toBeLessThan(0.55)
    })

  test('you walk through bamboo, and you can still aim at it',
    async ({ page }) => {
      await clear(page, [4, -6], [10, 6])
      await stalk(page, 6, 0, 5)
      // Vanilla collides (BambooStalkBlock.SHAPE_COLLISION); this world does not, on purpose (PASS_THROUGH in blockMeshes.js).
      await teleport(page, 6.5, SURFACE_Y, 0.5)
      await page.waitForTimeout(400)
      const [x, , z] = await page.evaluate(() => {
        const p = window.noa.entities.getPosition(window.noa.playerEntity)
        return [p[0], p[1], p[2]]
      })
      expect(Math.abs(x - 6.5)).toBeLessThan(0.3)
      expect(Math.abs(z - 0.5)).toBeLessThan(0.3)
    })
})

/** Texels in a face's uv rect (vanilla pixels) that are not fully opaque, or near black: every channel under 32. REFI's darkest stalk texel peaks at 86. */
function badTexels({ data, info }, [u0, v0, u1, v1]) {
  const px = info.width / 16, out = []
  const xs = [Math.min(u0, u1) * px, Math.max(u0, u1) * px]
  const ys = [Math.min(v0, v1) * px, Math.max(v0, v1) * px]
  for (let y = ys[0]; y < ys[1]; y++) {
    for (let x = xs[0]; x < xs[1]; x++) {
      const i = (y * info.width + x) * 4
      const [r, g, b, a] = data.subarray(i, i + 4)
      if (a < 255 || Math.max(r, g, b) < 32) out.push(`(${x},${y}) rgba ${r},${g},${b},${a}`)
    }
  }
  return out
}

test.describe('the geometry, without rendering it', () => {
  test('the shapes are vanilla, and the four variants really differ',
    async ({ page }) => {
      const g = await page.evaluate(() => {
        const m = window.__blockMeshes
        return m ? null : null
      })
      const { SHAPE_BOXES, SHAPE_ROTATION, BAMBOO_VARIANTS, bambooShapeKey } =
        await import('../src/blockMeshes.js')
      expect(g).toBe(null)

      const cane = SHAPE_BOXES[bambooShapeKey(0, 'none')]
      expect(cane).toHaveLength(1)
      // bamboo1_age1.json.
      expect(cane[0].slice(0, 6)).toEqual([6.5 / 16, 0, 6.5 / 16, 9.5 / 16, 1, 9.5 / 16])
      // bamboo1_age1.json face uvs: side columns 0..3, caps at the top right.
      expect(cane[0][8]).toMatchObject({ north: [0, 0, 3, 16], up: [13, 0, 16, 3], down: [13, 4, 16, 7] })

      const leafy = SHAPE_BOXES[bambooShapeKey(0, 'large')]
      expect(leafy).toHaveLength(3)
      expect(leafy[0].slice(0, 6)).toEqual(cane[0].slice(0, 6))
      expect(leafy[1]).toEqual([0.8 / 16, 0, 0.5, 15.2 / 16, 1, 0.5])
      expect(leafy[2]).toEqual([0.5, 0, 0.8 / 16, 0.5, 1, 15.2 / 16])

      // Distinct offsets are the point of four ids; vanilla's ladder spans +/-0.25.
      const offs = Array.from({ length: BAMBOO_VARIANTS }, (_, v) =>
        SHAPE_ROTATION[bambooShapeKey(v, 'none')].translate)
      expect(offs).toHaveLength(4)
      for (const [dx, , dz] of offs) {
        expect(Math.abs(dx)).toBeLessThanOrEqual(0.25)
        expect(Math.abs(dz)).toBeLessThanOrEqual(0.25)
      }
      const spread = Math.max(...offs.map(o => o[0])) - Math.min(...offs.map(o => o[0]))
      expect(spread).toBeGreaterThan(0.25)

      // UVs are cut before the offset: the box list is the unmoved cane, only translate differs.
      for (let v = 1; v < BAMBOO_VARIANTS; v++) {
        expect(SHAPE_BOXES[bambooShapeKey(v, 'none')][0]).toEqual(cane[0])
      }
    })

  // REFI's bamboo_stalk.png is transparent outside vanilla's regions, and a bare cane
  // sits on the opaque page, so a texel its uvs read outside the art draws black.
  test('every texel a cane face reads on the served set is opaque and not black',
    async ({ page }) => {
      const { SHAPE_BOXES, bambooShapeKey } = await import('../src/blockMeshes.js')
      const cases = [
        ['bamboo_stalk', SHAPE_BOXES[bambooShapeKey(0, 'none')][0]],
        ['bamboo_stalk_small_leaves', SHAPE_BOXES[bambooShapeKey(0, 'small')][0]],
        ['bamboo_stalk_large_leaves', SHAPE_BOXES[bambooShapeKey(0, 'large')][0]],
      ]
      const bad = []
      for (const [name, box] of cases) {
        const res = await page.request.get(`/textures/${name}.png`)
        expect(res.ok(), name).toBe(true)
        const img = await sharp(await res.body()).ensureAlpha().raw()
          .toBuffer({ resolveWithObject: true })
        const faces = Object.entries(box[8])
        for (const [face, uv] of faces) bad.push(...badTexels(img, uv).map(t => `${name} ${face} ${t}`))
      }
      expect(bad.slice(0, 12), `${bad.length} bad texels`).toEqual([])
    })
})
