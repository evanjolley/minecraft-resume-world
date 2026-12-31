/*
 * POI omaha: a compressed collage of Omaha around Millard North High School.
 *
 * Research and real numbers: docs/pois/omaha-district.md (the district) and
 * docs/pois/omaha.md (the school). The school is src/builds/poi/millard-north.js,
 * called unchanged at MILLARD; this file lays out everything else.
 *
 * ORIENTATION: +x is WEST in this engine and z runs north to south.
 *
 * Composition beats geography here: the landmarks are pulled together so
 * several read from one spot, and only the gaps between them shrank. The
 * buildings themselves keep recognisable sizes: the dome, the bridge masts
 * and the water tower 1:1, the towers compressed (Mutual of Omaha 206 m ->
 * 92, First National 193 -> 87, WoodmenLife 146 -> 66). Signs name things,
 * they never say where things really are.
 */
import { build as millardNorth, meta as millardMeta } from './millard-north.js'
import { wallSign, streetLamp, tree } from '../kit.js'
import { volume, gridSkin, chamfered, WARM, WARM_ONLY } from '../city.js'
import { wordRows } from '../lettering.js'

export const W = 540, D = 288
export const SIZE = { w: W, d: D }

/** Where Millard North's own plot-local origin sits in the district. */
export const MILLARD = { x: 340, z: 0 }

/*
 * THE LAYOUT, composed for the view, not the map, and inside the ~128 block
 * draw distance. The spawn is on the street at Millard North's front door,
 * looking east down it: the MILLARD water tower stands on a roundabout dead
 * ahead, the Mutual tower rises behind it on the left, the Desert Dome on the
 * right. Past the tower the expressway climbs off toward the river and the
 * bridge; the Old Market is behind the dome, Gene Leahy Mall below Mutual.
 */
export const ROAD = { z0: 108, z1: 146 }                 // the street band, east to west
export const STREET = [118, 136]                          // the paved street inside it
export const XWAY = {
  wb: [108, 122], eb: [130, 144],                        // twin decks, 15 wide each
  westFoot: 140, westTop: 116, eastTop: 88, eastFoot: 64, deckY: 8,
}
export const DOME = { x: 235, z: 190, r: 35, ring: 10, top: 42 }
export const MARKET = { x0: 150, x1: 245, street: [250, 266] }
export const MUTUAL = { x0: 170, x1: 239, z0: 45, z1: 79, y0: 18, y1: 92, pod: [165, 20, 245, 105] }
/** Gene Leahy Mall is drawn at its own coordinates and shifted by MALL_DX. */
export const MALL = { x0: 256, x1: 328, z0: 20, z1: 110 }
export const MALL_DX = -165
export const BRIDGE = { z: 207, deckY: 16, westMast: 63, eastMast: 15, river: [20, 60], line: 40, foot: { x: 150, z: 147 } }
export const TOWER = { x: 230, z: 127 }                   // the MILLARD water tower, on a roundabout
export const FNB = { x0: 70, x1: 120, z0: 155, z1: 187 }   // First National Bank Tower

const sp = millardMeta.spawn
export const meta = {
  size: { x: W, y: 96, z: D },
  spawn: { x: 330, y: 0, z: 127, heading: -Math.PI / 2 },
  groundY: 0,
  minY: -11,
  /*
   * Named spots, plot local. AI Evan's location awareness (main.js worldNow,
   * evanMind/hubPois.js) names whichever is within 20 blocks of the visitor.
   */
  places: {
    millard_north: { x: sp.x + MILLARD.x, y: 0, z: sp.z + MILLARD.z, heading: Math.PI / 2 },
    millard_water_tower: { x: TOWER.x + 16, y: 0, z: TOWER.z, heading: -Math.PI / 2 },
    west_dodge_expressway: { x: 110, y: 8, z: 115, heading: -Math.PI / 2 },
    west_dodge_expressway_east: { x: 92, y: 8, z: 137, heading: -Math.PI / 2 },
    desert_dome: { x: DOME.x, y: 0, z: DOME.z - DOME.r - 4, heading: 0 },
    desert_dome_inside: { x: DOME.x, y: 0, z: DOME.z, heading: 0 },
    kingdoms_of_the_night: { x: DOME.x, y: -9, z: DOME.z + 18, heading: 0 },
    old_market: { x: 200, y: 0, z: 258, heading: -Math.PI / 2 },
    mutual_of_omaha: { x: MUTUAL.pod[0] - 3, y: 0, z: 62, heading: Math.PI / 2 },
    gene_leahy_mall: { x: 292 + MALL_DX, y: 0, z: 66, heading: Math.PI / 2 },
    first_national_bank_tower: { x: 95, y: 0, z: 150, heading: 0 },
    bob_kerrey_bridge: { x: 75, y: 16, z: BRIDGE.z, heading: -Math.PI / 2 },
    nebraska_iowa_state_line: { x: BRIDGE.line, y: BRIDGE.deckY, z: BRIDGE.z, heading: -Math.PI / 2 },
    iowa: { x: 10, y: 0, z: 150, heading: Math.PI },
  },
}

/* ---------------------------------------------------------------- helpers */

const hash = (x, y, z, salt = 0) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + salt * 1442695041) | 0
  h = (h ^ (h >>> 13)) * 1274126177 | 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** A sign on a small post, text facing `facing`. The post is on the far side. */
function postSign(s, x, z, facing, lines, post = 'dark_oak_planks') {
  const [dx, dz] = { west: [-1, 0], east: [1, 0], north: [0, 1], south: [0, -1] }[facing]
  s.pillar(x + dx, z + dz, 0, 2, post)
  s.set(x + dx, 3, z + dz, 'sea_lantern')
  wallSign(s, x, 1, z, facing, lines)
}

/**
 * A walkable deck along a centreline. `pts` are samples at about unit
 * spacing, each { x, z, y } with y the FEET height. Every column within
 * `r` of the centreline takes the height of its nearest sample, so a ramp
 * steps at most one block at a time if the samples do.
 */
