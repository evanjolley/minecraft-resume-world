/*
 * HARVARD'S NEIGHBOURS: Memorial Hall and Holworthy Hall, drawn as full
 * closed volumes so they hold up from every side of the plaza.
 *
 * Research and sources: docs/pois/harvard.md, "Neighbours and skyline".
 *
 * MEMORIAL HALL (Ware and Van Brunt, 1870-77, High Victorian Gothic). OSM way
 * 29530473 puts it 17 to 113 m east of the Science Center's centroid and 15 to
 * 79 m south of it, 24 m to the roof ridge; Wikipedia gives 305 x 113 ft, a
 * tower of 190 ft, red-orange brick and a steep slate roof in pale blue, light
 * brown and red-orange stripes, and three parts: Annenberg Hall (the long
 * dining hall, west), the Memorial Transept with the tower over it, and
 * Sanders Theatre (east, the polygonal end in the OSM outline). Engine +x is
 * WEST, so Annenberg sits at high x and Sanders at low x.
 *
 * HOLWORTHY HALL (1812). OSM way 29791196: 45 x 21 m, four levels, hipped
 * roof, at the north edge of Harvard Yard just south of the plaza.
 */
import { cellHash } from '../night.js'
import { stairwell, storey, pendants, portraits, fireplace, stair, door, hang } from './harvard-rooms.js'

const BRICK = 'bricks'
const LAMP = 'sea_lantern'
const LIT = 'shroomlight'
/* "pale blue, light brown and red-orange stripes", bottom to top. */
const SLATE = ['light_blue_terracotta', 'light_blue_terracotta', 'terracotta', 'light_blue_terracotta',
  'light_blue_terracotta', 'orange_terracotta']
const slate = (y) => SLATE[y % SLATE.length]
const STAINED = ['yellow_stained_glass', 'orange_stained_glass', 'blue_stained_glass', 'red_stained_glass', 'purple_stained_glass']

/* Plot coordinates. Annenberg, transept, tower, Sanders. */
const NAVE = { x0: 66, x1: 101, z0: 85, z1: 109, eave: 14 }
const TRANS = { x0: 49, x1: 65, z0: 70, z1: 124, eave: 15 }
const TOWER = { x0: 53, x1: 61, z0: 93, z1: 101, top: 40 }
const SANDERS = { cx: 31, cz: 97, R: 21, x1: 48, eave: 15 }

export function memorialHall(p) {
  nave(p)
  transept(p)
  sanders(p)
  tower(p)
  memorialInside(p)
}

/** A closed brick box: floor, walls, a ceiling slab at the eaves. */
function shell(p, x0, x1, z0, z1, eave) {
  p.rect([x0, z0], [x1, z1], -1, 'polished_granite')
  p.hollow([x0, 0, z0], [x1, eave, z1], { walls: BRICK, ceiling: BRICK, inside: 'air' })
}

/** A pointed lancet, `w` wide (odd), glass from y0 to y1 with a point above. */
function lancet(p, put, a, y0, y1, w, glass) {
  const h = (w - 1) >> 1
  for (let d = -h; d <= h; d++) for (let y = y0; y <= y1; y++) put(a + d, y, glass)
  for (let k = 1; k <= h; k++) for (let d = -h + k; d <= h - k; d++) put(a + d, y1 + k, glass)
  put(a, y1 + h + 1, glass)
}

/** Stepped gable roof, solid, with the ridge along `axis`, striped slate. */
function gable(p, x0, x1, z0, z1, y, axis) {
  const [lo, hi] = axis === 'x' ? [z0, z1] : [x0, x1]
  for (let i = 0; lo + i <= hi - i; i++) {
    const k = slate(i)
    if (axis === 'x') p.box([x0, y + i, lo + i], [x1, y + i, hi - i], k)
    else p.box([lo + i, y + i, z0], [hi - i, y + i, z1], k)
  }
  // overhanging eaves course
  if (axis === 'x') { p.box([x0, y - 1, lo - 1], [x1, y - 1, lo - 1], 'brick_slab_top'); p.box([x0, y - 1, hi + 1], [x1, y - 1, hi + 1], 'brick_slab_top') }
  else { p.box([lo - 1, y - 1, z0], [lo - 1, y - 1, z1], 'brick_slab_top'); p.box([hi + 1, y - 1, z0], [hi + 1, y - 1, z1], 'brick_slab_top') }
}

