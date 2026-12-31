/*
 * POI: NO LOGO, NEW YORK. The Cable Building, 611 Broadway at Houston, and
 * the corner it stands on. Research and sources: docs/pois/nologo-ny.md.
 *
 * A self-contained module in LOCAL coordinates for the POI registry: export
 * `build(s)` (any stamper, see ../stamp.js) and `meta`. y = 0 is the air
 * above street level; the build digs to y = -4 at most (the subway stair).
 *
 * SCALE: 1 block = 1 m on every axis. The building is 61 x 39 x 42, true
 * to the measured frontages (Houston 61 m, Broadway 39 m) and the NYC DoITT
 * height (41.3 m), so every floor is walkable.
 *
 * ORIENTATION. In this engine +x is WEST and -x is east (README, kit.js), so
 * the map is laid out the way the real corner is:
 *
 *   x low  ............................................  x high
 *   (east)  lofts | Broadway |  CABLE BUILDING  | Mercer | lofts  (west)
 *                                                        z low = north
 *          ---------------- West Houston Street ----------------
 *          lofts across Houston                          z high = south
 *
 * Standing on Broadway looking at the portico (+x), Houston is on your left,
 * which is where it is.
 *
 * WHAT IS NOT KNOWN AND IS A DEFAULT: which floor No Logo had and what it
 * looked like inside. The office here is one full floor in the four-storey
 * middle stage, open plan around the light court (see QUESTIONS-FOR-EVAN).
 * One name plaque, at the portico, in the place a building directory goes.
 * Nothing about clients, factories or margins.
 */
import { wallSign, tree, paintingSlot } from '../kit.js'
import { buildCity, buildExtension, tank, fireEscape, stair } from './ny-city.js'
import { buildStreets, buildPlaces } from './ny-places.js'
import { deskPod, meeting, lounge, kitchen, plant, hang, seat } from './interiors.js'

/* ---------------------------------------------------------------- layout */

/*
 * The corner was a 130 x 112 plot. It grew to 170 x 252 (70 north, 70
 * south, 20 each side) for Washington Square, Grace Church, Prince St and
 * the Haughwout Building (ny-places.js). poiGeometry centres the plot, so
 * the corner keeps its world coordinates: everything in this file is still
 * written in the old local coordinates and build() draws it at PAD.
 */
const W = 130, D = 112
export const PAD = { x: 20, z: 70 }
export const FULL = { w: 170, d: 252 }
const sh = (p) => ({ ...p, x: p.x + PAD.x, z: p.z + PAD.z })
// The building's footprint, inclusive.
const BX0 = 33, BX1 = 93, BZ0 = 12, BZ1 = 50
// Broadway: sidewalks and roadway along z, east (low x) of the building.
const BWAY = { walkE: [8, 12], road: [13, 27], walkW: [28, 32] }
// Mercer: west (high x).
const MERC = { walkE: [94, 97], road: [98, 106], walkW: [107, 109] }
// Houston: south (high z), six lanes and a median.
const HOU = { walkN: [51, 56], road: [57, 76], median: [66, 67], walkS: [77, 81] }
// The light court, open from the third floor to the sky.
const CX0 = 56, CX1 = 75, CZ0 = 24, CZ1 = 37
// The stair core, north-west corner (high x, low z).
const STAIR = { a: 91, b: 90, z0: 14 }

/* Standing heights of each floor, street to roof. Slabs are one below.
 *   base arcade   0 (5 clear), 6 (4 clear)
 *   fret moulding y 10
 *   stage 2       11, 15, 19, 23
 *   entablature   y 27
 *   stage 3       28, 32
 *   attic         36
 *   roof          40, inside the copper cornice (y 39..41) */
const LEVELS = [0, 6, 11, 15, 19, 23, 28, 32, 36, 40]
/* No Logo's floor. Which floor is unknown; one in the middle stage. */
const OFFICE = 15

const P = {
  lime: 'calcite',
  brickA: 'terracotta',
  brickB: 'cut_sandstone',
  tc: 'smooth_sandstone',
  key: 'chiseled_sandstone',
  copper: 'oxidized_cut_copper',
  copperFace: 'weathered_cut_copper',
  lion: 'weathered_chiseled_copper',
  glass: 'glass',
  iron: 'polished_blackstone',
  floor: 'smooth_stone',
  asphalt: 'gray_concrete',
  walk: 'smooth_stone',
  kerb: 'polished_andesite',
}

