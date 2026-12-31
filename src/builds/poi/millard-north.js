/*
 * MILLARD NORTH HIGH SCHOOL (part of POI omaha; src/builds/poi/omaha.js places it), 1010 S. 144th St., Omaha NE.
 *
 * Research and every number used here: docs/pois/omaha.md. The earlier
 * plot-sized build (src/builds/ch1-millard-north.js) is where the facade
 * vocabulary came from: entry pavilion, canopy on two columns, double-height
 * glass commons, brick piers, tan precast wings over a brick base, a dead-flat
 * roofline. This version drops the 2.8:1 compression and builds at 1 block =
 * 1 m on plan, 5 blocks per storey, as the research recommends.
 *
 * SELF-CONTAINED, LOCAL COORDINATES. `build(s)` takes any stamper whose plot
 * is at least meta.size; nothing here knows where the POI sits in a world.
 *
 * ORIENTATION IS THE REAL ONE. In this engine +x is WEST and -x is EAST
 * (src/blockMeshes.js FACINGS). The entry faces east onto 144th St., so the
 * street runs along local x = 0..9 and the building extends west into +x.
 * z runs north to south. A visitor arrives on the street and looks west
 * (heading +x = PI/2) at the front, which is the photographed view.
 *
 * WHAT IS BUILT, from the OSM footprint (way 170703707) and the 2016
 * BCDM/Lund-Ross addition:
 *   - the north block at its measured 153 x 94, two storeys of classroom
 *     wing along the front, then the gym, natatorium and auditorium behind;
 *   - the 2016 entry pavilion and two-storey connector at the waist, with the
 *     double-height commons, admin front desk and the three-way testing room;
 *   - the south wing along the front and the south tail as a plain shell;
 *   - the drop-off loop, lawns, 144th St. and the turf stadium to the south.
 * NOT BUILT: the parking lot. Evan's own brief for ch1 says "dont rebuild the
 * parking lot", and nothing since has reversed it.
 *
 * Interiors past the commons are defaults (no public floor plan exists; see
 * docs/QUESTIONS-FOR-EVAN.md).
 */
import { wallSign, tree, streetLamp } from '../kit.js'
import { hangPainting } from '../../paintingArt.js'
import { stairs, spans, lightGrid, highLights, hall, classroom, lab, restroom, office, stairwell, lockerRoom, storage, cafeteria, kitchen, library, music, weights } from './millard-rooms.js'

/* Ground: y = -1 is the top solid block (grass), feet stand at y = 0. */
export const meta = {
  size: { x: 200, y: 64, z: 268 },
  spawn: { x: 5, y: 0, z: 122, heading: Math.PI / 2 },   // on 144th St., facing the entry (west)
  groundY: 0,
}
export const SIZE = { w: meta.size.x, d: meta.size.z }

const P = {
  brick: 'bricks',
  panel: 'smooth_sandstone',
  cap: 'smooth_stone_slab',
  glass: 'glass',
  mullion: 'light_gray_concrete',
  fascia: 'white_concrete',
  soffit: 'smooth_quartz',
  lamp: 'sea_lantern',
  roof: 'smooth_stone',
  slab: 'smooth_stone',
  wall: 'white_concrete',
  locker: 'blue_concrete',
  floorA: 'white_terracotta',
  floorB: 'light_gray_terracotta',
  commons: 'polished_diorite',
  road: 'gray_concrete',
  walk: 'light_gray_concrete',
  curb: 'white_concrete',
  dark: 'polished_deepslate',
}

/* The front (east) face of every front volume. */
const FRONT = 44
/* z extents along the front, north to south. */
const NORTH = [15, 108]      // north block: 94 m of frontage (OSM)
const PAV = [109, 132]       // the 2016 connector, pavilion centred on it
const SOUTH = [133, 186]     // south wing, 54 m
const WING_D = 22            // classroom wing depth (front wall to back wall)
const TOP = 10               // roof slab; parapet cap at TOP + 1
const FLOOR2 = 5             // second-floor slab

export function build(s) {
  site(s)
  northBlock(s)
  southWing(s)
  connector(s)
  pavilion(s)
  stadium(s)
  landscape(s)
  wallSign(s, FRONT - 4, 2, PAV[0] + 3, 'east', ['', 'Millard North', 'High School', ''])
  photograph(s)
}

/*
 * THE HOMETOWN PHOTOGRAPH. Evan first asked for a photo of the real school
 * hung beside the build "so that people can compare what AI built to the
 * real thing". That photo had no licence, so the frame now holds a public
 * domain photo of the Millard water tower (docs/paintings.md, Licensing).
 * It hung on the old chapter 1 plaza; this is its home now.
 *
 * WHERE: a freestanding wall on the lawn north of the drop-off loop, facing
 * the street (east), so from the arrival point the picture sits about 33
 * degrees right of the entry and both are in the first view. Clear of the
 * head-on view of the pavilion (z 109..132) and of the loop (x 12..33).
 *
 * The wall: charcoal footing, brick body, andesite cap with a sea lantern at
 * each end so the picture is not floating in nothing at night. 3 x 2 picture
 * on its east face, a sign in the footing under it. test/88-photograph.spec.js
 * asserts all of it.
 */
export const PHOTO = { wallX: 37, z0: 99, z1: 105, pic: [36, 1, 103], sign: [36, 0, 102] }

function photograph(s) {
  const { wallX: x, z0, z1 } = PHOTO
  for (let z = z0; z <= z1; z++) {
    s.set(x, -1, z, P.dark)
    s.set(x, 0, z, P.dark)
    s.set(x, 1, z, P.brick)
    s.set(x, 2, z, P.brick)
    s.set(x, 3, z, z === z0 || z === z1 ? P.lamp : 'polished_andesite')
  }
  hangPainting(s, PHOTO.pic, 'east', 'millard_north')
  wallSign(s, ...PHOTO.sign, 'east', ['', 'Millard,', 'Omaha', ''])
}

/* ---------------------------------------------------------------------- */
/* Small helpers                                                           */
/* ---------------------------------------------------------------------- */

let seed = 1
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

