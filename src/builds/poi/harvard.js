/*
 * POI harvard: THE HARVARD SCIENCE CENTER, ITS PLAZA AND CABOT SCIENCE
 * LIBRARY, Cambridge MA.
 *
 * Research and every number used here: docs/pois/harvard.md. The building is
 * Sert, Jackson and Associates (opened 1973): a tall nine-storey slab by
 * Oxford St., terraces stepping down westward "like the bellows of a Polaroid
 * camera", a semicircular lecture-hall section under a fan of steel trusses,
 * a glass-roofed passage straight through, and a courtyard cut into the east
 * half. The plaza (Stoss, 2012) lies along its south face with Tanner
 * Fountain, a ginkgo grove, fixed benches and food trucks; Harvard Yard is
 * beyond its south edge and Memorial Hall east of it across Oxford St.
 *
 * SCALE: 1 block = 1 m on plan, 5 blocks per storey (slab + 4 air), axis-
 * aligned (the real 15 degree skew is dropped, per the research).
 *
 * ORIENTATION IS THE REAL ONE. In this engine +x is WEST, so the tall slab
 * (east, by Oxford St.) is at LOW x and the lecture semicircle (west) at high
 * x. z runs north to south: Kirkland St. side at z = 0, the plaza south of
 * the building, the Yard south of that. A visitor arrives at the Yard gate
 * and looks north (heading PI) across the fountain at the south face.
 *
 * SELF-CONTAINED, LOCAL COORDINATES. `build(s)` takes any stamper whose plot
 * is at least meta.size.
 *
 * Plan x in the research (east, from the building's west end) maps to
 * engine x = 153 - planX here.
 */
import { wallSign, streetLamp, paintingSlot } from '../kit.js'
import { cellHash } from '../night.js'
import { memorialHall, holworthy } from './harvard-neighbours.js'
import { harvardYard } from './harvard-yard.js'
import { stairwell, storey, door } from './harvard-rooms.js'

/*
 * The Science Center and its plaza are drawn in their own frame, `sc`, which
 * sits DX blocks in from the plot's low-x (east) edge. The strip east of it
 * holds Memorial Hall, which OpenStreetMap puts 17 m east of the Science
 * Center across Oxford St. (docs/pois/harvard.md, "Neighbours and skyline").
 */
export const DX = 106

/*
 * The plot grew south and west for the Yard and the Square
 * (docs/pois/harvard-additions.md): +x is west and +z is south here, so
 * nothing built before moved. The ceiling is 96 like SF, for Memorial
 * Church's spire. Science Center roof lift: the observatory floor, y 45.
 */
const ROOF_Y = 45
const LIFT_UP = { x0: 24 + DX, x1: 27 + DX, z0: 89, z1: 91 }
const LIFT_DOWN = { x0: 24 + DX, x1: 26 + DX, z0: 90, z1: 92 }
export const meta = {
  size: { x: 331, y: 96, z: 326 },
  spawn: { x: 93 + DX, y: 0, z: 152, heading: Math.PI },   // at the Yard gate, facing the plaza (north)
  groundY: 0,
  links: [
    { id: 'science-center-roof-up', from: { min: [LIFT_UP.x0, 0, LIFT_UP.z0], max: [LIFT_UP.x1, 2, LIFT_UP.z1] },
      to: { x: 15 + DX, y: ROOF_Y, z: 84, heading: -Math.PI / 4 } },   // facing Boston, south-east
    { id: 'science-center-roof-down', from: { min: [LIFT_DOWN.x0, ROOF_Y, LIFT_DOWN.z0], max: [LIFT_DOWN.x1, ROOF_Y + 2, LIFT_DOWN.z1] },
      to: { x: 25 + DX, y: 0, z: 86, heading: 0 } },
  ],
}
export const SIZE = { w: meta.size.x, d: meta.size.z }

const P = {
  panel: 'andesite',
  band: 'smooth_stone',
  fin: 'white_concrete',
  window: 'gray_stained_glass',
  channel: 'white_stained_glass',
  red: 'red_concrete',
  roof: 'smooth_stone',
  cap: 'smooth_stone_slab',
  floor: 'polished_granite',       // brick-tile floors inside
  wall: 'white_concrete',
  pave: 'light_gray_concrete',     // recycled-porcelain pavers, light grey
  grid: 'polished_andesite',
  lamp: 'sea_lantern',
  steel: 'polished_deepslate',
  lit: 'shroomlight',              // a lit room behind a window at night
}

/* Building masses, engine coordinates. */
const N = 6                       // north face of the building
const SLAB = { x0: 12, x1: 38, z0: N, z1: 94, n: 9 }        // the tall slab
const RING = { x0: 39, x1: 69 }                             // courtyard ring
const COURT = { x0: 45, x1: 63, z0: 30, z1: 59 }            // open courtyard
const CABOT = { x0: 39, x1: 69, z0: 60, z1: 94, n: 3 }      // Cabot under the south bar
const BELLOWS = [
  { x0: 70, x1: 95, z0: N, z1: 90, n: 6 },
  { x0: 96, x1: 117, z0: N, z1: 86, n: 4 },
]
const ARCADE = { x0: 118, x1: 123, z0: N, z1: 86 }
const HALL = { cx: 124, cz: 46, r: 29, H: 14 }
const FOUNTAIN = { x: 93, z: 121 }
const GATE = [88, 98]
const YARD_EDGE = 148