export const meta = {
  id: 'nologo-ny',
  title: 'No Logo, New York',
  size: { x: FULL.w, y: 60, z: FULL.d },
  groundY: 0,
  minY: -4,
  // On the Broadway sidewalk across from the portico, looking at it.
  spawn: sh({ x: 10, y: 0, z: 31, heading: Math.PI / 2 }),
  /** Places worth a /tp or a look, full plot coordinates. */
  places: {
    portico: sh({ x: 30, y: 0, z: 31, heading: Math.PI / 2 }),
    office: sh({ x: 45, y: OFFICE, z: 30, heading: Math.PI / 2 }),
    roof: sh({ x: 70, y: 40, z: 44, heading: Math.PI }),
    roof_deck: sh({ x: 44, y: 42, z: 42, heading: -Math.PI / 4 }),
    citibike: sh({ x: 74, y: 0, z: 54, heading: Math.PI }),
    grace_church: { x: 40, y: 0, z: 30, heading: Math.PI },
    arch: { x: 152, y: 0, z: 22, heading: Math.PI },
    fountain: { x: 152, y: 0, z: 46, heading: Math.PI },
    prince_st: { x: 40, y: 0, z: 190, heading: 0 },
    haughwout: { x: 40, y: 0, z: 233, heading: -Math.PI / 2 },
  },
}

/* --------------------------------------------------------------- helpers */

/** A stable per-cell hash, for dithering brick and placing things. */
const hash = (x, y, z) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0
  h = (h ^ (h >>> 13)) * 1274126177
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
const brick = (x, y, z) => (hash(x, y, z) < 0.45 ? P.brickB : P.brickA)

/** Inside the building's chamfered footprint. Both Houston corners are cut. */
function inside(x, z) {
  if (x < BX0 || x > BX1 || z < BZ0 || z > BZ1) return false
  if ((x - BX0) + (BZ1 - z) < 2) return false
  if ((BX1 - x) + (BZ1 - z) < 2) return false
  return true
}
const isBoundary = (x, z) => inside(x, z)
  && (!inside(x - 1, z) || !inside(x + 1, z) || !inside(x, z - 1) || !inside(x, z + 1))
const inCourt = (x, z) => x >= CX0 && x <= CX1 && z >= CZ0 && z <= CZ1

/**
 * Bays along a face of length L: two-wide piers at evenly spaced bounds,
 * openings between. Returns { pier: bool, bay, k, w } for cell u.
 */
function bayOf(u, L, nb) {
  const b = []
  for (let i = 0; i <= nb; i++) b.push(Math.round((i * L) / nb))
  for (let i = 0; i <= nb; i++) {
    const lo = i === 0 ? 0 : i === nb ? L - 2 : b[i] - 1
    if (u >= lo && u <= lo + 1) return { pier: true, bay: i }
  }
  for (let i = 0; i < nb; i++) {
    const lo = i === 0 ? 2 : b[i] + 1
    const hi = i === nb - 1 ? L - 3 : b[i + 1] - 2
    if (u >= lo && u <= hi) return { pier: false, bay: i, k: u - lo, w: hi - lo + 1 }
  }
  return { pier: true, bay: -1 }
}

/** Which face a boundary cell is on, its position along it, and its
 *  outward step. Chamfer cells are their own face. */
function faceOf(x, z) {
  const se = (x - BX0) + (BZ1 - z), sw = (BX1 - x) + (BZ1 - z)
  if (se <= 3 || sw <= 3) return { face: 'corner', u: 0, L: 1, nb: 0, out: [0, 0] }
  if (x === BX0) return { face: 'broadway', u: z - BZ0, L: BZ1 - BZ0 + 1, nb: 5, out: [-1, 0] }
  if (x === BX1) return { face: 'mercer', u: z - BZ0, L: BZ1 - BZ0 + 1, nb: 5, out: [1, 0] }
  if (z === BZ1) return { face: 'houston', u: x - BX0, L: BX1 - BX0 + 1, nb: 7, out: [0, 1] }
  return { face: 'north', u: x - BX0, L: BX1 - BX0 + 1, nb: 8, out: [0, -1] }
}

/* --------------------------------------------------------------- facade */

/**
 * The block for one wall cell. The three stages, from the LPC report:
 * a two-storey limestone arcade, four storeys of brick piers with grouped
 * windows under tall arches, two storeys under arches again, an attic of
 * small square windows, then the copper cornice.
 */