function deck(s, pts, { r, surface, slab, edge, edgeSlab, rail, railSlab, under, lampEvery = 0, lamp = 'sea_lantern', clear = 3 }) {
  const cells = new Map()
  const R = Math.ceil(r + 1)
  pts.forEach((p, i) => {
    for (let dx = -R; dx <= R; dx++) {
      for (let dz = -R; dz <= R; dz++) {
        const x = Math.round(p.x) + dx, z = Math.round(p.z) + dz
        if (x < 0 || x >= W || z < 0 || z >= D) continue
        const d = Math.hypot(x - p.x, z - p.z)
        const k = `${x},${z}`
        const c = cells.get(k)
        if (!c || d < c.d) cells.set(k, { x, z, d, y: p.y, i })
      }
    }
  })
  /*
   * A feet height of n + 0.5 is a slab at n on a full block at n - 1, so a
   * ramp climbs in half steps (slab, block, slab) and walks like a slope.
   */
  const key = (k, y) => (typeof k === 'function' ? k(y) : k)
  for (const c of cells.values()) {
    if (c.d > r) continue
    const fl = Math.floor(c.y), half = c.y !== fl, isEdge = c.d > r - 1
    s.set(c.x, fl - 1, c.z, key(isEdge ? edge : surface, c.y))
    if (half) s.set(c.x, fl, c.z, key(isEdge ? edgeSlab : slab, c.y))
    if (under) under(s, c.x, fl, c.z, isEdge)
    s.clear([c.x, fl + (half ? 1 : 0), c.z], [c.x, fl + clear - 1, c.z])
  }
  /*
   * The barrier steps in halves with the deck: full blocks up to the walking
   * height, a slab on top where the deck is a half step (railSlab), so its
   * top line climbs as smoothly as the surface.
   */
  for (const c of cells.values()) {
    if (c.d <= r || c.d > r + 1) continue
    const fl = Math.floor(c.y), half = c.y !== fl
    if (c.y <= 0) continue                            // no rail at ground level
    s.set(c.x, fl - 1, c.z, key(edge, c.y))
    const top = half && !railSlab ? fl + 1 : fl
    if (half) s.set(c.x, fl, c.z, key(edge, c.y))
    s.set(c.x, top, c.z, key(rail, c.y))
    if (half && railSlab) s.set(c.x, fl + 1, c.z, key(railSlab, c.y))
    if (lampEvery && c.i % lampEvery === 0) s.set(c.x, fl - 1, c.z, lamp)
    if (under) under(s, c.x, fl, c.z, true)
  }
  return cells
}

/** Feet height on a 1-in-3 grade in half steps: 0, 0.5, 1 ... up to `top`. */
const grade = (run, top) => Math.max(0, Math.min(top, Math.floor((2 * run) / 3) / 2))

/** A straight run of samples from x0 to x1 (either direction) at fixed z. */
function run(x0, x1, z, yAt) {
  const out = []
  const st = Math.sign(x1 - x0) || 1
  for (let x = x0; st > 0 ? x <= x1 : x >= x1; x += st) out.push({ x, z, y: yAt(x) })
  return out
}

/** A 3D line of one block key, stepping on the longest axis. */
function line3(s, a, b, key, skip = () => false) {
  const n = Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2]))
  for (let i = 0; i <= n; i++) {
    const t = n ? i / n : 0
    const x = Math.round(a[0] + (b[0] - a[0]) * t)
    const y = Math.round(a[1] + (b[1] - a[1]) * t)
    const z = Math.round(a[2] + (b[2] - a[2]) * t)
    if (x < 0 || x >= W || z < 0 || z >= D || skip(x, y, z)) continue
    s.set(x, y, z, key)
  }
}

/* ------------------------------------------------------------------ build */

export function build(s) {
  millardNorth(s.at(MILLARD.x, 0, MILLARD.z, 'omaha/millard-north'))
  expressway(s)
  zoo(s)
  oldMarket(s)
  downtown(s)
  riverfront(s)
  waterTower(s)
  wayfinding(s)
}

/* ------------------------------------------------------ MILLARD water tower */

/*
 * A multi-leg tower with a squashed-sphere tank, all white, MILLARD in black
 * on the side facing the school's street. Height is an estimate (no source
 * gives it): legs to 24, tank 11 tall, a rail on top.
 */
function waterTower(s) {
  const { x: cx, z: cz } = TOWER
  const RX = 14, RY = 7.5, CY = 31, LEG = 11
  // the roundabout: a stone ring round a lawn the tower stands in
  for (let dx = -18; dx <= 18; dx++) for (let dz = -18; dz <= 18; dz++) {
    const d = Math.hypot(dx, dz)
    if (d <= 13) s.set(cx + dx, -1, cz + dz, 'grass')
    else if (d <= 14) s.set(cx + dx, 0, cz + dz, 'smooth_stone_slab')
    else if (d <= 18) s.set(cx + dx, -1, cz + dz, 'gray_concrete')
  }
  // the tank: a shell of white concrete
  for (let y = Math.floor(CY - RY); y <= Math.ceil(CY + RY); y++) {
    for (let dx = -RX - 1; dx <= RX + 1; dx++) {
      for (let dz = -RX - 1; dz <= RX + 1; dz++) {
        const e = (dx * dx + dz * dz) / (RX * RX) + ((y - CY) * (y - CY)) / (RY * RY)
        if (e <= 1) s.set(cx + dx, y, cz + dz, 'white_concrete')   // solid: the tank is never entered
      }
    }
  }
  // legs (six round the tank) and the wide riser under the middle
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + Math.PI / 6
    const lx = cx + Math.round(Math.cos(a) * LEG), lz = cz + Math.round(Math.sin(a) * LEG)
    s.pillar(lx, lz, 0, CY - 2, 'white_concrete')
    // tension rods between neighbours at two heights
    const b = a + Math.PI / 3
    const nx = cx + Math.round(Math.cos(b) * LEG), nz = cz + Math.round(Math.sin(b) * LEG)
    line3(s, [lx, 3, lz], [nx, 11, nz], 'iron_bars')
    line3(s, [lx, 12, lz], [nx, 20, nz], 'iron_bars')
  }
  s.box([cx - 1, 0, cz - 1], [cx + 1, CY - 3, cz + 1], 'smooth_quartz')
  // the balcony ring under the equator, its rail, and the roof rail
  const roof = Math.ceil(CY + RY)
  for (let dx = -RX - 2; dx <= RX + 2; dx++) {
    for (let dz = -RX - 2; dz <= RX + 2; dz++) {
      const d = Math.hypot(dx, dz)
      if (d > RX - 2.5 && d <= RX + 1.2) s.set(cx + dx, CY - 5, cz + dz, 'smooth_quartz_slab')
      if (d > RX + 1.2 && d <= RX + 2.1) s.set(cx + dx, CY - 4, cz + dz, 'iron_bars')
      if (d > 1.5 && d <= 2.5) s.set(cx + dx, roof + 1, cz + dz, 'iron_bars')
    }
  }
  s.set(cx, roof + 1, cz, 'iron_block')
  s.set(cx, roof + 2, cz, 'sea_lantern')
  /*
   * MILLARD in black on the west face, toward the school and the spawn. A
   * viewer looking east has south (+z) on the right, so the letters run
   * toward +z. Each column is laid flat across the curve (projected, not
   * wrapped), so the word reads straight from the street.
   */
  const rows = wordRows('MILLARD')
  const n = rows[0].length
  for (let i = 0; i < n; i++) {
    const t = i - (n - 1) / 2
    for (let r = 0; r < 5; r++) {
      if (rows[r][i] !== '#') continue
      const y = CY - 2 + (4 - r)
      const rr = RX * Math.sqrt(Math.max(0, 1 - ((y - CY) ** 2) / (RY * RY)))
      const x = cx + Math.round(Math.sqrt(Math.max(0, rr * rr - t * t)))
      s.set(x, y, cz + Math.round(t), 'black_concrete')
    }
  }
  // floodlights in the lawn, washing the legs and the tank
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3
    s.set(cx + Math.round(Math.cos(a) * 6), -1, cz + Math.round(Math.sin(a) * 6), 'sea_lantern')
  }
}