/*
 * The wing skin on one wall line. `put(a, y, key)` writes at position a
 * along the wall. Rows, bottom to top, per docs/pois/omaha.md: brick base
 * 0..1, ribbon window 2..3, brick spandrel 4..5, upper ribbon 6..8, precast
 * 9..10. Window bays every 4: three glass and a precast mullion.
 */
function skin(put, a0, a1) {
  for (let a = a0; a <= a1; a++) {
    const mull = (a - a0) % 4 === 0 || a === a1
    for (let y = 0; y <= TOP; y++) {
      let k
      if (y <= 1 || y === 4 || y === 5) k = P.brick
      else if (y === 2 || y === 3 || (y >= 6 && y <= 8)) k = mull ? P.panel : P.glass
      else k = P.panel
      put(a, y, k)
    }
  }
}

/** A rectangular two-storey volume with the wing skin on all four sides. */
function volume(s, x0, x1, z0, z1, { slab = true, skinSides = 'nsew' } = {}) {
  s.rect([x0, z0], [x1, z1], -1, P.slab)
  s.hollow([x0, 0, z0], [x1, TOP, z1], { walls: P.panel, ceiling: P.roof })
  if (skinSides.includes('e')) skin((a, y, k) => s.set(x0, y, a, k), z0, z1)
  if (skinSides.includes('w')) skin((a, y, k) => s.set(x1, y, a, k), z0, z1)
  if (skinSides.includes('n')) skin((a, y, k) => s.set(a, y, z0, k), x0, x1)
  if (skinSides.includes('s')) skin((a, y, k) => s.set(a, y, z1, k), x0, x1)
  // parapet cap
  for (let x = x0; x <= x1; x++) { s.set(x, TOP + 1, z0, P.cap); s.set(x, TOP + 1, z1, P.cap) }
  for (let z = z0; z <= z1; z++) { s.set(x0, TOP + 1, z, P.cap); s.set(x1, TOP + 1, z, P.cap) }
  if (slab) s.rect([x0 + 1, z0 + 1], [x1 - 1, z1 - 1], FLOOR2, P.slab)
}

function lights(s, x0, x1, z0, z1, y, step = 6, key = P.lamp) {
  for (let x = x0 + 2; x <= x1 - 2; x += step)
    for (let z = z0 + 2; z <= z1 - 2; z += step) s.set(x, y, z, key)
}

/** Rooftop mechanical units: the flat roof is not empty in the aerials. */
function rtu(s, x, z, w = 3, d = 4) {
  s.box([x, TOP + 1, z], [x + w - 1, TOP + 2, z + d - 1], 'light_gray_concrete')
  s.rect([x + 1, z + 1], [x + w - 2, z + d - 2], TOP + 3, 'iron_block')
}

/*
 * A double-loaded classroom wing along z: corridor 4 wide in the middle,
 * rooms either side on both floors, a door into each, lockers down the
 * corridor. `halls` are z spans cut through the back row into the block
 * behind on the ground floor. The back row's last room is a stairwell on
 * both floors; one front room per floor is a restroom.
 */
function classroomWing(s, x0, x1, z0, z1, halls) {
  const cx0 = x0 + 9, cx1 = cx0 + 3
  const fx = [x0 + 1, cx0 - 2], bx = [cx1 + 2, x1 - 1]
  const front = spans(z0 + 1, z1 - 1, 9)
  /** @type {Array<[number, number]>} */
  const back = []
  let a = z0 + 1
  for (const [h0, h1] of halls) { back.push(...spans(a, h0 - 2, 9)); a = h1 + 2 }
  back.push(...spans(a, z1 - 1, 9))
  for (const base of [0, FLOOR2 + 1]) {
    const ceil = base === 0 ? FLOOR2 : TOP
    for (const wx of [cx0 - 1, cx1 + 1]) s.box([wx, base, z0 + 1], [wx, ceil - 1, z1 - 1], P.wall)
    // tile on the ground floor; upstairs a carpet runner, so the slab between
    // them keeps its ceiling-tile face for the hall below
    for (let z = z0 + 1; z <= z1 - 1; z++) for (let x = cx0; x <= cx1; x++) {
      if (!base) s.set(x, -1, z, (x + z) % 2 ? P.floorA : P.floorB)
      else if (x > cx0 && x < cx1) s.set(x, base, z, (x + z) % 2 ? 'white_carpet' : 'light_gray_carpet')
    }
    hall(s, { x0: cx0, x1: cx1, z0: z0 + 1, z1: z1 - 1, y: base, ceil }, 'z')
    const rows = base ? [...back, ...halls].sort((p, q) => p[0] - q[0]) : back
    for (const [side, list] of /** @type {const} */ ([[fx, front], [bx, rows]])) {
      list.forEach(([lo, hi], i) => {
        s.box([side[0], base, lo - 1], [side[1], ceil - 1, lo - 1], P.wall)
        s.box([side[0], base, hi + 1], [side[1], ceil - 1, hi + 1], P.wall)
        const r = { x0: side[0], x1: side[1], z0: lo, z1: hi, y: base, ceil }
        const n = i + (base ? 3 : 0)
        if (side === fx && i === 2) restroom(s, r)
        else if (side === bx && i === list.length - 1) base ? landing(s, r) : stairwell(s, r, FLOOR2 + 1)
        else if (hi - lo < 6) office(s, r, n)
        else classroom(s, r, { n })
        door(s, side === fx ? cx0 - 1 : cx1 + 1, base, (lo + hi) >> 1, 'x')
      })
    }
  }
  for (const [h0, h1] of halls) {
    s.clear([cx1 + 1, 0, h0], [x1, 3, h1])
    for (let z = h0; z <= h1; z++) for (let x = cx1 + 1; x <= x1; x++) s.set(x, -1, z, (x + z) % 2 ? P.floorA : P.floorB)
    hall(s, { x0: cx1 + 2, x1: x1 - 1, z0: h0, z1: h1, y: 0, ceil: FLOOR2 }, 'x')
  }
}

