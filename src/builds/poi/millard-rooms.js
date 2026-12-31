/*
 * Millard North interiors: room furnishing and light helpers. Generic US high
 * school fittings, nothing specific to the real building's rooms (no public
 * floor plan exists). Coordinates are the school's plot-local ones.
 *
 * Facings follow the engine: east is -x, west is +x, north -z, south +z.
 * A furnishing's `face` is the way it points INTO the room.
 */
import { hangPainting } from '../../paintingArt.js'
import { MILLARD_POSTERS } from '../../paintings.js'

/** @typedef {'north' | 'south' | 'east' | 'west'} Facing */
/** @typedef {{ set(x: number, y: number, z: number, k: string): any, box(a: number[], b: number[], k: string): any, clear(a: number[], b: number[]): any }} S */
/** @typedef {{ x0: number, x1: number, z0: number, z1: number, y: number, ceil: number }} Room  inclusive interior, floor at y, ceiling block at ceil */


/** @param {string} wood @param {Facing} f */
export const stairs = (wood, f) => (f === 'north' ? `${wood}_stairs` : `${wood}_stairs_${f}_bottom`)
/** @param {string} wood @param {Facing} f */
export const panel = (wood, f) => `${wood}_trapdoor_${f}_bottom_open`

/**
 * Lamps in a regular grid, centred in the room, at height y.
 * @param {S} s @param {number} x0 @param {number} x1 @param {number} z0 @param {number} z1 @param {number} y
 */
export function lightGrid(s, x0, x1, z0, z1, y, step = 4, key = 'lantern_hanging') {
  const sx = x0 + Math.min(step >> 1, (x1 - x0) >> 1), sz = z0 + Math.min(step >> 1, (z1 - z0) >> 1)
  for (let x = sx; x <= x1; x += step) for (let z = sz; z <= z1; z += step) s.set(x, y, z, key)
}

/**
 * A tall room's lighting: rows of fixtures mounted on the ceiling, and
 * invisible `light` blocks `lift` above the floor that do the actual
 * lighting (block light falls one level per block, so a 10 to 14 high
 * ceiling cannot light a floor by itself). `floor(x, z)` is the floor height
 * where a room is raked or stepped.
 * @param {S} s @param {Room} r
 * @param {{ fixture?: string, rows?: number, lift?: number, floor?: (x: number, z: number) => number }} [o]
 */
export function highLights(s, r, { fixture = 'sea_lantern', rows = 6, lift = 3, floor = () => r.y } = {}) {
  lightGrid(s, r.x0, r.x1, r.z0, r.z1, r.ceil - 1, rows, fixture)
  const sx = r.x0 + Math.min(2, (r.x1 - r.x0) >> 1), sz = r.z0 + Math.min(2, (r.z1 - r.z0) >> 1)
  for (let x = sx; x <= r.x1; x += 5) for (let z = sz; z <= r.z1; z += 5) s.set(x, floor(x, z) + lift, z, 'light')
}

/** Lights for a room: lanterns under a low ceiling, high lights under a tall one. @param {S} s @param {Room} r */
export function light(s, r) {
  if (r.ceil - r.y <= 5) lightGrid(s, r.x0, r.x1, r.z0, r.z1, r.ceil - 1)
  else highLights(s, r)
}

/**
 * Splits a..b (interior, inclusive) into rooms of about `size`, one wall
 * between each. Returns the rooms' [lo, hi].
 * @param {number} a @param {number} b @param {number} size
 * @returns {Array<[number, number]>}
 */
export function spans(a, b, size) {
  const n = Math.max(1, Math.round((b - a + 2) / (size + 1)))
  const cut = (/** @type {number} */ i) => a - 1 + Math.round(i * (b - a + 2) / n)
  return Array.from({ length: n }, (_, i) => /** @type {[number, number]} */ ([cut(i) + 1, cut(i + 1) - 1]))
}

/**
 * Wall art on the inside of a wall: one of our school posters
 * (scripts/room-art.mjs) in the back blocks, a pennant banner in the front
 * wings (test/88 keeps the street's 60 blocks for the hometown photograph alone).
 * @param {S} s @param {number[]} at @param {Facing} face @param {number} i
 */
export function art(s, at, face, i) {
  const colours = ['blue', 'lime', 'white', 'light_blue']
  // a block lower than a banner: at eye height, under the classroom windows
  if (at[0] > 60) hangPainting(s, [at[0], at[1] - 1, at[2]], face, MILLARD_POSTERS[i % MILLARD_POSTERS.length])
  else s.set(at[0], at[1], at[2], `${colours[i % colours.length]}_wall_banner_${face}`)
}