/* ----------------------------------------------------- West Dodge Expressway */

/*
 * Twin elevated decks, 15 wide, feet at y 12 (the real viaduct is 12 to 14 m
 * up), on octagonal hammerhead piers. Each deck climbs from the ground beside
 * 144th St., runs east, and comes down at the zoo. The at-grade West Dodge
 * Road runs underneath.
 */
function expressway(s) {
  const { westFoot, westTop, eastTop, eastFoot, deckY } = XWAY
  // at-grade West Dodge Road under the decks, with a yellow centre line
  s.rect([eastFoot - 2, ROAD.z0], [westFoot, ROAD.z1], -1, 'gray_concrete')
  for (let x = eastFoot; x <= westFoot; x += 6) for (let i = 0; i < 3; i++) s.set(x + i, -1, 126, 'yellow_concrete')
  // the feet height along x: 0 at each foot, 1 per 3 blocks, flat on top
  for (const [z0, z1] of [XWAY.wb, XWAY.eb]) {
    const zc = (z0 + z1) / 2
    const pts = expresswayPath(zc)
    const under = (s, x, y, z, isEdge) => {
      if (y <= 1) return
      if (y < deckY) {
        // ramp: a solid limestone-look embankment between retaining walls
        s.box([x, -1, z], [x, y - 2, z], isEdge ? 'smooth_sandstone' : 'cut_sandstone')
      } else if (isEdge) {
        // girder fascia, the three-tone band and the decorative lights
        s.set(x, y - 2, z, (x % 10 === 0) ? 'sea_lantern' : 'light_gray_concrete')
        s.set(x, y - 3, z, 'tuff')
      } else s.set(x, y - 2, z, 'smooth_stone')
    }
    const ramp = (top) => (y) => (y < deckY ? 'polished_andesite' : top)
    deck(s, pts, { r: 7.5, surface: ramp('gray_concrete'), slab: 'polished_andesite_slab', edge: ramp('gray_concrete'),
      edgeSlab: 'polished_andesite_slab', rail: ramp('light_gray_concrete'), railSlab: 'polished_andesite_slab', under })
    // lane lines on the flat and the ramps
    for (const p of pts) {
      const x = p.x
      if (p.y < deckY) continue                       // paint only on the flat deck
      if (x % 8 < 4) for (const dz of [-2, 2]) s.set(x, p.y - 1, Math.round(zc + dz), 'white_concrete')
      s.set(x, p.y - 1, z0 + 1, 'yellow_concrete')
    }
    // light poles on the outer barrier every 20
    const outer = z0 === XWAY.wb[0] ? z0 - 1 : z1 + 1
    for (let x = westTop - 3; x >= eastTop + 3; x -= 20) {
      s.pillar(x, outer, deckY + 1, deckY + 5, 'iron_bars')
      s.set(x, deckY + 6, outer, 'sea_lantern')
    }
    // hammerhead piers: octagonal column, cap spanning the deck
    for (let x = westTop - 6; x >= eastTop + 4; x -= 36) {
      const zm = Math.round(zc)
      for (let dx = -1; dx <= 1; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) === 1 && Math.abs(dz) === 2) continue      // chamfered corners
        s.pillar(x + dx, zm + dz, 0, deckY - 4, 'light_gray_concrete')
      }
      s.box([x - 1, deckY - 3, z0 + 1], [x + 1, deckY - 3, z1 - 1], 'smooth_stone')
      s.box([x - 1, deckY - 4, zm - 4], [x + 1, deckY - 4, zm + 4], 'smooth_stone')
      // a floodlight in the berm at the pier's foot
      s.set(x - 3, -1, zm, 'sea_lantern')
    }
  }
  // the gap between the decks, a ramp up from 144th St.'s side of the road
  s.rect([westFoot - 2, XWAY.wb[1] + 1], [westFoot, XWAY.eb[0] - 1], -1, 'light_gray_concrete')
  // grass berms with a few trees along the frontage
  for (let x = eastTop + 8; x <= westTop - 8; x += 18) { tree(s, x, ROAD.z0 - 6); tree(s, x + 9, ROAD.z1 + 6) }
  for (let x = eastFoot; x <= westFoot; x += 14) {
    streetLamp(s, x, ROAD.z0 - 2, { post: 'iron_bars', head: 'sea_lantern', h: 5 })
    streetLamp(s, x + 7, ROAD.z1 + 2, { post: 'iron_bars', head: 'sea_lantern', h: 5 })
  }
}

/* ------------------------------------------------------------- the zoo */

/*
 * THE DESERT DOME at 1:1: 70 m across, 42 m tall, glazed in four shades on a
 * 10 m stone ring wall with a cream band where the glass begins. The frame is
 * drawn as three families of struts in arc-length coordinates on the sphere,
 * which is what makes it read as triangles from the ground. Under it, one
 * dark room: Kingdoms of the Night.
 */
function zoo(s) {
  const { x: cx, z: cz, r: R, ring: RING, top: TOP } = DOME
  // sphere through the ring top (radius R at y RING) and the apex (y TOP)
  const yc = (TOP * TOP - R * R - RING * RING) / (2 * (TOP - RING))
  const Rs = TOP - yc
  const facets = geodesic(4)
  // floor of the desert and the plaza round it
  for (let dx = -R - 4; dx <= R + 4; dx++) for (let dz = -R - 4; dz <= R + 4; dz++) {
    const d = Math.hypot(dx, dz)
    if (d <= R + 4 && d > R) s.set(cx + dx, -1, cz + dz, 'light_gray_concrete')
    else if (d <= R) s.set(cx + dx, -1, cz + dz, hash(dx, 0, dz) < 0.3 ? 'sand' : 'red_sand')
  }
  // ring wall (fieldstone) and the cream fascia
  const stone = ['mud_bricks', 'packed_mud', 'granite', 'brown_terracotta', 'mud_bricks']
  for (let dx = -R - 1; dx <= R + 1; dx++) for (let dz = -R - 1; dz <= R + 1; dz++) {
    const d = Math.hypot(dx, dz)
    if (d > R + 0.5 || d <= R - 1.5) continue
    for (let y = 0; y < RING; y++) {
      const key = y >= RING - 2 ? 'smooth_sandstone' : stone[Math.floor(hash(cx + dx, y, cz + dz) * stone.length)]
      s.set(cx + dx, y, cz + dz, key)
    }
    // a lamp band in the fascia, every few blocks round, lights the glass
    if (Math.round((Math.atan2(dz, dx) + Math.PI) * R) % 7 === 0 && d > R - 0.5) s.set(cx + dx, RING - 1, cz + dz, 'sea_lantern')
  }
  // the glazed shell, one block thick
  for (let y = RING; y <= TOP; y++) {
    const rr = Math.sqrt(Math.max(0, Rs * Rs - (y - yc) * (y - yc)))
    for (let dx = -Math.ceil(rr) - 1; dx <= Math.ceil(rr) + 1; dx++) for (let dz = -Math.ceil(rr) - 1; dz <= Math.ceil(rr) + 1; dz++) {
      const d = Math.hypot(dx, y - yc, dz)
      if (d > Rs || d <= Rs - 1.15) continue
      s.set(cx + dx, y, cz + dz, facet(facets, dx / d, (y - yc) / d, dz / d, Rs, (y - RING) / (TOP - RING)))
    }
  }
  s.box([cx - 1, TOP, cz - 1], [cx + 1, TOP, cz + 1], 'smooth_quartz')
  s.set(cx, TOP + 1, cz, 'iron_block')
  // the entrance on the north side, toward the road
  const ez = cz - R
  s.clear([cx - 2, 0, ez - 1], [cx + 2, 3, ez + 2])
  s.box([cx - 3, 4, ez - 2], [cx + 3, 4, ez + 2], 'smooth_sandstone')
  for (const x of [cx - 3, cx + 3]) s.set(x, 3, ez - 2, 'sea_lantern')
  s.rect([cx - 2, ROAD.z1 + 1], [cx + 2, ez - 3], -1, 'light_gray_concrete')
  wallSign(s, cx, 5, ez - 1, 'north', ['Henry Doorly', 'Zoo', 'Desert Dome', ''])
  desert(s, cx, cz, R)
  kingdoms(s, cx, cz)
  // jungle trees to the south where the Lied Jungle would be
  for (const [dx, dz] of [[-20, 44], [-8, 47], [6, 45], [20, 43]]) {
    if (cz + dz + 2 < D && cx + dx > MARKET.x1 + 4) tree(s, cx + dx, cz + dz, { log: 'jungle_log', leaves: 'jungle_leaves' })
  }
}

