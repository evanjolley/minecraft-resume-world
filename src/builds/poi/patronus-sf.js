/*
 * POI: PATRONUS AI, SAN FRANCISCO. One Post Street (McKesson Plaza), its
 * plaza on Market Street with the octagonal cut down to Montgomery BART, and
 * the corner it stands on. Research and sources: docs/pois/patronus-sf.md.
 *
 * A self-contained module in LOCAL coordinates for the POI registry: export
 * `build(s, opts)` and `meta`. y = 0 is the air above street level; the BART
 * cut digs to y = -7, so the POI space needs at least eight blocks of ground.
 *
 * THE RULE THIS FILE IS BUILT AROUND: nothing here shows, states or implies
 * which floor the Patronus office is on. So the office is a separate,
 * sealed room inside the shaft with no real windows (its "view" is a
 * backdrop of sky and tower faces with no tops and no ground), reached by a
 * lobby elevator that has no numbers, no directory and one button. The
 * tower's glass is backed in black, so the room cannot be seen from
 * outside, and nothing lights a band of windows at any height. The tower's
 * height is compressed anyway (161 m drawn in about 60 blocks), so a block
 * height inside it maps to no real storey.
 *
 * The elevator is a LINK, not a shaft: `meta.links` names the lobby car and
 * the office car as trigger boxes, and the registry teleports between them.
 *
 * SCALE: plan 1:1 (tower 34 x 34, chamfered corners), height compressed to
 * fit the world's build ceiling (src/dimensions.js: ground + 64; noa only
 * loads 96 above the player, which is why it is not higher). If a POI space
 * gets a taller ceiling, pass { towerH } up to about 90.
 *
 * ORIENTATION: +x is WEST in this engine. Montgomery runs along z on the
 * east (low x), Post along x on the north (low z), and Market cuts the
 * corner diagonally to the south-east, meeting both at the flatiron tip.
 */
import { wallSign, tree, streetLamp, paintingSlot } from '../kit.js'
import { buildCity, GALLERIA_LIFT } from './sf-city.js'
import { deskPod, lounge, kitchen, plant, hang, seat } from './interiors.js'

const W = 130, D = 120
/*
 * The plot was 130 x 120 around the lot. It is padded east and north so the
 * neighbours across Montgomery and Post and the skyline to the north have
 * room (src/builds/poi/sf-city.js). Everything in this file is still written
 * in the old local coordinates; build() runs it at this offset, and meta
 * below adds it to every point it exports.
 */
export const PAD = { x: 20, z: 48 }
export const FULL = { w: 170, d: 168 }
const sh = (p) => ({ ...p, x: p.x + PAD.x, z: p.z + PAD.z })
const shBox = (b) => [b[0] + PAD.x, b[1], b[2] + PAD.z]
// Streets.
const POST = { walkN: [8, 11], road: [12, 19], walkS: [20, 23] }
const MONT = { walkE: [14, 17], road: [18, 27], walkW: [28, 31] }
// The lot: west of Montgomery, south of Post, north-west of Market.
const LOT_X = 32, LOT_Z = 24
/** Distance across Market from the lot line, in diagonal steps: > 0 is the
 *  lot, 0..-8 the north sidewalk, then the roadway, then the south side. */
const t = (x, z) => (x - LOT_X) - (z - LOT_Z)
const MARKET = { walkN: -8, road: -36, walkS: -44 }
// The tower.
const TX0 = 70, TX1 = 103, TZ0 = 26, TZ1 = 59, CH = 5
// The BART octagon.
const OCT = { x: 56, z: 34, r1: 7, r2: 4 }
// The office room, sealed inside the shaft (local y of its floor).
const OFFICE_Y = 30
const OX0 = 73, OX1 = 100, OZ0 = 31, OZ1 = 56

const P = {
  pier: 'polished_blackstone',
  pierAlt: 'polished_deepslate',
  glass: 'gray_stained_glass',
  spandrel: 'polished_blackstone_brick_slab',
  back: 'black_concrete',
  walk: 'smooth_stone',
  kerb: 'polished_granite',
  asphalt: 'gray_concrete',
}

