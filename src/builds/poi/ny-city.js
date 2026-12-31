/*
 * NOLOGO-NY: the neighbours round the Cable Building, as closed volumes
 * (../city.js): four sides, a roof, a dark core, lit windows and lit shops.
 * They replace the old hollow boxes with one detailed face.
 *
 * Research, sources and what is a default: docs/pois/nologo-ny.md,
 * "Neighbours and skyline". Heights are OSM (NYC DoITT) heights at 1:1, the
 * scale of the whole POI. +x is WEST, +z is SOUTH.
 */
import { volume } from '../city.js'

export const registry = []

/**
 * A SoHo / NoHo loft. `face` is the street side ('x0' east, 'x1' west,
 * 'z0' north, 'z1' south); every side gets windows, the street side the
 * detail. Styles:
 *   iron   cast-iron front: white columns every bay, tall arched sash
 *   brick  brick with stone lintels and a fire escape
 *   stone  a later stone office front
 */
function loft(s, name, [x0, z0], [x1, z1], h, face, style, opts = {}) {
  const S = {
    iron: { wall: 'white_concrete', col: 'smooth_quartz', line: 'light_gray_concrete', glass: 'glass', cornice: 'smooth_quartz_slab_top' },
    ironGrey: { wall: 'light_gray_concrete', col: 'polished_diorite', line: 'light_gray_concrete', glass: 'glass', cornice: 'smooth_stone_slab_top' },
    brick: { wall: 'bricks', col: 'bricks', line: 'stone_bricks', glass: 'glass', cornice: 'stone_brick_slab_top' },
    buff: { wall: 'smooth_sandstone', col: 'cut_sandstone', line: 'smooth_sandstone', glass: 'glass', cornice: 'smooth_sandstone_slab_top' },
    stone: { wall: 'polished_andesite', col: 'polished_andesite', line: 'andesite', glass: 'gray_stained_glass', cornice: 'polished_andesite_slab_top' },
  }[style]
  const floor = opts.floor ?? 4
  const street = (c) => (face === 'x0' && c.n[0] === -1) || (face === 'x1' && c.n[0] === 1)
    || (face === 'z0' && c.n[1] === -1) || (face === 'z1' && c.n[1] === 1)
  volume(s, {
    name, box: [x0, z0, x1, z1], y1: h, roof: 'gray_concrete', core: 'black_concrete',
    lit: (hh) => (hh < 4 ? 0.55 : 0.063),
    skin: (c) => {
      if (c.h >= h - 1) return S.col                                  // parapet
      const front = street(c)
      if (c.h < 4) {                                                  // shops
        if (!front) return S.wall
        if (c.u % 4 === 0) return S.col
        return c.h === 3 ? 'black_concrete' : 'glass'                 // sign band
      }
      const r = (c.h - 4) % floor
      if (front) {
        if (c.u % 3 === 0) return S.col
        if (r === 0) return S.line
        if (style.startsWith('iron') && r === floor - 1 && c.u % 3 !== 1 && c.u % 3 !== 2) return S.col
        return S.glass
      }
      if (r === 0 || c.u % 3 === 0) return S.wall
      return c.u % 3 === 1 ? S.glass : S.wall
    },
  }, registry)
  // A projecting cornice on the street side, and the fire escape and tank.
  const lane = (u, k) => face === 'x0' ? [x0 - k, u] : face === 'x1' ? [x1 + k, u] : face === 'z0' ? [u, z0 - k] : [u, z1 + k]
  const [r0, r1] = face[0] === 'x' ? [z0, z1] : [x0, x1]
  for (let u = r0; u <= r1; u++) {
    const [x, z] = lane(u, 1)
    if (x >= 0 && z >= 0 && x <= (opts.maxX ?? 999) && z <= (opts.maxZ ?? 999)) s.set(x, h - 1, z, S.cornice)
  }
  if (opts.escape) {
    const ys = []
    for (let y = 5 + floor; y < h - 2; y += floor) ys.push(y)
    fireEscape(s, lane, opts.escape, ys, face[0] === 'x' ? 'z' : 'x')
  }
  if (opts.tank) tank(s, ...opts.tank, h + 1, name)
}