const top = (n) => 5 * n - 1      // roof slab of an n-storey mass

export function build(plot) {
  const s = plot.at(DX, 0, 0, 'harvard/science-center')
  site(s)
  plaza(s)
  slab(s)
  ring(s)
  cabot(s)
  BELLOWS.forEach(b => mass(s, b, 'nsew'))
  terraces(s)
  arcade(s)
  lectureHall(s)
  groundFloorLinks(s)
  yard(s)
  // the lawn west of the plaza, where the old (wrongly placed) Memorial Hall stood
  s.rect([171, 0], [199, 194], -1, 'grass')
  eastSide(plot)
  memorialHall(plot)
  holworthy(s)
  roofDeck(s)
  harvardYard(plot)
  interiors(s)
  // the one name plaque, on the wall beside the passage's plaza entrance
  wallSign(s, 115, 2, BELLOWS[1].z1 + 1, 'south', ['', 'Science Center', '', ''])
}

/* ---------------------------------------------------------------------- */
/* The skin                                                                */
/* ---------------------------------------------------------------------- */

/*
 * The column sequence of a Sert facade along one wall: a white fin, then a
 * window bay, with the bay widths "syncopated" 2/1/2/2/1 so no two adjacent
 * bays match (LWA, docs/pois/harvard.md). 'F' fin, 'W' window, 'P' panel.
 */
const WIDTHS = [2, 1, 2, 2, 1]
function columns(n, phase = 0) {
  const out = []
  let i = phase
  while (out.length < n) {
    const w = WIDTHS[i++ % WIDTHS.length]
    out.push('F')
    for (let k = 0; k < w; k++) out.push('W')
    for (let k = w; k < 2; k++) out.push('P')
  }
  return out.slice(0, n)
}

function skin(put, a0, a1, H, phase = 0) {
  const cols = columns(a1 - a0 + 1, phase)
  for (let a = a0; a <= a1; a++) {
    const c = cols[a - a0]
    for (let y = 0; y <= H; y++) {
      const slabLine = (y + 1) % 5 === 0
      let k = P.panel
      if (c === 'F' && y < H) k = P.fin
      else if (slabLine) k = P.band
      else if (c === 'W' && y % 5 >= 1 && y % 5 <= 3) k = P.window
      put(a, y, k)
    }
  }
}

/** One rectangular mass: floor, shell, storey slabs, skin, roof and cap. */
function mass(s, { x0, x1, z0, z1, n }, faces = 'nsew') {
  const H = top(n)
  s.rect([x0, z0], [x1, z1], -1, P.floor)
  s.hollow([x0, 0, z0], [x1, H, z1], { walls: P.panel, ceiling: P.roof, inside: 'air' })
  for (let k = 1; k < n; k++) s.rect([x0 + 1, z0 + 1], [x1 - 1, z1 - 1], top(k), P.roof)
  if (faces.includes('n')) skin((a, y, k) => s.set(a, y, z0, k), x0, x1, H)
  if (faces.includes('s')) skin((a, y, k) => s.set(a, y, z1, k), x0, x1, H, 2)
  if (faces.includes('e')) skin((a, y, k) => s.set(x0, y, a, k), z0, z1, H, 1)
  if (faces.includes('w')) skin((a, y, k) => s.set(x1, y, a, k), z0, z1, H, 3)
  /* Night: a scattered share of the upper-floor windows lit from inside. */
  const lit = (face, a0, a1, phase, cell) => {
    const cols = columns(a1 - a0 + 1, phase)
    for (let a = a0; a <= a1; a++) {
      if (cols[a - a0] !== 'W') continue
      for (let y = 7; y < H; y += 5) if (cellHash(a >> 1, y, face.charCodeAt(0) + x0 * 3 + z0, 5) < 0.22) cell(a, y)
    }
  }
  if (faces.includes('n')) lit('n', x0 + 1, x1 - 1, 0, (a, y) => s.set(a, y, z0 + 1, P.lit))
  if (faces.includes('s')) lit('s', x0 + 1, x1 - 1, 2, (a, y) => s.set(a, y, z1 - 1, P.lit))
  if (faces.includes('e')) lit('e', z0 + 1, z1 - 1, 1, (a, y) => s.set(x0 + 1, y, a, P.lit))
  if (faces.includes('w')) lit('w', z0 + 1, z1 - 1, 3, (a, y) => s.set(x1 - 1, y, a, P.lit))
  for (let x = x0; x <= x1; x++) { s.set(x, H + 1, z0, P.cap); s.set(x, H + 1, z1, P.cap) }
  for (let z = z0; z <= z1; z++) { s.set(x0, H + 1, z, P.cap); s.set(x1, H + 1, z, P.cap) }
  // ground-floor lights
  for (let x = x0 + 3; x < x1 - 1; x += 6) for (let z = z0 + 3; z < z1 - 1; z += 6) s.set(x, 3, z, P.lamp)
}

/* ---------------------------------------------------------------------- */
/* Site and plaza                                                          */
/* ---------------------------------------------------------------------- */