function wallBlock(x, y, z, f) {
  if (f.face === 'corner') {
    if (y <= 10) return P.lime
    if (y === 27) return P.tc
    if (y >= 39) return y === 40 ? P.copperFace : P.copper
    return brick(x, y, z)
  }
  if (f.face === 'north') {
    // The lot-line wall: plain brick, a few windows above the neighbours.
    if (y >= 39) return P.copper
    if (y >= 24 && y % 4 === 1 && f.u % 6 === 3) return P.glass
    return brick(x, y, z)
  }
  const b = bayOf(f.u, f.L, f.nb)
  const mid = (b.w - 1) / 2
  const edge = !b.pier && (b.k === 0 || b.k === b.w - 1)

  // Cornice and attic
  if (y >= 39) return y === 40 ? P.copperFace : P.copper
  if (y === 36) return P.brickB                                 // dentil course base
  if (y >= 37) {
    if (b.pier) return brick(x, y, z)
    // two square windows per bay with a cartouche between
    if (Math.abs(b.k - mid) < 1) return P.key
    return b.k === 0 || b.k === b.w - 1 ? brick(x, y, z) : P.glass
  }
  // Stage 3: one tall arch a bay over two storeys
  if (y >= 28) {
    if (b.pier) return brick(x, y, z)
    if (y === 35) return Math.abs(b.k - mid) < 1 ? P.key : brick(x, y, z)
    if (y === 34 && edge) return brick(x, y, z)
    if (y === 31) return 'dark_oak_planks'
    return P.glass
  }
  if (y === 27) return P.tc                                      // entablature
  // Stage 2: brick piers, grouped windows, arched heads under the entablature
  if (y >= 11) {
    if (b.pier) return y === 26 ? P.brickB : brick(x, y, z)
    if (y === 26) return Math.abs(b.k - mid) < 1 ? P.key : brick(x, y, z)
    if (y === 25 && edge) return brick(x, y, z)
    if (y === 14 || y === 18 || y === 22) return 'sandstone'     // spandrels
    // three lights a storey, cut_sandstone mullions between
    if (b.w >= 5 && (b.k === Math.floor(b.w / 3) || b.k === b.w - 1 - Math.floor(b.w / 3))) {
      return P.brickB
    }
    return P.glass
  }
  if (y === 10) return P.lime                                    // fret moulding
  // The arcade
  if (b.pier) return P.lime
  if (y === 9) return Math.abs(b.k - mid) < 1 ? P.key : P.lime
  if (y === 8 && edge) return P.lime
  if (y === 5) return P.iron                                     // iron spandrel
  return P.glass
}

function facades(s) {
  for (let z = BZ0; z <= BZ1; z++) {
    for (let x = BX0; x <= BX1; x++) {
      if (!isBoundary(x, z)) continue
      const f = faceOf(x, z)
      for (let y = 0; y <= 41; y++) s.set(x, y, z, wallBlock(x, y, z, f))
      // Projecting courses: fret, entablature, and the copper cornice out two.
      const [ox, oz] = f.out
      if (ox || oz) {
        s.set(x + ox, 10, z + oz, 'smooth_quartz_slab')
        s.set(x + ox, 27, z + oz, 'smooth_sandstone_slab')
        s.set(x + ox, 39, z + oz, 'smooth_sandstone_slab_top')
        const gap = f.face === 'mercer' && f.u <= 4                 // LPC: a section missing
        if (!gap) {
          s.set(x + ox, 40, z + oz, f.u % 3 === 1 ? P.lion : P.copper)
          s.set(x + ox, 41, z + oz, P.copper)
          s.set(x + 2 * ox, 41, z + 2 * oz, P.copper)
        } else {
          s.set(x, 40, z, brick(x, 40, z)); s.set(x, 41, z, 'air')
        }
      }
    }
  }
  // The chamfers carry the cornice out too, on the diagonal.
  for (const [cx, sx] of [[BX0, 1], [BX1, -1]]) {
    for (let i = -2; i <= 4; i++) {
      const x = cx + sx * i, z = BZ1 - (2 - i)
      for (const [dx, dz] of [[-sx, 1], [-2 * sx, 2]]) {
        const ax = x + dx, az = z + dz
        if (!inside(ax, az)) { s.set(ax, 41, az, P.copper); if (dx === -sx) s.set(ax, 40, az, P.copper) }
      }
    }
  }
}

/* ------------------------------------------------- Broadway portico */

