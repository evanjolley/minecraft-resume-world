/*
 * THE SPAWN HUB: where every visitor lands, and the one place every POI is
 * reachable from. docs/hub-redesign.md concept A, "Atlas".
 *
 * Spawn stands on the south rim of a round plaza looking north and a little
 * up. In front of it a block globe floats over a fountain on a column of
 * still water, crossed by two gold rings. Round the back of the plaza six
 * quartz gates stand in an open U, one per row of src/poi.js in its order, so
 * left to right reads Evan's life in order. Each gate has its travel sign in
 * an alcove, a window onto the place framed in its colour, a coloured glass cornice, a
 * miniature of its place on the roof, and a beacon behind it whose beam
 * (src/beam.js) goes up in the same colour. Nothing else carries text: the
 * repo's rule of no trivia signs holds.
 *
 * Local coordinates: (0, 0, 0) is the hub's centre on the ground, which is
 * world (0, 136, 0). In this engine +x is WEST (blockMeshes.js FACINGS), so a
 * wall sign whose text faces +x is `_west` and one facing -x is `_east`.
 */
import { generateSpace } from './terrain.js'
import { stamper } from './stamp.js'
import { setSignText } from '../signText.js'
import { hash } from './noise.js'
import { PAINTINGS } from '../paintings.js'
import { hangPainting } from '../paintingArt.js'
import { HUB, POIS, POI_GROUND_Y } from '../poi.js'

/** World key "x,y,z" -> POI id, for every travel sign. Read by src/travel.js. */
export const TRAVEL_SIGNS = new Map()

/** Every beacon the hub stamps: { id, at: [x, y, z] world, colour: [r, g, b] }.
 *  Read by src/beam.js, which draws their beams. */
export const HUB_BEACONS = []
/** The portal windows, for src/beam.js's shimmer: { id, centre, right, normal }
 * in world coordinates, centre the middle of the 5x3 picture's face. */
export const HUB_PORTALS = []

/** A travel sign's four lines: the place and what it was. */
export function travelSignLines(poi) {
  return ['', poi.name, poi.label, '']
}

/** The plaza: a circle round C, plus the strip behind the back row. */
const C = [0, -14]
const R_PLAZA = 30
const BACK_Z = -62

/**
 * Each POI's gate colours. `colour` is the window frame's concrete (76-hub
 * checks it), `glass` the cornice and globe dot, `beam` the beam's RGB. No
 * Logo's frame is black; a black beam or cornice would not read at night,
 * so those two are white.
 */
export const HUB_MARKS = {
  omaha: { colour: 'blue', glass: 'blue', beam: [0.25, 0.45, 1] },
  harvard: { colour: 'red', glass: 'red', beam: [1, 0.22, 0.18] },
  bilibili: { colour: 'light_blue', glass: 'light_blue', beam: [0.4, 0.82, 1] },
  'nologo-ny': { colour: 'black', glass: 'white', beam: [0.95, 0.95, 0.95] },
  'patronus-sf': { colour: 'purple', glass: 'purple', beam: [0.72, 0.36, 1] },
  'the-climb': { colour: 'orange', glass: 'orange', beam: [1, 0.58, 0.12] },
}
const markOf = (poi) => HUB_MARKS[poi.id]
  ?? { colour: 'white', glass: 'white', beam: [1, 1, 1] }

/** Where each place is on the globe, [lat, lon]. The Climb has no place. */
const PLACES = {
  omaha: [41.3, -96], harvard: [42.4, -71.1], bilibili: [31.2, 121.5],
  'nologo-ny': [40.7, -74], 'patronus-sf': [37.8, -122.4],
}

/*
 * GATE SLOTS, by POI count, in the order POIs fill them: up the left side for
 * somebody looking north from spawn, across the back, down the right. (x, z)
 * is the sign's cell, on the gate's front face; `facing` the way its text
 * faces (into the plaza). Up to nine without moving the globe.
 */