function site(s) {
  const Z = meta.size.z - 1
  // Oxford St. along the east edge
  // Oxford St. runs north from Kirkland St. (OSM), so it stops at z 60
  s.rect([0, 0], [7, 60], -1, 'gray_concrete')
  for (let z = 0; z <= 51; z++) if (z % 6 < 3) s.set(4, -1, z, 'white_concrete')
  s.rect([0, 64], [7, 86], -1, P.pave)
  s.rect([8, 0], [10, YARD_EDGE], -1, P.pave)
  // Kirkland St. side: a sidewalk along the north face
  s.rect([11, 1], [160, 4], -1, P.pave)
}

function plaza(s) {
  const x0 = 11, x1 = 170, z0 = 87, z1 = YARD_EDGE - 1
  for (let x = x0; x <= x1; x++)
    for (let z = z0; z <= z1; z++) s.set(x, -1, z, (x % 6 === 0 || z % 6 === 0) ? P.grid : P.pave)
  tanner(s)
  // Ginkgo grove against the building wall (replacing the old bamboo planters).
  for (let x = 74; x <= 116; x += 6) ginkgo(s, x, x < 96 ? 94 : 90)
  // Fixed benches in varied lengths, plus a few cafe tables.
  const benches = [[30, 100, 5], [40, 128, 3], [58, 104, 7], [70, 138, 4], [118, 104, 6],
    [126, 132, 3], [140, 112, 5], [150, 126, 7], [24, 118, 4], [112, 140, 5]]
  for (const [x, z, len] of benches) s.box([x, 0, z], [x + len - 1, 0, z], 'smooth_quartz_slab')
  for (const [x, z] of [[46, 112], [50, 116], [134, 100], [138, 104], [130, 118]]) {
    s.set(x, 0, z, 'iron_block')
    s.set(x + 1, 0, z, 'polished_andesite_slab'); s.set(x - 1, 0, z, 'polished_andesite_slab')
  }
  // Food trucks along the south edge, near the Yard gate.
  truck(s, 60, 140, 'orange_concrete')
  truck(s, 70, 140, 'white_concrete')
  truck(s, 112, 140, 'red_concrete')
  // lamps
  for (const [x, z] of [[40, 95], [80, 110], [110, 120], [140, 100], [60, 132], [130, 140],
    [20, 130], [52, 96], [84, 134], [120, 128], [156, 96], [160, 120], [150, 142], [24, 145]]) {
    s.pillar(x, z, 0, 3, 'polished_andesite'); s.set(x, 4, z, P.lamp)
  }
  // street lights on Oxford St. and Kirkland St.
  const Z = meta.size.z - 1
  // (not at z 132: that one stood in the walk east to Memorial Hall)
  for (let z = 6; z <= YARD_EDGE - 4; z += 14) if (z < 130 || z > 137) streetLamp(s, 9, z, { post: 'andesite_wall', head: 'lantern', h: 4 })
  for (let x = 20; x <= 156; x += 14) streetLamp(s, x, 2, { post: 'andesite_wall', head: 'lantern', h: 4 })
}

/** Tanner Fountain (Peter Walker, 1984): a ring of boulders round a mist bed. */
function tanner(s) {
  const { x: cx, z: cz } = FOUNTAIN
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const stones = ['tuff', 'stone', 'cobblestone', 'andesite']
  // the mist bed: a shallow dish of water at grade (one deep, held by paving)
  for (let x = cx - 5; x <= cx + 5; x++)
    for (let z = cz - 5; z <= cz + 5; z++) if (Math.hypot(x - cx, z - cz) <= 4.6) s.set(x, -1, z, 'water')
  // the ring: ~44 boulders between radius 12.5 and 15, some 2x2
  for (let i = 0; i < 44; i++) {
    const a = (i / 44) * Math.PI * 2 + rnd() * 0.06
    const r = 12.5 + rnd() * 2.5
    const x = Math.round(cx + r * Math.cos(a)), z = Math.round(cz + r * Math.sin(a))
    const k = stones[Math.floor(rnd() * stones.length)]
    s.set(x, 0, z, k)
    if (rnd() < 0.35) { s.set(x + 1, 0, z, k); s.set(x, 0, z + 1, k) }
  }
  // a few loose boulders scattered inside the circle
  for (let i = 0; i < 10; i++) {
    const a = rnd() * Math.PI * 2, r = 6 + rnd() * 5
    s.set(Math.round(cx + r * Math.cos(a)), 0, Math.round(cz + r * Math.sin(a)), stones[i % 4])
  }
}

function ginkgo(s, x, z) {
  s.pillar(x, z, 0, 4, 'birch_log')
  for (let y = 3; y <= 7; y++) {
    const r = y === 7 ? 1 : y === 3 ? 1.5 : 2.3
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      if (Math.hypot(dx, dz) > r) continue
      if (dx === 0 && dz === 0 && y <= 4) continue
      s.set(x + dx, y, z + dz, 'jungle_leaves')
    }
  }
}

function truck(s, x, z, body) {
  s.box([x, 0, z], [x + 5, 0, z + 2], 'black_concrete')
  s.box([x, 1, z], [x + 5, 3, z + 2], body)
  s.box([x + 1, 2, z], [x + 3, 2, z], 'iron_block')             // service window, plaza side
  s.box([x + 5, 2, z], [x + 5, 2, z + 2], P.window)              // windscreen
  s.box([x + 1, 0, z], [x + 4, 0, z], 'air')
  s.box([x + 1, 0, z + 2], [x + 4, 0, z + 2], 'air')
}

