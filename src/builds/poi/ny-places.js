// Nologo-ny grown plot in full coordinates (170 x 252, +x WEST, +z SOUTH); the corner is x 20..149, z 70..181. Research in docs/pois/nologo-ny-additions.md. Distances compressed, bearings kept.
import { tree, streetLamp } from '../kit.js'
import { volume, WARM } from '../city.js'
import { registry } from './ny-city.js'

const ROADS = {
  x: [[33, 47, 'Broadway'], [118, 126, 'Mercer']],
  z: [[59, 66, 'cross street'], [127, 146, 'Houston'], [187, 194, 'Prince'], [247, 251, 'Broome']],
}
const W = 170, D = 252

/** Draw first: nologo-ny.js repaves the corner's own streets over these. */
export function buildStreets(s) {
  for (const [a, b] of ROADS.x) for (const x of [a - 1, b + 1]) s.box([x, -1, 0], [x, -1, D - 1], 'polished_andesite')
  for (const [a, b] of ROADS.z) for (const z of [a - 1, b + 1]) if (z < D) s.box([0, -1, z], [W - 1, -1, z], 'polished_andesite')
  for (const [a, b] of ROADS.x) s.box([a, -1, 0], [b, -1, D - 1], 'gray_concrete')
  for (const [a, b] of ROADS.z) s.box([0, -1, a], [W - 1, -1, b], 'gray_concrete')
  const lamp = { post: 'polished_blackstone_wall', head: 'lantern', h: 4 }
  for (const z of [6, 22, 38, 52, 212, 228, 240]) for (const x of [29, 51, 116]) streetLamp(s, x, z, lamp)
}

function square(s) {
  s.box([130, -1, 0], [169, -1, 55], 'grass')
  s.box([150, -1, 0], [154, -1, 55], 'polished_andesite')
  s.box([130, -1, 48], [169, -1, 50], 'polished_andesite')
  s.box([142, -1, 2], [162, -1, 18], 'polished_andesite')
  const F = { x: 152, z: 34, r: 7 }
  for (let dx = -10; dx <= 10; dx++) {
    for (let dz = -10; dz <= 10; dz++) {
      const d = Math.hypot(dx, dz), x = F.x + dx, z = F.z + dz
      if (d <= F.r - 1) {
        s.set(x, -1, z, 'water')
        s.set(x, -2, z, dx % 3 === 0 && dz % 3 === 0 ? 'sea_lantern' : 'smooth_quartz')
      } else if (d <= F.r + 0.4) {
        s.set(x, -1, z, 'smooth_quartz'); s.set(x, 0, z, 'smooth_quartz_slab')
      } else if (d <= F.r + 3.4) s.set(x, -1, z, 'polished_andesite')
    }
  }
  s.pillar(F.x, F.z, -1, 0, 'smooth_quartz'); s.set(F.x, 1, F.z, 'sea_lantern')
  for (const [x, z] of [[134, 24], [166, 24], [134, 42], [166, 42], [134, 54], [166, 54], [137, 6], [166, 6]]) tree(s, x, z)
  const lamp = { post: 'polished_blackstone_wall', head: 'lantern', h: 4 }
  for (const [x, z] of [[148, 22], [156, 22], [148, 46], [156, 46], [141, 34], [163, 34], [148, 1], [156, 1]]) streetLamp(s, x, z, lamp)
}

function arch(s) {
  const cx = 152
  for (let y = 0; y <= 22; y++) {
    for (let x = 144; x <= 160; x++) {
      const dx = x - cx, ring = dx * dx + (y - 9) ** 2
      if (Math.abs(dx) <= 4 && (y <= 9 || ring <= 20.25)) continue
      const k = y >= 20 ? 'smooth_quartz'
        : y === 19 ? 'quartz_bricks'
          : y >= 17 ? 'chiseled_quartz_block'
            : dx === 0 && y === 14 ? 'chiseled_quartz_block'
              : y >= 9 && Math.abs(dx) <= 5 && ring <= 36 ? 'smooth_quartz'
                : 'calcite'
      s.box([x, y, 6], [x, y, 14], k)
    }
  }
  for (let x = 143; x <= 161; x++) for (const z of [5, 15]) s.set(x, 19, z, 'smooth_quartz_slab_top')
  for (let z = 5; z <= 15; z++) for (const x of [143, 161]) s.set(x, 19, z, 'smooth_quartz_slab_top')
  for (let x = 144; x <= 160; x += 4) for (const z of [6, 14]) s.set(x, 18, z, 'pearlescent_froglight')
  for (const x of [144, 160]) s.set(x, 18, 10, 'pearlescent_froglight')
  for (const nx of [145, 158]) {
    s.clear([nx, 2, 6], [nx + 1, 10, 7])
    s.box([nx, 2, 7], [nx + 1, 8, 7], 'quartz_pillar')
  }
  s.set(cx, 13, 10, 'lantern')
  for (const x of [145, 147, 157, 159]) for (const z of [4, 16]) s.set(x, -1, z, 'sea_lantern')
}

