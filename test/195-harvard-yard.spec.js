/*
 * HARVARD YARD: the buildings added from docs/pois/harvard-additions.md
 * exist where the doc puts them, are real 3D volumes (solid through their
 * depth, not a sheet), carry light emitters for night, and the plot growth
 * moved nothing that was built before (the spawn, the Science Center, the
 * painting slot's wall, Memorial Hall's tower).
 *
 * Builds the harvard patch in the page, the same code a visitor runs.
 */
import { test, expect } from './fixtures.js'

const EMIT = /froglight|shroomlight|sea_lantern|lantern|glowstone/

async function patch(page) {
  return page.evaluate(async () => {
    const poiMod = await window.__src('poi.js')
    const poi = poiMod.POI_BY_ID.harvard
    const mod = await poi.load()
    const yard = await window.__src('builds/poi/harvard-yard.js')
    const { poiPatch } = await window.__src('builds/poiWorld.js')
    const world = poiPatch(poi, mod)
    const g = poiMod.poiGeometry(poi)
    const g0 = poiMod.POI_GROUND_Y - world.yMin
    const at = (x, y, z) => {
      const px = g.plot.x0 + x, pz = g.plot.z0 + z
      const col = world.cols[pz * world.width + px]
      return world.palette[col[g0 + y]] ?? 'air'
    }
    /* Probe a box: count solid cells, emitters and glass. */
    const probe = ({ x0, x1, z0, z1 }, y0, y1) => {
      let solid = 0, emit = 0, glass = 0, n = 0
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) {
        const k = at(x, y, z); n++
        if (k !== 'air') solid++
        if (/froglight|shroomlight|sea_lantern|lantern|glowstone/.test(k)) emit++
        if (k.endsWith('glass')) glass++
      }
      return { solid, emit, glass, n }
    }
    const Y = yard.YARD
    const parts = {
      canadayCD: Y.canaday[0], canadayAB: Y.canaday[1], canadayEFG: Y.canaday[2],
      stoughton: Y.stoughton, pbh: Y.pbh, church: Y.church, universityHall: Y.universityHall, widener: Y.widener,
    }
    const out = {}
    for (const [name, b] of Object.entries(parts)) {
      const mx = (b.x0 + b.x1) >> 1, mz = (b.z0 + b.z1) >> 1
      // walls on all four sides at mid height, and a roof over the middle
      const h = 3
      out[name] = {
        box: b,
        // (a door or a window reveal may sit at the middle: any solid within 3)
        walls: [[b.x0, 0], [b.x1, 0], [0, b.z0], [0, b.z1]].map(([x, z]) => {
          for (let d = 4; d <= 7; d++) {
            const k = x ? at(x, h, mz + d) : at(mx + d, h, z)
            if (k !== 'air') return k
          }
          return 'air'
        }),
        // depth: a ray from front to back crosses a solid wall at each end
        depthX: [4, 5, 6, 7].some(d => at(b.x0, 2, mz + d) !== 'air' && at(b.x1, 2, mz + d) !== 'air' && at(mx, 2, mz + d) === 'air'),
        lit: probe(b, 0, 40).emit,
        glass: probe(b, 0, 40).glass,
        roofAbove: (() => { for (let y = 40; y >= 8; y--) if (at(mx, y, mz) !== 'air') return y; return -1 })(),
      }
    }
    // the church spire, the statue, the gate, the Square, the roof deck
    const t = Y.church.tower, cx = (t[0] + t[1]) >> 1, cz = (t[2] + t[3]) >> 1
    let spire = 0
    for (let y = 95; y > 0; y--) if (at(cx, y, cz) !== 'air') { spire = y; break }
    const sx = Y.statue.x, sz = Y.statue.z
    return {
      size: [world.width, world.depth, world.cols[0].length], plot: g.plot, meta: mod.meta.size,
      out, spire,
      statue: { plinth: at(sx, 1, sz), figure: at(sx, 4, sz), shoe: at(sx + 1, 3, sz + 1) },
      gate: { pierN: at(Y.gate.x, 5, Y.gate.z0 - 2), pierS: at(Y.gate.x, 5, Y.gate.z1 + 1), open: at(Y.gate.x, 1, (Y.gate.z0 + Y.gate.z1) >> 1), lantern: at(Y.gate.x, 6, (Y.gate.z0 + Y.gate.z1) >> 1) },
      kiosk: { wall: at(Y.kiosk.x, 3, Y.kiosk.z - 6), roof: at(Y.kiosk.x, 7, Y.kiosk.z), lit: at(Y.kiosk.x, 3, Y.kiosk.z) },
      t: probe(Y.tHeadhouse, -8, 8),
      brick: at(320, -1, 310),
      widenerColumns: (() => { let c = 0; for (let x = Y.widener.x0; x <= Y.widener.x1; x++) if (at(x, 12, Y.widener.z0 - 4) === 'quartz_pillar') c++; return c })(),
      widenerStep: [at(170, 0, Y.widener.steps[0]), at(170, 5, Y.widener.steps[1])],
      roofDeck: { rail: at(106 + 20, 45, 6), lamp: at(106 + 16, 46, 12) },
      links: (mod.meta.links ?? []).map(l => l.id),
      // a walk from the John Harvard statue out through Johnston Gate into the Square
      walk: (() => {
        const pass = (x, z) => at(x, 0, z) === 'air' && at(x, 1, z) === 'air' && at(x, -1, z) !== 'air'
        const seen = new Set(), q = [[230, 232]]
        seen.add('230,232')
        while (q.length) {
          const [x, z] = q.shift()
          if (x === 320 && z === 262) return true
          for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx, nz = z + dz, k = nx + ',' + nz
            if (nx < 220 || nx > 330 || nz < 150 || nz > 325 || seen.has(k) || !pass(nx, nz)) continue
            seen.add(k); q.push([nx, nz])
          }
        }
        return false
      })(),
      // the Tanner fountain's world position, now and on the old 306 x 195 frame
      fountainWorld: (() => {
        const M = g.plot.x0, cx = (poiMod.POIS.indexOf(poi) + 1) * 2048
        const now = [g.plot.x0 + 199 - g.originX, g.plot.z0 + 121 - g.originZ]
        const old = [M + 199 - (Math.floor((306 + 2 * M) / 2) - cx), M + 121 - Math.floor((195 + 2 * M) / 2)]
        return { now, old }
      })(),
      // already built before the growth: spawn ground, Science Center slab, Holworthy, Memorial Hall tower
      spawn: mod.meta.spawn,
      before: { slab: at(106 + 12, 10, 50), holworthy: at(102 + 106, 5, 160), fountainWater: at(93 + 106, -1, 121), mhTower: at(52, 30, 92) },
    }
  })
}

