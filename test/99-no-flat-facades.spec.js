// No one-block facades: a wall block 3+ up is a free-standing sheet when it has a solid neighbour along a line and RAY clear air on both sides across it. Sheets of MIN_AREA or more fail.
import { test, expect } from './fixtures.js'

const RAY = 400
const MIN_AREA = 16
const PLACES = ['hub', 'omaha', 'harvard', 'bilibili', 'the-climb']

for (const id of PLACES) {
  test(`${id}: no one-block facade with air behind it`, async ({ page }) => {
    test.setTimeout(120_000)
    const out = await page.evaluate(async ({ id, RAY, MIN_AREA }) => {
      const poiMod = await window.__src('poi.js')
      let world, ms
      const t0 = performance.now()
      if (id === 'hub') {
        const hub = await window.__src('builds/hub.js')
        world = hub.hubPatch()
      } else {
        const poi = poiMod.POI_BY_ID[id]
        const mod = await poi.load()
        const { poiPatch } = await window.__src('builds/poiWorld.js')
        world = poiPatch(poi, mod)
      }
      ms = Math.round(performance.now() - t0)
      const W = world.width, D = world.depth, H = world.cols[0].length
      const g0 = poiMod.POI_GROUND_Y - world.yMin
      const skip = /leaves|log|fence|bars|glass|lantern|froglight|shroomlight|glowstone|wall_sign|sign|torch|slab|carpet|water|flower|grass$|fern|vine|chain|door|trapdoor|button|plate|rail|azalea|bush|wall$/
      const solid = new Uint8Array(world.palette.length)
      world.palette.forEach((k, i) => { solid[i] = k !== 'air' && !skip.test(k) ? 1 : 0 })
      const S = (x, y, z) => x >= 0 && z >= 0 && x < W && z < D && y >= 0 && y < H && solid[world.cols[z * W + x][y]] === 1
      const clear = (x, y, z, dx, dz) => {
        for (let k = 1; k <= RAY; k++) if (S(x + dx * k, y, z + dz * k)) return false
        return true
      }
      const sheet = new Map()
      for (let z = 1; z < D - 1; z++) for (let x = 1; x < W - 1; x++) for (let y = g0 + 3; y < H; y++) {
        if (!S(x, y, z)) continue
        // a wall along x (solid x neighbour), open both ways in z; or along z, open in x
        const alongX = (S(x - 1, y, z) || S(x + 1, y, z)) && clear(x, y, z, 0, 1) && clear(x, y, z, 0, -1)
        const alongZ = (S(x, y, z - 1) || S(x, y, z + 1)) && clear(x, y, z, 1, 0) && clear(x, y, z, -1, 0)
        if (alongX || alongZ) sheet.set(`${x},${y},${z}`, [x, y, z])
      }
      const seen = new Set(), bad = []
      for (const [key, p0] of sheet) {
        if (seen.has(key)) continue
        const stack = [p0]; seen.add(key)
        let n = 0; const lo = [...p0], hi = [...p0]
        while (stack.length) {
          const p = stack.pop(); n++
          for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]) }
          for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
            const k = `${p[0] + dx},${p[1] + dy},${p[2] + dz}`
            if (sheet.has(k) && !seen.has(k)) { seen.add(k); stack.push(sheet.get(k)) }
          }
        }
        // a one-high run is a roof ridge or a rail, not a facade
        if (n >= MIN_AREA && hi[1] > lo[1]) bad.push({ n, from: lo.map((v, i) => i === 1 ? v - g0 : v), to: hi.map((v, i) => i === 1 ? v - g0 : v) })
      }
      let placed = 0
      for (const c of world.cols) for (let y = g0; y < H; y++) if (c[y]) placed++
      return { ms, placed, bad }
    }, { id, RAY, MIN_AREA })
    console.log(`[${id}] patch built in ${out.ms} ms, ${out.placed} blocks above ground`, JSON.stringify(out.bad))
    expect(out.bad, `free-standing sheets (patch coords, y from ground): ${JSON.stringify(out.bad.slice(0, 12))}`).toEqual([])
  })
}