/**
 * Student desks in rows facing the north wall: a top slab desk with a chair
 * behind it, two-desk clusters, aisles on both side walls. A chalkboard on
 * the north wall, the teacher's desk in front of it, a bookcase and a poster.
 * @param {S} s @param {Room} r @param {{ desk?: string, chair?: string, n?: number }} [o]
 */
export function classroom(s, r, { desk = 'birch_trapdoor_north_top', chair = 'spruce', n = 0 } = {}) {
  const { x0, x1, z0, z1, y } = r
  board(s, x0 + 1, x1 - 1, y, z0)
  s.set(x1 - 1, y, z0 + 2, 'dark_oak_slab_top')
  s.set(x1 - 2, y, z0 + 2, 'dark_oak_slab_top')
  s.set(x1 - 1, y, z0 + 1, stairs(chair, 'north'))
  for (let z = z0 + 4; z < z1; z += 3) for (let x = x0 + 1; x < x1; x++) {
    if ((x - x0) % 3 === 0) continue
    s.set(x, y, z, desk)
    s.set(x, y, z + 1, stairs(chair, 'south'))
  }
  s.box([x0, y, z1], [x0, y + 1, z1], 'bookshelf')
  s.set(x1, y, z1, 'barrel')
  art(s, [(x0 + x1) >> 1, y + 2, z1], 'north', n)
  if (r.ceil - y <= 5) lightGrid(s, x0, x1, z0, z1, r.ceil - 1, 3)
  else light(s, r)
}

/** A chalkboard against the north wall: a dark panel framed in white. @param {S} s @param {number} xa @param {number} xb @param {number} y @param {number} z */
export function board(s, xa, xb, y, z) {
  s.box([xa, y + 1, z], [xb, y + 3, z], 'smooth_quartz')
  s.box([xa + 1, y + 1, z], [xb - 1, y + 2, z], 'black_concrete')
}

/** A science lab: island benches with stools, a demo bench, a fume hood. @param {S} s @param {Room} r @param {number} n */
export function lab(s, r, n) {
  const { x0, x1, z0, z1, y } = r
  board(s, x0 + 1, x1 - 1, y, z0)
  s.box([x0 + 2, y, z0 + 2], [x1 - 2, y, z0 + 2], 'polished_deepslate')
  for (let z = z0 + 5; z < z1 - 1; z += 4) for (let x = x0 + 2; x < x1 - 1; x += 4) {
    s.box([x, y, z], [x + 1, y, z + 1], 'smooth_quartz_slab_top')
    for (const dx of [0, 1]) {
      s.set(x + dx, y, z + 2, stairs('oak', 'south'))
      s.set(x + dx, y, z - 1, stairs('oak', 'north'))
    }
  }
  s.box([x0, y, z0 + 4], [x0, y, z1], 'spruce_slab')
  s.box([x0 + 1, y, z1], [x1, y, z1], 'spruce_slab')
  art(s, [(x0 + x1) >> 1, y + 2, z1], 'north', n)
  light(s, r)
}

/** Restroom: stalls along the north wall, sinks along the south. @param {S} s @param {Room} r */
export function restroom(s, r) {
  const { x0, x1, z0, z1, y } = r
  for (let x = x0 + 1; x < x1; x += 2) {
    s.set(x, y, z0, stairs('quartz', 'north'))
    s.box([x + 1, y, z0], [x + 1, y + 2, z0 + 1], 'light_gray_concrete')
    s.box([x, y, z0 + 1], [x, y + 1, z0 + 1], panel('iron', 'south'))
  }
  for (let x = x0 + 1; x < x1; x++) {
    s.set(x, y, z1, 'smooth_quartz_slab')
    s.set(x, y + 2, z1, 'glass')
  }
  s.set(x1, y, z1, 'barrel')
  s.set(x0, y, z1, 'smooth_quartz_slab')
  s.set(x0, y, (z0 + z1) >> 1, 'barrel')
  light(s, r)
}