const SIDE_L = [{ x: 22, z: -14, facing: 'east' }, { x: 22, z: -26, facing: 'east' }]
const SIDE_R = [{ x: -22, z: -14, facing: 'west' }, { x: -22, z: -26, facing: 'west' }]
const back = (xs) => xs.map(x => ({ x, z: -38, facing: 'south' }))
const SLOTS = {
  1: back([0]),
  2: back([7, -7]),
  3: back([13, 0, -13]),
  4: back([21, 7, -7, -21]),
  5: back([26, 13, 0, -13, -26]),
  /* Six: the middle two wide enough apart that their beams rise either side
   * of the globe from spawn, not across it. */
  6: [SIDE_L[0], ...back([25, 9, -9, -25]), SIDE_R[0]],
  7: [SIDE_L[0], ...back([26, 13, 0, -13, -26]), SIDE_R[0]],
  8: [SIDE_L[0], SIDE_L[1], ...back([26, 13, 0, -13, -26]), SIDE_R[0]],
  9: [SIDE_L[0], SIDE_L[1], ...back([26, 13, 0, -13, -26]), SIDE_R[1], SIDE_R[0]],
}
/* The step from a sign to the wall it hangs on: opposite the text. */
const BACK = { east: [1, 0], west: [-1, 0], south: [0, -1], north: [0, 1] }

/* ------------------------------------------------------------------ *
 * The globe: a coarse land mask, [lon, lat] outlines, good to a block at
 * radius 8 (about 7 degrees). Point in polygon, nothing cleverer.
 * ------------------------------------------------------------------ */
const LAND = [
  // North America
  [[-166, 66], [-140, 70], [-110, 72], [-85, 70], [-78, 62], [-65, 60], [-55, 52], [-67, 45],
    [-76, 37], [-81, 31], [-80, 25], [-84, 30], [-90, 29], [-97, 27], [-97, 20], [-90, 21],
    [-87, 15], [-83, 9], [-78, 8], [-85, 13], [-92, 15], [-105, 20], [-112, 28], [-117, 32],
    [-122, 37], [-124, 42], [-125, 49], [-133, 56], [-148, 60], [-160, 58], [-166, 62]],
  // Greenland
  [[-55, 60], [-43, 60], [-22, 70], [-18, 80], [-60, 83], [-72, 78], [-58, 70]],
  // South America
  [[-80, 10], [-62, 11], [-50, 1], [-35, -6], [-40, -22], [-48, -28], [-58, -38], [-66, -55],
    [-74, -50], [-71, -20], [-81, -5]],
  // Europe and Asia
  [[-10, 36], [-9, 43], [-1, 46], [-4, 48], [5, 52], [8, 57], [5, 62], [15, 70], [30, 71],
    [60, 70], [80, 73], [110, 77], [140, 72], [180, 68], [180, 62], [162, 58], [142, 52],
    [135, 43], [127, 38], [122, 31], [120, 23], [108, 20], [105, 10], [100, 13], [98, 8],
    [92, 22], [80, 15], [77, 8], [72, 20], [60, 25], [57, 25], [50, 30], [48, 28], [56, 24],
    [52, 15], [43, 12], [35, 30], [30, 31], [27, 37], [20, 40], [13, 38], [12, 44], [5, 43],
    [-3, 37]],
  // Britain
  [[-5, 50], [1, 51], [-2, 56], [-5, 58], [-6, 55]],
  // Japan
  [[130, 31], [141, 35], [146, 44], [141, 45], [135, 35]],
  // Africa
  [[-17, 21], [-17, 14], [-10, 5], [5, 5], [9, 4], [12, -5], [13, -18], [18, -34], [26, -34],
    [33, -25], [40, -15], [40, -5], [51, 12], [43, 12], [33, 28], [30, 31], [10, 37], [-6, 36]],
  // Australia
  [[114, -22], [122, -17], [130, -12], [137, -12], [142, -11], [146, -19], [153, -28],
    [150, -37], [140, -38], [132, -31], [115, -34]],
  // Indonesia, roughly
  [[95, 5], [106, -6], [120, -9], [141, -9], [141, -2], [118, 2], [110, 2]],
]
function inPoly(lon, lat, poly) {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j]
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const isLand = (lon, lat) => lat < -68 || LAND.some(p => inPoly(lon, lat, p))

