/*
 * THE OMAHA DISTRICT: src/builds/poi/omaha.js, west to east from
 * Millard North to the river. Builds the POI's patch in node (the same code
 * the page runs) and checks that every landmark is where the layout says,
 * is a real 3D thing of the right height, carries its own light for night,
 * and that the two walks (the West Dodge Expressway and the Bob Kerrey
 * bridge) can be walked end to end with nothing more than a one-block hop.
 * The last test travels there in the page and times the load.
 */
import { test, expect } from './fixtures.js'
import { POI_BY_ID } from '../src/poi.js'
import { poiPatch } from '../src/builds/poiWorld.js'
import * as district from '../src/builds/poi/omaha.js'

const { TOWER, DOME, MARKET, MUTUAL, BRIDGE, XWAY, FNB } = district

let world, plot, buildMs
const LIGHTS = new Set(['sea_lantern', 'ochre_froglight', 'shroomlight', 'pearlescent_froglight',
  'verdant_froglight', 'lantern', 'glowstone'])
const SOFT = new Set(['air', 'water', 'iron_bars', 'dead_bush', 'lantern', 'short_grass', 'tall_grass'])

test.beforeAll(() => {
  const t0 = performance.now()
  world = poiPatch(POI_BY_ID.omaha, district)
  buildMs = performance.now() - t0
  plot = { x0: 44, z0: 44 }        // POI_MARGIN; the plot's patch corner
})

/** The block key at plot-local x, y, z. */
const key = (x, y, z) => {
  const col = world.cols[(plot.z0 + z) * world.width + plot.x0 + x]
  return world.palette[col[136 + y - world.yMin]]
}
const solid = (k) => k && !SOFT.has(k) && !k.includes('sign') && !k.includes('sapling') && !k.includes('flower')

/** Census of a box: solid count, emitter count, extents of solid blocks. */
function census([x0, z0, x1, z1], y0 = -1, y1 = 95) {
  let n = 0, lit = 0, top = -99
  const ext = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
    const k = key(x, y, z)
    if (LIGHTS.has(k)) lit++
    if (!solid(k) || k === 'grass' || k === 'dirt') continue
    if (y >= 1) {
      n++; top = Math.max(top, y)
      ext.x0 = Math.min(ext.x0, x); ext.x1 = Math.max(ext.x1, x)
      ext.z0 = Math.min(ext.z0, z); ext.z1 = Math.max(ext.z1, z)
    }
  }
  return { n, lit, top, w: ext.x1 - ext.x0 + 1, d: ext.z1 - ext.z0 + 1 }
}

const LANDMARKS = [
  { name: 'MILLARD water tower', box: [TOWER.x - 16, TOWER.z - 16, TOWER.x + 16, TOWER.z + 16], top: 38, size: 26, lit: 6 },
  { name: 'West Dodge Expressway', box: [XWAY.eastFoot, XWAY.wb[0] - 2, XWAY.westFoot, XWAY.eb[1] + 2], top: 8, size: 30, lit: 4 },
  { name: 'Desert Dome', box: [DOME.x - DOME.r - 1, DOME.z - DOME.r - 1, DOME.x + DOME.r + 1, DOME.z + DOME.r + 1], top: 42, size: 68, lit: 20 },
  { name: 'Old Market', box: [MARKET.x0, MARKET.street[0] - 20, MARKET.x1, MARKET.street[1] + 20], top: 14, size: 40, lit: 20 },
  { name: 'Mutual of Omaha tower', box: [MUTUAL.pod[0], MUTUAL.pod[1], MUTUAL.pod[2], MUTUAL.pod[3]], top: 92, size: 70, lit: 40 },
  { name: 'Gene Leahy Mall slides', box: [290 + district.MALL_DX, 66, 324 + district.MALL_DX, 86], top: 5, size: 10, lit: 0 },
  { name: 'First National Bank Tower', box: [FNB.x0, FNB.z0, FNB.x1, FNB.z1], top: 86, size: 30, lit: 10 },
  { name: 'Bob Kerrey Pedestrian Bridge', box: [0, 190, 160, 287], top: 61, size: 100, lit: 20 },
]

