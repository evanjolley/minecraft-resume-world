/*
 * BILIBILI: THE VIEW ACROSS THE HUANGPU, and a nod to the Great Wall.
 *
 * Research: docs/pois/bilibili-additions.md. Bilibili is based in Shanghai,
 * so the studio set now stands on the Bund, looking east over the river at
 * Lujiazui. This file draws everything outside the old 90 x 80 set, in FULL
 * plot coordinates (bilibili.js shifts the old set by PAD).
 *
 * COMPASS (src/debugScreen.js): +x is WEST, -z is NORTH. So east, across the
 * river, is low x, and the north-west horizon is high x, low z.
 *
 * Seen from the promenade looking east, left to right is north to south:
 * the Oriental Pearl, Jin Mao, the SWFC just behind it, then the Shanghai
 * Tower. That order is the thing kept; the spacing is hand-compressed.
 *
 * SCALES (all stated, nothing measured on site):
 *   Pudong towers  height x 0.138 (632 m -> 87 blocks), plans about 1.4x that
 *                  so the silhouettes read at 100 blocks. 87 and not the 92 the
 *                  ceiling allows: noa adds chunks inside a SPHERE of 4 chunks
 *                  (main.js chunkAddDistance), so from the arrival, 3 chunks
 *                  away, anything at local y 88+ (4 chunks up) never loads.
 *                  For the same reason every icon sits within one chunk row
 *                  (north or south) of the arrival's (spec 194).
 *   Great Wall     a collage piece. Mutianyu's real ridge profile and wall
 *                  section, but it is about 1,110 km NNW of Shanghai. Only the
 *                  bearing is true. Nothing here says it is in Shanghai.
 */
import { hang } from './interiors.js'
import { volume, WARM_ONLY } from '../city.js'
import { cellHash } from '../night.js'

/* Bands, west to east in plot x (PAD.x = 56 puts the old set at x 56..145). */
export const PROM = { x0: 44, x1: 50, top: 2, z0: 10, z1: 112 }    // standing at y = 3
export const RIVER = { x0: 28, x1: 42 }
/* The four icons, plot coordinates of their centres. */
export const TOWERS = {
  pearl: { x: 18, z: 40, h: 64 },
  jinmao: { x: 16, z: 60, h: 58 },
  swfc: { x: 6, z: 77, h: 68 },                               // set back, as it stands behind Jin Mao
  shanghai: { x: 17, z: 96, h: 87 },
}
/* The seven fillers (OSM heights x 0.145). */
export const FILLERS = [
/* Not to scale or true position (Evan: composition first). They flank the
 * four icons or stand low behind the gaps, so every icon keeps a clear
 * silhouette from the promenade and the arrival. */
  { name: 'two-ifc', box: [18, 18, 24, 24], h: 36 },
  { name: 'icbc', box: [1, 48, 7, 54], h: 35 },
  { name: 'hsbc-pudong', box: [0, 62, 5, 67], h: 34 },
  { name: 'taiping', box: [0, 86, 5, 91], h: 33 },
  { name: 'riviera-twinstar', box: [0, 106, 6, 112], h: 30 },
  { name: '21st-century', box: [20, 6, 26, 12], h: 29 },
  { name: 'oriental-financial', box: [6, 8, 13, 15], h: 28 },
]
/* The Great Wall's path: z 4..70 on the NW, x wandering round 170. */
export const WALL = { z0: 4, z1: 70, cx: 170 }

export const registry = []

export function buildSkyline(s) {
  registry.length = 0
  river(s)
  promenade(s)
  pudongGround(s)
  pearl(s)
  shanghaiTower(s)
  swfc(s)
  for (const f of FILLERS) filler(s, f)
  jinMao(s)
  greatWall(s)
}

/* ------------------------------------------------------------ the river */

function river(s) {
  const { x0, x1 } = RIVER
  for (let z = 0; z <= 115; z++) {
    for (let x = x0; x <= x1; x++) {
      s.set(x, -4, z, (x + z) % 5 ? 'gravel' : 'stone')
      for (let y = -3; y <= -1; y++) s.set(x, y, z, 'water')
    }
    // stone banks, the Pudong one flush with the ground
    for (let y = -4; y <= -1; y++) s.set(x0 - 1, y, z, 'stone_bricks')
    for (let y = -4; y <= -2; y++) s.set(x1 + 1, y, z, 'stone_bricks')
  }
}

/* --------------------------------------------- the Bund promenade (raised) */