export const stair = (fam, facing, half = 'bottom') =>
  facing === 'north' && half === 'bottom' ? `${fam}_stairs` : `${fam}_stairs_${facing}_${half}`

/**
 * A NoHo roof water tank: legs, a solid round timber barrel (solid so spec
 * 185 never sees a one-block sheet), a stepped cone and a finial. `y` is the
 * first air above the roof. With a `name` it is registered as a shell (no
 * windows to light), in the stamper's coordinates.
 */
export function tank(s, cx, cz, y, name) {
  for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) s.pillar(cx + dx, cz + dz, y, y + 2, 'polished_blackstone_wall')
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      if (Math.hypot(dx, dz) > 2.35) continue
      s.pillar(cx + dx, cz + dz, y + 3, y + 6, 'spruce_planks')
      // cone: an outer ring of stairs, then the inner 3x3's ring, then a finial
      const r = Math.max(Math.abs(dx), Math.abs(dz))
      const facing = Math.abs(dx) >= Math.abs(dz) ? (dx > 0 ? 'east' : 'west') : (dz > 0 ? 'north' : 'south')
      s.set(cx + dx, y + 7, cz + dz, r === 2 ? stair('spruce', facing) : 'spruce_planks')
      if (r === 1) s.set(cx + dx, y + 8, cz + dz, stair('spruce', facing))
    }
  }
  s.set(cx, y + 8, cz, 'spruce_planks')
  s.set(cx, y + 9, cz, 'spruce_fence')
  if (name) registry.push({ name: `${name} water tank`, box: [cx - 2, cz - 2, cx + 2, cz + 2], y0: y + 3, y1: y + 6, emitters: 0, shell: true })
}

/**
 * A fire escape: two-deep landings at each standing height in `ys` with an
 * iron_bars rail, and a diagonal stair run up the inner lane between them,
 * alternating direction. `lane(u, k)` gives [x, z] at position u along the
 * face, k = 1 (against the wall) or 2 (outer). `axis` is 'x' or 'z'.
 */
export function fireEscape(s, lane, [a0, a1], ys, axis) {
  const up = axis === 'x' ? ['west', 'east'] : ['south', 'north']
  ys.forEach((y, i) => {
    for (let u = a0; u <= a1; u++) {
      for (const k of [1, 2]) s.set(lane(u, k)[0], y - 1, lane(u, k)[1], 'polished_blackstone_brick_slab_top')
      s.set(lane(u, 2)[0], y, lane(u, 2)[1], 'iron_bars')
    }
    const next = ys[i + 1]
    if (next === undefined) return
    for (let j = 0; j < next - y; j++) {
      const u = i % 2 ? a1 - 1 - j : a0 + 1 + j
      s.set(lane(u, 1)[0], y + j, lane(u, 1)[1], stair('stone_brick', up[i % 2]))
    }
  })
}

/** "The Wall" (Forrest Myers) on 599 Broadway's Houston side: a grid of
 *  protruding bars on a blank wall. Colours are not from a source. */
function theWall(s, x0, x1, z, y0, y1) {
  for (let y = y0; y <= y1; y += 3) for (let x = x0 + 1; x <= x1 - 1; x += 3) s.set(x, y, z - 1, 'iron_block')
}

/** The original corner's neighbours, drawn through a stamper offset by
 *  `off`; their registry boxes are shifted into full plot coordinates. */