/** The top of a stairwell: a rail round the opening and a bench. @param {any} s @param {import('./millard-rooms.js').Room} r */
function landing(s, r) {
  const { x0, x1, z0, z1, y } = r
  s.box([x1 - 3, y, z0], [x1 - 3, y, z0 + FLOOR2], 'iron_bars')
  s.box([x0, y, z0 + 1], [x0, y, z1 - 1], 'spruce_slab')
  lightGrid(s, x0, x1 - 4, z0, z1, r.ceil - 1)
  s.set(x1 - 1, r.ceil - 1, z1 - 1, 'lantern_hanging')
}

/**
 * A doorway through a wall line: 1 wide by default, 2 high, and anything
 * stood in front of it on either side (lockers) cleared.
 * @param {any} s @param {number} x @param {number} y @param {number} z
 * @param {'x' | 'z'} wall  the axis the wall's normal runs along
 */
function door(s, x, y, z, wall, w = 1, h = 2) {
  if (wall === 'x') s.clear([x - 1, y, z], [x + 1, y + h - 1, z + w - 1])
  else s.clear([x, y, z - 1], [x + w - 1, y + h - 1, z + 1])
}

/** An interior wall from a to b (x, z), floor to ceiling. @param {any} s @param {number[]} a @param {number[]} b */
function wall(s, a, b, y = 0, ceil = TOP) {
  s.box([a[0], y, a[1]], [b[0], ceil - 1, b[1]], P.wall)
}

/* ---------------------------------------------------------------------- */
/* Site                                                                    */
/* ---------------------------------------------------------------------- */

function site(s) {
  const Z = meta.size.z - 1
  // S. 144th St: four lanes, yellow centre line, sidewalk on the school side.
  s.rect([1, 0], [9, Z], -1, P.road)
  for (let z = 0; z <= Z; z++) if (z % 6 < 3) s.set(5, -1, z, 'yellow_concrete')
  s.rect([10, 0], [11, Z], -1, P.walk)
  s.rect([0, 0], [0, Z], -1, 'grass')
}

function landscape(s) {
  // The drop-off loop: in from the street north of the entry, past the
  // canopy, out to the south, around a planted island.
  const lz0 = PAV[0] - 12, lz1 = PAV[1] + 12, lx0 = 12, lx1 = 33
  s.rect([lx0, lz0], [lx1, lz1], -1, P.road)
  s.rect([lx0 + 6, lz0 + 6], [lx1 - 6, lz1 - 6], -1, 'grass')
  for (let x = lx0 + 6; x <= lx1 - 6; x++) { s.set(x, -1, lz0 + 6, P.curb); s.set(x, -1, lz1 - 6, P.curb) }
  for (let z = lz0 + 6; z <= lz1 - 6; z++) { s.set(lx0 + 6, -1, z, P.curb); s.set(lx1 - 6, -1, z, P.curb) }
  // island trees kept off the entry axis so the arrival sees the doors
  for (const z of [lz0 + 9, lz1 - 9]) tree(s, (lx0 + lx1) >> 1, z)
  // entry plaza between the loop and the doors
  s.rect([lx1 + 1, PAV[0] - 2], [FRONT - 1, PAV[1] + 2], -1, P.walk)
  for (let z = PAV[0] - 2; z <= PAV[1] + 2; z += 4) s.set(lx1 + 1, -1, z, 'polished_andesite')
  // sidewalk along the whole front
  s.rect([FRONT - 3, NORTH[0] - 2], [FRONT - 1, SOUTH[1] + 2], -1, P.walk)
  // street trees and lawn trees (small oaks; honey locust is not a Minecraft tree)
  for (let z = 6; z < meta.size.z - 4; z += 11) {
    if (z > lz0 - 3 && z < lz1 + 3) continue
    tree(s, 14, z)
  }
  seed = 7
  for (let i = 0; i < 26; i++) {
    const x = 18 + Math.floor(rnd() * 20), z = 6 + Math.floor(rnd() * 250)
    if (z > lz0 - 4 && z < lz1 + 4) continue
    if (z > 195 && x > 38) continue
    tree(s, x, z, rnd() < 0.3 ? { log: 'birch_log', leaves: 'birch_leaves' } : undefined)
  }
  nightLights(s, lz0, lz1, lx0, lx1)
}

/** Street lights on 144th St, lamps round the drop-off loop and along the
 *  front sidewalk, so the walk from the arrival to the doors reads at night. */
function nightLights(s, lz0, lz1, lx0, lx1) {
  const Z = meta.size.z - 1
  const post = { post: 'andesite_wall', head: 'lantern', h: 4 }
  for (let z = 4; z <= Z - 2; z += 13) if (Math.abs(z - 122) > 4) streetLamp(s, 11, z, post) // not in the arrival view
  // the arrival (spawn x 5, z 122) gets a pair either side of its view
  for (const z of [116, 128]) streetLamp(s, 11, z, post)
  for (const z of [lz0 + 7, lz1 - 7]) { streetLamp(s, lx0 + 7, z, post); streetLamp(s, lx1 - 7, z, post) }
  for (let z = NORTH[0]; z <= SOUTH[1]; z += 12) {
    if (z >= PAV[0] - 2 && z <= PAV[1] + 2) continue
    streetLamp(s, FRONT - 3, z, { ...post, h: 3 })
  }
}

/* ---------------------------------------------------------------------- */
/* The north block (OSM: ~153 E-W x ~94 N-S)                               */
/* ---------------------------------------------------------------------- */

function northBlock(s) {
  const [z0, z1] = NORTH
  const X1 = FRONT + 152
  volume(s, FRONT, FRONT + WING_D, z0, z1, { skinSides: 'nes' })
  volume(s, FRONT + WING_D, X1, z0, z1, { slab: false, skinSides: 'nsw' })
  classroomWing(s, FRONT, FRONT + WING_D, z0, z1, [[49, 52], [81, 84]])
  // North tail (OSM 48..80 x 249..269): a single-storey weight room off the back hall.
  const tx0 = FRONT + 72, tx1 = FRONT + 104
  s.rect([tx0, 2], [tx1, z0], -1, P.slab)
  s.hollow([tx0, 0, 2], [tx1, 5, z0], { walls: P.brick, ceiling: P.roof })
  for (let x = tx0 + 2; x < tx1 - 1; x += 4) s.box([x, 2, 2], [x + 2, 3, 2], P.glass)
  gym(s, FRONT + 26, z0 + 4)
  natatorium(s, FRONT + 72, z0 + 4)
  auditorium(s, FRONT + 108, z0 + 30)
  northRooms(s)
  for (const [x, z] of [[70, 30], [90, 60], [120, 80], [140, 40], [170, 70], [180, 25], [55, 95]]) rtu(s, x, z)
}