/* ---------------------------------------------------------------------- */
/* The building                                                            */
/* ---------------------------------------------------------------------- */

function slab(s) {
  mass(s, SLAB, 'nsew')
  const H = top(SLAB.n)
  // Rooftop observatory: two domes on the roof.
  for (const [cx, cz] of [[20, 24], [28, 70]]) {
    s.box([cx - 3, H + 1, cz - 3], [cx + 3, H + 1, cz + 3], 'smooth_quartz')
    for (let x = cx - 3; x <= cx + 3; x++) for (let z = cz - 3; z <= cz + 3; z++)
      for (let y = 0; y <= 3; y++) {
        const d = Math.hypot(x - cx, z - cz, y * 1.1)
        if (d <= 3.2 && d > 2.0) s.set(x, H + 2 + y, z, x === cx ? 'iron_block' : 'smooth_quartz')
      }
  }
  // Mechanical penthouse
  s.box([16, H + 1, 40], [32, H + 4, 54], P.panel)
  s.box([16, H + 5, 40], [32, H + 5, 54], P.cap)
  // the Oxford St. entrance, framed in red
  doorway(s, 'x', SLAB.x0, 48, 52)
}

/** A 2-wide-plus opening with a red frame, on an x or z wall line. */
function doorway(s, axis, at, a0, a1, h = 3) {
  for (let a = a0 - 1; a <= a1 + 1; a++)
    for (let y = 0; y <= h; y++) {
      const edge = a === a0 - 1 || a === a1 + 1 || y === h
      const [x, z] = axis === 'x' ? [at, a] : [a, at]
      s.set(x, y, z, edge ? P.red : 'air')
    }
  // a light over the lintel, for night
  const mid = (a0 + a1) >> 1
  if (axis === 'x') s.set(at, h + 1, mid, P.lamp)
  else s.set(mid, h + 1, at, P.lamp)
}

function ring(s) {
  // north bar, 8 storeys (the bellows' top step against the slab)
  mass(s, { x0: RING.x0, x1: RING.x1, z0: N, z1: COURT.z0 - 1, n: 8 }, 'nsw')
  // the courtyard's east and west sides, 3 storeys
  mass(s, { x0: RING.x0, x1: COURT.x0 - 1, z0: COURT.z0, z1: COURT.z1, n: 3 }, 'w')
  mass(s, { x0: COURT.x1 + 1, x1: RING.x1, z0: COURT.z0, z1: COURT.z1, n: 3 }, 'ew')
  // the open courtyard: grass and ginkgo, the theme repeated
  s.rect([COURT.x0, COURT.z0], [COURT.x1, COURT.z1], -1, 'grass')
  for (let x = COURT.x0; x <= COURT.x1; x++) s.set(x, -1, (COURT.z0 + COURT.z1) >> 1, P.pave)
  for (const [x, z] of [[49, 36], [58, 38], [50, 52], [59, 53]]) ginkgo(s, x, z)
  // glazed inner faces (the channel-glass additions face the courtyard)
  for (let z = COURT.z0; z <= COURT.z1; z++)
    for (let y = 0; y <= 13; y++) if ((y + 1) % 5) {
      s.set(COURT.x0 - 1, y, z, z % 3 ? P.channel : P.fin)
      s.set(COURT.x1 + 1, y, z, z % 3 ? P.channel : P.fin)
    }
}

/* ---------------------------------------------------------------------- */
/* Cabot Science Library (Scogin Elam, 2017)                               */
/* ---------------------------------------------------------------------- */