/*
 * A frequency-f geodesic sphere: an icosahedron with a vertex straight up,
 * each face cut into f * f triangles pushed out onto the unit sphere. Each
 * triangle keeps its centre (to find it), the planes of its three edges (to
 * draw the struts), and whether it points up or down.
 */
function geodesic(f) {
  const t = (1 + Math.sqrt(5)) / 2
  const raw = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t],
    [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2],
    [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11],
    [6, 2, 10], [8, 6, 7], [9, 8, 1]]
  const norm = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n) }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  // rotate about z so vertex 0 (-1, t, 0) points straight up
  const a = Math.atan2(-1, t)
  const V = raw.map(([x, y, z]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a), z])
  const out = []
  for (const [ia, ib, ic] of faces) {
    const [A, B, C] = [V[ia], V[ib], V[ic]]
    const P = (i, j) => norm([0, 1, 2].map((k) => (A[k] * (f - i - j) + B[k] * i + C[k] * j) / f))
    const tri = (p, q, r, up) => out.push({
      c: norm([0, 1, 2].map((k) => p[k] + q[k] + r[k])), up,
      e: [norm(cross(p, q)), norm(cross(q, r)), norm(cross(r, p))],
    })
    for (let i = 0; i < f; i++) for (let j = 0; i + j < f; j++) {
      tri(P(i, j), P(i + 1, j), P(i, j + 1), true)
      if (i + j < f - 1) tri(P(i + 1, j), P(i + 1, j + 1), P(i, j + 1), false)
    }
  }
  return out.filter((q) => q.c[1] > -0.5)
}

/*
 * The block for the shell at unit direction (x, y, z): a white strut within
 * about 0.6 blocks of its triangle's edge, else a pane. Panes run in calm
 * height bands, bluer low down and paler toward the top, every other
 * triangle a shade apart.
 */
function facet(facets, x, y, z, Rs, h) {
  let best = null, bd = -2
  for (const q of facets) {
    const d = q.c[0] * x + q.c[1] * y + q.c[2] * z
    if (d > bd) { bd = d; best = q }
  }
  for (const n of best.e) if (Math.abs(n[0] * x + n[1] * y + n[2] * z) * Rs < 0.5) return 'white_concrete'
  const band = Math.min(3, Math.floor(h * 4))
  return [['light_blue_stained_glass', 'glass'], ['light_blue_stained_glass', 'light_gray_stained_glass'],
    ['white_stained_glass', 'light_blue_stained_glass'], ['white_stained_glass', 'light_gray_stained_glass']][band][best.up ? 0 : 1]
}

/** Red sandstone rock work, dunes, dead bushes and warm lamps in the rocks. */
function desert(s, cx, cz, R) {
  for (const [dx, dz, h, w] of [[-18, 8, 9, 7], [14, -6, 7, 6], [4, 18, 12, 8], [-10, -16, 6, 5], [22, 14, 5, 5]]) {
    for (let y = 0; y < h; y++) {
      const rr = w * (1 - y / (h + 1))
      for (let ax = -w; ax <= w; ax++) for (let az = -w; az <= w; az++) {
        if (Math.hypot(ax, az) > rr) continue
        s.set(cx + dx + ax, y, cz + dz + az, hash(ax, y, az, 3) < 0.4 ? 'red_sandstone' : 'sandstone')
      }
    }
    s.set(cx + dx, h, cz + dz, 'shroomlight')
  }
  for (let i = 0; i < 160; i++) {
    const a = hash(i, 1, 2) * Math.PI * 2, d = 4 + hash(i, 2, 3) * (R - 8)
    const x = cx + Math.round(Math.cos(a) * d), z = cz + Math.round(Math.sin(a) * d)
    s.set(x, 0, z, 'dead_bush')
  }
  // a path loop and warm path lights
  for (let a = 0; a < Math.PI * 2; a += 0.02) {
    const x = cx + Math.round(Math.cos(a) * 26), z = cz + Math.round(Math.sin(a) * 26)
    s.set(x, -1, z, 'smooth_sandstone'); s.set(x, 0, z, 'air')
  }
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
    s.set(cx + Math.round(Math.cos(a) * 28), 0, cz + Math.round(Math.sin(a) * 28), 'ochre_froglight')
  }
  for (let a = 0; a < Math.PI * 2; a += 0.08) s.set(cx + Math.round(Math.cos(a) * 24), 0, cz + Math.round(Math.sin(a) * 24), 'smooth_sandstone_slab')
  // the walk in from the door to the loop
  s.rect([cx - 1, cz - DOME.r + 1], [cx + 1, cz - 26], -1, 'smooth_sandstone')
}

/*
 * KINGDOMS OF THE NIGHT, under the dome. One dark room on purpose: a swamp,
 * a cave wall and a few dim lights. A stair goes down from the desert floor.
 */