function promenade(s) {
  const { x0, x1, top, z0, z1 } = PROM
  for (let z = z0; z <= z1; z++) {
    // the levee: river face of stone brick, a granite deck three up
    for (let x = x0 - 1; x <= x1; x++) s.box([x, -1, z], [x, top, z], x === x0 - 1 ? 'stone_bricks' : 'polished_andesite')
    for (let x = x0; x <= x1; x++) s.set(x, top, z, (x + z) % 7 === 0 ? 'polished_diorite' : 'polished_granite')
    s.set(x0 - 1, top + 1, z, 'iron_bars')                       // the rail on the river side
    // warm uplights in the paving, the floodlit Bund (sparse)
    if (z % 8 === 4) s.set(x1 - 1, top, z, 'ochre_froglight')
  }
  // end caps so the deck is a closed levee, and the landward face
  for (let z = z0; z <= z1; z++) s.set(x1, top + 1, z, z % 4 === 0 ? 'polished_granite' : 'air')
  // lamp posts along the river rail
  for (let z = z0 + 4; z <= z1; z += 12) {
    s.pillar(x0, z, top + 1, top + 3, 'polished_blackstone')
    s.set(x0, top + 4, z, 'lantern')
  }
  // three flights up from the street, half a block a step (slab, block)
  for (const zc of [32, 58, 86]) {                          // clear of the old set at x 51..56
    for (let i = 0; i < 6; i++) {
      const x = x1 + 6 - i                                        // climbs toward -x
      const h = (i + 1) / 2
      const full = Math.floor(h) - 1
      for (let z = zc - 2; z <= zc + 2; z++) {
        if (full >= 0) s.box([x, 0, z], [x, full, z], 'polished_andesite')
        if (h % 1) s.set(x, full + 1, z, 'polished_andesite_slab')
      }
    }
    for (let z = zc - 2; z <= zc + 2; z++) s.set(x1, top + 1, z, 'air')
  }
}

function pudongGround(s) {
  for (let z = 0; z <= 115; z++) {
    for (let x = 0; x < RIVER.x0 - 1; x++) {
      s.set(x, -1, z, x >= RIVER.x0 - 4 ? 'polished_granite' : (x * 7 + z * 3) % 11 ? 'smooth_stone' : 'gray_concrete')
    }
  }
}

/* ------------------------------------------------------- shape helpers */

function sphere(s, cx, cy, cz, r, { shell, band, core, lamp, salt = 1 }) {
  const R = Math.ceil(r)
  const inS = (dx, dy, dz) => dx * dx + dy * dy + dz * dz <= r * r + 0.3
  for (let dy = -R; dy <= R; dy++) for (let dz = -R; dz <= R; dz++) for (let dx = -R; dx <= R; dx++) {
    if (!inS(dx, dy, dz)) continue
    const out = !inS(dx + 1, dy, dz) || !inS(dx - 1, dy, dz) || !inS(dx, dy + 1, dz) || !inS(dx, dy - 1, dz)
      || !inS(dx, dy, dz + 1) || !inS(dx, dy, dz - 1)
    const x = cx + dx, y = cy + dy, z = cz + dz
    if (out) { s.set(x, y, z, band && dy % 3 === 0 ? band : shell); continue }
    // the cell just behind the glass: a few glow pink at night
    const second = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]
      .some(([a, b, c]) => !inS(dx + 2 * a, dy + 2 * b, dz + 2 * c))
    s.set(x, y, z, second && lamp && dy % 3 && cellHash(x >> 1, y, z >> 1, salt) < 0.14 ? lamp : core)
  }
}

/** A thick straight line between two points, a 2 x 2 brush. */
function strut(s, a, b, key, w = 2) {
  const n = Math.ceil(Math.max(Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1]), Math.abs(b[2] - a[2])) * 2)
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const x = Math.round(a[0] + (b[0] - a[0]) * t), y = Math.round(a[1] + (b[1] - a[1]) * t), z = Math.round(a[2] + (b[2] - a[2]) * t)
    for (let dx = 0; dx < w; dx++) for (let dz = 0; dz < w; dz++) s.set(x + dx, y, z + dz, key)
  }
}

/* --------------------------------------------- 1. the Oriental Pearl */