function cabot(s) {
  const c = CABOT
  mass(s, c, 'sew')
  // double-height ground floor
  s.clear([c.x0 + 1, 4, c.z0 + 1], [c.x1 - 1, 4, c.z1 - 1])
  s.box([c.x0 + 1, -1, c.z0 + 1], [c.x1 - 1, -1, c.z1 - 1], 'smooth_quartz')
  for (let x = c.x0 + 3; x < c.x1; x += 5) for (let z = c.z0 + 3; z < c.z1; z += 5) s.set(x, 8, z, P.lamp)
  // the north wall is glass onto the courtyard
  for (let x = COURT.x0; x <= COURT.x1; x++) for (let y = 0; y <= 7; y++) s.set(x, y, c.z0, y === 3 ? P.fin : 'glass')
  // diner booths along the courtyard glass: red and blue benches over a table
  for (let x = COURT.x0; x <= COURT.x1 - 2; x += 4) {
    const k = (x / 4) % 2 ? 'red_wool' : 'blue_wool'
    s.set(x, 0, c.z0 + 1, k); s.set(x + 2, 0, c.z0 + 1, k)
    s.set(x + 1, 0, c.z0 + 1, 'smooth_quartz_slab')
    s.set(x, 0, c.z0 + 2, k); s.set(x + 2, 0, c.z0 + 2, k)
    s.set(x + 1, 0, c.z0 + 2, 'smooth_quartz_slab')
  }
  // ramp rising toward the big projection screen on the west wall
  const rz0 = 74, rz1 = 78
  for (let i = 0; i < 8; i++) {
    const x = 56 + i
    const h = i / 2
    if (Math.floor(h) > 0) s.box([x, 0, rz0], [x, Math.floor(h) - 1, rz1], 'smooth_quartz')
    s.box([x, Math.floor(h), rz0], [x, Math.floor(h), rz1], i % 2 === 0 ? 'smooth_quartz_slab' : 'smooth_quartz')
  }
  s.box([64, 0, rz0 - 3], [c.x1 - 1, 3, rz1 + 3], 'smooth_quartz')
  s.box([c.x1, 5, 70], [c.x1, 9, 82], 'black_concrete')
  s.box([c.x1, 6, 71], [c.x1, 8, 81], 'white_concrete')
  // the screen sits on the inside of the west wall; light it
  s.set(c.x1 - 2, 8, 76, P.lamp)
  // seven group study rooms: glass boxes, a writable white wall, a monitor
  const rooms = [[41, 66], [41, 73], [41, 80], [47, 84], [53, 84], [47, 66], [53, 66]]
  for (const [x, z] of rooms) {
    s.hollow([x, 0, z], [x + 4, 3, z + 5], { walls: 'glass', ceiling: 'smooth_quartz' })
    s.box([x + 1, 0, z + 5], [x + 3, 2, z + 5], P.wall)
    s.box([x + 1, 1, z], [x + 3, 2, z], 'black_concrete')
    s.box([x, 0, z + 2], [x, 1, z + 3], 'air')
    // a table for four under a ceiling light
    s.box([x + 2, 0, z + 2], [x + 2, 0, z + 3], 'birch_slab')
    s.set(x + 3, 0, z + 2, 'birch_stairs_east_bottom'); s.set(x + 3, 0, z + 3, 'birch_stairs_east_bottom')
    s.set(x + 2, 0, z + 1, 'birch_stairs'); s.set(x + 2, 0, z + 4, 'birch_stairs_south_bottom')
    s.set(x + 2, 3, z + 2, 'ochre_froglight')
  }
  // Clover cafe counter at the plaza side
  s.box([56, 0, 90], [66, 0, 90], P.wall)
  s.box([56, 0, 92], [60, 1, 93], 'barrel')
  // the plaza entrance, framed in red, and a second one from the courtyard
  doorway(s, 'z', c.z1, 49, 53)
  doorway(s, 'z', c.z0, 52, 54)
}

/* ---------------------------------------------------------------------- */
/* Terraces, arcade, lecture hall                                          */
/* ---------------------------------------------------------------------- */

/** Planters on every terrace lip ("terraces meant to hold plants"). */
function terraces(s) {
  const lips = [
    { x0: 39, x1: 69, z: COURT.z0 - 1, y: top(8) + 1 },
    { x0: 70, x1: 95, z: N, y: top(6) + 1 },
    { x0: 96, x1: 117, z: N, y: top(4) + 1 },
  ]
  for (const { x0, x1, z, y } of lips)
    for (let x = x0 + 2; x < x1 - 1; x += 4) { s.set(x, y, z + 1, 'moss_block'); s.set(x, y + 1, z + 1, 'oak_leaves') }
  // the lower masses' roofs read as stepped terraces from the plaza
  for (const b of BELLOWS) {
    const y = top(b.n) + 1
    for (let x = b.x0 + 2; x < b.x1 - 1; x += 4) { s.set(x, y, b.z1 - 1, 'moss_block'); s.set(x, y + 1, b.z1 - 1, 'oak_leaves') }
  }
}

function arcade(s) {
  const a = ARCADE
  s.rect([a.x0, a.z0], [a.x1, a.z1 + 6], -1, P.floor)
  s.clear([a.x0, 0, a.z0], [a.x1, 9, a.z1])
  // glass roof on steel ribs
  for (let z = a.z0; z <= a.z1; z++)
    for (let x = a.x0; x <= a.x1; x++) s.set(x, 10, z, z % 4 === 0 ? P.steel : 'glass')
  // glass sides where the lecture section does not reach
  for (const [z0, z1] of [[a.z0, HALL.cz - HALL.r - 1], [HALL.cz + HALL.r + 1, a.z1]])
    for (let z = z0; z <= z1; z++) for (let y = 0; y <= 9; y++) s.set(a.x1 + 1, y, z, y % 5 === 4 ? P.band : 'glass')
  // red-framed portals at both ends
  for (const z of [a.z0, a.z1]) {
    for (let y = 0; y <= 9; y++) { s.set(a.x0 - 1, y, z, P.red); s.set(a.x1 + 1, y, z, P.red) }
    for (let x = a.x0 - 1; x <= a.x1 + 1; x++) s.set(x, 10, z, P.red)
  }
  for (let z = a.z0 + 3; z < a.z1; z += 8) s.set(a.x0 + 2, 9, z, P.lamp)
}

/*
 * The semicircular lecture section: radius 29 about the middle of its flat
 * east wall, one raked hall inside (the real section holds four or five,
 * Hall C seating 500), nine steel trusses fanning across the roof.
 */