/** The lookout deck on 33 New Montgomery's roof, full plot coordinates.
 *  Heading looks toward the Golden Gate in the vista. */
export const LOOKOUT = { y: 45, stand: { x: 4, y: 45, z: 118, heading: 4.36 } }

/** One car in the lobby is open; this is its floor box. */
const LOBBY_CAR = { x0: 84, x1: 86, z0: 44, z1: 45 }

export const meta = {
  id: 'patronus-sf',
  title: 'Patronus AI, San Francisco',
  size: { x: FULL.w, y: 96, z: FULL.d },
  groundY: 0,
  minY: -8,
  // On the Montgomery sidewalk by the flatiron tip, looking at the tower.
  spawn: sh({ x: 30, y: 0, z: 22, heading: 64 * Math.PI / 180 }),   // matches src/poi.js (facing 64, pitch -20)
  places: {
    plaza: sh({ x: 50, y: 0, z: 46, heading: Math.PI / 2 }),
    lobby: sh({ x: 85, y: 0, z: 56, heading: Math.PI }),
    office: sh({ x: 92, y: OFFICE_Y, z: 52, heading: Math.PI }),
    bart: sh({ x: 56, y: -6, z: 34, heading: 0 }),
    // The roof deck on 33 New Montgomery, facing the bay (src/vistas/patronus-sf.ts).
    lookout: { ...LOOKOUT.stand },
  },
  /*
   * Elevator links for the registry: standing in `from` sends the player to
   * `to`. Neither end names a floor, and nothing should print the y.
   */
  links: [
    { id: 'one-post-up', from: { min: shBox([LOBBY_CAR.x0, 0, LOBBY_CAR.z0]), max: shBox([LOBBY_CAR.x1, 2, LOBBY_CAR.z1]) },
      to: sh({ x: 92, y: OFFICE_Y, z: 51, heading: Math.PI }) },
    { id: 'one-post-down', from: { min: shBox([91, OFFICE_Y, 53]), max: shBox([93, OFFICE_Y + 2, 55]) },
      to: sh({ x: 85, y: 0, z: 49, heading: 0 }) },
    // The lookout's elevator: a lit pad in the lane off New Montgomery, a head house on the roof.
    { id: 'lookout-up', from: { min: [25, 0, 123], max: [27, 2, 124] }, to: LOOKOUT.stand },
    ...GALLERIA_LIFT,
    { id: 'lookout-down', from: { min: [20, LOOKOUT.y, 136], max: [21, LOOKOUT.y + 2, 137] },
      to: { x: 26, y: 0, z: 128, heading: 0 } },
  ],
}

const hash = (x, y, z) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0
  h = (h ^ (h >>> 13)) * 1274126177
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/* ------------------------------------------------------------ the ground */

/** A roof deck with a glass rail, benches and lamps, and the two elevator ends. */
function lookout(s) {
  const y = LOOKOUT.y
  s.rect([1, 109], [23, 139], y - 1, 'spruce_planks')
  for (let x = 0; x <= 24; x++) for (const z of [108, 140]) s.set(x, y, z, 'glass_pane')
  for (let z = 108; z <= 140; z++) for (const x of [0, 24]) s.set(x, y, z, 'glass_pane')
  for (const [x, z] of [[4, 112], [20, 112], [4, 136], [12, 112], [12, 136]]) {
    s.set(x, y, z, 'oak_fence'); s.set(x, y + 1, z, 'lantern')
  }
  for (const z of [116, 130]) s.box([6, y, z], [8, y, z], 'polished_andesite_slab')
  // Head house over the down pad in the south-west corner, behind the view, open to the north.
  s.box([18, y, 134], [23, y + 3, 139], 'polished_blackstone')
  s.box([19, y, 135], [22, y + 2, 138], 'air')
  s.box([20, y, 134], [21, y + 1, 134], 'air')
  s.set(20, y + 2, 137, 'sea_lantern')
  s.box([19, y, 135], [22, y, 138], 'gray_carpet')
  // The street end: a lit pad in the lane beside the Palace, under a canopy.
  s.rect([25, 123], [27, 124], -1, 'sea_lantern')
  for (const z of [122, 125]) { s.pillar(25, z, 0, 2, 'polished_blackstone'); s.pillar(27, z, 0, 2, 'polished_blackstone') }
  s.box([25, 3, 122], [27, 3, 125], 'polished_blackstone')
  s.set(25, 2, 123, 'lantern_hanging'); s.set(27, 2, 124, 'lantern_hanging')
}