/*
 * THE GLOBE stands behind the back row of gates, so the first frame reads
 * in three bands with nothing stacked: gates low, the globe in the middle
 * with sky round it, beams above. From spawn its centre is about 28 degrees
 * up and it is about 15 across; the gates' roofs top out under its rim, the
 * middle gates' beams rise either side of it, and the water column climbs
 * between those two gates.
 */
export const GLOBE = { x: 0, y: 35, z: -51, r: 9, faceLon: -98 }

/*
 * Its tilt: the north pole leans away from spawn about the x axis, so the
 * point turned toward spawn's eye is 33 north and North America faces you.
 */
const EYE_Y = 1.6, EYE_Z = HUB.spawnZ + 0.5
const TILT = Math.atan2(GLOBE.y - EYE_Y, EYE_Z - GLOBE.z) + 33 * Math.PI / 180
const toGlobe = ([x, y, z]) => [x, y * Math.cos(TILT) + z * Math.sin(TILT), -y * Math.sin(TILT) + z * Math.cos(TILT)]
const fromGlobe = ([x, y, z]) => [x, y * Math.cos(TILT) - z * Math.sin(TILT), y * Math.sin(TILT) + z * Math.cos(TILT)]

/** A direction from the globe centre -> [lat, lon]. East (+lon) is -x. */
function latLon(wx, wy, wz) {
  const [dx, dy, dz] = toGlobe([wx, wy, wz])
  const len = Math.hypot(dx, dy, dz) || 1
  const lat = Math.asin(dy / len) * 180 / Math.PI
  let lon = GLOBE.faceLon + Math.atan2(-dx, dz) * 180 / Math.PI
  if (lon > 180) lon -= 360
  if (lon < -180) lon += 360
  return [lat, lon]
}
/** [lat, lon] -> a unit direction from the globe centre. */
function dirOf(lat, lon) {
  const a = (lon - GLOBE.faceLon) * Math.PI / 180, e = lat * Math.PI / 180
  return fromGlobe([-Math.cos(e) * Math.sin(a), Math.sin(e), Math.cos(e) * Math.cos(a)])
}

/*
 * One colour per kind of surface, no dither: noise at this size read as a
 * mosaic. Deserts in sand, other land green, open ocean dark blue, the ocean
 * within a few degrees of a coast light blue (it draws the outline), ice.
 */
const DESERT = (lat, lon) => (lat > 15 && lat < 33 && lon > -15 && lon < 60) || (lat < -20 && lat > -30 && lon > 120 && lon < 140)
function surface(lat, lon) {
  if (Math.abs(lat) > 70) return 'white_concrete'
  if (isLand(lon, lat)) return DESERT(lat, lon) ? 'sand' : 'lime_concrete'
  const k = 6 / Math.max(0.3, Math.cos(lat * Math.PI / 180))
  const coast = isLand(lon + k, lat) || isLand(lon - k, lat) || isLand(lon, lat + 6) || isLand(lon, lat - 6)
  return coast ? 'light_blue_concrete' : 'blue_concrete'
}