function portico(s) {
  const x = BX0, zc = BZ0 + 19                // centre of the middle bay
  // Door: three wide, recessed one, bronze grille over it.
  s.clear([x, 0, zc - 1], [x, 2, zc + 1])
  s.box([x + 1, 0, zc - 1], [x + 1, 2, zc + 1], 'air')
  s.box([x, 3, zc - 1], [x, 3, zc + 1], 'copper_grate')
  // Columns stand out from the wall either side, under a bracketed hood.
  for (const z of [zc - 2, zc + 2]) s.pillar(x - 1, z, 0, 3, 'quartz_pillar')
  s.box([x - 1, 4, zc - 2], [x - 1, 4, zc + 2], 'smooth_quartz_slab')
  s.box([x, 4, zc - 2], [x, 4, zc + 2], 'smooth_quartz')
  // The round clock opening, and the two tall relief figures beside it.
  s.pattern({
    at: [x, 5, zc - 2], plane: 'zy',
    legend: { o: 'polished_andesite', b: 'black_concrete', h: 'chiseled_quartz_block', f: 'smooth_quartz', L: P.lime },
    rows: [
      'hLLLh',
      'fobof',
      'fbbof',
      'fooof',
      'fLLLf',
    ],
  })
  // The building's directory plaque, beside the door: the one sign here.
  wallSign(s, x - 1, 1, zc - 3, 'east', ['Cable Building', '611 Broadway', '', 'No Logo'])
}

/* ------------------------------------------------------ Angelika corner */

function angelika(s) {
  // Recess the Mercer/Houston chamfer three deep at street level.
  for (let z = BZ1 - 8; z <= BZ1; z++) {
    for (let x = BX1 - 8; x <= BX1; x++) {
      const sw = (BX1 - x) + (BZ1 - z)
      if (!inside(x, z) || sw > 6) continue
      s.box([x, 0, z], [x, 3, z], 'air')
      s.set(x, -1, z, 'red_terracotta')
      if (sw === 6) s.box([x, 0, z], [x, 3, z], sw % 2 ? P.glass : 'glass')
    }
  }
  // The marquee, a lit black box on the diagonal.
  for (let z = BZ1 - 8; z <= BZ1 + 4; z++) {
    for (let x = BX1 - 8; x <= BX1 + 4; x++) {
      const sw = (BX1 - x) + (BZ1 - z)
      if (sw < -3 || sw > 1) continue
      s.set(x, 4, z, sw === -3 ? 'sea_lantern' : 'black_concrete')
      s.set(x, 5, z, 'black_concrete')
    }
  }
  // Inside: a small red-carpet lobby with a ticket counter.
  s.rect([84, 40], [92, 48], -1, 'red_wool')
  s.box([86, 0, 41], [90, 0, 41], 'dark_oak_planks')
}

/* ----------------------------------------------------- fire escape etc */

function houstonDetails(s) {
  const z = BZ1 + 1
  // Fire escape on bays 2-3.
  fireEscape(s, (u, k) => [u, BZ1 + k], [BX0 + 18, BX0 + 33], [13, 17, 21, 25, 30, 34], 'x')
  // Box awnings over the shop bays.
  for (let u = 0; u < BX1 - BX0 + 1; u++) {
    const b = bayOf(u, BX1 - BX0 + 1, 7)
    if (b.pier || b.bay === 0 || b.bay === 6) continue
    s.set(BX0 + u, 4, z, 'green_concrete')
    s.set(BX0 + u, 4, z + 1, 'green_concrete')
  }
  // Mercer loading docks in the two north bays.
  for (let u = 0; u < 16; u++) {
    const b = bayOf(u, BZ1 - BZ0 + 1, 5)
    if (!b.pier && b.bay <= 1) s.box([BX1, 0, BZ0 + u], [BX1, 3, BZ0 + u], 'iron_block')
  }
}

/* --------------------------------------------------------------- floors */

function floors(s) {
  for (let i = 1; i < LEVELS.length; i++) {
    const y = LEVELS[i] - 1
    for (let z = BZ0; z <= BZ1; z++) {
      for (let x = BX0; x <= BX1; x++) {
        if (!inside(x, z) || isBoundary(x, z)) continue
        const court = inCourt(x, z)
        if (court && y > 10) continue
        let k = P.floor
        if (court) k = 'glass'                                     // skylight over the shop
        else if (y === OFFICE - 1) k = 'planks'
        else if (y === 39) k = 'stone_bricks'
        s.set(x, y, z, k)
        // Lights in the ceiling of the floor below, on a grid.
        if (!court && y < 39 && (x - BX0) % 6 === 3 && (z - BZ0) % 6 === 3) s.set(x, y, z, 'sea_lantern')
      }
    }
  }
  // Ground floor: the street is the floor.
  for (let z = BZ0; z <= BZ1; z++) {
    for (let x = BX0; x <= BX1; x++) if (inside(x, z) && !isBoundary(x, z)) s.set(x, -1, z, 'polished_diorite')
  }
}