function lectureHall(s) {
  const { cx, cz, r: R, H } = HALL
  for (let x = cx; x <= cx + R; x++)
    for (let z = cz - R; z <= cz + R; z++) {
      const r = Math.hypot(x - cx, z - cz)
      if (r > R + 0.5) continue
      s.set(x, -1, z, P.floor)
      s.set(x, H, z, P.roof)
      if (r > R - 0.5 || x === cx) {
        const a = Math.atan2(z - cz, x - cx)
        const fin = Math.round(a * 12) % 2 === 0
        for (let y = 0; y < H; y++) s.set(x, y, z, fin && x !== cx ? P.fin : ((y + 1) % 5 === 0 ? P.band : P.panel))
        s.set(x, H + 1, z, P.cap)
        continue
      }
      // the rake: rising away from the stage at the flat wall
      const h = Math.min(11, Math.max(0, Math.floor((r - 7) / 2)))
      if (h > 0) s.box([x, 0, z], [x, h - 1, z], 'dark_oak_planks')
      if (h > 0 && Math.floor(r - 7) % 2 === 0 && Math.abs(z - cz) > 1) s.set(x, h, z, 'red_wool')
      else if (h > 0) s.set(x, h, z, 'red_carpet')   // the carpeted step in front of each row
      for (let y = h + (h > 0 ? 1 : 0); y < H; y++) s.set(x, y, z, 'air')
    }
  // chalkboard and projection screen on the inside of the flat wall
  s.box([cx, 1, cz - 8], [cx, 4, cz + 4], 'black_concrete')
  s.box([cx, 6, cz - 6], [cx, 11, cz + 2], 'white_concrete')
  // A picture slot: a photo of the real Science Center as the slide on the
  // projection screen, the white screen round it as the frame, the stage
  // lights in front of it. The caption hangs on the chalkboard below. Hangs
  // only while 'harvard_science_center' is a row in src/paintings.js.
  paintingSlot(s, { name: 'harvard_science_center', w: 5, h: 3, at: [cx + 1, 8, cz - 4], facing: 'west', sign: [cx + 1, 2, cz - 2] })
  // stage
  s.box([cx + 1, -1, cz - 9], [cx + 5, -1, cz + 9], 'spruce_planks')
  // stage lights hung low on rods: the ceiling lamps are 14 up and left the
  // stage and the front rows black on the real GPU
  for (let z = cz - 8; z <= cz + 8; z += 4) {
    for (let y = 9; y < H; y++) s.set(cx + 4, y, z, 'iron_bars')
    s.set(cx + 4, 8, z, P.lamp)
  }
  // door from the arcade onto the stage
  s.clear([cx, 0, cz + 7], [cx, 2, cz + 9])
  for (let a = -2; a <= 2; a++) for (let rr = 10; rr <= 26; rr += 8) {
    const t = (a / 2) * (Math.PI / 3)
    s.set(Math.round(cx + rr * Math.cos(t)), H - 1, Math.round(cz + rr * Math.sin(t)), P.lamp)
  }
  // lights hung on rods over the rake, between the ceiling rings: the seats
  // and aisles read black at night with only the ceiling lamps
  for (let a = -1.5; a <= 1.5; a += 1) for (const rr of [14, 22]) {
    const t = (a / 2) * (Math.PI / 3)
    const x = Math.round(cx + rr * Math.cos(t)), z = Math.round(cz + rr * Math.sin(t))
    s.box([x, H - 3, z], [x, H - 1, z], 'iron_bars'); s.set(x, H - 4, z, P.lamp)
  }
  // nine trusses radiating from the centre of the semicircle
  for (let i = 0; i < 9; i++) {
    const t = -Math.PI / 2 + (i / 8) * Math.PI
    for (let d = 0; d <= R; d += 0.5) {
      const x = Math.round(cx + d * Math.cos(t)), z = Math.round(cz + d * Math.sin(t))
      if (x < cx) continue
      const rise = Math.round(4 * (1 - d / R))
      s.box([x, H + 1, z], [x, H + 1 + rise, z], P.steel)
    }
  }
}

/** A ground-floor route east-west: arcade -> bellows -> Cabot. */
function groundFloorLinks(s) {
  for (const x of [BELLOWS[1].x1, BELLOWS[1].x0, BELLOWS[0].x0, CABOT.x1]) s.clear([x, 0, 70], [x, 2, 72])
  s.clear([BELLOWS[1].x1, 0, 70], [BELLOWS[1].x1, 2, 72])
  // plaza doors into each bellows mass
  doorway(s, 'z', BELLOWS[0].z1, 82, 84)
  doorway(s, 'z', BELLOWS[1].z1, 104, 106)
  doorway(s, 'z', SLAB.z1, 24, 27)
}

/* ---------------------------------------------------------------------- */
/* Harvard Yard edge and Memorial Hall                                     */
/* ---------------------------------------------------------------------- */