/** Fill a gable end's triangle with brick (the roof steps over it). */
function gableEnd(p, axis, at, lo, hi, y) {
  for (let i = 0; lo + i <= hi - i; i++) {
    if (axis === 'x') p.box([at, y + i, lo + i], [at, y + i, hi - i], BRICK)
    else p.box([lo + i, y + i, at], [hi - i, y + i, at], BRICK)
  }
}

function nave(p) {
  const { x0, x1, z0, z1, eave } = NAVE
  shell(p, x0, x1, z0, z1, eave)
  gable(p, x0, x1, z0, z1, eave + 1, 'x')
  gableEnd(p, 'x', x1, z0, z1, eave + 1)
  // brick plinth course
  p.box([x0, 0, z0 - 1], [x1, 0, z0 - 1], 'stone_bricks'); p.box([x0, 0, z1 + 1], [x1, 0, z1 + 1], 'stone_bricks')
  // the long sides: buttress, lancet, buttress
  for (const [z, out] of [[z0, -1], [z1, 1]]) {
    for (let x = x1 - 2; x >= x0 + 2; x -= 5) {
      p.box([x, 0, z + out], [x, eave - 2, z + out], BRICK)
      p.set(x, eave - 1, z + out, 'brick_slab')
      const a = x - 2
      if (a - 1 <= x0) continue
      const glass = STAINED[Math.floor(cellHash(a, 0, z, 3) * STAINED.length)]
      lancet(p, (aa, y, k) => p.set(aa, y, z, k), a, 4, 10, 3, glass)
      p.box([a - 1, 3, z + out], [a + 1, 3, z + out], 'stone_brick_slab')
      // a light inside some windows: the hall at night, through stained glass
      if (cellHash(a, 1, z, 9) < 0.55) hang(p, a, 7, z - out, eave)
      // a low window to the commons below the hall
      p.set(a, 1, z, 'glass')
    }
  }
  // the west front: a great window over the door
  lancet(p, (a, y, k) => p.set(x1, y, a, k), (z0 + z1) >> 1, 5, 14, 7, 'yellow_stained_glass')
  for (let z = ((z0 + z1) >> 1) - 3; z <= ((z0 + z1) >> 1) + 3; z += 2) p.box([x1, 5, z], [x1, 13, z], 'stone_bricks')
  porch(p, 'x', x1, (z0 + z1) >> 1, 1)
  p.set(x1 - 1, 9, (z0 + z1) >> 1, LIT)
}

/** A pointed doorway with a light over it, on a wall at `at`, facing `out`. */
function porch(p, axis, at, mid, out) {
  const put = (a, y, k) => axis === 'x' ? p.set(at, y, a, k) : p.set(a, y, at, k)
  for (let d = -1; d <= 1; d++) for (let y = 0; y <= 2; y++) put(mid + d, y, 'air')
  put(mid, 3, 'air')
  for (let y = 0; y <= 4; y++) { put(mid - 2, y, 'stone_bricks'); put(mid + 2, y, 'stone_bricks') }
  put(mid - 1, 3, 'stone_bricks'); put(mid + 1, 3, 'stone_bricks'); put(mid, 4, 'stone_bricks')
  put(mid, 5, LAMP)
  // a granite step outside
  for (let d = -2; d <= 2; d++) axis === 'x' ? p.set(at + out, -1, mid + d, 'polished_granite') : p.set(mid + d, -1, at + out, 'polished_granite')
}