function ground(s) {
  for (let z = -PAD.z; z < FULL.d - PAD.z; z++) {
    for (let x = -PAD.x; x < FULL.w - PAD.x; x++) {
      const tt = t(x, z)
      let k = P.walk
      if (tt <= MARKET.walkN && tt > MARKET.road) k = P.asphalt
      else if (tt === MARKET.walkN + 1 || tt === MARKET.road) k = P.kerb
      else if (tt > 0 || tt > MARKET.walkN) {
        if (z >= POST.road[0] && z <= POST.road[1]) k = P.asphalt
        else if (x >= MONT.road[0] && x <= MONT.road[1] && tt > MARKET.walkN) k = P.asphalt
        else if (tt > 0) k = (x + z) % 9 === 0 || (x - z) % 9 === 0 ? 'polished_granite' : P.walk
      }
      s.set(x, -1, z, k)
    }
  }
  // F-line tracks down the middle of Market: two pairs of rails.
  for (let z = -PAD.z; z < FULL.d - PAD.z; z++) {
    for (let x = -PAD.x; x < FULL.w - PAD.x; x++) {
      const tt = t(x, z)
      if ([-18, -20, -24, -26].includes(tt)) s.set(x, -1, z, 'polished_blackstone')
      if (tt === -22 && (x + z) % 6 < 3) s.set(x, -1, z, 'yellow_concrete')
    }
  }
  // Red-brick crosswalk bands across Market at Montgomery, and zebras on Post.
  for (let z = -PAD.z; z < FULL.d - PAD.z; z++) {
    for (let x = MONT.road[0]; x <= MONT.road[1]; x++) {
      const tt = t(x, z)
      if (tt <= MARKET.walkN && tt > MARKET.road && (x % 2 === 0)) s.set(x, -1, z, 'bricks')
    }
  }
  for (let x = MONT.walkE[0]; x <= MONT.walkW[1]; x += 2) {
    s.box([x, -1, POST.road[0] + 1], [x, -1, POST.road[1] - 1], 'white_concrete')
  }
}

/* ------------------------------------------------------------ the tower */

const inTower = (x, z) => {
  if (x < TX0 || x > TX1 || z < TZ0 || z > TZ1) return false
  const dx = Math.min(x - TX0, TX1 - x), dz = Math.min(z - TZ0, TZ1 - z)
  return dx + dz >= CH
}
const towerEdge = (x, z) => inTower(x, z)
  && (!inTower(x - 1, z) || !inTower(x + 1, z) || !inTower(x, z - 1) || !inTower(x, z + 1))
const isChamfer = (x, z) => {
  const dx = Math.min(x - TX0, TX1 - x), dz = Math.min(z - TZ0, TZ1 - z)
  return dx + dz <= CH + 1 && dx < CH + 1 && dz < CH + 1
}

/**
 * The shaft. The outer ring is the pier line: a one-wide granite pier every
 * third cell, unbroken from the plaza to the parapet, and AIR between, so
 * the glass sits one back and the piers read as dark vertical strokes. The
 * chamfers are solid granite. The glass ring has spandrel lines at 38
 * storeys' rhythm, and is backed in black, as the real tower reads.
 */