/*
 * The north block behind the wing (x 67..195, z 16..107, 10 high): the
 * gym, pool and auditorium, then halls and rooms round them. Two halls run
 * west from the wing (z 49..52 and 81..84), one north-south (x 143..147).
 */
function northRooms(s) {
  const C = FLOOR2
  // a drop ceiling at the wing's height everywhere but the tall rooms
  for (const [a, b] of [[[67, 16], [69, 48]], [[70, 49], [109, 53]], [[110, 44], [146, 53]], [[147, 16], [195, 44]],
    [[193, 45], [195, 79]], [[105, 54], [117, 79]], [[67, 80], [195, 107]], [[146, 54], [146, 79]]]) s.box([a[0], C, a[1]], [b[0], TOP - 1, b[1]], P.roof)
  s.box([70, 0, 16], [145, TOP - 1, 18], P.panel)                 // dead space round the gym and pool
  s.box([110, 0, 19], [115, TOP - 1, 47], P.panel)
  // walls
  wall(s, [110, 48], [146, 48]); wall(s, [67, 53], [146, 53])
  wall(s, [146, 16], [146, 47]); wall(s, [146, 54], [146, 80])
  wall(s, [152, 16], [195, 40]); s.clear([153, 0, 16], [173, C - 1, 39]); s.clear([175, 0, 16], [195, C - 1, 39])
  wall(s, [193, 45], [195, 45])
  wall(s, [67, 80], [195, 80]); wall(s, [67, 85], [195, 85])
  wall(s, [105, 54], [105, 79]); wall(s, [117, 54], [117, 79])
  const row = spans(67, 195, 12)
  for (const [, hi] of row.slice(0, -1)) wall(s, [hi + 1, 86], [hi + 1, 107])
  // halls
  for (const [r, along] of /** @type {const} */ ([
    [{ x0: 67, x1: 146, z0: 49, z1: 52 }, 'x'], [{ x0: 67, x1: 195, z0: 81, z1: 84 }, 'x'],
    [{ x0: 147, x1: 151, z0: 16, z1: 80 }, 'z'], [{ x0: 152, x1: 195, z0: 41, z1: 44 }, 'x'],
    [{ x0: 67, x1: 69, z0: 16, z1: 48 }, 'z']])) {
    for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) s.set(x, -1, z, (x + z) % 2 ? P.floorA : P.floorB)
    hall(s, { ...r, y: 0, ceil: C }, along)
  }
  // rooms
  const R = (x0, x1, z0, z1) => ({ x0, x1, z0, z1, y: 0, ceil: C })
  s.rect([116, 44], [145, 47], -1, 'white_terracotta'); lockerRoom(s, R(116, 145, 44, 47))
  lockerRoom(s, R(153, 173, 16, 39)); lockerRoom(s, R(175, 195, 16, 39))
  wall(s, [174, 16], [174, 39])
  storage(s, R(193, 195, 46, 79))
  s.rect([67, 54], [104, 79], -1, P.commons); cafeteria(s, { ...R(67, 104, 54, 79), ceil: TOP })
  kitchen(s, R(106, 116, 54, 79))
  library(s, { ...R(118, 145, 54, 79), ceil: TOP })
  const kinds = [lab, room, art, lab, music, room, lab, room, art, room]
  row.forEach(([x0, x1], i) => { kinds[i % kinds.length](s, R(x0, x1, 86, 107), i); door(s, ((x0 + x1) >> 1), 0, 85, 'z', 2) })
  weights(s, { x0: 117, x1: 147, z0: 3, z1: 14, y: 0, ceil: 5 })
  // doors
  door(s, 70, 0, 33, 'x', 2, 3); door(s, 88, 0, 48, 'z', 3, 3)
  door(s, 129, 0, 43, 'z', 2); door(s, 134, 0, 48, 'z', 2)
  door(s, 80, 0, 53, 'z', 3); door(s, 92, 0, 53, 'z', 3); door(s, 85, 0, 80, 'z', 3)
  s.clear([105, 1, 60], [105, 2, 72]); s.box([105, 0, 60], [105, 0, 72], 'smooth_quartz_slab_top')   // serving line
  door(s, 111, 0, 80, 'z'); door(s, 130, 0, 80, 'z', 2); door(s, 146, 0, 66, 'x', 2)
  door(s, 163, 0, 40, 'z', 2); door(s, 185, 0, 40, 'z', 2); door(s, 194, 0, 45, 'z')
  door(s, 192, 0, 46, 'x', 2); door(s, 148, 0, 15, 'z', 2, 3)
}

/** A plain classroom, numbered like the other kinds (its own `n` is an option). @param {any} s @param {import('./millard-rooms.js').Room} r @param {number} n */
const room = (s, r, n) => classroom(s, r, { n })

/** Art room: big tables, looms and an easel wall. @param {any} s @param {import('./millard-rooms.js').Room} r @param {number} n */
function art(s, r, n) {
  classroom(s, r, { desk: 'oak_slab_top', chair: 'oak', n })
  for (let z = r.z0 + 2; z < r.z1; z += 3) s.set(r.x1, r.y, z, 'loom')
}

