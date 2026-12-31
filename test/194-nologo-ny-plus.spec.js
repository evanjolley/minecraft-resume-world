import { test, expect } from './fixtures.js'

/*
 * THE GROWN NOLOGO-NY PLOT (src/builds/poi/ny-places.js and the roof deck in
 * nologo-ny.js). Builds the patch in the page and checks that each new place
 * is a 3D build at its spot with lights near it, and that a voxel walker
 * (1-block steps up, 3 down, 2 blocks of headroom) can get from the street
 * to the roof deck and north through the arch.
 */

// [name, x0, z0, x1, z1] in full plot coordinates.
const PLACES = [
  ['arch', 144, 6, 160, 14],
  ['fountain', 145, 27, 159, 41],
  ['roof deck', 57, 107, 70, 117],
  ['grace church', 2, 4, 27, 20],
  ['haughwout', 0, 222, 27, 244],
  ['prince subway', 28, 199, 52, 206],
]

const LIGHT = /lantern|froglight|glowstone|shroomlight/

async function load(page) {
  await page.evaluate(async () => {
    const { poiPatch } = await window.__src('builds/poiWorld.js')
    const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
    const poi = POI_BY_ID['nologo-ny']
    const world = poiPatch(poi, await poi.load())
    const g = poiGeometry(poi)
    window.__ny = (x, y, z) => {
      if (x < 0 || z < 0 || x >= poi.size.w || z >= poi.size.d) return 'air'
      const col = world.cols[(g.plot.z0 + z) * world.width + (g.plot.x0 + x)]
      const i = POI_GROUND_Y + y - world.yMin
      return i < 0 || i >= col.length ? 'air' : world.palette[col[i]]
    }
  })
}

test('nologo-ny: each new place is 3D, at its spot, and lit', async ({ page }) => {
  test.setTimeout(120_000)
  await load(page)
  const out = await page.evaluate(({ PLACES, LIGHT }) => {
    const light = new RegExp(LIGHT)
    return PLACES.map(([name, x0, z0, x1, z1]) => {
      const ext = { x: new Set(), y: new Set(), z: new Set() }
      let lights = 0
      for (let x = x0 - 6; x <= x1 + 6; x++) {
        for (let z = z0 - 6; z <= z1 + 6; z++) {
          for (let y = -4; y <= 60; y++) {
            const k = window.__ny(x, y, z)
            if (k === 'air') continue
            if (light.test(k)) lights++
            if (y >= 0 && x >= x0 && x <= x1 && z >= z0 && z <= z1) { ext.x.add(x); ext.y.add(y); ext.z.add(z) }
          }
        }
      }
      return { name, x: ext.x.size, y: ext.y.size, z: ext.z.size, lights }
    })
  }, { PLACES, LIGHT: LIGHT.source })
  console.log(JSON.stringify(out))
  for (const r of out) {
    expect(Math.min(r.x, r.y, r.z), `${r.name} is 3D`).toBeGreaterThanOrEqual(2)
    expect(r.lights, `${r.name} has lights`).toBeGreaterThan(0)
  }
})

test('nologo-ny: walk from the street to the roof deck and north through the arch', async ({ page }) => {
  test.setTimeout(120_000)
  await load(page)
  const r = await page.evaluate(() => {
    const at = window.__ny
    const open = (x, y, z) => at(x, y, z) === 'air' || at(x, y, z) === 'lantern'
    const floor = (k) => k !== 'air' && k !== 'water' && !/fence|_wall|bars|lantern/.test(k)
    const stand = (x, y, z) => floor(at(x, y - 1, z)) && open(x, y, z) && open(x, y + 1, z)
    /** Breadth first over standing cells; `keep` limits the search area. */
    function reach([sx, sy, sz], goal, keep = () => true) {
      const seen = new Set([`${sx},${sy},${sz}`]), q = [[sx, sy, sz]]
      while (q.length) {
        const [x, y, z] = q.shift()
        if (goal(x, y, z)) return true
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          for (let dy = 1; dy >= -3; dy--) {
            const n = [x + dx, y + dy, z + dz]
            if (!keep(...n) || !stand(...n)) continue
            if (dy === 1 && !open(x, y + 2, z)) continue
            const key = n.join()
            if (!seen.has(key)) { seen.add(key); q.push(n) }
            break
          }
        }
      }
      return false
    }
    return {
      spawnStands: stand(30, 0, 101),
      deck: reach([30, 0, 101], (x, y, z) => y === 42 && x >= 57 && x <= 70 && z >= 107 && z <= 117),
      archFromCrossStreet: reach([152, 0, 62], (x, y, z) => z <= 2 && x >= 148 && x <= 156),
      throughArch: reach([152, 0, 22], (x, y, z) => z <= 2, (x) => x >= 148 && x <= 156),
    }
  })
  expect(r).toEqual({ spawnStands: true, deck: true, archFromCrossStreet: true, throughArch: true })
})