test.describe('the Omaha district', () => {
  test('builds fast enough to load', () => {
    console.log(`omaha district patch: ${Math.round(buildMs)} ms, ${world.width} x ${world.depth}`)
    expect(buildMs).toBeLessThan(2500)
  })

  for (const L of LANDMARKS) {
    test(`${L.name}: there, 3D, as tall as it should be, and lit`, () => {
      const c = census(L.box)
      console.log(L.name, JSON.stringify(c))
      expect(c.top, 'height').toBeGreaterThanOrEqual(L.top)
      expect(Math.min(c.w, c.d), 'it has depth both ways, not a sheet').toBeGreaterThanOrEqual(Math.min(L.size, 10))
      expect(Math.max(c.w, c.d)).toBeGreaterThanOrEqual(L.size)
      expect(c.lit, 'emitters for night').toBeGreaterThanOrEqual(L.lit)
    })
  }

  test('the Missouri runs between the banks, the masts stand on them', () => {
    let water = 0
    for (let x = BRIDGE.river[0]; x <= BRIDGE.river[1]; x++) if (key(x, -1, 20) === 'water') water++
    expect(water).toBe(BRIDGE.river[1] - BRIDGE.river[0] + 1)
    for (const mx of [BRIDGE.westMast, BRIDGE.eastMast]) {
      expect(key(mx + 1, 30, BRIDGE.z - 6)).toBe('white_concrete')
      expect(key(mx + 1, 58, BRIDGE.z - 6)).toBe('polished_deepslate')
    }
    // the state line strip across the deck
    expect(key(BRIDGE.line, BRIDGE.deckY - 1, BRIDGE.z)).toBe('polished_andesite')
  })

  /*
   * Walk a centreline: from each sample to the next, the feet may rise at
   * most one block or drop at most three, with ground under the feet and
   * two blocks of air above.
   */
  function walk(pts) {
    let y = pts[0].y
    const trail = []
    for (const p of pts) {
      const x = Math.round(p.x), z = Math.round(p.z)
      let found = null
      for (const cand of [y, y + 1, y - 1, y - 2, y - 3]) {
        if (solid(key(x, cand - 1, z)) && !solid(key(x, cand, z)) && !solid(key(x, cand + 1, z))) { found = cand; break }
      }
      if (found === null) return { ok: false, at: [x, y, z], trail: trail.slice(-5) }
      y = found
      trail.push([x, y, z])
    }
    return { ok: true, end: trail[trail.length - 1], max: Math.max(...trail.map((t) => t[1])) }
  }

  test('the expressway is walkable end to end, both decks, at 12 up', () => {
    for (const z of [(XWAY.wb[0] + XWAY.wb[1]) / 2, (XWAY.eb[0] + XWAY.eb[1]) / 2]) {
      const r = walk(district.expresswayPath(z))
      expect(r.ok, JSON.stringify(r)).toBe(true)
      expect(r.max).toBe(XWAY.deckY)
      expect(r.end[1]).toBe(0)
    }
  })

  test('the bridge is walkable from Omaha into Iowa, 16 over the water', () => {
    const r = walk(district.bridgePath())
    expect(r.ok, JSON.stringify(r)).toBe(true)
    expect(r.max).toBe(BRIDGE.deckY)
    expect(r.end[1]).toBe(0)
  })

  /*
   * Saved positions: the plot grew from the school alone (200 x 268) to the
   * district with the school at MILLARD.x, and the row's `frame` keeps the
   * old world origin, so a school block keeps its world coordinate.
   */
  test('a saved position at Millard North still lands on the same block', async () => {
    const { poiGeometry, POI_MARGIN: M, POIS } = await import('../src/poi.js')
    const row = POI_BY_ID.omaha
    const g = poiGeometry(row)
    const cx = (POIS.indexOf(row) + 1) * 2048
    const oldOriginX = Math.floor((200 + 2 * M) / 2) - cx, oldOriginZ = Math.floor((268 + 2 * M) / 2)
    // the school's arrival point, school-local (5, 122)
    for (const [lx, lz] of [[5, 122], [80, 26], [40, 196]]) {
      const oldWorld = [M + lx - oldOriginX, M + lz - oldOriginZ]
      const newWorld = [M + district.MILLARD.x + lx - g.originX, M + district.MILLARD.z + lz - g.originZ]
      expect(newWorld).toEqual(oldWorld)
    }
    // and the block there is still the school's: compare a column with the
    // school built alone
    const school = await import('../src/builds/poi/millard-north.js')
    const alone = poiPatch({ ...row, size: { w: 200, d: 268 }, frame: undefined, spawn: { x: 5, z: 122, facing: 90 } }, school)
    for (const [lx, lz] of [[80, 26], [47, 120]]) {
      for (let y = 0; y < 20; y++) {
        const a = alone.palette[alone.cols[(M + lz) * alone.width + M + lx][136 + y - alone.yMin]]
        expect(key(district.MILLARD.x + lx, y, lz), `school (${lx}, ${y}, ${lz})`).toBe(a)
      }
    }
  })

  test('every landmark is a named place for AI Evan', () => {
    const ids = Object.keys(district.meta.places)
    for (const id of ['millard_north', 'millard_water_tower', 'west_dodge_expressway', 'desert_dome',
      'kingdoms_of_the_night', 'old_market', 'mutual_of_omaha', 'gene_leahy_mall', 'bob_kerrey_bridge',
      'nebraska_iowa_state_line', 'iowa']) expect(ids).toContain(id)
    for (const p of Object.values(district.meta.places)) {
      expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThan(district.W)
      expect(p.z).toBeGreaterThanOrEqual(0); expect(p.z).toBeLessThan(district.D)
    }
  })

  test('travelling there in the page stays within the load budget', async ({ page }) => {
    test.setTimeout(60_000)
    const t0 = Date.now()
    const res = await page.evaluate(() => window.game.travel.teleportToPoi('omaha'))
    expect(res.ok, res.error).toBe(true)
    const ms = Date.now() - t0
    console.log(`teleport to omaha: ${ms} ms`)
    expect(ms).toBeLessThan(4000)
  })
})