/** Spire height (y 57) is a default, not sourced (docs/pois/nologo-ny-additions.md section 6). */
function graceChurch(s) {
  s.box([0, -1, 0], [27, -1, 23], 'grass')
  s.box([21, -1, 11], [27, -1, 13], 'polished_andesite')
  volume(s, {
    name: 'Grace Church nave', box: [2, 4, 20, 20], y1: 20, lit: 0.4, litKeys: WARM, roof: 'deepslate_tiles',
    inside: (_x, y, z) => Math.abs(z - 12) <= 8 - Math.max(0, y - 12),
    skin: (c) => {
      if (c.h >= 12 && c.n[1]) return 'deepslate_tiles'
      if (c.n[0] && Math.hypot(c.z - 12, c.y - 13) < 2.6) return 'blue_stained_glass'
      if (c.u % 4 === 0) return 'stone_bricks'
      return c.h >= 2 && c.h <= 9 && c.u % 4 === 2 ? 'red_stained_glass' : 'calcite'
    },
  }, registry)
  volume(s, {
    name: 'Grace Church tower', box: [21, 9, 27, 15], y1: 30, lit: 0.6, litKeys: WARM,
    skin: (c) => {
      if (c.n[0] === 1 && c.h <= 4 && Math.abs(c.z - 12) <= 1) return 'dark_oak_planks'
      if (c.h >= 18 && c.h <= 25 && c.u % 3 === 0) return 'glass'
      return c.u % 6 === 0 ? 'stone_bricks' : 'calcite'
    },
  }, registry)
  s.set(28, 5, 12, 'sea_lantern')
  for (let x = 21; x <= 27; x++) for (const z of [9, 15]) s.set(x, 31, z, 'stone_brick_wall')
  for (let z = 9; z <= 15; z++) for (const x of [21, 27]) s.set(x, 31, z, 'stone_brick_wall')
  for (const [x, z] of [[21, 9], [27, 9], [21, 15], [27, 15]]) s.pillar(x, z, 32, 34, 'stone_brick_wall')
  for (let y = 32; y <= 56; y++) {
    const r = Math.floor(3 * (56 - y) / 25)
    s.box([24 - r, y, 12 - r], [24 + r, y, 12 + r], 'calcite')
  }
  s.set(24, 57, 12, 'stone_brick_wall')
}

function subway(s, x, z0) {
  for (let j = 0; j < 7; j++) {
    const z = z0 + j, floor = -1 - Math.min(j, 3)
    s.box([x + 1, floor, z], [x + 2, floor, z], 'stone_bricks')
    if (floor < -1) s.clear([x + 1, floor + 1, z], [x + 2, -1, z])
    for (const wx of [x, x + 3]) { s.box([wx, -4, z], [wx, -1, z], 'white_glazed_terracotta'); s.set(wx, 0, z, 'green_concrete') }
  }
  s.box([x + 1, -4, z0 + 7], [x + 2, -1, z0 + 7], 'white_glazed_terracotta')
  s.box([x, 0, z0 + 7], [x + 3, 0, z0 + 7], 'green_concrete')
  for (const wx of [x, x + 3]) { s.set(wx, 1, z0, 'green_concrete'); s.set(wx, 2, z0, 'verdant_froglight') }
}

const STOREYS = [[0, 5], [6, 9], [10, 13], [14, 17], [18, 21]]
function haughwout(s) {
  volume(s, {
    name: 'Haughwout Building', box: [0, 222, 26, 243], y1: 23, litKeys: WARM,
    lit: (h) => (h < 6 ? 0.3 : 0.1),
    skin: (c) => {
      if (c.h >= 22 || STOREYS.some(([, t]) => c.h === t + 1)) return 'stone'
      const street = c.n[0] === 1 || c.n[1] === 1
      return street || c.u % 3 === 1 ? 'glass' : 'light_gray_concrete'
    },
  }, registry)
  const faces = [[(u, k) => [26 + k, u], 222, 244], [(u, k) => [u, 243 + k], 0, 27]]
  for (const [lane, a, b] of faces) {
    for (let u = a; u <= b; u++) {
      const m = (u - a) % 4, [x1, z1] = lane(u, 1), [x2, z2] = lane(u, 2)
      for (const [y0, t] of STOREYS) {
        if (m === 0) s.pillar(x1, z1, y0, t, 'andesite_wall')
        else if (m !== 2) s.set(x1, t, z1, 'light_gray_concrete')
        if (t < 21) { s.set(x1, t + 1, z1, 'stone'); s.set(x2, t + 1, z2, 'smooth_stone_slab_top') }
      }
      s.box([x1, 22, z1], [x1, 23, z1], 'stone')
      s.set(x2, 22, z2, 'smooth_stone_slab_top'); s.set(x2, 23, z2, 'stone_slab')
    }
  }
}

export function buildPlaces(s) {
  square(s)
  arch(s)
  graceChurch(s)
  subway(s, 28, 199)
  subway(s, 49, 199)
  haughwout(s)
}