function transept(p) {
  const { x0, x1, z0, z1, eave } = TRANS
  shell(p, x0, x1, z0, z1, eave)
  gable(p, x0, x1, z0, z1, eave + 1, 'z')
  gableEnd(p, 'z', z0, x0, x1, eave + 1)
  gableEnd(p, 'z', z1, x0, x1, eave + 1)
  const mid = (x0 + x1) >> 1
  for (const [z, out] of [[z0, -1], [z1, 1]]) {
    lancet(p, (a, y, k) => p.set(a, y, z, k), mid, 6, 15, 5, 'blue_stained_glass')
    porch(p, 'z', z, mid, out)
    p.set(mid, 10, z - out, LIT)
    // corner buttresses
    for (const x of [x0, x1]) p.box([x, 0, z + out], [x, eave, z + out], BRICK)
  }
  // the side walls clear of the nave and Sanders: lancets
  for (const [x, out] of [[x0, -1], [x1, 1]]) {
    for (const z of [74, 79, 115, 120]) {
      lancet(p, (a, y, k) => p.set(x, y, a, k), z, 4, 10, 3, STAINED[(z + x) % STAINED.length])
      if (cellHash(x, 2, z, 4) < 0.6) hang(p, x - out, 7, z, eave)
    }
  }
}

/** Half an octagon east of cx, a rectangle from cx to the transept. */
function sandersInside(x, z, r) {
  const { cx, cz, x1 } = SANDERS
  const dz = Math.abs(z - cz)
  if (dz > r) return false
  if (x >= cx) return x <= x1
  const dx = cx - x
  return dx <= r && dx + dz <= r * 1.414
}

function sanders(p) {
  const { cx, cz, R, x1, eave } = SANDERS
  const inside = sandersInside
  for (let x = cx - R; x <= x1; x++) {
    for (let z = cz - R; z <= cz + R; z++) {
      if (!inside(x, z, R)) continue
      p.set(x, -1, z, 'polished_granite')
      const edge = !inside(x - 1, z, R) || !inside(x + 1, z, R) || !inside(x, z - 1, R) || !inside(x, z + 1, R)
      if (edge) {
        for (let y = 0; y <= eave; y++) {
          const win = x < cx && y >= 4 && y <= 11 && ((x + z) % 5 === 0 || (x + z) % 5 === 1) && y !== 8
          p.set(x, y, z, win ? STAINED[(x * 3 + z) % STAINED.length] : (y === 0 ? 'stone_bricks' : BRICK))
        }
      } else {
        p.box([x, 0, z], [x, eave - 1, z], 'air')
        p.set(x, eave, z, BRICK)
        // lights inside the drum, near the walls, for the windows at night
        if (x < cx && (x + z) % 5 === 0 && cellHash(x, 3, z, 2) < 0.5 && (!inside(x - 2, z, R) || !inside(x, z - 2, R) || !inside(x, z + 2, R))) hang(p, x, 7, z, eave)
      }
    }
  }
  // the roof: polygon layers drawing in two a course, then a ventilator lantern
  let y = eave + 1, r = R
  for (; r > 2; r -= 2, y++) {
    for (let x = cx - r; x <= x1; x++) for (let z = cz - r; z <= cz + r; z++) {
      if (!inside(x, z, r)) continue
      p.set(x, y, z, slate(y))
    }
  }
  p.box([cx - 2, y, cz - 2], [cx + 2, y + 2, cz + 2], 'light_blue_terracotta')
  p.box([cx - 1, y + 1, cz - 1], [cx + 1, y + 1, cz + 1], LAMP)
  p.box([cx - 2, y + 3, cz - 2], [cx + 2, y + 3, cz + 2], 'orange_terracotta')
  p.set(cx, y + 4, cz, 'iron_bars')
}