function tower(s, H) {
  const lobbyTop = 6
  /*
   * 38 storey lines, each its own stroke: glass above and below every one,
   * so none merges into the lobby band (y = lobbyTop) or the crown (H - 2 up).
   * The old spacing put the first line on y = lobbyTop + 1 and the last on
   * H - 3, which fused both into the bands and left 35 lines showing.
   */
  const lines = new Set()
  const lo = lobbyTop + 2, hi = H - 4
  for (let i = 0; i < 38; i++) lines.add(lo + Math.round((i * (hi - lo)) / 37))
  for (let z = TZ0; z <= TZ1; z++) {
    for (let x = TX0; x <= TX1; x++) {
      if (!towerEdge(x, z)) continue
      const along = x === TX0 || x === TX1 ? z : x
      const ch = isChamfer(x, z)
      const pier = ch || along % 3 === 0
      // The pier ring, outermost.
      for (let y = 0; y <= H; y++) {
        if (pier) s.set(x, y, z, y === 0 ? 'blackstone' : (ch && y % 2) ? P.pierAlt : P.pier)
      }
      if (ch) continue
      // The glass ring, one cell in, and its black backing one more.
      const [ix, iz] = x === TX0 ? [1, 0] : x === TX1 ? [-1, 0] : z === TZ0 ? [0, 1] : [0, -1]
      const gx = x + ix, gz = z + iz, bx = gx + ix, bz = gz + iz
      for (let y = 0; y <= H; y++) {
        if (y <= lobbyTop - 1) { s.set(gx, y, gz, 'glass'); continue }
        if (y === lobbyTop) { s.set(gx, y, gz, P.pier); s.set(bx, y, bz, P.pier); continue }
        if (y >= H - 1) { s.set(gx, y, gz, P.pier); continue }
        s.set(gx, y, gz, lines.has(y) ? P.spandrel : P.glass)
        // Scattered lights across the whole shaft, never a band.
        s.set(bx, y, bz, hash(bx, y, bz) < 0.04 ? 'pearlescent_froglight' : P.back)
      }
      if (!pier) s.set(x, 0, z, 'polished_blackstone_brick_slab')                  // plinth
    }
  }
  // The roof and a granite parapet.
  for (let z = TZ0; z <= TZ1; z++) {
    for (let x = TX0; x <= TX1; x++) {
      if (!inTower(x, z)) continue
      if (!towerEdge(x, z)) s.set(x, H - 1, z, 'polished_deepslate')
      else s.set(x, H, z, P.pier)
    }
  }
  // Mechanical penthouse, set back.
  s.hollow([TX0 + 10, H, TZ0 + 10], [TX1 - 10, H + 2, TZ1 - 10], { walls: P.pierAlt, ceiling: P.pier, inside: P.pierAlt })
  // Lobby ceiling.
  for (let z = TZ0; z <= TZ1; z++) for (let x = TX0; x <= TX1; x++) {
    if (inTower(x, z) && !towerEdge(x, z)) {
      s.set(x, lobbyTop, z, (x % 5 === 0 && z % 5 === 0) ? 'sea_lantern' : 'smooth_quartz')
    }
  }
}

/* ------------------------------------------------------------ the lobby */

