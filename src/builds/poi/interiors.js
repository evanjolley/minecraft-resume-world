// @ts-check
/*
 * Office and studio furniture shared by the city POIs (NY, SF, Bilibili).
 * Every helper takes a stamper and the feet height `y` of the floor it
 * stands on. Lights are lanterns hung on iron-bar chains or flush fixtures.
 */

/** @typedef {{ set(x: number, y: number, z: number, k: string): any, box(a: number[], b: number[], k: string): any }} S */

/** A bottom stair whose back is on `back`, so a seat faces away from it. */
export const seat = (/** @type {string} */ fam, /** @type {'north' | 'south' | 'east' | 'west'} */ back) =>
  back === 'north' ? `${fam}_stairs` : `${fam}_stairs_${back}_bottom`

/** A lantern hung on a chain from the ceiling block at `ceil` down to `ly`. @param {S} s */
export function hang(s, /** @type {number} */ x, /** @type {number} */ ly, /** @type {number} */ z, /** @type {number} */ ceil) {
  for (let yy = ly + 1; yy < ceil; yy++) s.set(x, yy, z, 'iron_bars')
  s.set(x, ly, z, 'lantern_hanging')
}

/** A fern in a moss planter. @param {S} s */
export function plant(s, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z) {
  s.set(x, y, z, 'moss_block'); s.set(x, y + 1, z, 'fern')
}

/**
 * Two rows of desks facing each other along x, `n` long, from (x, z): chairs
 * at z and z + 3, desks at z + 1 and z + 2 with a monitor at each seat, a
 * carpet rug round the whole pod.
 * @param {S} s
 */
export function deskPod(s, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, n = 6,
  { rug = 'gray_carpet', wood = 'birch', chair = 'dark_oak' } = {}) {
  s.box([x - 1, y, z - 1], [x + n, y, z + 4], rug)
  for (let i = 0; i < n; i++) {
    s.set(x + i, y, z + 1, `${wood}_slab_top`); s.set(x + i, y, z + 2, `${wood}_slab_top`)
    if (i % 2 === 0) {
      s.set(x + i, y + 1, z + 1, 'dark_oak_trapdoor_south_bottom_open')
      s.set(x + i, y + 1, z + 2, 'dark_oak_trapdoor_north_bottom_open')
      s.set(x + i, y, z, seat(chair, 'north')); s.set(x + i, y, z + 3, seat(chair, 'south'))
    } else {
      s.set(x + i, y + 1, z + 1, 'black_carpet'); s.set(x + i, y + 1, z + 2, 'black_carpet')
    }
  }
}

/**
 * A meeting table along x from (x0, z) to (x1, z + 1) with chairs either side
 * and a screen on the wall at `screen` (an x, facing the table's end).
 * @param {S} s
 */
export function meeting(s, /** @type {number} */ x0, /** @type {number} */ x1, /** @type {number} */ y, /** @type {number} */ z,
  { rug = 'light_gray_carpet', wood = 'spruce', chair = 'dark_oak' } = {}) {
  s.box([x0 - 1, y, z - 2], [x1 + 1, y, z + 3], rug)
  s.box([x0, y, z], [x1, y, z + 1], `${wood}_slab_top`)
  for (let x = x0; x <= x1; x += 2) { s.set(x, y, z - 1, seat(chair, 'north')); s.set(x, y, z + 2, seat(chair, 'south')) }
}

/** A sofa of stairs along x with its back to `back`, a rug and a low table in front. @param {S} s */
export function lounge(s, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, n = 4,
  { cloth = 'light_blue', rug = 'white_carpet', back = /** @type {'north' | 'south'} */ ('north') } = {}) {
  const d = back === 'north' ? 1 : -1
  s.box([x, y, z + d], [x + n - 1, y, z + 3 * d], rug)
  for (let i = 0; i < n; i++) s.set(x + i, y, z, seat('quartz', back))
  s.set(x - 1, y, z, `${cloth}_wool`); s.set(x + n, y, z, `${cloth}_wool`)   // arms
  s.box([x + 1, y, z + 2 * d], [x + n - 2, y, z + 2 * d], 'spruce_slab')
}

/** A kitchen run along x: a fridge, counter and coffee machine, stools at the island. @param {S} s */
export function kitchen(s, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, n = 8, back = /** @type {'north' | 'south'} */ ('south')) {
  const d = back === 'south' ? -1 : 1
  s.box([x, y, z], [x + 1, y + 2, z], 'iron_block')                                     // fridge
  s.box([x + 2, y, z], [x + n - 1, y, z], 'smooth_quartz')
  s.set(x + 3, y + 1, z, 'smoker'); s.set(x + 5, y + 1, z, 'barrel'); s.set(x + 6, y + 1, z, 'chest')
  s.box([x + 2, y, z + 3 * d], [x + n - 2, y, z + 3 * d], 'smooth_quartz_slab_top')       // island
  for (let i = 2; i <= n - 2; i += 2) s.set(x + i, y, z + 4 * d, 'spruce_trapdoor')     // stools
  s.box([x + 2, y, z + d], [x + n - 1, y, z + 2 * d], 'white_carpet')
}