/** The court: brick-and-glass walls from the third floor up, and a glass
 *  gallery spanning it on every office floor. */
function court(s) {
  for (let y = 11; y <= 38; y++) {
    for (let x = CX0 - 1; x <= CX1 + 1; x++) {
      for (let z = CZ0 - 1; z <= CZ1 + 1; z++) {
        const ring = x === CX0 - 1 || x === CX1 + 1 || z === CZ0 - 1 || z === CZ1 + 1
        if (!ring) continue
        const along = x === CX0 - 1 || x === CX1 + 1 ? z : x
        const floorLine = LEVELS.includes(y + 1)
        const win = !floorLine && along % 3 !== 0 && y < 38
        const k = win ? P.glass : (y >= OFFICE && y < OFFICE + 4 ? brick(x, y, z) : 'smooth_sandstone')
        s.set(x, y, z, k)
      }
    }
  }
  // Glass galleries across the court, x 64..67, at every floor in the stages.
  for (const lv of LEVELS.slice(2, 8)) {
    const fy = lv - 1
    s.box([64, fy, CZ0], [67, fy, CZ1], 'glass')
    s.box([64, lv, CZ0], [64, lv + 2, CZ1], 'glass')
    s.box([67, lv, CZ0], [67, lv + 2, CZ1], 'glass')
    // doorways through the court walls
    s.clear([65, lv, CZ0 - 1], [66, lv + 1, CZ0 - 1])
    s.clear([65, lv, CZ1 + 1], [66, lv + 1, CZ1 + 1])
  }
  // Floor of the court: a skylight seen from below, gravel round it above.
  s.box([CX0, 10, CZ0], [CX1, 10, CZ1], 'glass')
}

/** A switchback from the street to the roof, in two lanes at the NW corner.
 *  Floors differ in height, so each run is as long as its rise. */
function stairs(s) {
  const { a, b, z0 } = STAIR
  for (let i = 0; i < LEVELS.length - 1; i++) {
    const base = LEVELS[i], top = LEVELS[i + 1], r = top - base, slab = top - 1
    if (i % 2 === 0) {
      for (let j = 0; j < r; j++) s.set(a, base + j, z0 + j, 'stone_bricks')
      s.clear([a, slab, z0], [a, slab, z0 + r - 2])
      s.clear([a, slab + 1, z0], [a, slab + 2, z0 + r - 2])
    } else {
      for (let j = 0; j < r; j++) s.set(b, base + j, z0 + r - 1 - j, 'stone_bricks')
      s.clear([b, slab, z0 + 1], [b, slab, z0 + r - 1])
      s.clear([b, slab + 1, z0 + 1], [b, slab + 2, z0 + r - 1])
    }
  }
  // A wall between the stair and the floors, open on its south side.
  for (const lv of LEVELS.slice(0, -1)) s.box([89, lv, 13], [89, lv + 2, 13], 'air')
}

/* ------------------------------------------------- the office floors */

/** Every office floor: desk pods in the north and Houston wings, a meeting
 *  table and a lounge on the Broadway side, a kitchen on the Mercer side. */
function tenants(s) {
  const rugs = ['gray_carpet', 'light_gray_carpet', 'blue_carpet', 'cyan_carpet', 'brown_carpet', 'green_carpet', 'black_carpet']
  LEVELS.slice(1, -1).forEach((y, i) => {
    const rug = rugs[i % rugs.length], mine = y === OFFICE
    for (const x of [37, 45, 53, 61, 69, 77]) {
      deskPod(s, x, y, 15, 6, { rug })
      if (!mine || x > 53) deskPod(s, x, y, 41, 6, { rug })
    }
    if (y < 11) for (const x of [58, 67]) for (const z of [25, 32]) deskPod(s, x, y, z, 6, { rug })
    if (!mine) {
      meeting(s, 38, 48, y, 26)
      lounge(s, 39, y, 36, 5, { back: 'south', cloth: ['gray', 'blue', 'green'][i % 3] })
    }
    kitchen(s, 79, y, 37, 9, 'south')
    lounge(s, 80, y, 25, 5, { back: 'north', cloth: 'light_gray' })
    for (const [px, pz] of [[35, 23], [35, 38], [86, 23], [92, 30], [35, 48], [88, 48]]) plant(s, px, y, pz)
  })
}