function lobby(s) {
  // Floor: smooth quartz, granite border.
  for (let z = TZ0; z <= TZ1; z++) for (let x = TX0; x <= TX1; x++) {
    if (!inTower(x, z) || towerEdge(x, z)) continue
    const border = !inTower(x - 3, z) || !inTower(x + 3, z) || !inTower(x, z - 3) || !inTower(x, z + 3)
    s.set(x, -1, z, border ? 'polished_granite' : 'smooth_quartz')
  }
  // Entrances: open the glass on the plaza side (east, low x) and south.
  s.clear([TX0 + 1, 0, 40], [TX0 + 1, 3, 45]); s.clear([TX0, 0, 40], [TX0, 3, 45])
  s.clear([82, 0, TZ1 - 1], [88, 3, TZ1 - 1]); s.clear([82, 0, TZ1], [88, 3, TZ1])
  // The core: elevator bank on its south face.
  const C = { x0: 80, x1: 93, z0: 33, z1: 46 }
  s.box([C.x0, 0, C.z0], [C.x1, 5, C.z1], P.pier)
  // Warm oak slats on the core's east face, behind the desk.
  for (let z = C.z0; z <= C.z1; z += 2) s.pillar(C.x0 - 1, z, 0, 5, 'stripped_oak_log')
  // Four cars, three closed. No numbers above them, no directory.
  for (const [i, x0] of [80, 84, 88, 91].entries()) {
    const open = x0 === 84
    s.box([x0 + (i === 3 ? 0 : 0), 0, C.z1 + 1], [x0 + 2 - (i === 3 ? 1 : 0), 3, C.z1 + 1], 'polished_andesite')
    if (open) {
      s.clear([x0, 0, C.z1], [x0 + 2, 2, C.z1 + 1])
      s.clear([x0, 0, C.z1 - 2], [x0 + 2, 2, C.z1])
      s.box([x0, 3, C.z1 - 2], [x0 + 2, 3, C.z1], 'sea_lantern')
      s.set(x0 + 3, 1, C.z1, 'smooth_quartz')                         // the one button
    } else {
      s.box([x0, 0, C.z1 + 1], [x0 + 1, 2, C.z1 + 1], 'iron_block')
    }
  }
  // Reception desk, granite with an oak top, facing the plaza door.
  s.box([76, 0, 36], [76, 0, 41], 'polished_blackstone')
  s.box([77, 0, 36], [77, 0, 41], 'polished_blackstone')
  s.box([76, 1, 36], [77, 1, 41], 'polished_andesite_slab')
  // Turnstiles between the desk and the cars: posts with gaps.
  for (let x = 79; x <= 94; x += 2) s.set(x, 0, 50, 'smooth_quartz')
  // A feature tree in a moss planter.
  s.box([73, 0, 50], [75, 0, 52], 'moss_block')
  s.pillar(74, 51, 1, 3, 'oak_log')
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    if (Math.abs(dx) + Math.abs(dz) <= 3) s.set(74 + dx, 4, 51 + dz, 'oak_leaves')
    if (Math.abs(dx) + Math.abs(dz) <= 1) s.set(74 + dx, 5, 51 + dz, 'oak_leaves')
  }
  // Seating either side of the core, runners from both doors, planters.
  lounge(s, 96, 0, 52, 4, { back: 'south', cloth: 'gray', rug: 'light_gray_carpet' })
  lounge(s, 96, 0, 29, 4, { back: 'north', cloth: 'gray', rug: 'light_gray_carpet' })
  s.box([72, -0, 42], [75, 0, 44], 'gray_carpet')
  s.box([83, 0, 51], [87, 0, 57], 'gray_carpet')
  s.box([80, 0, 47], [94, 0, 48], 'gray_carpet')
  for (const [x, z] of [[72, 29], [72, 56], [101, 40], [101, 46], [95, 33], [95, 46]]) plant(s, x, 0, z)
  // Pendants between the ceiling lights.
  for (let x = 72; x <= 101; x += 5) for (let z = 28; z <= 57; z += 5) {
    const core = x >= 79 && x <= 94 && z >= 32 && z <= 49, tree = Math.abs(x - 74) + Math.abs(z - 51) <= 4
    if (inTower(x, z) && !towerEdge(x, z) && !core && !tree) hang(s, x, 3, z, 6)
  }
}

/* ----------------------------------------------------------- the office */

/**
 * A modern SF startup floor, sealed. The window wall shows sky and tower
 * faces that run past its top and bottom: no ground, no rooftops, nothing to
 * judge height by.
 */