/** Main gym, ~40 x 30, rising above the roof, bleachers on the long sides. */
function gym(s, x0, z0) {
  const x1 = x0 + 39, z1 = z0 + 29, H = 14
  s.hollow([x0, 0, z0], [x1, H, z1], { walls: P.brick, ceiling: P.roof })
  s.clear([x0 + 1, 0, z0 + 1], [x1 - 1, H - 1, z1 - 1])
  court(s, x0, x1, z0, z1)
  // bleachers: four stepped rows each side, seats facing the court, an aisle at the south doors
  for (let r = 0; r < 4; r++) for (const [z, f] of /** @type {const} */ ([[z0 + 1 + r, 'north'], [z1 - 1 - r, 'south']])) {
    if (r < 3) s.box([x0 + 3, 0, z], [x1 - 3, 2 - r, z], 'spruce_planks')
    s.box([x0 + 3, 3 - r, z], [x1 - 3, 3 - r, z], stairs('spruce', f))
  }
  s.clear([87, 0, z1 - 4], [91, 3, z1 - 1])
  hoops(s, x0 + 1, x1 - 1, (z0 + z1) >> 1, 8)
  // scoreboard high on the west wall, banners along the north wall
  s.box([x1 - 1, 9, 29], [x1 - 1, 12, 38], 'black_concrete')
  for (const z of [30, 31, 36, 37]) s.box([x1 - 1, 10, z], [x1 - 1, 11, z], 'ochre_froglight')
  for (let x = x0 + 4; x < x1 - 3; x += 4) s.set(x, 9, z0 + 1, (x >> 2) % 2 ? 'blue_wall_banner_south' : 'lime_wall_banner_south')
  for (let x = x0 + 3; x < x1 - 2; x += 5) {
    s.box([x, 11, z0], [x + 2, 12, z0], P.glass)
    s.box([x, 11, z1], [x + 2, 12, z1], P.glass)
  }
  highLights(s, { x0: x0 + 1, x1: x1 - 1, z0: z0 + 5, z1: z1 - 5, y: 0, ceil: H }, { rows: 7 })
  for (const z of [z0 + 2, z1 - 2]) highLights(s, { x0: x0 + 3, x1: x1 - 3, z0: z, z1: z, y: 0, ceil: H }, { rows: 7, lift: 6 })
}

/** Court lines: boundary, centre line, centre circle. */
function court(s, x0, x1, z0, z1) {
  for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) s.set(x, -1, z, 'birch_planks')
  for (let x = x0 + 4; x <= x1 - 4; x++) { s.set(x, -1, z0 + 6, 'smooth_quartz'); s.set(x, -1, z1 - 6, 'smooth_quartz') }
  for (let z = z0 + 6; z <= z1 - 6; z++) {
    s.set(x0 + 4, -1, z, 'smooth_quartz'); s.set(x1 - 4, -1, z, 'smooth_quartz')
    s.set((x0 + x1) >> 1, -1, z, 'smooth_quartz')
  }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) {
    const d = Math.hypot(x - cx, z - cz)
    if (d > 3.4 && d < 4.4) s.set(x, -1, z, 'blue_terracotta')
  }
}

/** A hoop at each end wall: a glass backboard on a bracket, the rim a trapdoor. */
function hoops(s, xa, xb, zc, y) {
  for (const [x, dx, f] of /** @type {const} */ ([[xa, 1, 'west'], [xb, -1, 'east']])) {
    s.box([x, y - 3, zc], [x + dx, y - 3, zc], 'iron_bars')
    s.box([x + dx, y - 3, zc - 1], [x + dx, y - 1, zc + 1], 'glass')
    s.set(x + 2 * dx, y - 4, zc, `iron_trapdoor_${f}_top`)
  }
}

/** Natatorium, ~30 x 25, pool with lane lines. */
function natatorium(s, x0, z0) {
  const x1 = x0 + 29, z1 = z0 + 24, H = 12
  s.hollow([x0, 0, z0], [x1, H, z1], { walls: P.brick, ceiling: P.roof })
  s.clear([x0 + 1, 0, z0 + 1], [x1 - 1, H - 1, z1 - 1])
  s.rect([x0 + 1, z0 + 1], [x1 - 1, z1 - 1], -1, 'white_terracotta')
  // the pool can only be 2 deep: the floor of this world is 4 below grade
  const px0 = x0 + 3, px1 = x1 - 3, pz0 = z0 + 4, pz1 = z1 - 4
  s.box([px0 - 1, -3, pz0 - 1], [px1 + 1, -1, pz1 + 1], 'light_blue_concrete')
  s.box([px0, -2, pz0], [px1, -1, pz1], 'water')
  for (let z = pz0 + 2; z < pz1; z += 3) s.box([px0, -3, z], [px1, -3, z], 'blue_concrete')
  for (let x = x0 + 3; x < x1 - 2; x += 4) s.box([x, 8, z0], [x + 2, 10, z0], P.glass)
  // deck benches, starting blocks, a lifeguard chair
  s.box([x0 + 2, 0, z0 + 1], [x1 - 2, 0, z0 + 1], 'spruce_slab')
  for (let z = pz0; z <= pz1; z += 3) s.set(px0 - 2, 0, z, 'smooth_quartz_slab')
  s.box([x1 - 2, 0, z1 - 2], [x1 - 2, 1, z1 - 2], 'iron_bars'); s.set(x1 - 2, 2, z1 - 2, stairs('spruce', 'west'))
  for (let x = x0 + 4; x < x1 - 2; x += 5) s.set(x, 6, z1 - 1, 'blue_wall_banner_north')
  highLights(s, { x0: x0 + 1, x1: x1 - 1, z0: z0 + 1, z1: z1 - 1, y: 0, ceil: H }, { rows: 7 })
}