/** An office: desks with chairs, filing barrels, bookcases, a rug. @param {S} s @param {Room} r @param {number} n */
export function office(s, r, n) {
  const { x0, x1, z0, z1, y } = r
  for (let x = x0 + 1; x < x1; x++) for (let z = z0 + 1; z < z1; z++) s.set(x, y, z, 'gray_carpet')
  for (let z = z0 + 1; z < z1 - 1; z += 4) {
    s.box([x0 + 1, y, z], [x0 + 2, y, z], 'dark_oak_slab_top')
    s.set(x0 + 1, y, z + 1, stairs('dark_oak', 'south'))
  }
  s.box([x1, y, z0], [x1, y + 1, z0 + 2], 'bookshelf')
  s.box([x1, y, z1 - 1], [x1, y, z1], 'barrel')
  art(s, [(x0 + x1) >> 1, y + 2, z1], 'north', n)
  light(s, r)
}

/** A stairwell climbing toward +z from floor y to y + rise, 3 wide on the room's far x side. @param {S} s @param {Room} r @param {number} rise */
export function stairwell(s, r, rise) {
  const { x1, z0, y } = r
  const xa = x1 - 2
  for (let i = 0; i < rise; i++) {
    s.box([xa, y, z0 + i], [x1, y + i - 1, z0 + i], 'polished_andesite')
    s.box([xa, y + i, z0 + i], [x1, y + i, z0 + i], stairs('polished_andesite', 'south'))
    s.clear([xa, y + i + 1, z0 + i], [x1, y + rise - 1, z0 + i])
  }
  s.box([xa - 1, y + rise, z0], [xa - 1, y + rise, z0 + rise - 1], 'iron_bars')
  s.box([r.x0 + 1, y, r.z1], [xa - 2, y, r.z1], 'spruce_slab')
  s.box([xa - 2, y, z0 + 3], [xa - 2, y, r.z1 - 1], 'gray_carpet')
  art(s, [r.x0 + 1, y + 2, z0], 'south', 1)
  s.box([xa - 2, y, z0], [xa - 2, y, z0 + 2], 'barrel')
  lightGrid(s, r.x0, xa - 2, r.z0, r.z1, r.ceil - 1)
  lightGrid(s, xa, x1, z0 + rise, r.z1, r.ceil - 1, 3)
  s.set(x1 - 1, y + rise + 3, z0 + 3, 'lantern_hanging')
  s.set(x1 - 1, r.ceil - 1, z0, 'lantern_hanging')
}

/** Lockers: open iron trapdoors along a wall line, two high, skipping openings. @param {S} s @param {number[]} a @param {number[]} b @param {Facing} face */
export function lockers(s, a, b, face) {
  const [x0, y, z0] = a, [x1, , z1] = b
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) s.box([x, y, z], [x, y + 1, z], panel('iron', face))
}

/** A cafeteria: long tables with benches each side, rows along x. @param {S} s @param {Room} r */
export function cafeteria(s, r) {
  const { x0, x1, z0, z1, y } = r
  for (let z = z0 + 3; z < z1 - 2; z += 4) for (let x = x0 + 3; x < x1 - 2; x += 9) {
    const xe = Math.min(x + 6, x1 - 3)
    s.box([x, y, z], [xe, y, z], 'birch_slab_top')
    s.box([x, y, z - 1], [xe, y, z - 1], stairs('spruce', 'north'))
    s.box([x, y, z + 1], [xe, y, z + 1], stairs('spruce', 'south'))
  }
  for (let x = x0 + 2; x < x1 - 1; x += 8) s.set(x, y, z0, 'barrel')
  light(s, r)
}

/** Kitchen: ranges, prep counters, storage. @param {S} s @param {Room} r */
export function kitchen(s, r) {
  const { x0, x1, z0, z1, y } = r
  for (let z = z0; z <= z1; z++) s.set(x1, y, z, z % 3 ? 'smoker' : 'blast_furnace')
  for (let z = z0 + 2; z < z1 - 1; z++) s.box([x0 + 4, y, z], [x0 + 5, y, z], 'smooth_quartz_slab_top')
  for (let x = x0; x < x1; x++) s.set(x, y, z0, 'barrel')
  light(s, r)
}