function tower(p) {
  const { x0, x1, z0, z1, top } = TOWER
  const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1
  p.box([x0, TRANS.eave, z0], [x1, top, z1], BRICK)
  p.box([x0 + 1, TRANS.eave + 1, z0 + 1], [x1 - 1, top - 1, z1 - 1], 'air')
  // corner buttresses running up the shaft
  for (const x of [x0 - 1, x1 + 1]) for (const z of [z0 - 1, z1 + 1]) p.box([x, TRANS.eave + 6, z], [x, top + 2, z], BRICK)
  // stone bands
  for (const y of [28, 34, top]) p.box([x0, y, z0], [x1, y, z1], 'stone_bricks')
  // belfry: tall louvred openings on each face, lit at night from inside
  for (const [axis, at, inward] of [['x', z0, 1], ['x', z1, -1], ['z', x0, 1], ['z', x1, -1]]) {
    for (const d of [-2, 2]) for (let y = 29; y <= 33; y++) {
      const a = (axis === 'x' ? cx : cz) + d
      axis === 'x' ? p.set(a, y, at, 'iron_bars') : p.set(at, y, a, 'iron_bars')
    }
    // clock face (four-faced clock, 1897): white with a dark centre
    for (let d = -1; d <= 1; d++) for (let y = 35; y <= 37; y++) {
      const a = (axis === 'x' ? cx : cz) + d
      const k = d === 0 && y === 36 ? 'black_concrete' : 'white_concrete'
      axis === 'x' ? p.set(a, y, at, k) : p.set(at, y, a, k)
    }
    const a = axis === 'x' ? cx : cz
    axis === 'x' ? p.set(a, 36, at + inward, LAMP) : p.set(at + inward, 36, a, LAMP)
    // the lancet slots of the shaft
    for (let y = 18; y <= 25; y++) axis === 'x' ? p.set(cx, y, at, 'gray_stained_glass') : p.set(at, y, cz, 'gray_stained_glass')
  }
  p.set(cx, 31, cz, LAMP)
  // spire: a striped pyramid drawing in one a course, pinnacles at the corners
  let y = top + 1
  for (let r = 5; r >= 0; r--, y += 2) {
    p.box([cx - r, y, cz - r], [cx + r, y + 1, cz + r], slate(y))
  }
  p.box([cx, y, cz], [cx, y + 2, cz], 'gold_block')
  for (const x of [x0 - 1, x1 + 1]) for (const z of [z0 - 1, z1 + 1]) {
    p.box([x, top + 3, z], [x, top + 6, z], 'stone_bricks')
    p.set(x, top + 7, z, 'stone_brick_wall')
  }
}

/* ---------------------------------------------------------------------- */

/**
 * Holworthy Hall in the Science Center's frame (sc): 45 x 21 m on plan, four
 * storeys, hipped roof (OSM). Its long face is on the Yard side; the plaza
 * side shows its back. Moved 10 m south of its OSM spot to clear the fence.
 */
export function holworthy(s) {
  const x0 = 102, x1 = 146, z0 = 152, z1 = 172, H = 16
  s.rect([x0, z0], [x1, z1], -1, 'spruce_planks')
  s.hollow([x0, 0, z0], [x1, H, z1], { walls: BRICK, ceiling: BRICK, inside: 'air' })
  for (const y of [4, 8, 12]) s.box([x0 + 1, y, z0 + 1], [x1 - 1, y, z1 - 1], 'spruce_planks')
  s.box([x0, 0, z0], [x1, 0, z0], 'stone_bricks'); s.box([x0, 0, z1], [x1, 0, z1], 'stone_bricks')
  // window grid: one wide, two tall, a stone lintel over each
  const win = (put, a, y, inner) => {
    put(a, y, 'glass'); put(a, y + 1, 'glass'); put(a, y + 2, 'smooth_stone')
    if (cellHash(a, y, inner, 6) < 0.3) inner(a, y)
  }
  for (const [z, inw] of [[z0, 1], [z1, -1]])
    for (let x = x0 + 2; x <= x1 - 2; x += 3) for (const y of [1, 5, 9, 13])
      win((a, yy, k) => s.set(a, yy, z, k), x, y, (a, yy) => s.set(a, yy, z + inw, LIT))
  for (const [x, inw] of [[x0, 1], [x1, -1]])
    for (let z = z0 + 4; z <= z1 - 4; z += 4) for (const y of [1, 5, 9, 13])
      win((a, yy, k) => s.set(x, yy, a, k), z, y, (a, yy) => s.set(x + inw, yy, a, LIT))
  // three entries on the Yard (south) side, with granite steps and a lamp
  for (const x of [112, 124, 136]) {
    s.box([x, 0, z1], [x, 2, z1], 'air')
    s.set(x, 2, z1, 'dark_oak_planks')
    s.box([x - 1, 0, z1], [x - 1, 2, z1], 'smooth_stone'); s.box([x + 1, 0, z1], [x + 1, 2, z1], 'smooth_stone')
    s.set(x, 3, z1, LAMP)
    s.box([x - 1, -1, z1 + 1], [x + 1, -1, z1 + 1], 'polished_granite')
  }
  // cornice
  s.box([x0 - 1, H, z0 - 1], [x1 + 1, H, z0 - 1], 'smooth_stone_slab'); s.box([x0 - 1, H, z1 + 1], [x1 + 1, H, z1 + 1], 'smooth_stone_slab')
  s.box([x0 - 1, H, z0], [x0 - 1, H, z1], 'smooth_stone_slab'); s.box([x1 + 1, H, z0], [x1 + 1, H, z1], 'smooth_stone_slab')
  // hipped roof in slate, solid
  for (let i = 0; z0 + i <= z1 - i; i++) s.box([x0 + i, H + 1 + i, z0 + i], [x1 - i, H + 1 + i, z1 - i], 'deepslate_tiles')
  // chimneys
  for (const x of [108, 140]) s.box([x, H + 1, 160], [x + 1, H + 12, 163], BRICK)
  // inside: a common room on the ground floor, suites of dorm rooms above
  const ys = [0, 5, 9, 13], ceils = [4, 8, 12, H]
  const keep = [stairwell(s, x0 + 3, z0 + 5, ys, { fam: 'spruce' }), ...[112, 124, 136].map(x => ({ x0: x - 2, x1: x + 2, z0: z1 - 3, z1: z1 - 1 }))]
  const r = { x0: x0 + 1, x1: x1 - 1, z0: z0 + 1, z1: z1 - 1 }
  ys.forEach((y, k) => storey(s, r, y, ceils[k], k ? 'dorm' : 'common', { keep, wood: 'dark_oak' }))
  fireplace(s, 118, 0, z0 + 1, 'x'); fireplace(s, 130, 0, z0 + 1, 'x')
}