function kingdoms(s, cx, cz) {
  const FLOOR = -10, CEIL = -2, Rk = 22
  for (let dx = -Rk - 1; dx <= Rk + 1; dx++) for (let dz = -Rk - 1; dz <= Rk + 1; dz++) {
    const d = Math.hypot(dx, dz)
    if (d > Rk + 1) continue
    const x = cx + dx, z = cz + dz
    if (d > Rk) { s.box([x, FLOOR, z], [x, CEIL, z], 'deepslate'); continue }
    s.set(x, FLOOR, z, 'mud')
    s.clear([x, FLOOR + 1, z], [x, CEIL - 1, z])
    s.set(x, CEIL, z, 'deepslate')
  }
  // the swamp: a shallow pool with mangrove-ish trees
  for (let dx = -8; dx <= 8; dx++) for (let dz = 4; dz <= 16; dz++) {
    if (Math.hypot(dx / 8, (dz - 10) / 6) > 1) continue
    s.set(cx + dx, FLOOR, cz + dz, 'water')
    s.set(cx + dx, FLOOR - 1, cz + dz, 'mud')
  }
  for (const [dx, dz] of [[-12, 2], [12, 6], [-4, -12], [10, -10]]) {
    s.pillar(cx + dx, cz + dz, FLOOR + 1, FLOOR + 4, 'mangrove_log')
    s.box([cx + dx - 1, FLOOR + 5, cz + dz - 1], [cx + dx + 1, FLOOR + 5, cz + dz + 1], 'mangrove_leaves')
  }
  // moonlight: green glow lamps hung low on rods from the cave roof, a boardwalk
  // loop with rails, ferns on the mud
  for (let dx = -Rk + 2; dx <= Rk - 2; dx += 4) for (let dz = -Rk + 2; dz <= Rk - 2; dz += 4) {
    if (Math.hypot(dx, dz) > Rk - 1) continue
    s.box([cx + dx, FLOOR + 4, cz + dz], [cx + dx, CEIL - 1, cz + dz], 'iron_bars')
    s.set(cx + dx, FLOOR + 3, cz + dz, 'verdant_froglight')
  }
  for (let a = 0; a < Math.PI * 2; a += 0.01) for (const r of [14, 15, 16]) {
    const x = cx + Math.round(Math.cos(a) * r), z = cz + Math.round(Math.sin(a) * r)
    s.set(x, FLOOR + 1, z, 'spruce_slab')
  }
  for (let dx = -Rk; dx <= Rk; dx++) for (let dz = -Rk; dz <= Rk; dz++) {
    const d = Math.hypot(dx, dz)
    if (d < Rk - 1 && (d < 13 || d > 17) && hash(dx, 5, dz) < 0.12) s.set(cx + dx, FLOOR + 1, cz + dz, 'fern')
  }
  // the stair down, full-block steps from the desert floor, heading south
  const sx = cx + 8, sz0 = cz - 12
  for (let i = 0; i <= -FLOOR - 1; i++) {
    const zf = sz0 + i
    s.box([sx, -1 - i, zf], [sx + 2, -1 - i, zf], 'polished_deepslate')
    s.clear([sx, -i, zf], [sx + 2, -i + 3, zf])
  }
  s.box([sx, -1, sz0 - 1], [sx + 2, -1, sz0 - 1], 'polished_deepslate')
  postSign(s, sx - 1, sz0 - 1, 'north', ['', 'Kingdoms of', 'the Night', ''], 'polished_deepslate')
}

/* ------------------------------------------------------------- Old Market */

/*
 * Howard Street: brick road, two facing rows of 1880s to 1910s brick
 * warehouses, three to six storeys, iron canopies over the sidewalks.
 */
function oldMarket(s) {
  const { x0, x1, street: [z0, z1] } = MARKET
  const GAP = [176, 181]                           // the walk in from the street
  s.rect([GAP[0] + 1, ROAD.z1 + 1], [GAP[1] - 1, z0 - 1], -1, 'light_gray_concrete')
  s.rect([x0, z0 + 3], [x1, z1 - 3], -1, 'bricks')
  s.rect([x0, z0], [x1, z0 + 2], -1, 'polished_andesite')
  s.rect([x0, z1 - 2], [x1, z1], -1, 'polished_andesite')
  const fronts = ['bricks', 'red_terracotta', 'brown_terracotta', 'bricks', 'terracotta']
  let i = 0
  for (const [rowZ0, rowZ1] of [[z0 - 20, z0 - 1], [z1 + 1, z1 + 20]]) {
    let x = x0 + 2
    while (x < x1 - 8) {
      if (rowZ0 < z0 && x <= GAP[1] && x + 16 >= GAP[0]) { x = Math.max(x + 1, GAP[1] + 1); continue }
      const w = 10 + Math.floor(hash(x, i, 1) * 7)
      const bx1 = Math.min(x + w - 1, x1 - 2)
      const storeys = 3 + Math.floor(hash(x, i, 2) * 4)
      const y1 = storeys * 5 - 1
      const brick = fronts[i++ % fronts.length]
      volume(s, {
        name: `old-market-${i}`, box: [x, rowZ0, bx1, rowZ1], y0: 0, y1,
        skin: gridSkin({ bay: 3, floor: 5, pier: brick, spandrel: brick, glass: 'glass', base: 5,
          baseGlass: 'glass', basePier: 'polished_blackstone', band: 'dark_oak_planks', top: 1, crown: 'polished_blackstone_brick_slab', y1, winRows: 3 }),
        roof: 'gray_concrete', lit: (h) => (h < 5 ? 0.35 : 0.1), litKeys: WARM,
      })
      x = bx1 + 1
    }
  }
  // iron canopies on posts along both sidewalks
  for (const [zc, zp] of [[z0, z0 + 2], [z1, z1 - 2]]) {
    s.box([x0 + 2, 4, Math.min(zc, zp)], [x1 - 9, 4, Math.max(zc, zp)], 'polished_blackstone_brick_slab')
    for (let x = x0 + 4; x <= x1 - 9; x += 6) {
      s.pillar(x, zp, 0, 3, 'iron_bars')
      if (x % 12 === 0) s.set(x, 3, Math.round((zc + zp) / 2), 'lantern')
    }
  }
  // gas-lamp style street lights down the middle of each sidewalk edge
  for (let x = x0 + 7; x <= x1 - 4; x += 12) {
    streetLamp(s, x, z0 + 3, { post: 'dark_oak_fence', head: 'lantern', h: 3 })
    streetLamp(s, x + 6, z1 - 3, { post: 'dark_oak_fence', head: 'lantern', h: 3 })
  }
}

/* --------------------------------------------------------------- downtown */

function downtown(s) {
  // the street, from the riverfront to 144th St., with sidewalks and lamps
  const [z0, z1] = STREET, xa = BRIDGE.river[1] + 7, xb = MILLARD.x - 1
  s.rect([xa, z0 + 3], [xb, z1 - 3], -1, 'gray_concrete')
  s.rect([xa, z0], [xb, z0 + 2], -1, 'light_gray_concrete')
  s.rect([xa, z1 - 2], [xb, z1], -1, 'light_gray_concrete')
  for (let x = XWAY.westFoot + 6; x < xb; x += 14) {
    streetLamp(s, x, z0 + 2, { post: 'iron_bars', head: 'sea_lantern', h: 5 })
    streetLamp(s, x + 7, z1 - 2, { post: 'iron_bars', head: 'sea_lantern', h: 5 })
  }
  mutualPodium(s)
  mutualTower(s)
  geneLeahyMall(s.at(MALL_DX, 0, 0, 'omaha/gene-leahy-mall'))
  skyline(s)
}

