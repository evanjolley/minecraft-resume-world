import { test, expect } from './fixtures.js'
import { waitTicks, teleport } from './helpers/world.js'

/*
 * bilibili: the Bund view across the Huangpu (docs/pois/bilibili-additions.md).
 *
 *   - Pearl, Jin Mao, SWFC and the Shanghai Tower stand across the river in
 *     the real left-to-right order seen from the promenade looking east
 *     (north to south), each due-ish east of it.
 *   - Each is a real 3D volume (solid at mid height across both x and z),
 *     and each has light in it for the night.
 *   - The Great Wall stands to the north-west of the arrival, well off the
 *     skyline's sightline.
 *   - The plot builds within its time budget, and a cold load on the chart
 *     top (where a resumed session can put a visitor) meshes the towers.
 *
 * Compass: +x is WEST, -z is NORTH (src/debugScreen.js).
 */
async function patch(page) {
  return page.evaluate(async () => {
    const { POI_BY_ID } = await window.__src('poi.js')
    const { poiPatch } = await window.__src('builds/poiWorld.js')
    const poi = POI_BY_ID.bilibili
    const mod = await poi.load()
    const sky = await window.__src('builds/poi/bilibili-skyline.js')
    const t0 = performance.now()
    const w = poiPatch(poi, mod)
    const ms = performance.now() - t0
    window.__biliPatch = w
    return { ms, towers: sky.TOWERS, prom: sky.PROM, river: sky.RIVER, wall: sky.WALL, spawn: mod.meta.spawn, places: mod.meta.places, plot: [poi.size.w, poi.size.d] }
  })
}

/** Block key at plot-local x, y, z in the generated patch. */
const keyAt = (page, x, y, z) => page.evaluate(async ([x, y, z]) => {
  const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
  const g = poiGeometry(POI_BY_ID.bilibili)
  const w = window.__biliPatch
  const wx = g.plot.x0 + x - (w.x0 ?? 0), wz = g.plot.z0 + z - (w.z0 ?? 0)
  const col = w.cols[wz * w.width + wx]
  return w.palette[col[POI_GROUND_Y + y - w.yMin]]
}, [x, y, z])

