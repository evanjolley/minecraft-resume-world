/*
 * NOLOGO-NY: the neighbours round the Cable Building, as closed volumes
 * (../city.js): four sides, a roof, a dark core, lit windows and lit shops.
 * They replace the old hollow boxes with one detailed face.
 *
 * Research, sources and what is a default: docs/pois/nologo-ny.md,
 * "Neighbours and skyline". Heights are OSM (NYC DoITT) heights at 1:1, the
 * scale of the whole POI. +x is WEST, +z is SOUTH.
 */
import { volume, hash } from '../city.js'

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
  // A projecting cornice on the street side.
  const run = face === 'x0' || face === 'x1' ? [z0, z1] : [x0, x1]
  for (let u = run[0]; u <= run[1]; u++) {
    const [x, z] = face === 'x0' ? [x0 - 1, u] : face === 'x1' ? [x1 + 1, u] : face === 'z0' ? [u, z0 - 1] : [u, z1 + 1]
    if (x < 0 || z < 0 || x > (opts.maxX ?? 999) || z > (opts.maxZ ?? 999)) continue
    s.set(x, h - 1, z, S.cornice)
  }
  // Fire escape on brick fronts: landings and rails every floor.
  if (style === 'brick' && opts.escape) {
    const [a, b] = opts.escape
    for (let y = 4 + floor; y < h - 2; y += floor) {
      for (let u = a; u <= b; u++) {
        const [x, z] = face === 'x0' ? [x0 - 1, u] : face === 'x1' ? [x1 + 1, u] : face === 'z0' ? [u, z0 - 1] : [u, z1 + 1]
        s.set(x, y, z, 'polished_blackstone_brick_slab_top')
      }
    }
  }
  // A timber water tank on the roof, the NoHo skyline's one object.
  if (opts.tank) {
    const [cx, cz] = opts.tank
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.pillar(cx + dx, cz + dz, h + 1, h + 2, 'polished_blackstone')
    for (let y = h + 3; y <= h + 7; y++) {
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        if (Math.abs(dx) + Math.abs(dz) > 3) continue
        const rim = Math.abs(dx) === 2 || Math.abs(dz) === 2 || y === h + 3 || y === h + 7
        s.set(cx + dx, y, cz + dz, rim ? 'spruce_planks' : 'air')
      }
    }
    s.set(cx, h + 8, cz, 'spruce_slab')
    registry.push({ name: `${name} water tank`, box: [cx - 2, cz - 2, cx + 2, cz + 2], y0: h + 3, y1: h + 7, emitters: 0, shell: true })
  }
  void hash
}

/** "The Wall" (Forrest Myers) on 599 Broadway's Houston side: a grid of
 *  protruding bars on a blank wall. Colours are not from a source. */
function theWall(s, x0, x1, z, y0, y1) {
  for (let y = y0; y <= y1; y += 3) for (let x = x0 + 1; x <= x1 - 1; x += 3) s.set(x, y, z - 1, 'iron_block')
}

export function buildCity(s, { W, D }) {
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
  return registry
}