/** Library: stacks in rows, reading tables, a circulation desk, carpet. @param {S} s @param {Room} r */
export function library(s, r) {
  const { x0, x1, z0, z1, y } = r
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) s.set(x, y, z, 'blue_carpet')
  const mid = (x0 + x1) >> 1
  for (let z = z0 + 1; z < z1 - 6; z += 3) {
    s.box([x0 + 1, y, z], [mid - 2, y + 2, z], 'bookshelf')
  }
  for (let z = z0 + 2; z < z1 - 6; z += 5) for (let x = mid + 1; x < x1 - 2; x += 5) {
    s.box([x, y, z], [x + 2, y, z + 1], 'oak_slab_top')
    s.box([x, y, z - 1], [x + 2, y, z - 1], stairs('oak', 'north'))
    s.box([x, y, z + 2], [x + 2, y, z + 2], stairs('oak', 'south'))
  }
  s.box([mid - 2, y, z1 - 3], [mid + 4, y, z1 - 3], 'spruce_planks')
  s.box([mid - 2, y + 1, z1 - 3], [mid + 4, y + 1, z1 - 3], 'spruce_slab')
  s.box([x1, y, z0], [x1, y + 3, z1 - 6], 'bookshelf')
  light(s, r)
}

/** Locker room: lockers on three walls, benches down the middle. @param {S} s @param {Room} r */
export function lockerRoom(s, r) {
  const { x0, x1, z0, z1, y } = r
  lockers(s, [x0 + 1, y, z0], [x1 - 1, y, z0], 'south')
  lockers(s, [x0, y, z0 + 1], [x0, y, z1 - 2], 'west')
  lockers(s, [x1, y, z0 + 1], [x1, y, z1 - 2], 'east')
  for (let x = x0 + 3; x < x1 - 2; x += 5) s.box([x, y, z0 + 4], [x, y, z1 - 4], 'spruce_slab')
  light(s, r)
}

/** Band or choir room: rising rows of chairs facing a podium on the north wall. @param {S} s @param {Room} r */
export function music(s, r) {
  const { x0, x1, z0, z1, y } = r
  s.box([((x0 + x1) >> 1) - 1, y, z0 + 1], [((x0 + x1) >> 1) + 1, y, z0 + 1], 'dark_oak_slab')
  for (let z = z0 + 4; z < z1 - 1; z += 3) for (let x = x0 + 2; x < x1 - 1; x++) {
    if ((x - x0) % 5 === 0) continue
    s.set(x, y, z, stairs('spruce', 'south'))
    if ((x + z) % 4 === 0) s.set(x, y, z - 1, 'note_block')
  }
  s.set(x1, y, z1, 'jukebox')
  light(s, r)
}

/** Weight room: racks, benches, rubber floor. @param {S} s @param {Room} r */
export function weights(s, r) {
  const { x0, x1, z0, z1, y } = r
  for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) s.set(x, y - 1, z, 'black_concrete')
  for (let x = x0 + 2; x < x1 - 1; x += 4) for (let z = z0 + 2; z < z1 - 1; z += 5) {
    s.box([x, y, z], [x, y + 2, z], 'iron_bars')
    s.box([x + 1, y, z], [x + 1, y, z + 2], 'stone_slab')
    s.set(x, y, z + 2, 'smithing_table')
  }
  for (let z = z0; z <= z1; z += 2) s.set(x1, y, z, 'barrel')
  light(s, r)
}

/** Storage or a scene shop: shelving of barrels and chests, a workbench. @param {S} s @param {Room} r */
export function storage(s, r) {
  const { x0, x1, z0, z1, y } = r
  for (let z = z0; z <= z1; z += 2) { s.box([x1, y, z], [x1, y + 2, z], 'barrel'); s.set(x0, y, z, 'chest') }
  s.box([x0 + 2, y, (z0 + z1) >> 1], [x0 + 3, y, (z0 + z1) >> 1], 'crafting_table')
  light(s, r)
}

/** A hall: lockers both sides, lights down the middle. @param {S} s @param {Room} r @param {'x' | 'z'} along */
export function hall(s, r, along) {
  const { x0, x1, z0, z1, y } = r
  if (along === 'z') { lockers(s, [x0, y, z0], [x0, y, z1], 'west'); lockers(s, [x1, y, z0], [x1, y, z1], 'east') }
  else { lockers(s, [x0, y, z0], [x1, y, z0], 'south'); lockers(s, [x0, y, z1], [x1, y, z1], 'north') }
  const [a0, a1] = along === 'z' ? [z0, z1] : [x0, x1], mid = along === 'z' ? (x0 + x1) >> 1 : (z0 + z1) >> 1
  for (let a = a0 + 1; a <= a1; a += 3) {
    const [x, z] = along === 'z' ? [mid, a] : [a, mid]
    s.set(x, Math.min(r.ceil - 1, y + 4), z, 'lantern_hanging')
  }
}