function office(s) {
  const y = OFFICE_Y
  s.hollow([OX0, y - 1, OZ0], [OX1, y + 3, OZ1], { walls: 'white_concrete', floor: 'smooth_stone', ceiling: 'gray_concrete' })
  s.box([OX0 + 1, y, OZ0 + 1], [OX1 - 1, y + 2, OZ1 - 1], 'air')
  for (let x = OX0 + 3; x < OX1; x += 4) s.box([x, y + 3, OZ0 + 2], [x, y + 3, OZ1 - 2], 'sea_lantern')
  // The "view": glass in the north wall with a backdrop behind it.
  for (let x = OX0 + 1; x < OX1; x++) {
    for (let yy = y; yy <= y + 2; yy++) s.set(x, yy, OZ0, 'glass')
    const tower = Math.floor(x / 4) % 3 !== 1
    const shade = ['light_gray_concrete', 'white_concrete', 'cyan_terracotta'][Math.floor(x / 4) % 3]
    for (let yy = y - 1; yy <= y + 3; yy++) s.set(x, yy, OZ0 - 1, tower ? shade : 'light_blue_concrete')
  }
  // Reception, and the one name plaque in this POI.
  s.box([88, y, 49], [94, y, 49], 'birch_planks')
  s.box([88, y, 48], [94, y + 2, 48], 'white_concrete')
  wallSign(s, 91, y + 1, 49, 'south', ['', 'Patronus AI', '', ''])
  // The office car, with its one button and no display.
  s.box([90, y - 1, 52], [94, y + 3, 56], 'polished_blackstone')
  s.box([91, y, 53], [93, y + 2, OZ1], 'air')
  s.box([91, y + 3, 53], [93, y + 3, 55], 'sea_lantern')
  s.set(OX1 - 1, y - 1, 55, 'polished_blackstone')
  s.clear([91, y, 52], [93, y + 2, 52])
  s.set(94, y + 1, 54, 'smooth_quartz')
  // Desk pods in the open plan, monitors at every seat.
  for (const x of [76, 83]) for (const z of [34, 40]) deskPod(s, x, y, z, 6, { rug: 'gray_carpet' })
  // Glass meeting rooms along the west side, a table and chairs in each;
  // one with a whiteboard wall carrying an abstract chart of bars.
  for (const [z0, z1] of [[OZ0 + 1, OZ0 + 7], [OZ0 + 8, OZ0 + 14]]) {
    s.hollow([OX1 - 8, y, z0], [OX1 - 1, y + 2, z1], { walls: 'glass' })
    s.clear([OX1 - 8, y, z0 + 3], [OX1 - 8, y + 1, z0 + 3])
    s.box([OX1 - 7, y, z0 + 1], [OX1 - 2, y, z1 - 1], 'light_gray_carpet')
    s.box([OX1 - 5, y, z0 + 2], [OX1 - 4, y, z1 - 2], 'spruce_slab_top')
    for (let z = z0 + 2; z <= z1 - 2; z++) { s.set(OX1 - 6, y, z, seat('dark_oak', 'east')); s.set(OX1 - 3, y, z, seat('dark_oak', 'west')) }
  }
  s.box([OX1 - 1, y, OZ0 + 10], [OX1 - 1, y + 1, OZ0 + 12], 'black_concrete')          // the second room's screen
  s.box([OX1 - 1, y, OZ0 + 2], [OX1 - 1, y + 2, OZ0 + 6], 'white_concrete')
  for (const [i, h] of [[0, 1], [1, 2], [2, 2], [3, 3]]) {
    for (let k = 0; k < h; k++) s.set(OX1 - 1, y + k, OZ0 + 2 + i, ['cyan_concrete', 'lime_concrete', 'light_blue_concrete', 'purple_concrete'][i])
  }
  // A screen wall of small simulated worlds, by the desks.
  for (let z = 44; z <= 47; z++) for (let yy = y; yy <= y + 2; yy++) {
    s.set(OX0 + 1, yy, z, hash(1, yy, z) < 0.5 ? 'black_concrete' : (yy === y ? 'lime_concrete' : 'light_blue_concrete'))
  }
  // A picture slot on the east wall facing into the room, between the
  // ends of the two desk rows: an oak frame, sea lanterns either side and
  // the caption under it. The picture (a photo of One Post Street) hangs
  // only while 'patronus_sf' is a row in src/paintings.js.
  s.box([OX0, y, 36], [OX0, y + 2, 40], 'stripped_oak_wood')
  for (const z of [35, 41]) s.set(OX0, y + 2, z, 'sea_lantern')
  paintingSlot(s, { name: 'patronus_sf', w: 3, h: 2, at: [OX0 + 1, y + 1, 37], facing: 'west', sign: [OX0 + 1, y, 38] })
  // Kitchen: a fridge, a quartz counter with the cold brew (a barrel) on it, an island.
  kitchen(s, OX0 + 2, y, OZ1 - 1, 9, 'south')
  lounge(s, 78, y, 47, 4, { back: 'north', cloth: 'cyan' })
  for (const [px, pz] of [[OX0 + 1, OZ0 + 1], [OX0 + 1, OZ1 - 3], [OX1 - 10, OZ1 - 1], [OX1 - 10, OZ0 + 1]]) plant(s, px, y, pz)
}