/** No Logo's floor on top of the shared fit-out: reception, the sample wall,
 *  a glass meeting room and the picture. */
function office(s) {
  const y = OFFICE
  // Reception just inside the portico side, a long desk of birch.
  s.box([38, y, 27], [38, y, 35], 'birch_planks')
  s.box([39, y, 27], [41, y, 27], 'birch_planks')
  s.box([39, y, 28], [44, y, 34], 'red_carpet')
  for (const z of [29, 31, 33]) s.set(40, y, z, seat('dark_oak', 'east'))
  lounge(s, 45, y, 36, 5, { back: 'south', cloth: 'red' })
  // The sample wall along the court: what the company makes is physical.
  for (let z = CZ0; z <= CZ1; z++) {
    const k = ['chiseled_bookshelf_south', 'barrel', 'bookshelf', 'barrel'][z % 4]
    s.set(CX0 - 2, y, z, k)
    s.set(CX0 - 2, y + 1, z, z % 3 ? 'barrel' : 'chiseled_bookshelf_south')
  }
  // A glass meeting room in the Houston wing, a long table and a screen in it.
  s.hollow([40, y, 40], [54, y + 2, 48], { walls: 'glass' })
  s.clear([46, y, 40], [47, y + 1, 40])
  meeting(s, 43, 51, y, 43, { rug: 'gray_carpet' })
  s.box([53, y, 43], [53, y + 1, 45], 'black_concrete')
  // A picture slot on the plain brick of the north wall, between the
  // monitors of the benching rows (x 49..51 has none) and under a ceiling
  // lamp: a dark oak frame, sea lanterns either side, the caption under it.
  // The picture (a photo of the Cable Building) hangs only while 'nologo_ny'
  // is a row in src/paintings.js.
  s.box([48, y, 12], [52, y + 2, 12], 'dark_oak_planks')
  for (const x of [47, 53]) s.set(x, y + 2, 12, 'sea_lantern')
  paintingSlot(s, { name: 'nologo_ny', w: 3, h: 2, at: [51, y + 1, 13], facing: 'south', sign: [50, y, 13] })
}

/* ---------------------------------------------------- ground floor */

function groundFloor(s) {
  // The shop: display tables on rugs in the double-height arcade.
  for (let x = 40; x <= 80; x += 8) {
    for (let z = 20; z <= 44; z += 8) {
      s.box([x - 1, 0, z - 1], [x + 3, 0, z + 2], 'brown_carpet')
      s.box([x, 0, z], [x + 2, 0, z + 1], 'smooth_quartz')
      s.set(x + 1, 1, z, 'white_concrete')
    }
  }
  for (let x = 36; x <= 84; x += 3) {
    s.box([x, 0, BZ0 + 1], [x + 1, 2, BZ0 + 1], 'spruce_planks')
    s.set(x, 0, BZ0 + 2, 'barrel')
  }
  // Pendants between the ceiling lights, so the tall shop is lit at night.
  for (let x = BX0 + 6; x < BX1 - 1; x += 6) for (let z = BZ0 + 6; z < BZ1 - 1; z += 6) if (inside(x, z)) hang(s, x, 3, z, 5)
}

/* ------------------------------------------------------------ the roof */

function roof(s) {
  tank(s, 82, 24, 40)
  // The stair's head house.
  s.hollow([88, 39, 13], [92, 43, 21], { walls: 'bricks', ceiling: 'stone_bricks' })
  s.clear([89, 40, 21], [90, 41, 21])
  s.clear([89, 40, 14], [91, 42, 20])
  // A timber deck by the Broadway/Houston corner, standing at y 42 so the
  // copper parapet (y 39..41) is below eye level. Half steps up its north side.
  const [x0, x1, z0, z1] = [37, 50, 37, 47]
  s.box([x0, 40, z0], [x1, 41, z1], 'spruce_planks')
  for (const x of [48, 49]) {
    s.set(x, 40, 34, 'spruce_slab')
    s.set(x, 40, 35, 'spruce_planks')
    s.set(x, 40, 36, 'spruce_planks'); s.set(x, 41, 36, 'spruce_slab')
  }
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      const edge = x === x0 || x === x1 || z === z0 || z === z1
      if (!edge || (z === z0 && (x === 48 || x === 49))) continue
      s.set(x, 42, z, 'spruce_fence')
      if ((x - x0) % 4 === 0 && (z === z0 || z === z1)) s.set(x, 43, z, 'lantern')
      if ((z - z0) % 5 === 0 && (x === x0 || x === x1)) s.set(x, 43, z, 'lantern')
    }
  }
  // Benches facing the view: south down Houston, east across Broadway.
  for (let x = 40; x <= 46; x++) s.set(x, 42, 45, stair('spruce', 'north'))
  for (let z = 39; z <= 43; z++) s.set(x0 + 1, 42, z, stair('spruce', 'west'))
}