/* ---------------------------------------------------------------------- */
/* Inside Memorial Hall                                                    */
/* ---------------------------------------------------------------------- */

const SANDERS_STAGE = { x: 47, z: 97 }
/** Sanders' tiers: one block up every three out from the stage, five at most. */
const tier = (/** @type {number} */ x, /** @type {number} */ z) => Math.max(0, Math.min(4, Math.floor((Math.hypot(x - SANDERS_STAGE.x, z - SANDERS_STAGE.z) - 6) / 3)))

function memorialInside(p) {
  const mz = 97
  // doors from the transept into Annenberg and into Sanders
  door(p, [NAVE.x0 - 1, 0, mz - 1], [NAVE.x0, 0, mz + 1])
  door(p, [SANDERS.x1, 0, mz - 1], [TRANS.x0, 0, mz + 1])
  annenberg(p)
  memorialTransept(p)
  sandersSeats(p)
  towerStair(p)
}

/**
 * Annenberg: a dark wood floor, panelling up to the glass, long tables and
 * benches either side of a red runner, portraits, wrought-iron chandeliers.
 */
function annenberg(p) {
  const { x0, x1, z0, z1, eave } = NAVE, mz = (z0 + z1) >> 1
  p.box([x0 + 1, -1, z0 + 1], [x1 - 1, -1, z1 - 1], 'dark_oak_planks')
  for (const z of [z0 + 1, z1 - 1]) for (let x = x0 + 1; x <= x1 - 1; x++) {
    p.box([x, 0, z], [x, 2, z], 'dark_oak_planks')
    p.set(x, 3, z, 'dark_oak_slab')
  }
  p.box([x0 + 1, 0, mz], [x1 - 1, 0, mz], 'red_carpet')
  const aisle = { x0, x1, z0: mz - 1, z1: mz + 1 }
  const ends = [{ x0: x0 + 1, x1: x0 + 3, z0, z1 }, { x0: x1 - 3, x1: x1 - 1, z0, z1 }]
  storey(p, { x0: x0 + 1, x1: x1 - 1, z0: z0 + 2, z1: z1 - 2 }, 0, eave, 'dining', { keep: [aisle, ...ends], wood: 'dark_oak', lamps: false })
  const cells = []
  for (let x = x1 - 2; x >= x0 + 4; x -= 5) cells.push(x)
  portraits(p, cells.map(x => [x, z0 + 2]), 4, 'south')
  portraits(p, cells.map(x => [x, z1 - 2]), 4, 'north', cells.length)
  for (let x = x0 + 4; x <= x1 - 4; x += 5) for (const z of [mz - 7, mz, mz + 7]) chandelier(p, x, z, 3, eave)
}