/* ------------------------------------------------------------ the plaza */

const octD = (x, z) => {
  const dx = Math.abs(x - OCT.x), dz = Math.abs(z - OCT.z)
  return Math.max(dx, dz, (dx + dz) / 1.414)
}

function plaza(s) {
  // The octagonal cut: granite steps in rings down to the first tier, then a
  // second drop to the BART concourse level.
  for (let z = OCT.z - OCT.r1 - 1; z <= OCT.z + OCT.r1 + 1; z++) {
    for (let x = OCT.x - OCT.r1 - 1; x <= OCT.x + OCT.r1 + 1; x++) {
      const d = octD(x, z)
      if (d > OCT.r1 + 0.5) continue
      // The rim sits flush with the plaza. It used to be a slab at y = 0, half
      // a block above the street, which put the top seating step 1.5 below
      // it: more than a jump, so nobody could climb out (Evan, 2026-12-30).
      if (d > OCT.r1 - 0.5) { s.set(x, -1, z, 'polished_andesite'); continue } // rim
      let floor
      if (d > OCT.r2 + 0.5) floor = -1 - Math.min(3, Math.ceil(OCT.r1 - d))         // seating steps
      else floor = -7
      for (let y = floor + 1; y <= 0; y++) s.set(x, y, z, 'air')
      const step = d > OCT.r2 + 0.5
      s.set(x, floor, z, step ? 'polished_granite' : 'polished_deepslate')
      for (let y = Math.max(floor - 2, -7); y < floor; y++) s.set(x, y, z, 'stone')
      if (!step && d > OCT.r2 - 0.5) for (let y = -6; y <= -4; y++) s.set(x, y, z, 'smooth_stone')
      if (!step && d > OCT.r2 - 0.5) s.set(x, -4, z, 'polished_andesite_slab')
    }
  }
  // Clear the lower tier again (the wall pass above wrote its rim).
  for (let z = OCT.z - OCT.r2; z <= OCT.z + OCT.r2; z++) for (let x = OCT.x - OCT.r2; x <= OCT.x + OCT.r2; x++) {
    if (octD(x, z) <= OCT.r2 - 0.5) for (let y = -6; y <= -4; y++) s.set(x, y, z, 'air')
  }
  // A stair out of the pit. The pit floor is three below the first tier and
  // the ring wall round it two and a half, so without this a player who
  // drops in (adventure mode: no blocks, no flying) never gets out. Three
  // wide, one block a step, open sky above: pit -> first tier -> seating
  // steps (one apart) -> the rim, flush with the plaza.
  for (let dx = -1; dx <= 1; dx++) {
    const x = OCT.x + dx
    s.box([x, -6, OCT.z - 1], [x, -6, OCT.z - 1], 'polished_granite')
    s.box([x, -6, OCT.z - 2], [x, -5, OCT.z - 2], 'polished_granite')
    s.box([x, -6, OCT.z - 3], [x, -4, OCT.z - 3], 'polished_granite')
    s.box([x, -6, OCT.z - 4], [x, -4, OCT.z - 4], 'polished_granite')
    s.box([x, -3, OCT.z - 4], [x, 0, OCT.z - 1], 'air')
  }
  // A passage south to the station, and the BART disc over it.
  s.clear([OCT.x - 1, -6, OCT.z + OCT.r2 - 1], [OCT.x + 1, -4, OCT.z + OCT.r2 + 2])
  s.box([OCT.x - 2, -7, OCT.z + OCT.r2 + 3], [OCT.x + 2, -3, OCT.z + OCT.r2 + 3], 'smooth_stone')
  s.box([OCT.x - 1, -6, OCT.z + OCT.r2 + 3], [OCT.x + 1, -4, OCT.z + OCT.r2 + 3], 'black_concrete')
  s.box([OCT.x - 1, -6, OCT.z + OCT.r2 + 2], [OCT.x + 1, -6, OCT.z + OCT.r2 + 2], 'polished_deepslate')
  s.set(OCT.x, -3, OCT.z + OCT.r2 + 2, 'blue_concrete')
  // Lights in the concourse.
  s.set(OCT.x - 3, -6, OCT.z, 'sea_lantern'); s.set(OCT.x + 3, -6, OCT.z, 'sea_lantern')
  // London planes round the octagon, and along Market.
  for (const [x, z] of [[47, 28], [65, 28], [66, 43], [47, 44], [56, 25], [60, 46]]) {
    if (t(x, z) > 2) tree(s, x, z, { log: 'birch_log', leaves: 'oak_leaves' })
  }
  // Plaza lights: low dark posts with cool heads round the octagon's rim.
  for (const [x, z] of [[46, 34], [66, 34], [49, 27], [63, 27], [50, 40], [62, 39]]) {
    streetLamp(s, x, z, { post: 'polished_blackstone_wall', head: 'sea_lantern', h: 3 })
  }
  // Two low glass storefronts along the plaza's Post edge. Glass on the
  // street face AND the ends, a thin slab roof: they used to be a solid
  // blackstone wall on the Post side, which read as a dark slab standing
  // right in front of the tower on arrival.
  for (const [x0, x1] of [[40, 50], [55, 66]]) {
    s.box([x0, 0, 24], [x1, 3, 25], 'glass')
    s.box([x0 + 1, 0, 24], [x1 - 1, 3, 24], 'air')
    s.box([x0, 0, 24], [x1, 3, 24], 'glass')
    s.box([x0, 4, 24], [x1, 4, 25], 'smooth_stone_slab')
    for (let x = x0; x <= x1; x += 5) s.pillar(x, 24, 0, 3, P.pierAlt)
  }
}