/** Auditorium: a raked hall facing a stage on its west end. */
function auditorium(s, x0, z0) {
  const x1 = x0 + 40, z1 = z0 + 34, H = 13
  s.hollow([x0, 0, z0], [x1, H, z1], { walls: P.brick, ceiling: P.roof })
  s.clear([x0 + 1, 0, z0 + 1], [x1 - 1, H - 1, z1 - 1])
  s.rect([x0 + 1, z0 + 1], [x1 - 1, z1 - 1], -1, 'dark_oak_planks')
  // stage at the west end, curtain behind it
  s.box([x1 - 8, 0, z0 + 3], [x1 - 1, 0, z1 - 3], 'dark_oak_planks')
  s.box([x1 - 1, 1, z0 + 3], [x1 - 1, 9, z1 - 3], 'red_wool')
  // rake rising east: seats are stairs facing the stage, a carpeted centre aisle
  const zc = (z0 + z1) >> 1
  const feet = (x) => { const i = Math.floor((x1 - 11 - x) / 2); return x >= x1 - 8 ? 1 : i < 0 || i > 11 ? 0 : i >> 1 }
  for (let i = 0; i < 12; i++) {
    const x = x1 - 12 - i * 2, h = Math.floor(i / 2)
    if (h > 0) s.box([x - 1, 0, z0 + 2], [x, h - 1, z1 - 2], 'dark_oak_planks')
    s.box([x - 1, h, z0 + 3], [x - 1, h, z1 - 3], stairs('spruce', 'east'))
    for (const az of [zc, z0 + 3, z1 - 3]) { s.set(x - 1, h, az, 'red_carpet'); s.set(x, h, az, 'red_carpet') }
  }
  highLights(s, { x0: x0 + 1, x1: x1 - 1, z0: z0 + 2, z1: z1 - 2, y: 0, ceil: H }, { rows: 7, floor: (x) => feet(x) })
  s.box([x0 + 1, 0, z0 + 2], [x0 + 1, 0, z1 - 2], stairs('spruce', 'east'))
  s.box([x0 + 2, 0, z0 + 2], [x0 + 3, 0, z1 - 2], 'red_carpet')
  s.box([x1 - 7, 1, z0 + 3], [x1 - 7, 1, z0 + 5], 'spruce_slab')
  for (let z = z0 + 4; z <= z1 - 4; z += 2) s.set(x1 - 8, 1, z, 'lantern')         // footlights
  for (let z = z0 + 8; z <= z1 - 8; z += 3) s.set(x1 - 3, 1, z, stairs('spruce', 'west'))   // risers for a choir
  s.set(x1 - 5, 1, zc, 'dark_oak_slab')
  s.clear([x0, 0, z0 + 15], [x0, 2, z0 + 18])
}

/* ---------------------------------------------------------------------- */
/* South wing and tail                                                      */
/* ---------------------------------------------------------------------- */

function southWing(s) {
  const [z0, z1] = SOUTH
  volume(s, FRONT, FRONT + WING_D, z0, z1, { skinSides: 'nes' })
  // The south tail (OSM 7..89 x 27..157 tapering): stepping in, an aux gym at the end.
  volume(s, FRONT + WING_D, FRONT + 105, z0, z1, { slab: false, skinSides: 'sw' })
  volume(s, FRONT + 30, FRONT + 95, z1, z1 + 14, { slab: false, skinSides: 'esw' })
  classroomWing(s, FRONT, FRONT + WING_D, z0, z1, [[152, 155]])
  southRooms(s)
  for (const [x, z] of [[80, 150], [110, 170], [130, 140]]) rtu(s, x, z)
}

/*
 * Behind the south wing (x 67..148, z 134..185): a hall west from the wing
 * at z 152..155 with rooms off its north side, a hall south (x 96..99) to
 * the aux gym in the tail, the weight room, band room and choir room.
 */
function southRooms(s) {
  const C = FLOOR2
  s.box([67, C, 134], [148, TOP - 1, 185], P.roof)                 // drop ceiling
  const R = (x0, x1, z0, z1) => ({ x0, x1, z0, z1, y: 0, ceil: C })
  wall(s, [67, 151], [148, 151]); wall(s, [67, 156], [148, 156])
  wall(s, [95, 157], [95, 185]); wall(s, [100, 157], [100, 185]); wall(s, [124, 157], [124, 185])
  const row = spans(67, 148, 12)
  for (const [, hi] of row.slice(0, -1)) wall(s, [hi + 1, 134], [hi + 1, 150])
  for (const [r, along] of /** @type {const} */ ([[{ x0: 67, x1: 148, z0: 152, z1: 155 }, 'x'], [{ x0: 96, x1: 99, z0: 157, z1: 185 }, 'z']])) {
    for (let x = r.x0; x <= r.x1; x++) for (let z = r.z0; z <= r.z1; z++) s.set(x, -1, z, (x + z) % 2 ? P.floorA : P.floorB)
    hall(s, { ...r, y: 0, ceil: C }, along)
  }
  const kinds = [room, lab, office, room, art, lab]
  row.forEach(([x0, x1], i) => { kinds[i % kinds.length](s, R(x0, x1, 134, 150), i + 3); door(s, (x0 + x1) >> 1, 0, 151, 'z', 2) })
  weights(s, R(67, 94, 157, 185)); music(s, R(101, 123, 157, 185)); music(s, R(125, 148, 157, 185))
  door(s, 96, 0, 156, 'z', 4, 3); door(s, 95, 0, 170, 'x', 2); door(s, 100, 0, 165, 'x', 2); door(s, 136, 0, 156, 'z', 2)
  // aux gym in the tail
  const g = R(75, 138, 187, 199)
  court(s, 74, 139, 186, 200)
  hoops(s, 75, 138, 193, 8)
  for (let r = 0; r < 3; r++) {
    if (r < 2) s.box([80, 0, 199 - r], [133, 1 - r, 199 - r], 'spruce_planks')
    s.box([80, 2 - r, 199 - r], [133, 2 - r, 199 - r], stairs('spruce', 'south'))
  }
  for (let x = 78; x < 136; x += 6) s.set(x, 6, 187, 'blue_wall_banner_south')
  highLights(s, g)
  door(s, 97, 0, 186, 'z', 2, 3)
}

/* ---------------------------------------------------------------------- */
/* The 2016 connector: commons, admin, testing centre                      */
/* ---------------------------------------------------------------------- */