export function buildCity(s, { W, D, off = [0, 0] }) {
  registry.length = 0
  const mx = W - 1, mz = D - 1
  const o = { maxX: mx, maxZ: mz }
  // Across Broadway (east side), Houston northward: 610, the Little Cary
  // Building at 620 (cast iron, 26.7 m), then 29.5 and 31 m lofts.
  loft(s, '610 Broadway', [0, 40], [7, 50], 30, 'x1', 'stone', o)
  loft(s, 'Little Cary Building, 620 Broadway', [0, 26], [7, 39], 27, 'x1', 'iron', { ...o, tank: [4, 32] })
  loft(s, 'loft north of 620 Broadway', [0, 13], [7, 25], 30, 'x1', 'ironGrey', o)
  loft(s, 'loft at the north end, east side', [0, 0], [7, 12], 31, 'x1', 'brick', { ...o, escape: [3, 9], tank: [4, 6] })
  // North of the Cable Building: 25 m on Broadway, 194 Mercer (48 m) behind.
  loft(s, 'loft north of the Cable Building', [33, 0], [60, 11], 25, 'x0', 'iron', { ...o, tank: [50, 5] })
  loft(s, '194 Mercer', [61, 0], [93, 11], 48, 'x1', 'buff', { ...o, tank: [80, 5] })
  // Across Mercer (west): 39 m, then 169 Mercer (28.6 m).
  loft(s, 'loft across Mercer, north', [110, 0], [mx, 24], 39, 'x0', 'brick', { ...o, escape: [6, 18], tank: [118, 12] })
  loft(s, '169 Mercer', [110, 25], [mx, 50], 29, 'x0', 'iron', { ...o, tank: [118, 38] })
  // South of Houston.
  loft(s, '600-602 Broadway (cast iron, 1883-84)', [0, 82], [7, mz], 24, 'x1', 'iron', o)
  loft(s, '599 Broadway (12 floors, 1917)', [33, 82], [60, mz], 52, 'x0', 'stone', o)
  theWall(s, 34, 59, 82, 22, 46)
  loft(s, 'loft across Houston, middle', [61, 82], [93, mz], 25, 'z0', 'brick', { ...o, escape: [66, 88], tank: [80, 96] })
  loft(s, 'loft across Houston at Mercer', [110, 82], [mx, mz], 30, 'z0', 'iron', { ...o, tank: [120, 96] })
  for (const b of registry) {
    const [dx, dz] = off, f = b.inside
    b.box = [b.box[0] + dx, b.box[1] + dz, b.box[2] + dx, b.box[3] + dz]
    if (f) b.inside = (x, y, z) => f(x - dx, y, z - dz)
  }
  return registry
}

/*
 * The blocks added north and south of the corner and the strips either
 * side, in full plot coordinates (170 x 252). One row per loft:
 * [name, [x0, z0], [x1, z1], height, street face, style, opts].
 */
const MORE = [
  // North of the cross street, between Broadway and Mercer: NYU.
  ['NYU building, Broadway', [53, 0], [84, 26], 30, 'x0', 'brick', { escape: [6, 20] }],
  ['NYU building, cross street', [53, 30], [84, 54], 24, 'z1', 'brick', { tank: [70, 40] }],
  ['NYU building, Mercer', [88, 0], [113, 26], 34, 'x1', 'buff', { tank: [100, 12] }],
  ['NYU Paulson Center stand-in, 181 Mercer', [88, 30], [113, 54], 60, 'x1', 'stone'],
  // East of Broadway, south of Grace Church.
  ['loft by Grace Church', [0, 24], [27, 38], 28, 'x1', 'ironGrey', { tank: [12, 30] }],
  ['loft on the cross street, east', [0, 40], [27, 54], 22, 'z1', 'brick', { escape: [6, 20] }],
  // The strips either side of the corner.
  ['loft behind 620 Broadway', [0, 70], [19, 120], 34, 'z1', 'brick', { tank: [10, 94] }],
  ['loft behind 600 Broadway', [0, 152], [19, 181], 26, 'z0', 'iron'],
  ['loft west of Mercer, north', [150, 70], [169, 120], 32, 'z1', 'buff', { tank: [160, 94] }],
  ['loft west of Mercer, south', [150, 152], [169, 181], 28, 'z0', 'brick', { escape: [153, 167] }],
  // South of Prince St.
  ['loft on Broadway at Prince', [0, 198], [27, 219], 26, 'x1', 'iron', { tank: [12, 208] }],
  ['cast-iron row, west of Broadway', [53, 198], [85, 243], 28, 'x0', 'iron', { tank: [70, 220] }],
  ['loft on Mercer at Prince', [88, 198], [113, 243], 24, 'x1', 'brick', { escape: [204, 236] }],
  ['loft west of Mercer at Prince', [130, 198], [169, 243], 30, 'x0', 'ironGrey', { tank: [150, 220] }],
]

export function buildExtension(s, { W, D }) {
  for (const [name, a, b, h, face, style, opts = {}] of MORE) loft(s, name, a, b, h, face, style, { ...opts, maxX: W - 1, maxZ: D - 1 })
}
