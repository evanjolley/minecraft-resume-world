// @ts-check
/*
 * HARVARD INTERIORS: a stairwell to every storey, furniture by room type and
 * warm lamps over every room. The buildings call these after their shells.
 *
 * A storey is cut into a grid of cells about six blocks a side. Each cell gets
 * one module of its room type (a pair of desks, a lab bench, a dorm room with
 * its own walls and doors, a stretch of dining table) and one lamp over its
 * middle. `keep` rects (stairwells, doors, corridors) stay clear of both.
 */
import { cellHash } from '../night.js'

/** @typedef {{ set(x: number, y: number, z: number, k: string): any, clear(a: number[], b: number[]): any, box(a: number[], b: number[], k: string): any }} S */
/** @typedef {{ x0: number, x1: number, z0: number, z1: number }} Rect */
/** @typedef {'office' | 'lab' | 'classroom' | 'library' | 'dining' | 'dorm' | 'common'} Kind */
/** @typedef {(x: number, dy: number, z: number, k: string) => void} Put */

export const WARM = 'shroomlight'
/** A light flush in a low ceiling. */
export const RECESSED = 'ochre_froglight'
/** A lantern hung on a chain (iron bars) from the ceiling down to `ly`. @param {S} s */
export function hang(s, /** @type {number} */ x, /** @type {number} */ ly, /** @type {number} */ z, /** @type {number} */ ceil) {
  for (let y = ly + 1; y < ceil; y++) s.set(x, y, z, 'iron_bars')
  s.set(x, ly, z, 'lantern_hanging')
}
const inRect = (/** @type {Rect} */ r, /** @type {number} */ x, /** @type {number} */ z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1
/** A bottom stair; `facing` is the side its back is on, so a seat faces away from it. */
export const stair = (/** @type {string} */ fam, /** @type {string} */ facing) => facing === 'north' ? `${fam}_stairs` : `${fam}_stairs_${facing}_bottom`
const RUGS = ['red_carpet', 'blue_carpet', 'green_carpet', 'brown_carpet', 'gray_carpet', 'cyan_carpet']
const BEDS = ['red', 'blue', 'green', 'gray', 'brown', 'light_blue']
/* Banners, not vanilla paintings: their art never ships (src/paintings.js
 * artUrl), so on the live site each was a blank canvas and a 404 (test/160). */
const POSTERS = ['red', 'white', 'black', 'gray', 'brown', 'blue']

/**
 * A stairwell rising toward +z from (x, z): one flight per storey, the flights
 * alternating between two 2-wide lanes (x, x+1 and x+3, x+4) with iron rails
 * at x+2 and x+5. `ys` are the storeys' feet heights. Returns its footprint.
 * @param {S} s @param {number} x @param {number} z @param {number[]} ys
 */
export function stairwell(s, x, z, ys, { fam = 'stone_brick', light = RECESSED } = {}) {
  const rise = Math.max(...ys.slice(1).map((y, k) => y - ys[k]))
  const keep = { x0: x, x1: x + 5, z0: z - 1, z1: z + rise - 1 }
  ys.forEach((y, k) => {
    const next = ys[k + 1] ?? y + 4
    s.clear([keep.x0, y, keep.z0], [keep.x1, next - 2, keep.z1])
    for (const rx of [x + 2, x + 5]) s.box([rx, y, z], [rx, y + 1, z + rise - 2], 'iron_bars')
    s.set(x + 2, next - 1, z - 1, light)
    if (k === ys.length - 1) return
    const lane = k % 2 ? x + 3 : x
    s.clear([lane, y + 2, z - 1], [lane + 1, y + 3, z - 1])   // head room to step on in a low storey
    for (let j = 0; j <= next - y - 2; j++) {
      if (j) s.box([lane, y, z + j], [lane + 1, y + j - 1, z + j], 'stone_bricks')
      s.box([lane, y + j, z + j], [lane + 1, y + j, z + j], stair(fam, 'south'))
      s.clear([lane, y + j + 1, z + j], [lane + 1, y + j + 3, z + j])
    }
  })
  return { x0: keep.x0 - 1, x1: keep.x1 + 1, z0: keep.z0 - 1, z1: keep.z1 + 1 }   // a clear ring round it
}

/** Cut `r` into cells at least `size` a side. @param {Rect} r @param {number} size */
function grid(r, size) {
  const cuts = (/** @type {number} */ a0, /** @type {number} */ a1) => {
    const n = Math.max(1, Math.floor((a1 - a0 + 1) / size))
    return Array.from({ length: n }, (_, i) => [a0 + Math.round(i * (a1 - a0 + 1) / n), a0 + Math.round((i + 1) * (a1 - a0 + 1) / n) - 1])
  }
  /** @type {Rect[]} */
  const out = []
  for (const [x0, x1] of cuts(r.x0, r.x1)) for (const [z0, z1] of cuts(r.z0, r.z1)) out.push({ x0, x1, z0, z1 })
  return out
}

/**
 * Furnish one storey with feet at `y` and its ceiling block at `ceil`.
 * @param {S} s @param {Rect} r @param {number} y @param {number} ceil @param {Kind} kind
 * @param {{ keep?: Rect[], size?: number, lamps?: boolean, wood?: string }} [o]
 */
export function storey(s, r, y, ceil, kind, { keep = [], size = 6, lamps = true, wood = 'oak' } = {}) {
  const free = (/** @type {number} */ x, /** @type {number} */ z) => inRect(r, x, z) && !keep.some(k => inRect(k, x, z))
  for (const c of grid(r, size)) {
    /** @type {Put} */
    const put = (x, dy, z, k) => {
      if (!inRect(c, x, z) || !free(x, z) || dy >= ceil - y) return
      s.set(x, y + dy, z, k)
    }
    MODULES[kind](put, c, { r, h: ceil - y, wood, seed: cellHash(c.x0, y, c.z0, 5) })
    const lx = (c.x0 + c.x1 + 1) >> 1, lz = (c.z0 + c.z1 + 1) >> 1
    if (!lamps || !free(lx, lz)) continue
    if (ceil - y >= 4) hang(s, lx, y + 2, lz, ceil)
    else s.set(lx, ceil, lz, RECESSED)
  }
}

/** @type {Record<Kind, (put: Put, c: Rect, o: { r: Rect, h: number, wood: string, seed: number }) => void>} */
const MODULES = {
  office(put, { x0, x1, z0 }, { wood }) {
    for (const dz of [1, 4]) {
      for (let x = x0 + 1; x <= x0 + 3; x++) put(x, 0, z0 + dz, `${wood}_slab`)
      put(x0 + 1, 0, z0 + dz + 1, stair(wood, 'south')); put(x0 + 3, 0, z0 + dz + 1, stair(wood, 'south'))
    }
    put(x1, 0, z0 + 1, 'barrel'); put(x1, 0, z0 + 2, 'bookshelf'); put(x1, 1, z0 + 2, 'bookshelf')
    put(x0 + 2, 0, z0 + 3, 'gray_carpet')
  },
  lab(put, { x0, x1, z0, z1 }) {
    for (const dz of [1, 4]) {
      for (let x = x0 + 1; x < x1; x++) put(x, 0, z0 + dz, 'smooth_quartz_slab')
      for (let x = x0 + 1; x < x1; x += 2) put(x, 0, z0 + dz + 1, stair('spruce', 'south'))
    }
    put(x1, 0, z0 + 1, 'crafting_table'); put(x1, 0, z1, 'barrel'); put(x1, 0, z0 + 3, 'chest')
  },
  classroom(put, { x0, x1, z0 }, { wood }) {
    for (const dz of [1, 4]) for (let x = x0 + 1; x <= x1; x++) {
      put(x, 0, z0 + dz, `${wood}_slab`)
      put(x, 0, z0 + dz + 1, stair(wood, 'south'))
    }
  },
  library(put, { x0, x1, z0 }, { wood }) {
    for (let x = x0 + 1; x <= x1; x++) for (const dz of [1, 2]) { put(x, 0, z0 + dz, 'bookshelf'); put(x, 1, z0 + dz, 'bookshelf') }
    for (let x = x0 + 2; x < x1; x++) { put(x, 0, z0 + 4, `${wood}_slab`); put(x, 0, z0 + 5, stair(wood, 'south')) }
    put(x0 + 1, 0, z0 + 4, 'green_carpet'); put(x1, 0, z0 + 4, 'green_carpet')
  },
  dining(put, { x0, x1, z0 }, { wood }) {
    for (let x = x0 + 1; x <= x1; x++) {
      put(x, 0, z0 + 2, stair(wood, 'north'))
      put(x, 0, z0 + 3, `${wood}_slab`)
      put(x, 0, z0 + 4, stair(wood, 'south'))
    }
  },
  common(put, { x0, x1, z0 }, { wood, seed }) {
    const rug = RUGS[Math.floor(seed * RUGS.length)]
    for (let x = x0 + 1; x <= x0 + 3; x++) { put(x, 0, z0 + 1, stair('dark_oak', 'north')); put(x, 0, z0 + 4, rug) }
    put(x0 + 1, 0, z0 + 3, rug); put(x0 + 2, 0, z0 + 3, `${wood}_slab`); put(x0 + 3, 0, z0 + 3, rug)
    put(x0 + 2, 0, z0 + 5, stair('dark_oak', 'south'))
    put(x1, 0, z0 + 1, 'bookshelf'); put(x1, 0, z0 + 2, 'bookshelf'); put(x1, 1, z0 + 1, 'bookshelf')
  },
  /* A room with its own walls on the north and west, a door in each. */
  dorm(put, { x0, x1, z0, z1 }, { r, h, wood, seed }) {
    for (let y = 0; y < h; y++) {
      if (x0 > r.x0) for (let z = z0; z <= z1; z++) if (z !== z0 + 3 || y > 1) put(x0, y, z, 'white_terracotta')
      if (z0 > r.z0) for (let x = x0; x <= x1; x++) if (x !== x0 + 3 || y > 1) put(x, y, z0, 'white_terracotta')
    }
    const c = BEDS[Math.floor(seed * BEDS.length)]
    put(x0 + 1, 0, z1 - 1, `${c}_bed_south_foot`); put(x0 + 1, 0, z1, `${c}_bed_south_head`)
    put(x0 + 2, 0, z1, 'barrel'); put(x0 + 2, 1, z1, 'lantern')                          // bedside table and lamp
    put(x1, 0, z0 + 1, `${wood}_slab`); put(x1, 0, z0 + 2, `${wood}_slab`); put(x1 - 1, 0, z0 + 1, stair(wood, 'west'))
    put(x1, 0, z1 - 1, 'bookshelf'); put(x1, 1, z1 - 1, 'bookshelf')
    put(x1, 0, z1, 'barrel'); put(x1, 1, z1, 'barrel')                                      // wardrobe
    put(x0 + 1, 0, z0 + 1, 'chest')
    const rug = RUGS[Math.floor(seed * 7) % RUGS.length]
    for (const [dx, dz] of [[2, 3], [3, 3], [2, 4], [3, 4]]) put(x0 + dx, 0, z0 + dz, rug)
    if (z0 > r.z0) put(x0 + 2, 1, z0 + 1, `${POSTERS[Math.floor(seed * 13) % POSTERS.length]}_wall_banner_south`)
  },
}

/**
 * Light a hall from pendants over a grid of cells; `floor(x, z)` is the local
 * floor height (for a raked theatre), the rods run up to the ceiling.
 * @param {S} s @param {Rect} r @param {number} ceil
 */
export function pendants(s, r, ceil, floor = (/** @type {number} */ x, /** @type {number} */ z) => 0, size = 6) {
  for (const c of grid(r, size)) {
    const x = (c.x0 + c.x1 + 1) >> 1, z = (c.z0 + c.z1 + 1) >> 1
    hang(s, x, floor(x, z) + 2, z, ceil)
  }
}

/** Doorway `w` wide and 3 high through the wall(s) between two cells. @param {S} s */
export function door(s, /** @type {number[]} */ a, /** @type {number[]} */ b) { s.clear(a, [b[0], b[1] + 2, b[2]]) }

/** Hall banners where portraits would hang, at `y` on a wall cell list (see POSTERS on why not paintings). @param {S} s */
export function portraits(s, /** @type {Array<[number, number]>} */ cells, /** @type {number} */ y, /** @type {string} */ facing) {
  const colours = ['red', 'white', 'black']
  cells.forEach(([x, z], i) => s.set(x, y, z, `${colours[i % colours.length]}_wall_banner_${facing}`))
}

/** A brick fireplace against a wall, its firebox a warm light. @param {S} s */
export function fireplace(s, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {'x' | 'z'} */ along) {
  const at = (/** @type {number} */ d) => along === 'x' ? [x + d, z] : [x, z + d]
  for (const d of [-1, 0, 1]) { const [px, pz] = at(d); s.box([px, y, pz], [px, y + 2, pz], 'bricks') }
  const [fx, fz] = at(0)
  s.set(fx, y, fz, 'magma_block'); s.set(fx, y + 1, fz, WARM)
}