function pearl(s) {
  const { x: cx, z: cz } = TOWERS.pearl
  const pink = { shell: 'magenta_stained_glass', band: 'magenta_concrete', core: 'pink_concrete', lamp: 'pearlescent_froglight' }
  // three columns on a triangle, ground to the upper sphere
  const cols = [90, 210, 330].map((a) => [cx + Math.round(3 * Math.cos(a * Math.PI / 180)), cz + Math.round(3 * Math.sin(a * Math.PI / 180))])
  for (const [x, z] of cols) s.box([x, 0, z], [x + 1, 33, z + 1], 'light_gray_concrete')
  // three splayed legs from the lower sphere's equator out to the ground
  for (const a of [30, 150, 270]) {
    const c = Math.cos(a * Math.PI / 180), sn = Math.sin(a * Math.PI / 180)
    strut(s, [cx + 4 * c, 11, cz + 4 * sn], [cx + 8 * c, 0, cz + 8 * sn], 'light_gray_concrete')
  }
  sphere(s, cx, 13, cz, 5.5, { ...pink, salt: 3 })
  // the small hotel spheres up the shaft
  for (const y of [21, 26, 30]) sphere(s, cx, y, cz, 1.2, { shell: 'magenta_stained_glass', core: 'pink_concrete' })
  sphere(s, cx, 36, cz, 4.5, { ...pink, salt: 5 })
  s.box([cx, 41, cz], [cx + 1, 46, cz + 1], 'light_gray_concrete')
  sphere(s, cx, 48, cz, 2, { shell: 'magenta_stained_glass', core: 'pink_concrete' })
  s.set(cx, 48, cz, 'pearlescent_froglight')
  // the antenna mast to 63, a light at its tip
  for (let y = 51; y <= 62; y++) s.set(cx, y, cz, y < 55 ? 'iron_block' : 'iron_bars')
  s.set(cx, 63, cz, 'pearlescent_froglight')
  // a ring of floodlights round the base
  for (const a of [0, 60, 120, 180, 240, 300]) {
    s.set(cx + Math.round(10 * Math.cos(a * Math.PI / 180)), -1, cz + Math.round(10 * Math.sin(a * Math.PI / 180)), 'pearlescent_froglight')
  }
}

/* --------------------------------------------- 3. the Shanghai Tower */

/** Inside a rounded equilateral triangle of corner extent R, rotated by th. */
function inRoundedTri(dx, dz, R, th) {
  const rc = 0.33 * R
  const inr = (R - rc) / 2                    // the inner (sharp) triangle's inradius
  let sum = 0, max = -Infinity
  for (let k = 0; k < 3; k++) {
    // edge normals point away from each vertex (vertex k at th + 120k)
    const a = th + Math.PI + k * 2 * Math.PI / 3
    const d = dx * Math.cos(a) + dz * Math.sin(a) - inr
    if (d > 0) sum += d * d
    max = Math.max(max, d)
  }
  return (max <= 0 ? max : Math.sqrt(sum)) <= rc + 0.2
}

function shanghaiTower(s) {
  const { x: cx, z: cz, h } = TOWERS.shanghai
  const outer = (x, y, z) => {
    const t = y / h
    const th = (120 * t) * Math.PI / 180
    const R = 7.5 - 3.5 * t
    const dx = x - cx, dz = z - cz
    if (!inRoundedTri(dx, dz, R, th)) return false
    // the V-notch up one corner's bisector, twisting with the skin
    const along = dx * Math.cos(th) + dz * Math.sin(th)
    const across = -dx * Math.sin(th) + dz * Math.cos(th)
    return !(Math.abs(across) < 0.9 && along > R - 2.2)
  }
  const ROOF = 81
  volume(s, {
    name: 'shanghai-tower', box: [cx - 9, cz - 9, cx + 9, cz + 9], y0: 0, y1: h,
    inside: (x, y, z) => {
      if (!outer(x, y, z)) return false
      if (y < ROOF) return true
      // the open crown: the skin only, hollow inside
      return !outer(x + 1, y, z) || !outer(x - 1, y, z) || !outer(x, y, z + 1) || !outer(x, y, z - 1)
    },
    // the crown is one skin thick: an opaque frame with tinted glass in it, so it reads solid by day
    skin: (c) => c.y >= ROOF ? (c.u % 2 === 0 || c.h % 2 === 0 ? 'light_gray_concrete' : 'cyan_stained_glass')
      : c.h % 4 === 0 ? 'light_gray_concrete' : (c.h >> 3) % 2 ? 'light_blue_stained_glass' : 'light_gray_stained_glass',
    core: 'cyan_terracotta', roof: 'light_gray_concrete', lit: 0.05, litKeys: WARM_ONLY,
  }, registry)
  // the crown lit from inside at night
  for (let dx = -2; dx <= 2; dx += 2) for (let dz = -2; dz <= 2; dz += 2) {
    if (outer(cx + dx, ROOF, cz + dz) && (dx || dz)) s.set(cx + dx, ROOF, cz + dz, 'sea_lantern')
  }
}