/* --------------------------------------------------------------- street */

function streets(s) {
  // Paving everywhere first: sidewalk.
  s.box([0, -1, 0], [W - 1, -1, D - 1], P.walk)
  const road = ([x0, x1], [z0, z1]) => s.box([x0, -1, z0], [x1, -1, z1], P.asphalt)
  road(BWAY.road, [0, D - 1])
  road(MERC.road, [0, D - 1])
  road([0, W - 1], HOU.road)
  // Kerbs.
  for (const x of [BWAY.road[0] - 1, BWAY.road[1] + 1, MERC.road[0] - 1, MERC.road[1] + 1]) {
    for (let z = 0; z < D; z++) if (z < HOU.road[0] || z > HOU.road[1]) s.set(x, -1, z, P.kerb)
  }
  for (const z of [HOU.road[0] - 1, HOU.road[1] + 1]) {
    for (let x = 0; x < W; x++) {
      const inRoad = (x >= BWAY.road[0] && x <= BWAY.road[1]) || (x >= MERC.road[0] && x <= MERC.road[1])
      if (!inRoad) s.set(x, -1, z, P.kerb)
    }
  }
  // Houston's median: a planted strip, broken at the crossings.
  for (let x = 0; x < W; x++) {
    const crossing = (x >= BWAY.road[0] - 1 && x <= BWAY.road[1] + 1) || (x >= MERC.road[0] - 1 && x <= MERC.road[1] + 1)
    if (crossing) continue
    s.box([x, -1, HOU.median[0]], [x, -1, HOU.median[1]], P.kerb)
    s.box([x, 0, HOU.median[0]], [x, 0, HOU.median[1]], 'smooth_stone_slab')
  }
  // Lane paint: Broadway one-way south, dashed lanes; Houston dashed both ways.
  for (const lx of [16, 19, 22, 25]) for (let z = 0; z < D; z += 4) if (z < HOU.road[0] - 4 || z > HOU.road[1] + 4) { s.set(lx, -1, z, 'white_concrete'); s.set(lx, -1, z + 1, 'white_concrete') }
  for (const lz of [60, 63, 70, 73]) for (let x = 0; x < W; x += 4) {
    const cross = (x >= BWAY.road[0] - 5 && x <= BWAY.road[1] + 5) || (x >= MERC.road[0] - 5 && x <= MERC.road[1] + 5)
    if (!cross) { s.set(x, -1, lz, 'white_concrete'); s.set(x + 1, -1, lz, 'white_concrete') }
  }
  // Zebra crossings at the intersection, on all four arms.
  for (let x = BWAY.road[0]; x <= BWAY.road[1]; x += 2) {
    s.box([x, -1, HOU.road[0] - 4], [x, -1, HOU.road[0] - 2], 'white_concrete')
    s.box([x, -1, HOU.road[1] + 2], [x, -1, HOU.road[1] + 4], 'white_concrete')
  }
  for (let z = HOU.road[0]; z <= HOU.road[1]; z += 2) {
    s.box([BWAY.road[0] - 4 + 0, -1, z], [BWAY.road[0] - 2, -1, z], 'white_concrete')
    s.box([BWAY.road[1] + 2, -1, z], [BWAY.road[1] + 4, -1, z], 'white_concrete')
    s.box([MERC.road[0] - 4, -1, z], [MERC.road[0] - 2, -1, z], 'white_concrete')
  }
}

/** A yellow cab, two wide and five long, facing along z or x. */
function cab(s, x, z, alongX = false) {
  const L = 5
  for (let i = 0; i < L; i++) {
    const [cx, cz] = alongX ? [x + i, z] : [x, z + i]
    const [dx, dz] = alongX ? [0, 1] : [1, 0]
    for (const k of [0, 1]) {
      s.set(cx + dx * k, 0, cz + dz * k, 'yellow_concrete')
      if (i >= 1 && i <= 3) s.set(cx + dx * k, 1, cz + dz * k, i === 2 ? 'yellow_concrete' : 'black_stained_glass')
    }
  }
}