/*
 * THE MUTUAL OF OMAHA HEADQUARTERS TOWER, 206 m and 44 storeys, at 0.45 in
 * height (92 blocks) on its 81 x 86 podium (40 m -> 18). The shaft's faces
 * bow out through the middle and curve back in over the top third; each
 * corner is cut back as its own narrow plane, in a darker glass; the corner
 * slices stop short of the roof, which notches the crown. A dark slot runs
 * the full height of the east face. White fins every two blocks.
 */
function mutualTower(s) {
  const { x0, x1, z0, z1, y0, y1 } = MUTUAL
  const zc = (z0 + z1) / 2, xc = (x0 + x1) / 2
  const inset = (y) => (y <= 60 ? 0 : y <= 72 ? 1 : y <= 82 ? 2 : y <= 88 ? 3 : 4)
  const bowZ = (x) => Math.round(2 * Math.sin(Math.PI * (x - x0) / (x1 - x0)))
  const bowX = (z) => Math.round(1 * Math.sin(Math.PI * (z - z0) / (z1 - z0)))
  const CUT = 5, CROWN_CUT = 9
  const bounds = (x, y, z) => {
    const i = inset(y)
    const zl = z0 + 2 - bowZ(x) + i, zh = z1 - 2 + bowZ(x) - i
    const xl = x0 + 1 - bowX(z) + i, xh = x1 - 1 + bowX(z) - i
    return { zl, zh, xl, xh }
  }
  const inside = (x, y, z) => {
    const b = bounds(x, y, z)
    if (x < b.xl || x > b.xh || z < b.zl || z > b.zh) return false
    const c = y > 88 ? CROWN_CUT : CUT
    return Math.min(x - b.xl, b.xh - x) + Math.min(z - b.zl, b.zh - z) >= c
  }
  const corner = (x, y, z) => {
    const b = bounds(x, y, z)
    return Math.min(x - b.xl, b.xh - x) + Math.min(z - b.zl, b.zh - z) < CUT + 2
  }
  const skin = (c) => {
    if (c.y >= y1) return 'smooth_quartz'
    if (c.y === 88 && c.u % 2 === 0) return 'sea_lantern'                 // crown lighting
    if (c.y > 88) return c.u % 2 ? 'light_blue_stained_glass' : 'white_concrete'
    if (corner(c.x, c.y, c.z)) return c.y % 4 === 0 ? 'light_gray_stained_glass' : 'cyan_stained_glass'
    if (c.n[0] === -1 && Math.abs(c.z - zc) <= 1) return 'black_stained_glass'   // the east slot
    if (c.u % 2 === 0) return 'white_concrete'                             // fins
    if (c.h % 4 === 3) return 'light_gray_stained_glass'                   // floor lines
    return 'light_blue_stained_glass'
  }
  volume(s, {
    name: 'mutual-of-omaha', box: [x0 - 2, z0 - 1, x1 + 2, z1 + 1], y0, y1,
    inside, skin, roof: 'smooth_stone', core: 'light_blue_terracotta', lit: 0.07, litKeys: WARM_ONLY,
  })
  // the roof parapet and a lit crown cap
  for (let x = x0; x <= x1; x++) for (let z = z0 - 1; z <= z1 + 1; z++) {
    if (inside(x, y1, z) && !inside(x, y1, z - 1)) s.set(x, y1 + 1, z, 'smooth_quartz_slab')
    if (inside(x, y1, z) && !inside(x, y1, z + 1)) s.set(x, y1 + 1, z, 'smooth_quartz_slab')
  }
  /*
   * "Mutual of Omaha" in white on two lines, on the south face toward the
   * street and the spawn. A viewer on the street looks north (-z); their
   * right hand is east (-x), so the letters run toward -x. Each letter sits
   * on the face cell of its column.
   */
  for (const [word, top] of [['MUTUAL', 64], ['OF OMAHA', 56]]) {
    const rows = wordRows(word)
    const n = rows[0].length
    const lx0 = Math.round(xc + (n - 1) / 2)
    for (let i = 0; i < n; i++) {
      for (let r = 0; r < 5; r++) {
        if (rows[r][i] !== '#') continue
        const x = lx0 - i, y = top - r
        let z = z1 + 2
        while (z > zc && !inside(x, y, z)) z--
        s.set(x, y, z + 1, 'white_concrete')
        s.set(x, y, z, 'sea_lantern')
      }
    }
  }
  s.set(Math.round(xc), y1 + 1, Math.round(zc), 'sea_lantern')
}

/** The podium: a ten-storey glass box with light mullions, lobby on the east. */
function mutualPodium(s) {
  const [px0, pz0, px1, pz1] = MUTUAL.pod
  const H = MUTUAL.y0 - 1
  volume(s, {
    name: 'mutual-podium', box: [px0, pz0, px1, pz1], y0: 0, y1: H,
    skin: gridSkin({ bay: 3, floor: 4, pier: 'light_gray_concrete', spandrel: 'light_gray_concrete',
      glass: 'light_blue_stained_glass', base: 4, baseGlass: 'glass', basePier: 'white_concrete',
      band: 'white_concrete', top: 1, crown: 'white_concrete', y1: H, winRows: 3 }),
    roof: 'smooth_stone', lit: (h) => (h < 4 ? 0.3 : 0.08), litKeys: WARM_ONLY,
  })
  // the lobby: a glass hall on the east face with the 12 m wood feature wall
  const lz0 = 52, lz1 = 72, lx1 = px0 + 16
  s.clear([px0 + 1, 0, lz0], [lx1, 11, lz1])
  s.rect([px0 + 1, lz0], [lx1, lz1], -1, 'polished_diorite')
  s.box([lx1 + 1, 0, lz0], [lx1 + 1, 11, lz1], 'stripped_oak_log')
  s.box([px0 + 1, 12, lz0], [lx1, 12, lz1], 'smooth_quartz')
  for (let z = lz0; z <= lz1; z++) for (let y = 0; y <= 11; y++) {
    s.set(px0, y, z, (z - lz0) % 4 === 0 || y === 11 ? 'white_concrete' : 'glass')
  }
  s.clear([px0, 0, 61], [px0, 2, 63])
  // pendant lights, a reception desk, lounge seating on rugs
  for (let x = px0 + 3; x < lx1; x += 4) for (let z = lz0 + 2; z < lz1; z += 4) {
    s.box([x, 5, z], [x, 11, z], 'iron_bars')
    s.set(x, 4, z, 'pearlescent_froglight')
  }
  s.box([lx1 - 2, 0, lz0 + 6], [lx1 - 2, 0, lz1 - 6], 'dark_oak_slab_top')
  s.box([lx1 - 1, 0, lz0 + 7], [lx1 - 1, 0, lz1 - 7], 'spruce_stairs_west_bottom')
  for (const z0 of [lz0 + 1, lz1 - 5]) {
    s.rect([px0 + 3, z0], [px0 + 9, z0 + 4], 0, 'gray_carpet')
    s.box([px0 + 3, 0, z0], [px0 + 9, 0, z0], 'spruce_stairs')
    s.box([px0 + 3, 0, z0 + 4], [px0 + 9, 0, z0 + 4], 'spruce_stairs_south_bottom')
    s.box([px0 + 5, 0, z0 + 2], [px0 + 7, 0, z0 + 2], 'dark_oak_slab')
  }
  wallSign(s, px0 - 1, 3, 60, 'east', ['', 'Mutual of', 'Omaha', ''])
  // roof terrace with a shade pavilion on the south-east corner
  s.box([px0 + 3, H + 1, pz1 - 12], [px0 + 12, H + 1, pz1 - 3], 'spruce_planks')
  for (const [x, z] of [[px0 + 3, pz1 - 12], [px0 + 12, pz1 - 12], [px0 + 3, pz1 - 3], [px0 + 12, pz1 - 3]]) s.pillar(x, z, H + 2, H + 4, 'white_concrete')
  s.box([px0 + 3, H + 5, pz1 - 12], [px0 + 12, H + 5, pz1 - 3], 'white_concrete')
  s.set(px0 + 7, H + 4, pz1 - 7, 'lantern')
  s.box([px0, H + 1, pz0], [px1, H + 1, pz0], 'smooth_stone_slab')
}