function connector(s) {
  const [z0, z1] = PAV
  const x1 = FRONT + 59
  volume(s, FRONT, x1, z0, z1, { skinSides: 'w' })
  // connector floor: diorite with blue / green / silver inlay bands
  for (let x = FRONT + 1; x < x1; x++)
    for (let z = z0 + 1; z < z1; z++) {
      const band = (x - FRONT) % 9
      s.set(x, -1, z, band === 0 ? 'blue_terracotta' : band === 1 ? 'lime_terracotta' : band === 2 ? 'light_gray_terracotta' : P.commons)
    }
  // links north and south into the wing corridors, both floors
  for (const y of [0, FLOOR2 + 1]) {
    s.clear([FRONT + 9, y, z0 - 1], [FRONT + 12, y + 2, z0])
    s.clear([FRONT + 9, y, z1], [FRONT + 12, y + 2, z1 + 1])
  }
  // Admin office and front desk, west of the commons
  const ax = FRONT + 22
  s.box([ax, 0, z0 + 1], [ax, FLOOR2 - 1, z1 - 1], P.wall)
  s.box([ax, 0, z0 + 2], [ax, 2, z0 + 4], P.glass)
  s.clear([ax, 0, z0 + 11], [ax, 2, z0 + 12])
  office(s, { x0: ax + 1, x1: x1 - 1, z0: z0 + 1, z1: z1 - 1, y: 0, ceil: FLOOR2 }, 2)
  s.box([ax + 1, 0, z0 + 11], [ax + 2, 0, z0 + 12], 'air')
  s.box([ax + 3, 0, z0 + 5], [ax + 3, 0, z0 + 18], 'polished_andesite')
  s.box([ax + 1, 0, z1 - 3], [ax + 3, 1, z1 - 1], 'barrel')     // Mustang Mart counter
  // Testing centre upstairs: one big room, folding partitions (trapdoors do not
  // exist here, so two spruce screens with gaps) splitting it three ways
  const ty = FLOOR2 + 1
  s.box([ax, ty, z0 + 1], [ax, TOP - 1, z1 - 1], P.wall)
  s.clear([ax, ty, z0 + 11], [ax, ty + 1, z0 + 12])
  for (const tz of [z0 + 8, z0 + 16]) {
    s.box([ax + 1, ty, tz], [x1 - 1, ty + 2, tz], 'spruce_planks')
    s.clear([ax + 2, ty, tz], [ax + 3, ty + 1, tz])
  }
  for (let x = ax + 3; x < x1 - 1; x += 3)
    for (let z = z0 + 2; z < z1 - 1; z += 2) if ((z - z0) % 8) {
      s.set(x, ty, z, 'spruce_slab')
      s.set(x + 1, ty, z, stairs('spruce', 'west'))
    }
  lightGrid(s, FRONT + 1, ax - 1, z0 + 1, z1 - 1, FLOOR2 - 1)
  lightGrid(s, FRONT + 1, x1 - 1, z0 + 1, z1 - 1, TOP - 1)
}

/* ---------------------------------------------------------------------- */
/* The entry pavilion and canopy (the photographed view)                   */
/* ---------------------------------------------------------------------- */

function pavilion(s) {
  const [z0, z1] = [PAV[0] + 2, PAV[1] - 2]      // 20 wide
  const xf = FRONT - 3                            // pushed 3 proud of the wings
  const H = 13
  // the volume: from the front glass back to the commons' rear
  const xb = FRONT + 19
  s.rect([xf, z0], [xb, z1], -1, P.commons)
  // Brick piers, 2 wide, full height, at both ends.
  s.box([xf, 0, z0], [xb, H, z0 + 1], P.brick)
  s.box([xf, 0, z1 - 1], [xb, H, z1], P.brick)
  // Curtain wall: glass, mullions every 3, transoms at y 4 and 9.
  for (let z = z0 + 2; z <= z1 - 2; z++)
    for (let y = 0; y <= 11; y++) {
      const m = (z - z0 - 2) % 3 === 0 || y === 4 || y === 9
      s.set(xf, y, z, m ? P.mullion : P.glass)
    }
  // white parapet band and the roof over the commons
  s.box([xf, 12, z0 + 2], [xf, H, z1 - 2], P.fascia)
  s.box([xf, H, z0], [xb, H, z1], P.roof)
  s.box([xf, H + 1, z0], [xb, H + 1, z0], P.cap)
  s.box([xf, H + 1, z1], [xb, H + 1, z1], P.cap)
  s.box([xf, H + 1, z0], [xf, H + 1, z1], P.cap)
  // double-height commons: carve everything between the glass and xb up to H-1
  s.clear([xf + 1, 0, z0 + 2], [xb - 1, H - 1, z1 - 2])
  s.clear([FRONT, 0, z0 + 2], [FRONT, H - 1, z1 - 2])
  s.box([xb, 0, z0 + 2], [xb, H - 1, z1 - 2], P.wall)
  s.clear([xb, 0, z0 + 8], [xb, 3, z1 - 8])                      // through to admin
  // Balcony at the second floor on the west and south sides, glass rail.
  s.box([xb - 4, FLOOR2, z0 + 2], [xb - 1, FLOOR2, z1 - 2], P.slab)
  s.box([xf + 1, FLOOR2, z1 - 5], [xb - 1, FLOOR2, z1 - 2], P.slab)
  s.box([xb - 5, FLOOR2 + 1, z0 + 2], [xb - 5, FLOOR2 + 1, z1 - 6], P.glass)
  s.box([xf + 3, FLOOR2 + 1, z1 - 6], [xb - 5, FLOOR2 + 1, z1 - 6], P.glass)
  // stair up the north wall to the balcony (full blocks: climbable)
  for (let i = 0; i < FLOOR2; i++) s.box([xb - 10 + i, 0, z0 + 2], [xb - 10 + i, i, z0 + 3], 'polished_andesite')
  s.box([xb - 5, FLOOR2, z0 + 2], [xb - 5, FLOOR2, z0 + 3], P.slab)
  s.clear([xb - 5, FLOOR2 + 1, z0 + 2], [xb - 5, FLOOR2 + 1, z0 + 3])
  // balcony links into the second floor of the connector
  s.clear([xb, FLOOR2 + 1, z1 - 5], [xb, FLOOR2 + 3, z1 - 3])
  // commons tables: four-seat tables in the school colours, light blocks over them
  for (let x = xf + 6; x <= xb - 8; x += 4)
    for (let z = z0 + 4; z <= z1 - 8; z += 4) {
      s.box([x, 0, z], [x, 0, z + 1], 'birch_slab_top')
      s.box([x - 1, 0, z], [x - 1, 0, z + 1], stairs('spruce', 'east'))
      s.box([x + 1, 0, z], [x + 1, 0, z + 1], stairs('spruce', 'west'))
      s.set(x, 1, z, (x + z) % 2 ? 'blue_carpet' : 'lime_carpet')
    }
  for (let x = xf + 5; x <= xb - 7; x += 5) for (let z = z0 + 4; z <= z1 - 8; z += 5) s.set(x, 3, z, 'light')
  // inlay stripe down the middle of the commons floor
  for (let x = xf + 1; x < xb; x++) {
    s.set(x, -1, (z0 + z1) >> 1, 'blue_terracotta')
    s.set(x, -1, ((z0 + z1) >> 1) + 1, 'lime_terracotta')
  }
  // vestibule: a second glass wall 3 in, with doors
  for (let z = z0 + 2; z <= z1 - 2; z++) for (let y = 0; y <= 3; y++) s.set(xf + 3, y, z, P.glass)
  s.set(xf + 3, 3, z0 + 2, P.mullion)
  // door openings: two pairs, framed dark
  for (const dz of [z0 + 5, z1 - 6]) {
    s.clear([xf, 0, dz], [xf, 2, dz + 1])
    s.clear([xf + 3, 0, dz], [xf + 3, 2, dz + 1])
    s.box([xf, 3, dz], [xf, 3, dz + 1], P.dark)
  }
  lights(s, xf, xb, z0 + 2, z1 - 2, H - 1, 3)
  lights(s, xf, xb, z0 + 2, z1 - 2, FLOOR2 - 1, 4, 'lantern_hanging')
  // The canopy: a flat slab at y 4 flying 6 out, on two square columns.
  const cx = xf - 6
  s.box([cx, 4, z0 + 2], [xf - 1, 4, z1 - 2], P.soffit)
  for (let z = z0 + 2; z <= z1 - 2; z++) s.set(cx, 4, z, P.fascia)
  for (let x = cx; x < xf; x++) { s.set(x, 4, z0 + 2, P.fascia); s.set(x, 4, z1 - 2, P.fascia) }
  for (const z of [z0 + 5, z1 - 5]) s.set(cx + 3, 4, z + (z < 120 ? 1 : -1), P.lamp)
  s.set(cx + 3, 4, (z0 + z1) >> 1, P.lamp)
  for (const z of [z0 + 4, z1 - 4]) s.pillar(cx + 1, z, 0, 3, P.mullion)
}