function yard(s) {
  const Z = meta.size.z - 1
  // the fence line: brick piers with a dark rail, a gate opposite the fountain
  for (let x = 11; x <= 165; x++) {
    if (x >= GATE[0] && x <= GATE[1]) continue
    const pier = (x - 11) % 6 === 0
    s.set(x, 0, YARD_EDGE, pier ? 'bricks' : 'polished_blackstone_brick_slab')
    if (pier) { s.set(x, 1, YARD_EDGE, 'bricks'); s.set(x, 2, YARD_EDGE, 'stone_brick_slab') }
  }
  // the gate piers carry lanterns, the first light the arrival sees
  for (const x of [GATE[0] - 1, GATE[1] + 1]) { s.pillar(x, YARD_EDGE, 0, 3, 'bricks'); s.set(x, 4, YARD_EDGE, 'lantern') }
  // brick path south from the gate
  s.rect([GATE[0] + 2, YARD_EDGE], [GATE[1] - 2, 194], -1, 'bricks')
  // (Canaday AB stands on the old west end of this walk)
  s.rect([60, 178], [160, 180], -1, 'bricks')
  // elms (Holworthy Hall is drawn in harvard-neighbours.js)
  for (const [x, z] of [[84, 160], [70, 160], [120, 186], [70, 186], [150, 186]]) elm(s, x, z)
  // Yard path lamps: black posts with lanterns along the brick walks
  for (let z = YARD_EDGE + 6; z <= 194; z += 10) for (const x of [GATE[0], GATE[1]]) streetLamp(s, x, z)
  for (let x = 72; x <= 156; x += 16) streetLamp(s, x, 177)
}

function elm(s, x, z) {
  s.pillar(x, z, 0, 6, 'dark_oak_log')
  for (let y = 5; y <= 10; y++) {
    const r = y <= 5 ? 1.6 : y >= 10 ? 2.6 : 3.8
    for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
      const d = Math.hypot(dx, dz)
      if (d > r) continue
      if (d > r - 0.9 && ((x + dx) * 7 + (z + dz) * 13 + y * 5) % 4 === 0) continue
      if (dx === 0 && dz === 0 && y <= 6) continue
      s.set(x + dx, y, z + dz, 'dark_oak_leaves')
    }
  }
}

/**
 * East of Oxford St.: Kirkland St. along the north of Memorial Hall, the
 * Memorial Hall lawn, and a walk from the plaza to the hall's west door.
 * Plot coordinates (x 0..DX-1 is this strip).
 */
function eastSide(p) {
  const Z = meta.size.z - 1
  p.rect([0, 0], [DX - 1, Z], -1, 'grass')
  // Kirkland St., east-west along the north of the hall
  p.rect([0, 52], [DX + 7, 60], -1, 'gray_concrete')
  for (let x = 0; x <= DX + 7; x++) if (x % 6 < 3) p.set(x, -1, 56, 'white_concrete')
  p.rect([0, 61], [DX + 10, 63], -1, P.pave)
  // the walk from the plaza's east end to the west door, and round the hall
  p.rect([102, 94], [DX + 16, 100], -1, P.pave)
  p.rect([0, 132], [DX + 16, 135], -1, P.pave)
  // street lights along Kirkland St.
  for (let x = 4; x <= DX; x += 14) { p.pillar(x, 62, 0, 4, 'polished_andesite'); p.set(x, 5, 62, P.lamp) }
  for (const [x, z] of [[20, 140], [60, 150], [90, 170], [30, 175]]) elmAt(p, x, z)
}

const elmAt = (p, x, z) => elm(p, x, z)

/*
 * The observatory roof of the tall slab as a lookout (the real rooftop
 * observatory, docs/pois/harvard.md): a rail round the edge, deck lamps, and
 * a glass lift cabin whose floor sends you back down. The lift up stands just
 * inside the slab's plaza door. The far Boston skyline will be drawn here
 * later by the vista system; the sign points the way.
 */
function roofDeck(s) {
  const { x0, x1, z0, z1 } = SLAB
  const y = ROOF_Y
  for (let x = x0; x <= x1; x++) { s.set(x, y, z0, 'iron_bars'); s.set(x, y, z1, 'iron_bars') }
  for (let z = z0; z <= z1; z++) { s.set(x0, y, z, 'iron_bars'); s.set(x1, y, z, 'iron_bars') }
  // deck lamps on short posts
  for (const [x, z] of [[16, 12], [34, 12], [16, 34], [34, 34], [16, 62], [34, 62], [16, 88], [34, 88]]) {
    s.set(x, y, z, 'polished_andesite'); s.set(x, y + 1, z, P.lamp)
  }
  // the lift cabin on the roof, glass on a steel frame, open to the north
  const cx0 = LIFT_DOWN.x0 - DX - 1, cx1 = LIFT_DOWN.x1 - DX + 1, cz0 = LIFT_DOWN.z0 - 1, cz1 = LIFT_DOWN.z1 + 1
  s.hollow([cx0, y, cz0], [cx1, y + 3, cz1], { walls: 'glass', ceiling: P.steel, inside: 'air' })
  for (const [x, z] of [[cx0, cz0], [cx1, cz0], [cx0, cz1], [cx1, cz1]]) s.pillar(x, z, y, y + 3, P.steel)
  s.box([cx0 + 1, y, cz0], [cx1 - 1, y + 2, cz0], 'air')
  s.box([cx0 + 1, y, cz0 + 1], [cx1 - 1, y, cz1 - 1], 'gray_carpet')
  s.set((cx0 + cx1) >> 1, y + 3, (cz0 + cz1) >> 1, P.lamp)
  wallSign(s, cx1 + 1, y + 1, cz0 + 1, 'west', ['', 'Boston', 'to the', 'south-east'])
  // the car below, inside the plaza door: a lit glass box with a gap to step in
  const lx0 = LIFT_UP.x0 - DX - 1, lx1 = LIFT_UP.x1 - DX + 1, lz0 = LIFT_UP.z0 - 1, lz1 = LIFT_UP.z1 + 1
  s.hollow([lx0, 0, lz0], [lx1, 3, lz1], { walls: 'glass', ceiling: P.steel, inside: 'air' })
  s.box([lx0 + 1, 0, lz1], [lx1 - 1, 2, lz1], 'air')
  s.set((lx0 + lx1) >> 1, 3, (lz0 + lz1) >> 1, P.lamp)
}

