import { test, expect } from './fixtures.js'

/*
 * The neighbours and skyline around patronus-sf and nologo-ny are CLOSED
 * VOLUMES (src/builds/city.js): no facade one block thick with open air
 * behind it, no shell without a roof, and every one lit at night.
 *
 * Built in the page (the build modules import sign text, which needs
 * Babylon), straight into a fresh world from poiPatch, then read back.
 *
 * Three checks per registered building:
 *  1. Every cell of its shape is a block (the shape is solid, so no window
 *     looks through to the sky and no wall stands alone).
 *  2. No SHEET inside its bounding box: a block with outside air on both
 *     sides along one axis and blocks on both sides along the other, i.e. a
 *     one-thick wall with open air behind it. "Outside" is air reachable from
 *     the edge of the plot or from the sky, by flood fill, so a sealed
 *     pocket (the Galleria vault) counts as inside.
 *  3. At least one lit window.
 */
const CASES = [
  { id: 'patronus-sf', city: 'builds/poi/sf-city.js', min: 12 },
  { id: 'nologo-ny', city: 'builds/poi/ny-city.js', min: 12 },
]

for (const c of CASES) {
  test(`${c.id}: every neighbour is a closed, lit volume`, async ({ page }) => {
    test.setTimeout(120_000)
    const r = await page.evaluate(async ({ id, cityPath }) => {
      const { poiPatch } = await window.__src('builds/poiWorld.js')
      const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
      const mod = await window.__src(`builds/poi/${id}.js`)
      const city = await window.__src(cityPath)
      const poi = POI_BY_ID[id]
      const t0 = performance.now()
      const world = poiPatch(poi, mod)
      const buildMs = Math.round(performance.now() - t0)
      const g = poiGeometry(poi)
      const W = poi.size.w, D = poi.size.d, Y0 = -1, Y1 = 95, HY = Y1 - Y0 + 1
      const AIR = 0
      const id3 = (x, y, z) => {
        if (x < 0 || z < 0 || x >= W || z >= D) return AIR
        const col = world.cols[(g.plot.z0 + z) * world.width + (g.plot.x0 + x)]
        const i = POI_GROUND_Y + y - world.yMin
        return i < 0 || i >= col.length ? AIR : col[i]
      }
      // Outside air: flood from the plot's edges and the top layer.
      const out = new Uint8Array(W * D * HY)
      const k = (x, y, z) => ((y - Y0) * D + z) * W + x
      const q = []
      const seed = (x, y, z) => { const i = k(x, y, z); if (!out[i] && world.palette[id3(x, y, z)] === 'air') { out[i] = 1; q.push(x, y, z) } }
      for (let x = 0; x < W; x++) for (let z = 0; z < D; z++) seed(x, Y1, z)
      for (let y = Y0; y <= Y1; y++) {
        for (let x = 0; x < W; x++) { seed(x, y, 0); seed(x, y, D - 1) }
        for (let z = 0; z < D; z++) { seed(0, y, z); seed(W - 1, y, z) }
      }
      while (q.length) {
        const z = q.pop(), y = q.pop(), x = q.pop()
        for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
          const nx = x + dx, ny = y + dy, nz = z + dz
          if (nx < 0 || nz < 0 || nx >= W || nz >= D || ny < Y0 || ny > Y1) continue
          seed(nx, ny, nz)
        }
      }
      const isOut = (x, y, z) => x < 0 || z < 0 || x >= W || z >= D || (y <= Y1 && out[k(x, y, z)] === 1)
      const solid = (x, y, z) => world.palette[id3(x, y, z)] !== 'air'
      const bad = []
      for (const b of city.registry) {
        const [x0, z0, x1, z1] = b.box
        let holes = 0, sheets = 0, first = null
        for (let y = Math.max(b.y0, 1); y <= Math.min(b.y1, Y1 - 1); y++) {
          for (let z = z0; z <= z1; z++) {
            for (let x = x0; x <= x1; x++) {
              if (b.inside && b.inside(x, y, z) && !solid(x, y, z)) { holes++; first ??= [x, y, z, 'hole'] }
              if (!solid(x, y, z)) continue
              if (b.inside && !b.inside(x, y, z)) continue      // only the building's own cells
              const vert = solid(x, y - 1, z) && solid(x, y + 1, z)
              const sheetX = isOut(x - 1, y, z) && isOut(x + 1, y, z) && solid(x, y, z - 1) && solid(x, y, z + 1)
              const sheetZ = isOut(x, y, z - 1) && isOut(x, y, z + 1) && solid(x - 1, y, z) && solid(x + 1, y, z)
              if (vert && (sheetX || sheetZ)) { sheets++; first ??= [x, y, z, 'sheet'] }
            }
          }
        }
        if (holes || sheets || (!b.emitters && !b.shell)) bad.push({ name: b.name, holes, sheets, emitters: b.emitters, first })
      }
      return { buildMs, n: city.registry.length, names: city.registry.map(b => `${b.name} (${b.emitters} lit)`), bad,
        emitters: city.registry.reduce((a, b) => a + b.emitters, 0), stats: world.stats }
    }, { id: c.id, cityPath: c.city })
    console.log(c.id, JSON.stringify({ buildMs: r.buildMs, n: r.n, emitters: r.emitters, stats: r.stats }), '\n ', r.names.join('\n  '))
    expect(r.n, 'buildings registered').toBeGreaterThanOrEqual(c.min)
    expect(r.bad, 'flat, open or unlit neighbours').toEqual([])
  })
}