/* ---------------------------------------------------------------------- */
/* MNHS Turf Stadium (south)                                               */
/* ---------------------------------------------------------------------- */

function stadium(s) {
  // Track ring around a turf field. No confirmed track colour: brown
  // terracotta is the research's neutral default.
  const x0 = 48, x1 = 171, z0 = 207, z1 = 256
  s.rect([x0, z0], [x1, z1], -1, 'brown_terracotta')
  const fx0 = x0 + 5, fx1 = x1 - 5, fz0 = z0 + 5, fz1 = z1 - 5
  s.rect([fx0, fz0], [fx1, fz1], -1, 'moss_block')
  // yard lines every 10 blocks between the goal lines, end zones in blue
  for (let x = fx0; x <= fx1; x++) {
    const i = x - fx0
    for (let z = fz0; z <= fz1; z++) {
      if (i < 10 || i > fx1 - fx0 - 10) s.set(x, -1, z, 'blue_terracotta')
      else if ((i - 10) % 10 === 0) s.set(x, -1, z, 'white_concrete')
    }
  }
  for (let x = fx0; x <= fx1; x++) { s.set(x, -1, fz0, 'white_concrete'); s.set(x, -1, fz1, 'white_concrete') }
  // home stands on the south side, a press box on top
  for (let r = 0; r < 6; r++) s.box([x0 + 20, 0, z1 + 2 + r], [x1 - 20, r, z1 + 2 + r], 'light_gray_concrete')
  s.box([x0 + 50, 6, z1 + 6], [x0 + 72, 9, z1 + 8], 'white_concrete')
  s.box([x0 + 51, 7, z1 + 6], [x0 + 71, 8, z1 + 6], P.glass)
  // visitor stands, smaller, north side
  for (let r = 0; r < 3; r++) s.box([x0 + 35, 0, z0 - 2 - r], [x1 - 35, r, z0 - 2 - r], 'light_gray_concrete')
  // four light poles
  for (const [x, z] of [[x0 + 2, z0 + 2], [x1 - 2, z0 + 2], [x0 + 2, z1 - 2], [x1 - 2, z1 - 2]]) {
    s.pillar(x, z, 0, 22, 'light_gray_concrete')
    s.box([x - 1, 23, z], [x + 1, 24, z], P.lamp)
  }
  // scoreboard at the west end
  // a cabinet three deep, not a sheet: grey case, black face toward the
  // field, two lit digit panels and a lamp row that reads at night
  s.box([x1 + 2, 3, z0 + 17], [x1 + 4, 10, z0 + 32], 'light_gray_concrete')
  s.box([x1 + 2, 4, z0 + 18], [x1 + 2, 9, z0 + 31], 'black_concrete')
  for (const zc of [z0 + 20, z0 + 27]) s.box([x1 + 2, 5, zc], [x1 + 2, 7, zc + 2], 'ochre_froglight')
  for (let z = z0 + 18; z <= z0 + 31; z += 3) s.set(x1 + 2, 9, z, P.lamp)
  for (const z of [z0 + 20, z0 + 29]) s.box([x1 + 3, 0, z], [x1 + 3, 2, z], 'light_gray_concrete')
  s.box([x1 + 1, 10, z0 + 17], [x1 + 1, 10, z0 + 32], 'blue_concrete')
  // walk from the building down to the stadium
  s.rect([FRONT - 3, SOUTH[1] + 1], [FRONT - 1, z0 - 1], -1, P.walk)
}