/*
 * GENE LEAHY MALL: the lawn in front of the tower, with the pair of steep
 * metal slides from 1982 down a grassy bank, the three little ones beside
 * them, a pavilion and lit paths.
 */
function geneLeahyMall(s) {
  const { x0, x1, z0, z1 } = MALL
  // paths: a promenade along the middle and one along the street side
  s.rect([x0, 60], [x1, 64], -1, 'light_gray_concrete')
  s.rect([x0 + 30, z0], [x0 + 33, STREET[0] - 1], -1, 'light_gray_concrete')
  // the bank: a grassy mound, top on the west, sliding east
  const bx0 = 296, bx1 = 316, bz0 = 68, bz1 = 84, TOP = 6
  for (let x = bx0; x <= bx1; x++) for (let z = bz0; z <= bz1; z++) {
    const h = Math.min(TOP, Math.max(0, Math.floor((x - bx0) / 2)))
    if (h > 0) s.box([x, 0, z], [x, h - 1, z], 'dirt')
    s.set(x, h - 1 < 0 ? -1 : h - 1, z, 'grass')
  }
  // the twin slides: 2-wide metal chutes, side rails, down the bank
  for (const sz of [72, 76]) {
    for (let x = bx0 - 2; x <= bx0 + 2 * TOP; x++) {
      const h = Math.max(0, Math.floor((x - bx0) / 2))
      for (const z of [sz, sz + 1]) {
        s.set(x, h - 1 < 0 ? -1 : h - 1, z, 'iron_block')
        s.clear([x, h, z], [x, h + 2, z])
      }
      s.set(x, h, sz - 1, 'smooth_quartz_slab')
      s.set(x, h, sz + 2, 'smooth_quartz_slab')
    }
  }
  // the three small slides next to them
  for (const sz of [80, 82]) for (let x = bx0; x <= bx0 + 5; x++) {
    const h = Math.max(0, Math.floor((x - bx0) / 2))
    s.set(x, h - 1 < 0 ? -1 : h - 1, sz, 'light_blue_concrete')
  }
  // steps up the back (west) of the bank
  for (let i = 0; i < TOP; i++) s.box([bx1 + 1 + (TOP - 1 - i), 0, bz0 + 2], [bx1 + 1 + (TOP - 1 - i), i, bz0 + 3], 'stone_bricks')
  // a pavilion: white roof on posts, toward the river end
  const pvx = 266, pvz = 40
  for (const [dx, dz] of [[0, 0], [10, 0], [0, 10], [10, 10]]) s.pillar(pvx + dx, pvz + dz, 0, 4, 'white_concrete')
  s.box([pvx - 1, 5, pvz - 1], [pvx + 11, 5, pvz + 11], 'white_concrete')
  s.rect([pvx, pvz], [pvx + 10, pvz + 10], -1, 'smooth_stone')
  for (const [dx, dz] of [[3, 3], [7, 7]]) s.set(pvx + dx, 4, pvz + dz, 'pearlescent_froglight')
  // lamps along the promenade and trees on the lawn
  for (let x = x0 + 2; x <= x1; x += 10) { streetLamp(s, x, 59, { post: 'iron_bars', head: 'sea_lantern', h: 4 }); streetLamp(s, x + 5, 65, { post: 'iron_bars', head: 'sea_lantern', h: 4 }) }
  for (const [x, z] of [[262, 28], [280, 26], [300, 30], [262, 92], [282, 96], [300, 100], [320, 94], [276, 80]]) tree(s, x, z)
  wallSign(s, x1, 1, 66, 'west', ['', 'Gene Leahy', 'Mall', ''])
  s.set(x1 - 1, 1, 66, 'polished_andesite')
  s.set(x1 - 1, 0, 66, 'polished_andesite')
  s.set(x1 - 1, 2, 66, 'sea_lantern')
}

/*
 * THE OLD SKYLINE beside the new one, as closed background volumes with lit
 * windows: First National Bank Tower (193 m -> 87), WoodmenLife Tower
 * (146 m -> 66) and the Union Pacific Center (93 m -> 42).
 */
function skyline(s) {
  // First National, south of the street by the river, seen from the bridge
  const { x0: fx0, x1: fx1, z0, z1 } = FNB
  volume(s, {
    name: 'first-national-bank-tower', box: [fx0, z0, fx1, z1], y0: 0, y1: 86,
    inside: (x, y, z) => chamfered(fx0 + Math.min(6, Math.max(0, y - 60) >> 2), z0, fx1 - Math.min(6, Math.max(0, y - 60) >> 2), z1, 6)(x, y, z),
    skin: gridSkin({ bay: 3, floor: 3, pier: 'polished_granite', spandrel: 'granite', glass: 'brown_stained_glass', base: 6, baseGlass: 'glass', basePier: 'polished_granite', band: 'granite', top: 2, crown: 'polished_granite', y1: 86 }),
    roof: 'polished_granite', lit: 0.1, litKeys: WARM_ONLY,
  })
  s.rect([fx0, ROAD.z1 + 1], [fx1, z0 - 1], -1, 'light_gray_concrete')
}

/* ------------------------------------------------------------ the river */

/*
 * The walks, as centreline samples { x, z, y } with y the feet height, so a
 * spec can walk them end to end (test/196-omaha-district.spec.js).
 */
export function expresswayPath(deckZ = (XWAY.wb[0] + XWAY.wb[1]) / 2) {
  const { westFoot, eastFoot, deckY } = XWAY
  const yAt = (x) => Math.min(grade(westFoot - x, deckY), grade(x - eastFoot, deckY))
  return run(westFoot, eastFoot, deckZ, yAt)
}