/* --------------------------------------------- 2. the SWFC, the bottle opener */

function swfc(s) {
  const { x: cx, z: cz, h } = TOWERS.swfc
  const top = h - 1                                         // y 0..70
  const inside = (x, y, z) => {
    const dx = x - cx, dz = z - cz
    if (Math.abs(dx) > 6 || Math.abs(dz) > 6) return false
    const t = y / top
    const a = (dx + dz) / Math.SQRT2                         // across the blade
    const b = (dx - dz) / Math.SQRT2                         // along it
    if (Math.abs(a) > 1 + 7.6 * (1 - t)) return false
    // the trapezoid aperture through the blade, wider at the top
    if (y >= 60 && y <= 66 && Math.abs(b) <= 2.5 + (y - 60) * 0.25) return false
    return true
  }
  volume(s, {
    name: 'swfc', box: [cx - 6, cz - 6, cx + 6, cz + 6], y0: 0, y1: top, inside,
    // the thin blade at the top gets a frame and darker glass, so it does not read see-through
    skin: (c) => c.h >= 44 ? (c.u % 2 === 0 || c.h % 2 === 0 ? 'light_gray_concrete' : 'gray_stained_glass')
      : c.h % 4 === 0 ? 'gray_concrete' : 'light_gray_stained_glass',
    core: 'gray_concrete', roof: 'iron_block', lit: 0.05, litKeys: WARM_ONLY,
  }, registry)
}

/* --------------------------------------------- 5. the fillers */

function filler(s, { name, box, h }) {
  volume(s, {
    name, box, y0: 0, y1: h - 1,
    skin: (c) => c.u % 3 === 0 ? 'light_gray_concrete' : c.h % 3 === 0 ? 'gray_concrete' : 'gray_stained_glass',
    core: 'black_concrete', roof: 'gray_concrete', lit: 0.06, litKeys: WARM_ONLY,
  }, registry)
}

/* --------------------------------------------- 4. Jin Mao, pagoda tiers */

const JM_TIERS = [15, 9, 7, 5, 5, 4, 3, 3]                   // 51, eight tiers for 8
const JM_HALF = [5, 5, 5, 4, 4, 4, 3, 3]

function jinMao(s) {
  const { x: cx, z: cz } = TOWERS.jinmao
  const tierAt = (y) => {
    let base = 0
    for (let i = 0; i < JM_TIERS.length; i++) {
      if (y < base + JM_TIERS[i]) return { i, base, top: base + JM_TIERS[i] - 1 }
      base += JM_TIERS[i]
    }
    return null
  }
  const oct = (dx, dz, half) => Math.abs(dx) <= half && Math.abs(dz) <= half
    && (half - Math.abs(dx)) + (half - Math.abs(dz)) >= 2
  volume(s, {
    name: 'jin-mao', box: [cx - 5, cz - 5, cx + 5, cz + 5], y0: 0, y1: 50,
    inside: (x, y, z) => { const t = tierAt(y); return !!t && oct(x - cx, z - cz, JM_HALF[t.i]) },
    skin: (c) => c.u % 2 === 0 ? 'light_gray_concrete' : c.h % 3 === 0 ? 'light_gray_concrete' : 'gray_stained_glass',
    core: 'black_concrete', roof: 'polished_andesite', lit: 0.06, litKeys: WARM_ONLY,
  }, registry)
  // the flared ledge at each tier top, one block proud: what reads as pagoda
  let base = 0
  for (let i = 0; i < JM_TIERS.length; i++) {
    const top = base + JM_TIERS[i] - 1
    const hh = JM_HALF[i] + 1
    for (let dx = -hh; dx <= hh; dx++) for (let dz = -hh; dz <= hh; dz++) {
      if (oct(dx, dz, hh) && !oct(dx, dz, JM_HALF[i])) s.set(cx + dx, top, cz + dz, 'polished_andesite_slab')
    }
    base += JM_TIERS[i]
  }
  // the gold crown, y 51..54, ribbed, lit from inside
  for (let y = 51; y <= 54; y++) {
    const half = y < 53 ? 2 : 1
    for (let dx = -half; dx <= half; dx++) for (let dz = -half; dz <= half; dz++) {
      const edge = Math.abs(dx) === half || Math.abs(dz) === half
      s.set(cx + dx, y, cz + dz, edge ? ((dx + dz) % 2 ? 'gold_block' : 'yellow_stained_glass') : 'ochre_froglight')
    }
  }
  for (let y = 55; y <= 57; y++) s.set(cx, y, cz, y < 56 ? 'gold_block' : 'iron_bars')
}