/* ---------------------------------------------------------------------- */
/* Inside: one stairwell in the slab, doors through to every mass          */
/* ---------------------------------------------------------------------- */

const feet = (/** @type {number} */ n) => Array.from({ length: n }, (_, k) => 5 * k)
const inner = (/** @type {{ x0: number, x1: number, z0: number, z1: number }} */ m) => ({ x0: m.x0 + 1, x1: m.x1 - 1, z0: m.z0 + 1, z1: m.z1 - 1 })
const HALL_DOORS = { z0: 14, z1: 17 }   // an east-west corridor through every storey

function interiors(s) {
  const L = 'ochre_froglight'
  const bar = { x0: RING.x0, x1: RING.x1, z0: N, z1: COURT.z0 - 1 }
  const sides = [{ x0: RING.x0, x1: COURT.x0 - 1, z0: COURT.z0, z1: COURT.z1 }, { x0: COURT.x1 + 1, x1: RING.x1, z0: COURT.z0, z1: COURT.z1 }]
  const well = stairwell(s, SLAB.x0 + 1, 9, feet(SLAB.n), { fam: 'polished_andesite' })
  const corridor = { x0: SLAB.x0, x1: BELLOWS[1].x1, ...HALL_DOORS }
  // doors between the masses, storey by storey
  const joins = [[SLAB.x1, 8], [RING.x1, 6], [BELLOWS[0].x1, 4]]
  for (const [x, n] of joins) for (const y of feet(n)) door(s, [x, y, 15], [x + 1, y, 16])
  const sideDoors = sides.map(m => m.x0 + 2)
  for (const x of sideDoors) for (const y of feet(3)) door(s, [x, y, COURT.z0 - 1], [x + 1, y, COURT.z0])
  for (const x of sideDoors) for (const y of [0, 10]) door(s, [x, y, CABOT.z0 - 1], [x + 1, y, CABOT.z0])
  const sideKeep = sideDoors.map(x => ({ x0: x - 1, x1: x + 2, z0: COURT.z0 - 4, z1: COURT.z0 + 2 }))
  const lift = { x0: 22, x1: 30, z0: 86, z1: 93 }
  const oxford = { x0: SLAB.x0 + 1, x1: SLAB.x0 + 4, z0: 46, z1: 54 }
  const ground = { x0: BELLOWS[0].x0, x1: ARCADE.x1, z0: 68, z1: 74 }
  const plazaDoors = [{ x0: 80, x1: 86, z0: 84, z1: 90 }, { x0: 102, x1: 108, z0: 80, z1: 86 }]
  const keep = [well, corridor, ...sideKeep, lift, oxford, ground, ...plazaDoors]
  feet(SLAB.n).forEach((y, k) => storey(s, inner(SLAB), y, y + 4, k === 0 ? 'common' : k % 2 ? 'office' : 'lab', { keep, lamps: k > 0, light: L }))
  feet(8).forEach((y, k) => storey(s, inner(bar), y, y + 4, 'lab', { keep, lamps: k > 0, light: L }))
  for (const m of sides) feet(3).forEach((y) => storey(s, inner(m), y, y + 4, 'office', { keep, size: 4, light: L }))
  storey(s, inner(CABOT), 10, 14, 'library', { keep, light: L })
  BELLOWS.forEach((b, i) => feet(b.n).forEach((y, k) =>
    storey(s, inner(b), y, y + 4, k === 0 && i === 1 ? 'dining' : 'classroom', { keep, light: L })))
  // a board at the front of every classroom storey
  for (const b of BELLOWS) for (const y of feet(b.n).slice(1)) s.box([b.x0 + 3, y + 1, N + 1], [b.x1 - 3, y + 2, N + 1], 'black_concrete')
  // the Clover cafe end of Cabot: tables under low lamps
  storey(s, { x0: CABOT.x0 + 1, x1: 54, z0: 86, z1: CABOT.z1 - 1 }, 0, 9, 'common', { keep: [{ x0: 47, x1: 55, z0: 89, z1: 93 }], size: 5, light: L })
  observatory(s)
}

/** The two rooftop domes: a door in each, a telescope and a floor light. */
function observatory(s) {
  const y = top(SLAB.n) + 2
  for (const [cx, cz] of [[20, 24], [28, 70]]) {
    s.set(cx + 3, y, cz, 'air'); s.set(cx + 3, y + 1, cz, 'air'); s.set(cx + 2, y + 1, cz, 'air')
    s.set(cx, y - 1, cz + 1, 'ochre_froglight')
    s.set(cx, y, cz, 'polished_andesite_slab'); s.set(cx - 1, y, cz, 'polished_andesite_stairs_east_bottom')
    for (const [dx, dz] of [[1, -1], [1, 1], [-1, 1], [-1, -1], [0, -1]]) s.set(cx + dx, y, cz + dz, 'gray_carpet')
  }
}