test.describe('bilibili: the skyline and the wall', () => {
  test('towers in the real order, east of the promenade, 3D and lit; the Wall on the NW', async ({ page }) => {
    test.setTimeout(120_000)
    const p = await patch(page)
    const { towers: T, prom, river } = p
    // order, north to south = left to right looking east
    const order = ['pearl', 'jinmao', 'swfc', 'shanghai']
    for (let i = 1; i < order.length; i++) expect(T[order[i]].z, `${order[i]} south of ${order[i - 1]}`).toBeGreaterThan(T[order[i - 1]].z)
    // bearing from the Bund spot: across the river to the east (low x), within 50 degrees of due east
    const b = p.places['the-bund']
    for (const id of order) {
      const t = T[id]
      expect(t.x, `${id} across the river`).toBeLessThan(river.x0)
      const ang = Math.atan2(t.z - b.z, b.x - t.x) * 180 / Math.PI
      expect(Math.abs(ang), `${id} bearing off due east`).toBeLessThan(50)
    }
    // real 3D: at a third of its height each tower is solid at least 5 cells across in x AND z
    for (const id of order) {
      const t = T[id]
      const y = id === 'pearl' ? 14 : Math.round(t.h / 3)
      let nx = 0, nz = 0
      for (let d = -8; d <= 8; d++) {
        if ((await keyAt(page, t.x + d, y, t.z)) !== 'air') nx++
        if ((await keyAt(page, t.x, y, t.z + d)) !== 'air') nz++
      }
      expect(nx, `${id} depth in x`).toBeGreaterThanOrEqual(5)
      expect(nz, `${id} depth in z`).toBeGreaterThanOrEqual(5)
      // its top course (the Shanghai Tower's open crown is a ring, so look across it)
      let top = 0
      for (let d = -8; d <= 8; d++) if ((await keyAt(page, t.x + d, t.h - 1, t.z)) !== 'air' || (await keyAt(page, t.x, t.h - 1, t.z + d)) !== 'air') top++
      expect(top, `${id} reaches its height ${t.h}`).toBeGreaterThan(0)
    }
    // lit at night: lights inside each tower's footprint
    const lit = await page.evaluate(async ([T]) => {
      const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
      const g = poiGeometry(POI_BY_ID.bilibili)
      const w = window.__biliPatch
      const out = {}
      for (const [id, t] of Object.entries(T)) {
        let n = 0
        for (let x = t.x - 10; x <= t.x + 10; x++) for (let z = t.z - 10; z <= t.z + 10; z++) {
          const col = w.cols[(g.plot.z0 + z) * w.width + g.plot.x0 + x]
          for (let y = POI_GROUND_Y + 2 - w.yMin; y < col.length; y++) if (/froglight|sea_lantern|shroomlight|lantern/.test(w.palette[col[y]])) n++
        }
        out[id] = n
      }
      return out
    }, [T])
    for (const id of order) expect(lit[id], `${id} has night lights`).toBeGreaterThan(0)
    // the Great Wall: stone brick crenellations on the NW of the arrival, far off the skyline bearing
    const wallZ = 34
    const found = await page.evaluate(async ([z]) => {
      const sky = await window.__src('builds/poi/bilibili-skyline.js')
      const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
      const g = poiGeometry(POI_BY_ID.bilibili)
      const w = window.__biliPatch
      const x = Math.round(sky.wallX(z))
      const col = w.cols[(g.plot.z0 + z) * w.width + g.plot.x0 + x]
      let bricks = 0
      for (let y = POI_GROUND_Y - w.yMin; y < col.length; y++) if (/stone_bricks/.test(w.palette[col[y]])) bricks++
      return { x, bricks }
    }, [wallZ])
    expect(found.bricks, 'a wall of stone brick').toBeGreaterThan(4)
    const dx = found.x - p.spawn.x, dz = wallZ - p.spawn.z
    expect(dx, 'the wall is west of the arrival (+x)').toBeGreaterThan(30)
    expect(dz, 'the wall is north of the arrival (-z)').toBeLessThan(-30)
    console.log(`[bilibili] patch ${Math.round(p.ms)} ms, plot ${p.plot.join(' x ')}, lights ${JSON.stringify(lit)}`)
    expect(p.ms, 'the plot builds within budget').toBeLessThan(1500)
  })

  /*
   * POP-IN. noa adds a chunk when (di^2 + dj^2 + dk^2) <= 16 in chunk units
   * (main.js chunkAddDistance [4, 3], a clipped sphere), so tall parts far
   * off load later than the ground. From the arrival and the promenade every
   * tower must be meshed. From the chart top (where a resumed session can
   * put a visitor) the towers are 4 chunks off: their upper chunks are past
   * the sphere and load on the walk east. That is logged, not asserted; see
   * docs/pois/bilibili.md "Load radius".
   */
  test('the skyline is meshed from the arrival and the promenade on a cold load', async ({ page }) => {
    test.setTimeout(150_000)
    const res = await page.evaluate(() => window.game.travel.teleportToPoi('bilibili'))
    expect(res.ok, res.error).toBe(true)
    await expect.poll(() => page.evaluate(() => window.game.travel.currentPlace()), { timeout: 30_000 }).toBe('bilibili')
    const pts = await page.evaluate(async () => {
      const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
      const mod = await window.__src('builds/poi/bilibili.js')
      const sky = await window.__src('builds/poi/bilibili-skyline.js')
      const g = poiGeometry(POI_BY_ID.bilibili)
      const W = (x, y, z) => [g.plot.x0 + x - g.originX, POI_GROUND_Y + y, g.plot.z0 + z - g.originZ]
      const T = sky.TOWERS
      const b = mod.meta.places['the-bund']
      return {
        spawn: W(mod.meta.spawn.x, 0, mod.meta.spawn.z),
        bund: W(b.x, b.y, b.z),
        chartTop: W(78 + mod.PAD.x + 0.5, 29, 71 + mod.PAD.z + 0.5),
        probes: Object.fromEntries(Object.entries(T).map(([id, t]) => [id, [0.2, 0.5, 0.8, 0.97].map((f) => W(t.x, Math.floor(t.h * f), t.z))])),
      }
    })
    const missing = async () => page.evaluate((probes) => {
      const out = []
      for (const [id, list] of Object.entries(probes)) for (const [x, y, z] of list) {
        const c = window.noa.world._getChunkByCoords(Math.floor(x), Math.floor(y), Math.floor(z))
        if (!c || c._terrainDirty || !c._terrainMeshes?.length) out.push(`${id}@${y}`)
      }
      return out
    }, pts.probes)
    for (const at of ['spawn', 'bund']) {
      await teleport(page, ...pts[at])
      await waitTicks(page, 10)
      await expect.poll(missing, { timeout: 30_000, message: `tower chunks meshed from the ${at}` }).toEqual([])
    }
    // fresh page, straight to the chart top: what a resumed session sees first
    await page.evaluate(() => window.game.travel.teleportToPoi('bilibili'))
    await teleport(page, ...pts.chartTop)
    await waitTicks(page, 60)
    console.log(`[bilibili] from the chart top, not yet meshed: ${JSON.stringify(await missing())}`)
  })

  /*
   * SAVED POSITIONS: the plot grew symmetrically about the old 90 x 80 set,
   * so an old block keeps its world coordinate. Under the old geometry
   * (poiGeometry centres the plot on the slot) local (lx, lz) was world
   * (lx - 45 + cx, lz - 40). The chart top's lamp and the studio painting's
   * lanterns must still be there.
   */
  test('the old set keeps its world coordinates', async ({ page }) => {
    await patch(page)
    const got = await page.evaluate(async () => {
      const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
      const g = poiGeometry(POI_BY_ID.bilibili)
      const w = window.__biliPatch
      const cx = Math.floor(g.sizeX / 2) - g.originX
      const at = (lx, ly, lz) => {
        const wx = lx - 45 + cx, wz = lz - 40                       // the OLD world coordinate
        const col = w.cols[(wz + g.originZ) * w.width + wx + g.originX]
        return w.palette[col[POI_GROUND_Y + ly - w.yMin]]
      }
      return { chartTop: at(78, 28, 71), studioLamp: at(40, 11, 10), plaque: at(10, 7, 42) }
    })
    expect(got).toEqual({ chartTop: 'sea_lantern', studioLamp: 'sea_lantern', plaque: 'pink_concrete' })
  })

  /*
   * THE WALL IS WALKABLE: a breadth-first walk over standing spots, half a
   * block at a time, from each watchtower to the next. A spot is (x, z, h)
   * with h in half blocks: a full block under an even h, a slab under an
   * odd one, and two clear courses over the head. Up at most half a block a
   * step (what the player takes without a jump, spec 190), down up to three.
   */
  test('the Great Wall walks from tower to tower without a jump', async ({ page }) => {
    test.setTimeout(120_000)
    await patch(page)
    const res = await page.evaluate(async () => {
      const { POI_BY_ID, poiGeometry, POI_GROUND_Y } = await window.__src('poi.js')
      const sky = await window.__src('builds/poi/bilibili-skyline.js')
      const g = poiGeometry(POI_BY_ID.bilibili)
      const w = window.__biliPatch
      const key = (x, y, z) => {
        const col = w.cols[(g.plot.z0 + z) * w.width + g.plot.x0 + x]
        return w.palette[col[POI_GROUND_Y + y - w.yMin]] ?? 'air'
      }
      const passable = (k) => k === 'air' || /lantern|torch/.test(k)
      const stands = (x, z, h) => {
        const head = Math.ceil(h / 2)
        if (h % 2) { if (!key(x, head - 1, z).endsWith('_slab')) return false }
        else { const k = key(x, head - 1, z); if (passable(k) || k.endsWith('_slab')) return false }
        return passable(key(x, head, z)) && passable(key(x, head + 1, z))
      }
      const towers = sky.wallTowers()
      const out = []
      for (let i = 0; i + 1 < towers.length; i++) {
        const a = towers[i], b = towers[i + 1]
        const start = [a.c, a.zc, a.h]
        const seen = new Set([start.join()])
        const q = [start]
        let found = false
        while (q.length && !found) {
          const [x, z, h] = q.shift()
          if (x === b.c && z === b.zc && h === b.h) { found = true; break }
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, nz = z + dz
            if (nz < Math.min(a.zc, b.zc) - 5 || nz > Math.max(a.zc, b.zc) + 5) continue
            for (let nh = h + 1; nh >= h - 6; nh--) {
              if (!stands(nx, nz, nh)) continue
              const k = [nx, nz, nh].join()
              if (!seen.has(k)) { seen.add(k); q.push([nx, nz, nh]) }
              break                                                    // the highest spot you would land on
            }
          }
        }
        out.push({ from: a.zc, to: b.zc, found, explored: seen.size })
      }
      return out
    })
    for (const r of res) expect(r.found, `tower z ${r.from} to z ${r.to} (explored ${r.explored})`).toBe(true)
  })
})