/* -------------------------------------------------------------- context */

/** A streetcar on Market, along the diagonal: green and cream. */
function streetcar(s, x0, z0) {
  for (let i = 0; i < 12; i++) {
    const x = x0 + i, z = z0 + i
    for (const [dx, dz] of [[0, 0], [1, 0], [0, -1]]) {
      const cx = x + dx, cz = z + dz
      s.set(cx, 0, cz, 'green_concrete')
      s.set(cx, 1, cz, i === 0 || i === 11 ? 'lime_concrete' : 'glass')
      s.set(cx, 2, cz, 'white_concrete')
      s.set(cx, 3, cz, 'green_concrete')
    }
  }
  s.pillar(x0 + 6, z0 + 6, 4, 5, 'polished_deepslate')
}

function context(s) {
  // The neighbours and the skyline are closed volumes now, built by
  // sf-city.js in full plot coordinates (see build below).
  // Streetcars on Market, lamps and trees on its north sidewalk.
  streetcar(s, 40, 23 + 18 + 4)
  for (let i = -5; i < 14; i++) {
    const x = 36 + i * 10, z = LOT_Z + (x - LOT_X) + 4
    if (z >= FULL.d - PAD.z - 2 || z < 2 - PAD.z || x < 2 - PAD.x || x >= FULL.w - PAD.x - 2) continue
    if (i % 2) tree(s, x, z, { log: 'birch_log', leaves: 'oak_leaves' })
    else { s.pillar(x, z, 0, 6, 'polished_deepslate'); s.set(x, 7, z, 'glowstone') }
  }
  // The same posts down both Post St. sidewalks, so the arrival walk is lit.
  for (const [x, z] of [[36, 9], [52, 9], [68, 9], [84, 9], [100, 9], [36, 22], [52, 22], [68, 22],
    [84, 22], [100, 22], [29, 26], [29, 9]]) {
    s.pillar(x, z, 0, 6, 'polished_deepslate'); s.set(x, 7, z, 'glowstone')
  }
}

/* ---------------------------------------------------------------- build */

export function build(s, { towerH = 88 } = {}) {
  const lot = s.at(PAD.x, 0, PAD.z, 'patronus-sf/lot')
  ground(lot)
  buildCity(s)
  context(lot)
  plaza(lot)
  tower(lot, towerH)
  lobby(lot)
  office(lot)
  lookout(s)
}