/* --------------------------------------------- 7. the Great Wall (NW) */

/* Mutianyu's ridge, ground y every 1/14 of the way (research doc table:
 * Copernicus DEM along OSM way 85322148, (elev - 470) x 0.17 + 4). */
const RIDGE = [33, 35, 24, 19, 19, 19, 15, 8, 9, 9, 13, 11, 5, 11, 22]

export const ridgeY = (t) => {
  const f = Math.max(0, Math.min(1, t)) * (RIDGE.length - 1)
  const i = Math.min(RIDGE.length - 2, Math.floor(f))
  return RIDGE[i] + (RIDGE[i + 1] - RIDGE[i]) * (f - i)
}
export const wallX = (z) => WALL.cx + 7 * Math.sin((z - WALL.z0) / (WALL.z1 - WALL.z0) * Math.PI * 1.3)
const tOf = (z) => (z - WALL.z0) / (WALL.z1 - WALL.z0)

function greatWall(s) {
  const X0 = 147, X1 = 191
  // the ridge: a wooded hill that falls away either side of the wall
  for (let z = 0; z <= 76; z++) {
    const c = wallX(Math.min(WALL.z1, Math.max(WALL.z0, z)))
    const g = ridgeY(tOf(z))
    const over = Math.max(0, z - WALL.z1, WALL.z0 - z)
    for (let x = X0; x <= X1; x++) {
      const d = Math.abs(x - c)
      const h = Math.round(g - Math.max(0, d - 5) * 1.1 - over * 1.6 - Math.max(0, 150 - x) * 3)
      if (h <= 0) continue
      s.box([x, -1, z], [x, h - 2, z], 'stone')
      s.set(x, h - 1, z, cellHash(x, 0, z, 9) < 0.2 ? 'coarse_dirt' : 'grass')
    }
  }
  // the wall along the ridge, its walkway in half blocks (walkProfile)
  const H = walkProfile()
  const brick = (x, y, z) => {
    const r = cellHash(x, y, z, 4)
    return r < 0.12 ? 'mossy_stone_bricks' : r < 0.2 ? 'cracked_stone_bricks' : 'stone_bricks'
  }
  for (let z = WALL.z0; z <= WALL.z1; z++) {
    const c = Math.round(wallX(z))
    const g = Math.round(ridgeY(tOf(z)))
    const h = H[z - WALL.z0]
    const stand = Math.ceil(h / 2)                           // first air course over the walk
    const slab = h % 2 === 1                                 // a half step: the top is a slab
    const fullTop = slab ? stand - 2 : stand - 1             // the last full course under the walk
    for (let x = c - 4; x <= c + 4; x++) {
      const outerX = Math.abs(x - c) === 4
      const yTop = outerX ? Math.min(g + 2, fullTop) : fullTop      // battered base, 9 wide low down
      for (let y = Math.max(-1, Math.min(g, fullTop) - 3); y <= yTop; y++) s.set(x, y, z, brick(x, y, z))
      if (!outerX) s.clear([x, fullTop + 1, z], [x, fullTop + 5, z])   // cut through the hill where it rises
    }
    for (let x = c - 2; x <= c + 2; x++) s.set(x, slab ? stand - 1 : fullTop, z, slab ? 'polished_andesite_slab' : 'polished_andesite')
    for (const x of [c - 3, c + 3]) {
      for (let y = fullTop + 1; y <= stand; y++) s.set(x, y, z, brick(x, y, z))
      if (z % 2 === 0) s.set(x, stand + 1, z, brick(x, stand + 1, z))   // crenellations, both sides
    }
  }
  // watchtowers, 9 x 9, the walkway level through them, two lit
  wallTowers().forEach(({ zc, c, h }, i) => {
    const y0 = h / 2 - 1, y1 = y0 + 6                         // floor course, roof course
    s.box([c - 4, Math.max(-1, y0 - 10), zc - 4], [c + 4, y0, zc + 4], 'stone_bricks')
    s.hollow([c - 4, y0, zc - 4], [c + 4, y1, zc + 4], { walls: 'stone_bricks', floor: 'polished_andesite', ceiling: 'stone_bricks', inside: 'air' })
    // the walkway passes through: a doorway on the north and south faces
    s.clear([c - 2, y0 + 1, zc - 4], [c + 2, y0 + 3, zc - 4])
    s.clear([c - 2, y0 + 1, zc + 4], [c + 2, y0 + 3, zc + 4])
    // three arched windows on the east and west faces
    for (const dz of [-2, 0, 2]) for (const x of [c - 4, c + 4]) s.clear([x, y0 + 2, zc + dz], [x, y0 + 3, zc + dz])
    // crenellated roof
    for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) {
      if ((Math.abs(dx) === 4 || Math.abs(dz) === 4) && (dx + dz) % 2 === 0) s.set(c + dx, y1 + 1, zc + dz, 'stone_bricks')
    }
    // a guard room either side of the walkway: rugs, stores, a lantern on a chain
    for (const x of [c - 3, c + 3]) {
      s.box([x, y0 + 1, zc - 2], [x, y0 + 1, zc + 2], 'red_carpet')
      s.set(x, y0 + 1, zc - 3, 'barrel'); s.set(x, y0 + 1, zc + 3, i % 2 ? 'chest' : 'hay_block')
    }
    for (const dz of [-2, 2]) hang(s, c, y0 + 4, zc + dz, y1)
  })
}