/** A cross of iron arms on a chain, a lantern under each arm. */
function chandelier(p, x, z, y, ceil) {
  p.box([x, y + 2, z], [x, ceil - 1, z], 'iron_bars')
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { p.set(x + dx, y + 1, z + dz, 'iron_bars'); p.set(x + dx, y, z + dz, 'lantern_hanging') }
  p.set(x, y + 1, z, 'iron_bars')
}

/** The Memorial Transept: a runner between the porches, benches on the walls, lamps. */
function memorialTransept(p) {
  const { x0, x1, z0, z1, eave } = TRANS, mx = (x0 + x1) >> 1
  p.box([mx - 1, 0, z0 + 1], [mx + 1, 0, z1 - 1], 'red_carpet')
  for (let z = z0 + 3; z <= z1 - 3; z += 2) {
    if (Math.abs(z - 97) <= 2) continue
    p.set(x0 + 1, 0, z, stair('dark_oak', 'west')); p.set(x1 - 1, 0, z, stair('dark_oak', 'east'))
  }
  for (const z of [z0 + 2, z1 - 2]) for (const x of [x0 + 2, x1 - 2]) p.set(x, 0, z, 'barrel')
  pendants(p, { x0: x0 + 1, x1: x1 - 1, z0: z0 + 1, z1: z1 - 1 }, eave)
}

/** Sanders Theatre: a stage by the transept, curved tiers of seats facing it. */
function sandersSeats(p) {
  const { cx, cz, R, x1, eave } = SANDERS, { x: sx, z: sz } = SANDERS_STAGE
  for (let x = cx - R + 1; x < x1; x++) for (let z = cz - R + 1; z < cz + R; z++) {
    const d = Math.hypot(x - sx, z - sz)
    if (!sandersInside(x, z, R - 1)) continue
    const h = tier(x, z)
    if (d < 6) { p.set(x, -1, z, 'spruce_planks'); continue }
    if (h) p.box([x, 0, z], [x, h - 1, z], 'dark_oak_planks')
    if (Math.abs(z - sz) <= 1) { p.set(x, h, z, 'red_carpet'); continue }
    if (Math.floor(d) % 3 !== 2) {
      const dx = x - sx, dz = z - sz
      p.set(x, h, z, stair('spruce', Math.abs(dx) > Math.abs(dz) ? (dx < 0 ? 'west' : 'east') : (dz < 0 ? 'north' : 'south')))
    }
  }
  pendants(p, { x0: cx - R + 2, x1: x1 - 1, z0: cz - R + 2, z1: cz + R - 2 }, eave, tier)
}

/** A square spiral up the tower's inside from the transept floor to the clock room. */
function towerStair(p) {
  const { x0, x1, z0, z1 } = TOWER
  const ring = []
  for (let z = z0 + 1; z < z1 - 1; z++) ring.push([x0 + 1, z, 'south'])
  for (let x = x0 + 1; x < x1 - 1; x++) ring.push([x, z1 - 1, 'east'])
  for (let z = z1 - 1; z > z0 + 1; z--) ring.push([x1 - 1, z, 'north'])
  for (let x = x1 - 1; x > x0 + 1; x--) ring.push([x, z0 + 1, 'west'])
  for (let i = 0; i <= 34; i++) {
    const [x, z, f] = ring[i % ring.length]
    p.set(x, i, z, stair('stone_brick', f))
    p.clear([x, i + 1, z], [x, i + 3, z])
  }
  const cx = (x0 + x1) >> 1, cz = (z0 + z1) >> 1
  hang(p, cx, 18, cz, 28)
  p.set(cx, 38, cz + 3, LAMP)
  for (const [x, z] of [[x1 - 2, z0 + 2], [x0 + 2, z0 + 2], [x1 - 2, z0 + 3]]) p.set(x, 35, z, 'barrel')
  p.box([cx - 1, 35, cz - 1], [cx + 1, 35, cz + 1], 'brown_carpet')
}