export function hubPatch() {
  const slots = SLOTS[POIS.length]
  if (!slots) {
    throw new Error(`hub: ${POIS.length} POIs and gate slots for 1 to 9. Add a layout to SLOTS in src/builds/hub.js.`)
  }
  HUB_BEACONS.length = 0
  HUB_PORTALS.length = 0
  const W = HUB.sizeX, D = HUB.sizeZ
  const cx = HUB.originX, cz = HUB.originZ
  /* The flat ground: the plaza, the gates and the globe, plus a margin. Patch coords. */
  const flat = { x0: cx - 36, z0: Math.max(0, cz + BACK_Z - 3), x1: cx + 36, z1: cz + 20 }
  const { world } = generateSpace({
    W, D, surfaceY: POI_GROUND_Y, ceilingY: POI_GROUND_Y + 64, biome: 'plains',
    flat, blend: 20, seed: 434,
    keepClear: [{ x0: flat.x0 - 2, z0: flat.z0, x1: flat.x1 + 2, z1: flat.z1 + 2 }],
  })
  /* One stamper over the whole patch, with (0,0,0) at the centre. */
  const all = { id: 'hub', label: 'Spawn hub', x0: 0, z0: 0, x1: W - 1, z1: D - 1 }
  const worldOf = (px, py, pz) => [px - HUB.originX, py, pz - HUB.originZ]
  const s = stamper(world, all, { label: 'hub', worldOf, x: cx, z: cz })

  const rC = (x, z) => Math.hypot(x - C[0], z - C[1])
  const inPlaza = (x, z) => rC(x, z) <= R_PLAZA + 0.5 || (Math.abs(x) <= 31 && z >= BACK_Z && z <= C[1])

  /* Paths: spokes out of the plaza into the grass, gravel with a ragged
   * edge, and a lantern on a fence post either side every twelve blocks so
   * the spokes read at night as well as the plaza (every eight was 8k more
   * flood pops at boot for pools of light that overlapped: 99-perf-budget). */
  const spoke = ([ox, oz], [dx, dz], len) => {
    for (let t = 0; t < len; t++) {
      for (let w = -2; w <= 2; w++) {
        const x = ox + dx * t + dz * w, z = oz + dz * t + dx * w
        if (inPlaza(x, z)) continue
        const edge = Math.abs(w) === 2
        if (edge && hash(x, z, 91) < 0.5) continue
        s.set(x, -1, z, edge ? 'coarse_dirt' : 'gravel')
        s.clear([x, 0, z], [x, 1, z])
      }
    }
    for (let t = 6; t < len; t += 12) {
      for (const w of [-3, 3]) {
        const x = ox + dx * t + dz * w, z = oz + dz * t + dx * w
        if (inPlaza(x, z)) continue
        s.clear([x, 0, z], [x, 3, z])
        s.pillar(x, z, -3, -2, 'dirt'); s.set(x, -1, z, 'grass')
        s.pillar(x, z, 0, 1, 'dark_oak_fence')
        s.set(x, 2, z, 'lantern')
      }
    }
  }
  spoke([0, 15], [0, 1], 30)        // south, past spawn
  spoke([30, C[1]], [1, 0], 24)     // west, behind Omaha's gate
  spoke([-30, C[1]], [-1, 0], 24)   // east, behind the Climb's

  /* The plaza floor: stone bricks, weathered (the same hash as ever, so the
   * ground round spawn is what the specs that mine it expect), a polished
   * andesite rim, and two inlaid rings at its centre. */
  for (let z = BACK_Z; z <= C[1] + R_PLAZA; z++) {
    for (let x = -32; x <= 32; x++) {
      if (!inPlaza(x, z)) continue
      const r = rC(x, z)
      let key = 'stone_bricks'
      const u = hash(x, z, 17)
      if (u < 0.10) key = 'mossy_stone_bricks'
      else if (u < 0.18) key = 'cracked_stone_bricks'
      const rim = z > C[1] ? r > R_PLAZA - 0.6 : (Math.abs(x) > 30.5 || z === BACK_Z)
      if (rim) key = 'polished_andesite'
      else if (r > 12.4 && r < 13.5) key = 'polished_andesite'
      else if (r > 6.4 && r < 7.6) key = 'calcite'
      s.set(x, -1, z, key)
      s.set(x, -2, z, 'stone')
      s.clear([x, 0, z], [x, 3, z])   // grass, flowers, anything the terrain grew
    }
  }
  /* The band that joins the gates in order, a U of polished deepslate. */
  const band = (x0, z0, x1, z1) => {
    for (let z = Math.min(z0, z1); z <= Math.max(z0, z1); z++) {
      for (let x = Math.min(x0, x1); x <= Math.max(x0, x1); x++) s.set(x, -1, z, 'polished_deepslate')
    }
  }
  band(18, -10, 20, -34); band(-18, -10, -20, -34); band(20, -34, -20, -36)

  /* The fountain basin under the globe, and the still-water column out of
   * it into the globe's south pole, sleeved in glass so it never spreads. */
  const G = GLOBE
  const rG = (x, z) => Math.hypot(x - G.x, z - G.z)
  for (let z = G.z - 6; z <= G.z + 6; z++) {
    for (let x = G.x - 6; x <= G.x + 6; x++) {
      const r = rG(x, z)
      if (r > 6.4) continue
      if (r > 5.4) { s.set(x, 0, z, 'chiseled_stone_bricks'); s.set(x, -1, z, 'stone_bricks') }
      else if (r > 3.4) { s.set(x, -1, z, 'water'); s.set(x, -2, z, 'prismarine_bricks') }
      else {
        /* Two deep under the column, so a swimmer fits under its glass
         * sleeve (y 0) and can rise into it: the way into the globe. */
        s.set(x, -1, z, 'water'); s.set(x, -2, z, 'water'); s.set(x, -3, z, 'prismarine_bricks')
      }
    }
  }
  const colTop = G.y - 4  // the water rises through the globe's floor
  const inColumn = (x, y, z) => x === G.x && z === G.z && y <= colTop
  for (let y = 0; y <= colTop; y++) {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const x = G.x + dx, z = G.z + dz
        if (!dx && !dz) s.set(x, y, z, 'water')
        else if (Math.hypot(dx, y - G.y, dz) > G.r - 0.5) s.set(x, y, z, 'light_blue_stained_glass')
      }
    }
  }

  /* The globe: a shell round a small hollow room. A light per place: a sea
   * lantern in the surface with a pip of its gate's coloured glass on top,
   * so at night it shows as a coloured point. */
  const lamps = new Set()   // "x,y,z" of each surface lantern
  const pips = []           // [x, y, z, glass colour]
  const cen = [G.x, G.y, G.z]
  for (const poi of POIS) {
    const at = PLACES[poi.id]
    if (!at) continue
    const d = dirOf(...at)
    let p = d.map((v, i) => Math.round(cen[i] + v * (G.r - 0.3)))
    let q = d.map((v, i) => Math.round(cen[i] + v * (G.r + 0.9)))
    /* Two places in one block (New York and Boston are 4 degrees apart):
     * the later one steps a block east, which is -x. */
    while (lamps.has(p.join(','))) { p = [p[0] - 1, p[1], p[2]]; q = [q[0] - 1, q[1], q[2]] }
    lamps.add(p.join(','))
    pips.push([...q, markOf(poi).glass])
  }
  for (let y = G.y - G.r - 1; y <= G.y + G.r + 1; y++) {
    for (let z = G.z - G.r - 1; z <= G.z + G.r + 1; z++) {
      for (let x = G.x - G.r - 1; x <= G.x + G.r + 1; x++) {
        const dx = x - G.x, dy = y - G.y, dz = z - G.z
        const r = Math.hypot(dx, dy, dz)
        if (r > G.r + 0.5 || inColumn(x, y, z)) continue
        if (r <= G.r - 2.5) {
          /* The room: a floor at the column's top, air above it. */
          s.set(x, y, z, y <= colTop ? 'smooth_quartz' : 'air')
          continue
        }
        if (lamps.has(`${x},${y},${z}`)) { s.set(x, y, z, 'sea_lantern'); continue }
        if (r <= G.r - 0.5) { s.set(x, y, z, 'smooth_quartz'); continue }
        s.set(x, y, z, surface(...latLon(dx, dy, dz)))
      }
    }
  }
  for (const [x, y, z, colour] of pips) s.set(x, y, z, `${colour}_stained_glass`)
  /* The room's one light, soft, set flush in its floor. */
  s.set(G.x + 1, colTop, G.z + 2, 'pearlescent_froglight')

  /* Two thin gold rings round the globe, three blocks off its surface: the
   * equator tilted 23 degrees, and an upright meridian turned 45 degrees
   * off north (straight north to south it is one gold line from spawn).
   * About one sample per block, so a ring is a single block thick. */
  const R_RING = G.r + 3
  const ring = (u, v) => {
    const n = Math.ceil(2 * Math.PI * R_RING * 1.15)
    for (let i = 0; i < n; i++) {
      const a = i / n * Math.PI * 2
      const p = [0, 1, 2].map(k => Math.round(cen[k] + R_RING * (Math.cos(a) * u[k] + Math.sin(a) * v[k])))
      if (Math.abs(p[0] - G.x) <= 1 && Math.abs(p[2] - G.z) <= 1 && p[1] <= colTop + 1) continue // the column
      s.set(p[0], p[1], p[2], 'gold_block')
    }
  }
  const t = 23 * Math.PI / 180
  ring([1, 0, 0], [0, Math.sin(t), Math.cos(t)])
  ring([Math.SQRT1_2, 0, Math.SQRT1_2], [0, 1, 0])

  /* Lamp posts round the front of the rim, clear of the spokes: two, either
   * side behind spawn. Six cost the hub 5k flood pops at boot (99-perf-budget)
   * for a part of the plaza the plaque lanterns and the gates already light. */
  for (const deg of [-45, 45]) {
    const a = deg * Math.PI / 180
    const x = Math.round(Math.sin(a) * (R_PLAZA - 2)), z = Math.round(C[1] + Math.cos(a) * (R_PLAZA - 2))
    s.set(x, 0, z, 'chiseled_stone_bricks')
    s.pillar(x, z, 1, 2, 'stripped_dark_oak_log')
    s.set(x, 3, z, 'sea_lantern')
    s.set(x, 4, z, 'dark_oak_slab')
  }

  /* The gates. */
  POIS.forEach((poi, i) => gate(s, poi, slots[i]))

  /* The plaque by spawn: what this place is and that AI Evan is here. */
  const plaque = (x, z, lines) => {
    s.pillar(x, z - 1, 0, 1, 'stone_bricks')
    /* A lantern on top: at night these four were the darkest signs in the
     * hub (nothing within reach lit them), and they are the first read. A
     * full block under it, because a lantern needs centre support and a
     * bottom slab's top face is half a block down. */
    s.set(x, 2, z - 1, 'chiseled_stone_bricks')
    s.set(x, 3, z - 1, 'lantern')
    s.set(x, 1, z, 'oak_wall_sign_south')
    setSignText(...s.toWorld(x, 1, z), lines)
  }
  /* Spawn is at z = HUB.spawnZ looking north. These sit a few steps to its
   * sides, text toward the spawn point, wide enough apart (60 degrees off
   * the view) that they stay out of the first frame instead of walling it
   * in like a corridor. */
  const sz = HUB.spawnZ - 2
  plaque(6, sz, ['Talk to AI Evan', 'Press T', 'and type', ''])
  plaque(-6, sz, ['Your agents can', 'talk to him at', 'evanjolley.com', ''])
  plaque(7, sz, ['Right-click a', 'sign to travel', '/hub returns', 'you here'])
  plaque(-7, sz, ['', '/help lists', 'commands', ''])

  return world
}