/*
 * THE WALKWAY PROFILE, in half blocks per row of z, so it can be walked:
 * the player steps up half a block without a jump (a slab, then a block),
 * never a whole one. The ridge is far steeper than that, so the walkway is
 * the ridge smoothed to at most half a block a row (the mean of the
 * envelope that cuts the peaks and the one that fills the saddles), and
 * flat through each watchtower. 7 above the ridge, as at Mutianyu.
 */
export const WALL_TOWER_T = [0.05, 0.4, 0.7, 1.0]
let profile = null
export function walkProfile() {
  if (profile) return profile
  const n = WALL.z1 - WALL.z0 + 1
  const T = Array.from({ length: n }, (_, i) => Math.round(2 * (ridgeY(i / (n - 1)) + 7)))
  const limit = (A, fixed) => {
    for (let k = 0; k < 60; k++) {
      let moved = false
      for (let i = 1; i < n; i++) if (!fixed[i]) { const v = Math.max(A[i - 1] - 1, Math.min(A[i - 1] + 1, A[i])); if (v !== A[i]) { A[i] = v; moved = true } }
      for (let i = n - 2; i >= 0; i--) if (!fixed[i]) { const v = Math.max(A[i + 1] - 1, Math.min(A[i + 1] + 1, A[i])); if (v !== A[i]) { A[i] = v; moved = true } }
      if (!moved) break
    }
    return A
  }
  const none = new Array(n).fill(false)
  const lo = T.slice(), hi = T.slice()
  // envelopes at half the walkable slope, so the flats through the towers fit
  for (let i = 1; i < n; i++) lo[i] = Math.min(lo[i], lo[i - 1] + 0.5)
  for (let i = n - 2; i >= 0; i--) lo[i] = Math.min(lo[i], lo[i + 1] + 0.5)
  for (let i = 1; i < n; i++) hi[i] = Math.max(hi[i], hi[i - 1] - 0.5)
  for (let i = n - 2; i >= 0; i--) hi[i] = Math.max(hi[i], hi[i + 1] - 0.5)
  const A = limit(lo.map((v, i) => Math.round((v + hi[i]) / 2)), none)
  // flat through each tower, at an even height (a full-block floor)
  const fixed = new Array(n).fill(false)
  for (const t of WALL_TOWER_T) {
    const zc = towerZ(t), i0 = zc - WALL.z0
    const v = A[i0] - (A[i0] % 2)
    for (let i = i0 - 4; i <= i0 + 4; i++) { A[i] = v; fixed[i] = true }
  }
  profile = limit(A, fixed)
  return profile
}
const towerZ = (t) => Math.min(WALL.z1 - 4, Math.max(WALL.z0 + 4, Math.round(WALL.z0 + t * (WALL.z1 - WALL.z0))))
export const wallTowers = () => WALL_TOWER_T.map((t) => {
  const zc = towerZ(t)
  return { zc, c: Math.round(wallX(zc)), h: walkProfile()[zc - WALL.z0] }
})