/** The bridge deck's centreline, west to east: ramp, main span, Iowa bend. */
export function bridgePath() {
  const { z: bz, deckY: DY, eastMast, foot } = BRIDGE
  const xy = []
  // up off the street, south along x = foot.x
  for (let z = foot.z; z < bz - 10; z++) xy.push([foot.x, z])
  // a right-hand bend onto the span, heading east (-x)
  for (let b = 0; b < Math.PI / 2; b += 0.1) xy.push([foot.x - 10 + 10 * Math.cos(b), bz - 10 + 10 * Math.sin(b)])
  for (let x = foot.x - 10; x >= eastMast - 1; x--) xy.push([x, bz])
  // and a left-hand bend the other way in Iowa, then down to the lawn
  for (let b = 0.1; b < Math.PI / 2; b += 0.1) xy.push([eastMast - 1 - 10 * Math.sin(b), bz + 10 - 10 * Math.cos(b)])
  for (let z = bz + 10; z < bz + 10 + 50; z++) xy.push([eastMast - 11, z])
  const n = xy.length
  return xy.map(([x, z], i) => ({ x, z, y: Math.min(grade(i, DY), grade(n - 1 - i, DY)) }))
}

/*
 * THE BOB KERREY PEDESTRIAN BRIDGE: two white masts 61 tall, 154 apart, the
 * deck 16 above the water, cables fanned both ways from each mast head. The
 * Omaha end ramps up off the riverfront; the Iowa end bends south in a long
 * curve and comes down on the Iowa lawn. The river is compressed from 220 m
 * to 145.
 */
function riverfront(s) {
  const { z: bz, deckY: DY, westMast, eastMast, river: [rx0, rx1], line } = BRIDGE
  // the Missouri: 5 deep, mud and sand bottom, the full depth of the plot
  for (let x = rx0; x <= rx1; x++) for (let z = 0; z < D; z++) {
    const edge = Math.min(x - rx0, rx1 - x)
    const depth = Math.min(5, 1 + edge)
    s.box([x, -depth, z], [x, -1, z], 'water')
    s.set(x, -depth - 1, z, hash(x, 0, z, 9) < 0.5 ? 'mud' : 'sand')
  }
  // sand banks either side
  for (let z = 0; z < D; z++) for (const x of [rx0 - 2, rx0 - 1, rx1 + 1, rx1 + 2]) s.set(x, -1, z, 'sand')
  // the Omaha riverfront: a lawn walk along the bank
  s.rect([rx1 + 3, 0], [rx1 + 6, D - 1], -1, 'light_gray_concrete')
  for (let z = 6; z < D; z += 14) streetLamp(s, rx1 + 7, z, { post: 'iron_bars', head: 'sea_lantern', h: 4 })
  // the Iowa side: a wooded lawn with a path
  for (const [x, z] of [[8, 30], [12, 60], [8, 100], [12, 150], [12, 280]]) tree(s, x, z)

  const pts = bridgePath()

  /* Masts first, then cables, then the deck clears its own headroom. */
  const MAST_H = 61
  const masts = [westMast, eastMast]
  for (const mx of masts) {
    s.box([mx, -6, bz - 6], [mx + 2, MAST_H - 6, bz - 5], 'white_concrete')
    s.box([mx, MAST_H - 5, bz - 6], [mx + 2, MAST_H, bz - 5], 'polished_deepslate')
    for (let y = MAST_H - 4; y <= MAST_H - 1; y += 2) { s.set(mx + 1, y, bz - 6, 'iron_bars'); s.set(mx + 1, y, bz - 5, 'iron_bars') }
    // lit: a lamp line up the deck-side face, and floodlights at the foot
    for (let y = 2; y < MAST_H - 6; y += 6) s.set(mx + 1, y, bz - 5, 'sea_lantern')
    s.set(mx + 1, MAST_H + 1, bz - 6, 'sea_lantern')
    // footing on the bank
    s.box([mx - 1, -6, bz - 7], [mx + 3, -1, bz - 4], 'smooth_stone')
  }
  // cables, fanned both ways from each mast head to the north rail
  const idx = (x) => pts.findIndex((p) => Math.round(p.x) === x && p.z === bz)
  for (const mx of masts) {
    const m = idx(mx + 1)
    for (let k = 0; k < 9; k++) {
      for (const dir of [-1, 1]) {
        const p = pts[m + dir * (10 + k * 8)]
        if (!p) continue
        const head = [mx + 1, MAST_H - 6 - k, bz - 4]
        line3(s, head, [Math.round(p.x), p.y, Math.round(p.z) - 3], 'iron_bars')
      }
    }
  }
  const under = (s, x, y, z, isEdge) => {
    if (y <= 0) return
    s.set(x, y - 2, z, isEdge ? 'white_concrete' : 'light_gray_concrete')
  }
  deck(s, pts, { r: 2.5, surface: 'smooth_stone', slab: 'smooth_stone_slab', edge: 'white_concrete', edgeSlab: 'smooth_quartz_slab', rail: 'iron_bars', under, lampEvery: 8 })
  // piers under the ramp and the Iowa bend
  pts.forEach((p, i) => {
    if (i % 14 !== 0 || p.y < 3) return
    const x = Math.round(p.x), z = Math.round(p.z)
    if (x >= rx0 - 2 && x <= rx1 + 2) return
    s.box([x, 0, z], [x, Math.floor(p.y) - 3, z], 'white_concrete')
  })
  // the state line, across the deck at mid-span, with its sign on a post
  for (let z = bz - 2; z <= bz + 2; z++) s.set(line, DY - 1, z, 'polished_andesite')
  s.set(line, DY, bz - 3, 'white_concrete')
  s.set(line, DY + 1, bz - 3, 'white_concrete')
  s.set(line, DY + 2, bz - 3, 'sea_lantern')
  wallSign(s, line, DY + 1, bz - 2, 'south', ['', 'NEBRASKA | IOWA', '', ''])
}

/* ------------------------------------------------------------ wayfinding */

/*
 * Minimal signs where the walk turns or a landmark starts. They name places,
 * nothing else. The walk itself: from 144th St. up the expressway ramp,
 * along the deck, down at the zoo, Howard St. through the Old Market, the
 * street past the mall to the river, and up onto the bridge.
 */
function wayfinding(s) {
  postSign(s, XWAY.westFoot - 1, XWAY.wb[1] + 3, 'west', ['', 'West Dodge', 'Expressway', ''])
  postSign(s, DOME.x + 4, ROAD.z1 + 3, 'north', ['', 'Desert Dome', '', ''])
  postSign(s, 179, ROAD.z1 + 3, 'north', ['', 'Old Market', 'Howard St', ''])
  postSign(s, BRIDGE.foot.x + 4, ROAD.z1 + 2, 'north', ['', 'Bob Kerrey', 'Pedestrian', 'Bridge'])
  postSign(s, 12, 272, 'north', ['', 'Iowa', '', ''])
}