/*
 * ONE GATE: 7 wide, 3 deep, 10 tall, white quartz, front elevation as in
 * docs/hub-redesign.md. In the gate's own frame `c` runs across it (-3..3,
 * the viewer's left to right), `d` goes back from the front face (0..2) and
 * y is up. The sign hangs in a 3x3 alcove at the foot, the portal window
 * over it is framed in `<colour>_concrete` (76-hub checks the frame and the
 * picture), colour elsewhere is glass, terracotta or wool, and the miniature sits on the roof
 * at y 11 and up. A beacon on an iron base stands three blocks behind.
 */
function gate(s, poi, { x: sx, z: sz, facing }) {
  const [bx, bz] = BACK[facing]
  /* Seen from the plaza the viewer looks along BACK, and their right is
   * (bz, -bx) in noa's left-handed frame (checked by screenshot when the
   * gates wore letters; B, N, P and C were the asymmetric ones). */
  const right = [bz, -bx]
  const P = (c, d) => [sx + right[0] * c + bx * d, sz + right[1] * c + bz * d]
  const g = (c, y, d, key) => { const [x, z] = P(c, d); s.set(x, y, z, key) }
  const mark = markOf(poi)

  /* Clear the footprint, then the body: pillars, panel, cap. */
  for (let d = -1; d <= 5; d++) for (let c = -4; c <= 4; c++) { const [x, z] = P(c, d); s.clear([x, 0, z], [x, 26, z]) }
  for (let d = 0; d <= 2; d++) {
    for (let c = -3; c <= 3; c++) {
      for (let y = 0; y <= 9; y++) {
        let key = 'smooth_quartz'
        if (Math.abs(c) === 3) key = 'quartz_pillar'
        else if (Math.abs(c) === 2 && y <= 3) key = 'chiseled_quartz_block'
        g(c, y, d, key)
      }
      g(c, 10, d, 'smooth_quartz')
    }
  }
  /* The alcove, 3x3, one deep, with a coloured threshold. */
  for (let c = -1; c <= 1; c++) {
    for (let y = 0; y <= 2; y++) g(c, y, 0, 'air')
    g(c, -1, 0, `${mark.glass}_glazed_terracotta`)
  }
  g(0, 3, 0, 'sea_lantern')                     // lights the sign
  /* The cornice: coloured glass, lit from behind. */
  for (let c = -2; c <= 2; c++) {
    g(c, 9, 0, `${mark.glass}_stained_glass`)
    /* Behind it, wool of the same colour so it reads by day, and one sea
     * lantern in the middle so it glows by night (two cost the hub 7k flood
     * pops for no light the glass shows: 99-perf-budget). y 9 is above the
     * window's frame. */
    g(c, 9, 1, c === 0 ? 'sea_lantern' : `${mark.glass}_wool`)
  }
  /* The portal window, y 5..7 over the sign: a 5x3 picture of the place
   * (scripts/hub-previews.mjs renders it from the arrival view) hung flat on
   * the panel inside a frame in the gate's colour. Flat, not recessed: set a
   * block deep, the side gates' pictures hid behind their own frames from
   * spawn. Paintings are unlit (src/paintingArt.js), so by night it glows
   * like a lit place seen through a doorway. src/beam.js adds the purple
   * shimmer at its edges. */
  for (let c = -3; c <= 3; c++) {
    for (let y = 4; y <= 8; y++) {
      const edge = Math.abs(c) === 3 || y === 4 || y === 8
      if (edge) g(c, y, 0, `${mark.colour}_concrete`)
    }
  }
  const pic = `hub_${poi.id.replace(/-/g, '_')}`
  if (PAINTINGS.has(pic)) {
    const [px, pz] = P(-2, -1)
    hangPainting(s, [px, 5, pz], facing, pic)
    const [cx, cz] = P(0, -1)
    const centre = s.toWorld(cx, 5, cz)
    HUB_PORTALS.push({
      id: poi.id,
      centre: [centre[0] + 0.5 + bx * 0.5, centre[1] + 1.5, centre[2] + 0.5 + bz * 0.5],
      right: [right[0], 0, right[1]],
      normal: [-bx, 0, -bz],
    })
  }
  /* The sign. */
  const [wx, wz] = P(0, 0)
  s.set(wx, 1, wz, `oak_wall_sign_${facing}`)
  const at = s.toWorld(wx, 1, wz)
  setSignText(...at, travelSignLines(poi))
  TRAVEL_SIGNS.set(at.join(','), poi.id)

  /* The beacon, three behind the gate, on a 3x3 iron base. */
  for (let c = -1; c <= 1; c++) for (let d = 4; d <= 6; d++) g(c, 0, d, 'iron_block')
  g(0, 1, 5, 'beacon')
  const [ex, ez] = P(0, 5)
  HUB_BEACONS.push({ id: poi.id, at: s.toWorld(ex, 1, ez), colour: mark.beam })

  MINIATURES[poi.id]?.(g, mark)
}