test('Harvard Yard: new buildings exist, sit where the doc puts them, are 3D and lit', async ({ page }) => {
  test.setTimeout(120_000)
  const r = await patch(page)
  expect(r.meta, 'plot grew to about 331 x 326, ceiling 96').toEqual({ x: 331, y: 96, z: 326 })
  for (const [name, b] of Object.entries(r.out)) {
    expect(b.walls.every(k => k !== 'air'), `${name} closed on four sides at y 3: ${b.walls}`).toBe(true)
    expect(b.depthX, `${name} is hollow with a wall at both ends of its depth`).toBe(true)
    expect(b.roofAbove, `${name} has a roof`).toBeGreaterThan(8)
    expect(b.glass, `${name} has windows`).toBeGreaterThan(10)
    expect(b.lit, `${name} has lit rooms at night`).toBeGreaterThan(2)
  }
  // centroids against harvard-additions.md (1:1 ring and compressed ring)
  const c = (b) => [(b.box.x0 + b.box.x1) / 2, (b.box.z0 + b.box.z1) / 2]
  const near = (name, [x, z], tol) => {
    const [bx, bz] = c(r.out[name])
    expect(Math.hypot(bx - x, bz - z), `${name} centroid (${bx}, ${bz}) vs doc (${x}, ${z})`).toBeLessThan(tol)
  }
  near('canadayCD', [128, 161], 6); near('canadayAB', [150, 178], 6); near('canadayEFG', [92, 189], 6)
  near('stoughton', [273, 166], 6); near('pbh', [288, 138], 6)
  near('church', [137, 201], 10); near('universityHall', [213, 230], 6)
  // Widener: the doc puts the north face and steps at about z 255
  expect(r.out.widener.box.x0 + r.out.widener.box.x1).toBeGreaterThan(2 * 165)
  expect(r.out.widener.box.z0).toBeGreaterThan(250)
  expect(r.out.widener.box.z0).toBeLessThan(280)
  // the spire rivals Memorial Hall's tower and is under the ceiling
  expect(r.spire, 'Memorial Church spire top').toBeGreaterThanOrEqual(58)
  expect(r.spire).toBeLessThan(96)
  expect(r.statue).toEqual({ plinth: 'polished_andesite', figure: 'exposed_copper', shoe: 'gold_block' })
  expect(r.gate.pierN).toBe('bricks'); expect(r.gate.pierS).toBe('bricks')
  expect(r.gate.open, 'Johnston Gate is open to walk through').toBe('air')
  expect(r.gate.lantern).toBe('lantern')
  expect(r.kiosk.wall).toBe('calcite'); expect(r.kiosk.roof).toMatch(/copper/); expect(r.kiosk.lit).toMatch(EMIT)
  expect(r.t.glass, 'T headhouse glass canopy').toBeGreaterThan(20)
  expect(r.t.emit).toBeGreaterThan(1)
  expect(r.brick).toBe('bricks')
  expect(r.widenerColumns, 'Widener has a row of 2 x 2 columns').toBe(24)
  expect(r.widenerStep[0]).toMatch(/slab|quartz/)
  expect(r.roofDeck.rail).toBe('iron_bars'); expect(r.roofDeck.lamp).toMatch(EMIT)
  expect(r.links).toEqual(['science-center-roof-up', 'science-center-roof-down'])
  expect(r.walk, 'a walk from the statue through Johnston Gate reaches the Square').toBe(true)
  expect(r.fountainWorld.now, 'saved world positions do not shift: Tanner fountain').toEqual(r.fountainWorld.old)
  // nothing built before moved
  expect(r.spawn).toMatchObject({ x: 199, z: 152 })
  expect(r.before.slab).not.toBe('air')
  expect(r.before.holworthy).not.toBe('air')
  expect(r.before.fountainWater).toBe('water')
  expect(r.before.mhTower).not.toBe('air')
})