function streetFurniture(s) {
  // Cabs on Broadway (heading south) and on Houston.
  cab(s, 17, 6); cab(s, 23, 20); cab(s, 14, 36); cab(s, 20, 82)
  cab(s, 40, 58, true); cab(s, 70, 61, true); cab(s, 85, 71, true); cab(s, 30, 74, true)
  // Street trees along the Houston sidewalk, both sides.
  for (const x of [40, 52, 64, 100]) tree(s, x, 55)
  for (const x of [38, 58, 78, 96]) tree(s, x, 79)
  // Cobra-head lamps on each corner.
  const lamp = (x, z, dx, dz) => {
    s.pillar(x, z, 0, 6, 'polished_deepslate')
    s.set(x + dx, 6, z + dz, 'polished_deepslate')
    s.set(x + 2 * dx, 6, z + 2 * dz, 'polished_deepslate')
    s.set(x + 2 * dx, 5, z + 2 * dz, 'glowstone')
  }
  lamp(31, 53, -1, 0); lamp(31, 8, -1, 0); lamp(9, 53, 1, 0); lamp(96, 53, 1, 0); lamp(31, 78, 0, -1)
  // and down the blocks between them, about every fifteen blocks, so no
  // stretch of sidewalk falls dark at night
  for (const z of [23, 38]) { lamp(31, z, -1, 0); lamp(9, z, 1, 0); lamp(96, z, 1, 0) }
  lamp(9, 8, 1, 0); lamp(96, 8, 1, 0)
  for (const x of [46, 58, 88]) lamp(x, 52, 0, 1)
  for (const x of [48, 68, 88]) lamp(x, 78, 0, -1)
  // Citi Bike dock on the Houston sidewalk: a kiosk and eight bikes.
  s.box([68, -1, 53], [79, -1, 54], 'light_gray_concrete')
  s.pillar(68, 54, 0, 1, 'light_blue_concrete')
  s.set(68, 2, 54, 'blue_concrete')
  for (let i = 0; i < 8; i++) {
    const x = 70 + i
    s.set(x, 0, 54, 'polished_andesite_slab')
    if (i !== 5) { s.set(x, 0, 53, 'blue_concrete'); s.set(x, 1, 53, i % 2 ? 'black_concrete' : 'blue_concrete') }
  }
  // Broadway-Lafayette subway entrance, on Houston east of Broadway.
  const sx0 = 2, sz0 = 52
  for (let j = 0; j < 4; j++) s.box([sx0 + 1 + j, -1 - j, sz0 + 1], [sx0 + 1 + j, -1 - j, sz0 + 2], 'stone_bricks')
  s.clear([sx0 + 1, -1, sz0 + 1], [sx0 + 6, -1, sz0 + 2])
  for (let j = 0; j < 4; j++) s.box([sx0 + 1 + j, -1 - j, sz0 + 1], [sx0 + 1 + j, -1 - j, sz0 + 2], 'stone_bricks')
  s.box([sx0 + 6, -4, sz0 + 1], [sx0 + 7, -4, sz0 + 2], 'stone_bricks')
  s.box([sx0 + 8, -4, sz0], [sx0 + 8, -2, sz0 + 3], 'white_glazed_terracotta')
  for (let x = sx0; x <= sx0 + 7; x++) { s.set(x, 0, sz0, 'green_concrete'); s.set(x, 0, sz0 + 3, 'green_concrete') }
  s.set(sx0 + 7, 0, sz0 + 1, 'green_concrete'); s.set(sx0 + 7, 0, sz0 + 2, 'green_concrete')
  for (const z of [sz0, sz0 + 3]) { s.set(sx0, 1, z, 'green_concrete'); s.set(sx0, 2, z, 'verdant_froglight') }
}

/* ---------------------------------------------------------------- build */

export function build(root) {
  root.box([0, -1, 0], [FULL.w - 1, -1, FULL.d - 1], P.walk)
  buildStreets(root)
  const s = root.at(PAD.x, 0, PAD.z, 'nologo-ny/corner')
  streets(s)
  buildCity(s, { W, D, off: [PAD.x, PAD.z] })
  buildExtension(root, { W: FULL.w, D: FULL.d })
  buildPlaces(root)
  floors(s)
  court(s)
  facades(s)
  portico(s)
  angelika(s)
  houstonDetails(s)
  stairs(s)
  groundFloor(s)
  tenants(s)
  office(s)
  roof(s)
  streetFurniture(s)
}