/*
 * THE MINIATURES, one per gate roof, from each place's own research in
 * docs/pois/<id>.md. g(c, y, d, key) in the gate's frame; the roof is y 10.
 */
const MINIATURES = {
  /* Henry Doorly Zoo's Desert Dome: a glass dome on a stone drum. */
  omaha(g) {
    for (let d = -1; d <= 3; d++) {
      for (let c = -3; c <= 3; c++) {
        const r = Math.hypot(c, d - 1)
        if (r > 3.3) continue
        if (r > 2.3) g(c, 11, d, 'smooth_stone')
        for (let y = 0; y <= 3; y++) {
          const dr = Math.hypot(c, (d - 1), y * 1.1)
          if (dr > 3.4 || dr < 2.4) continue
          g(c, 12 + y, d, (c + y + d) % 3 === 0 ? 'light_gray_stained_glass' : 'glass')
        }
      }
    }
  },
  /* The Science Center: stepped terraces with white bands and red ends,
   * two observatory domes on top. */
  harvard(g) {
    const tiers = [[11, -1], [12, -1], [13, 0], [14, 0], [15, 1], [16, 1]]
    for (const [y, d0] of tiers) {
      for (let d = d0; d <= 3; d++) {
        for (let c = -3; c <= 3; c++) {
          const end = Math.abs(c) === 3
          g(c, y, d, end ? 'red_terracotta' : y % 2 ? 'white_concrete' : 'light_gray_concrete')
        }
      }
    }
    for (const c of [-2, 2]) { g(c, 17, 2, 'iron_block'); g(c, 18, 2, 'iron_trapdoor') }
  },
  /* The Bilibili TV: pink, a sky-blue screen, two legs, two antennae. */
  bilibili(g) {
    for (const c of [-2, 2]) g(c, 11, 1, 'white_concrete')
    for (let y = 12; y <= 16; y++) {
      for (let d = 0; d <= 2; d++) {
        for (let c = -3; c <= 3; c++) {
          const corner = (Math.abs(c) === 3) && (y === 12 || y === 16)
          if (corner) continue
          const screen = d === 0 && Math.abs(c) <= 2 && y >= 13 && y <= 15
          g(c, y, d, screen ? 'light_blue_stained_glass' : 'pink_wool')
        }
      }
    }
    g(0, 14, 1, 'sea_lantern')   // the screen glows
    g(-1, 17, 1, 'oak_fence'); g(-2, 18, 1, 'oak_fence')
    g(1, 17, 1, 'oak_fence'); g(2, 18, 1, 'oak_fence')
  },
  /* The Cable Building's Broadway front: sandstone, a portico, a green
   * copper cornice and the round clock opening. */
  'nologo-ny'(g) {
    for (let y = 11; y <= 17; y++) {
      for (let d = 0; d <= 2; d++) {
        for (let c = -3; c <= 3; c++) {
          const portico = d === 0 && y <= 13 && Math.abs(c) <= 2
          if (portico) { g(c, y, d, c % 2 === 0 && y < 13 ? 'smooth_sandstone' : y === 13 ? 'smooth_sandstone' : 'air'); continue }
          g(c, y, d, 'smooth_sandstone')
        }
      }
    }
    for (let c = -1; c <= 1; c++) g(c, 11, 1, 'black_terracotta')   // the doors in the shadow
    for (const [c, y] of [[0, 16], [-1, 15], [1, 15], [0, 14]]) g(c, y, 0, 'black_terracotta')
    g(0, 15, 0, 'gold_block')                                          // the clock
    for (let d = -1; d <= 2; d++) for (let c = -3; c <= 3; c++) g(c, 18, d, 'oxidized_cut_copper')
  },
  /* One Post: a dark shaft of granite piers, its street corners chamfered,
   * 16 tall. Windows on the street face only, so the shaft is solid behind
   * them (99-no-flat-facades: a one-block sheet of piers with glass both
   * sides reads as a facade). */
  'patronus-sf'(g) {
    for (let y = 11; y <= 26; y++) {
      for (let d = 0; d <= 2; d++) {
        for (let c = -2; c <= 2; c++) {
          if (Math.abs(c) === 2 && d === 0) continue       // the chamfer
          const window = d === 0 && Math.abs(c) === 1 && y % 4 !== 2
          g(c, y, d, window ? 'gray_stained_glass' : 'polished_blackstone')
        }
      }
    }
  },
  /* The Climb: one block per stage, spiralling up round the beam. */
  'the-climb'(g) {
    const stages = ['cobblestone', 'smooth_sandstone', 'light_blue_concrete', 'white_concrete',
      'gray_wool', 'moss_block', 'red_concrete', 'blue_concrete', 'gold_block']
    stages.forEach((key, i) => {
      const a = i * Math.PI / 2
      g(Math.round(Math.cos(a) * 2), 11 + i * 2, 5 + Math.round(Math.sin(a) * 2), key)
    })
  },
}
