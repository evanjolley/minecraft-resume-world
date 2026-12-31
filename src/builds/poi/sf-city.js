/*
 * PATRONUS-SF: the neighbours and the skyline around One Post. Every one is
 * a closed volume from ../city.js (four sides, a roof, a dark core, lit
 * windows), so nothing around the plaza is a flat slab any more.
 *
 * Research, sources and what is a default: docs/pois/patronus-sf.md,
 * "Neighbours and skyline".
 *
 * Coordinates are FULL plot coordinates (patronus-sf.js pads the old plot by
 * PAD.x to the east and PAD.z to the north and builds the plaza and tower at
 * that offset). +x is WEST, +z is SOUTH.
 *
 * SCALE: plan 1:1 like the plaza; heights at One Post's own compression
 * (161 m drawn as 88 blocks, so V = 0.55 a metre). The skyline towers are
 * taller than the world's ceiling allows at that scale (ground + 96), so they
 * stop at 95 and keep their order: Salesforce > Transamerica > 555 California.
 * Their distance is compressed too: they stand at the edge of the plot in
 * the right compass direction.
 */
import { volume, gridSkin, chamfered, WARM_ONLY } from '../city.js'
import { tree } from '../kit.js'

export const V = 0.55
const m = (metres) => Math.round(metres * V)

/** Market St's north building line (lot side) and south building line, in
 *  full coordinates: t = (x - 52) - (z - 72). */
const t = (x, z) => (x - 52) - (z - 72)
const northOfMarket = (x, z) => t(x, z) >= 1
const southOfMarket = (x, z) => t(x, z) <= -45

/** Filled in by build; read by test/185-city-volumes.spec.js. */
export const registry = []

/* ------------------------------------------------------------ the north */

/** 1 Montgomery: Willis Polk's 1908 banking hall, cut down in 1982 to its
 *  base, with the public roof terrace on top. Paired Tuscan columns. */
function bankingHall(s) {
  const x0 = 52, x1 = 90, z0 = 26, z1 = 55, h = m(15)
  volume(s, {
    name: '1 Montgomery banking hall', box: [x0, z0, x1, z1], y1: h,
    core: 'smooth_sandstone', roof: 'smooth_stone', lit: (hh) => (hh < 5 ? 0.45 : 0),
    skin: (c) => {
      if (c.h === h) return 'smooth_sandstone'                      // parapet course
      if (c.h === h - 1) return 'cut_sandstone'                     // entablature
      const k = c.u % 7
      if (k === 0 || k === 1) return 'quartz_pillar'               // paired columns
      if (c.h === 0) return 'polished_granite'                     // pedestal course
      if (k === 4 && c.h === h - 2) return 'chiseled_sandstone'    // keystone
      return c.h <= h - 2 ? 'glass' : 'smooth_sandstone'
    },
  }, registry)
  // The roof terrace: paving, planters, trees and benches.
  const r = s.at(0, h + 1, 0)
  r.rect([x0 + 2, z0 + 2], [x1 - 2, z1 - 2], -1, 'polished_andesite')
  for (const [x, z] of [[58, 32], [70, 32], [82, 32], [58, 48], [70, 48], [82, 48]]) {
    r.box([x - 1, -1, z - 1], [x + 1, -1, z + 1], 'moss_block')
    tree(r, x, z, { log: 'birch_log', leaves: 'oak_leaves' })
  }
  for (let x = x0 + 1; x <= x1 - 1; x++) for (const z of [z0 + 1, z1 - 1]) r.set(x, 0, z, 'polished_andesite_slab')
  for (let z = z0 + 1; z <= z1 - 1; z++) for (const x of [x0 + 1, x1 - 1]) r.set(x, 0, z, 'polished_andesite_slab')
  for (const z of [38, 42]) r.box([64, 0, z], [76, 0, z], 'stripped_oak_wood')
  r.set(64, 0, 40, 'sea_lantern'); r.set(76, 0, 40, 'sea_lantern')
}

/** Crocker Galleria: three levels of shops under a glazed barrel vault that
 *  runs north from Post. The vault is a closed glass shell, lit inside. */
function galleria(s) {
  const x0 = 92, x1 = 132, z0 = 24, z1 = 55, h = m(15), cx = 112, R = 9
  volume(s, {
    name: 'Crocker Galleria', box: [x0, z0, x1, z1], y1: h,
    core: 'black_concrete', roof: 'smooth_stone', lit: (hh) => (hh < 3 ? 0.55 : 0.09),
    skin: (c) => {
      if (c.h === h) return 'smooth_quartz'
      // The Post St entrance: a tall glazed arch on the vault's axis.
      if (c.z === z1 && Math.abs(c.x - cx) <= 4 && c.h < h - 1) return Math.abs(c.x - cx) === 4 ? 'smooth_quartz' : 'glass'
      if (c.u % 4 === 0) return 'smooth_quartz'
      return c.h % 3 === 2 ? 'polished_diorite' : 'glass'
    },
  }, registry)
  // The vault: a half cylinder of glass with iron ribs, gables at each end.
  for (let z = z0 + 1; z <= z1 - 1; z++) {
    for (let dx = -R; dx <= R; dx++) {
      const topAt = (d) => (d > R ? -1 : Math.round(Math.sqrt(R * R - d * d)))
      const top = topAt(Math.abs(dx)), next = topAt(Math.abs(dx) + 1)
      for (let dy = 0; dy <= top; dy++) {
        // the arc, plus every cell the next column out leaves exposed
        const shell = dy === top || dy > next
        const gable = z === z0 + 1 || z === z1 - 1
        const x = cx + dx, y = h + 1 + dy
        if (shell) s.set(x, y, z, z % 4 === 0 ? 'polished_blackstone' : 'light_blue_stained_glass')
        else if (gable) s.set(x, y, z, dx % 3 === 0 ? 'polished_blackstone' : 'glass')
        else s.set(x, y, z, 'air')
      }
    }
  }
  // The arcade floor under the vault (it is the roof of the volume): lit.
  for (let z = z0 + 3; z <= z1 - 3; z += 4) s.set(cx, h, z, 'sea_lantern')
  galleriaFloor(s, h, cx, z0 + 2, z1 - 2)
  registry.push({ name: 'Crocker Galleria vault', box: [cx - R, z0 + 1, cx + R, z1 - 1], y0: h + 1, y1: h + 1 + R, emitters: 0, shell: true })
}

/** The vault's lift: a lit pad on the Post sidewalk under the arch, and one back down inside. */
export const GALLERIA_LIFT = [
  { id: 'galleria-up', from: { min: [111, 0, 56], max: [113, 2, 57] }, to: { x: 112.5, y: m(15) + 1, z: 50.5, heading: 0 } },
  { id: 'galleria-down', from: { min: [111, m(15) + 1, 52], max: [113, m(15) + 3, 53] }, to: { x: 112.5, y: 0, z: 58.5, heading: Math.PI } },
]

/** The arcade under the vault: shop fronts down both sides, cafe tables,
 *  planters and lamp posts down the middle. Feet at h + 1. */
function galleriaFloor(s, h, cx, z0, z1) {
  const y = h + 1
  for (let x = 111; x <= 113; x++) for (const z of [52, 53]) s.set(x, h, z, 'sea_lantern')
  for (let z = 56; z <= 57; z++) for (let x = 111; x <= 113; x++) s.set(x, -1, z, 'sea_lantern')
  for (let z = z0; z <= z1 - 3; z++) {
    const shop = Math.floor((z - z0) / 4) % 2 ? 'blue' : 'pink'
    for (const x of [cx - 7, cx + 7]) {
      s.set(x, y, z, (z - z0) % 4 === 3 ? 'barrel' : 'chest')
      s.set(x + (x < cx ? 1 : -1), y, z, `${shop}_carpet`)
    }
  }
  for (let z = z0 + 1; z <= z1 - 4; z += 6) {
    for (const x of [cx - 3, cx + 3]) {
      s.set(x, y, z, 'spruce_slab')
      s.set(x, y, z - 1, `spruce_stairs`); s.set(x, y, z + 1, 'spruce_stairs_south_bottom')
    }
    s.set(cx, y, z + 3, 'moss_block'); s.set(cx, y + 1, z + 3, 'fern')
    for (const x of [cx - 5, cx + 5]) { s.set(x, y, z + 3, 'spruce_fence'); s.set(x, y + 1, z + 3, 'spruce_fence'); s.set(x, y + 2, z + 3, 'lantern') }
  }
}

/** One Montgomery Tower (120 Kearny): red granite columns, square windows
 *  in aluminium frames, a black granite and steel base two floors high. */
function oneMontgomeryTower(s) {
  const x0 = 136, x1 = 169, z0 = 26, z1 = 55, h = m(152)
  volume(s, {
    name: 'One Montgomery Tower', box: [x0, z0, x1, z1], y1: h,
    roof: 'polished_granite', lit: (hh) => (hh < 5 ? 0.5 : 0.04),
    inside: chamfered(x0, z0, x1, z1, 2),
    skin: (c) => {
      if (c.h < 5) return c.u % 4 === 0 ? 'polished_blackstone' : c.h === 4 ? 'iron_block' : 'glass'
      if (c.h >= h - 1) return 'polished_granite'
      const col = c.u % 4 === 0, line = c.h % 3 === 1
      if (col) return 'polished_granite'
      if (line) return (c.u % 4 === 2) ? 'granite' : 'light_gray_concrete'   // the small squares where four windows meet
      return 'gray_stained_glass'
    },
  }, registry)
}

/** 555 California: polished carnelian granite and faceted bronze-tinted bay
 *  windows, a sawtooth wall. Drawn as notches every fourth cell. */
function california555(s) {
  const x0 = 134, x1 = 166, z0 = 0, z1 = 14, h = 92
  volume(s, {
    name: '555 California', box: [x0, z0, x1, z1], y1: h,
    roof: 'polished_granite', lit: 0.04,
    inside: (x, _y, z) => !((x === x0 || x === x1 || z === z1) && (x + z) % 4 === 0),
    skin: (c) => (c.h >= h - 1 || c.h % 4 === 0 ? 'polished_granite' : (c.u % 4 === 2 ? 'polished_granite' : 'brown_stained_glass')),
  }, registry)
}

/** The Transamerica Pyramid: white quartz-aggregate precast, tapering to an
 *  aluminium-clad spire, with the two wings (lift shaft east, stair west). */
function transamerica(s) {
  const cx = 106, cz = 7, top = 80
  const half = (y) => Math.max(0, Math.round(7.5 * (1 - y / top)))
  volume(s, {
    name: 'Transamerica Pyramid', box: [cx - 9, cz - 7, cx + 9, cz + 7], y1: top, lit: 0.04, litKeys: WARM_ONLY,
    roof: 'light_gray_concrete',
    inside: (x, y, z) => {
      const r = half(y)
      if (Math.abs(x - cx) <= r && Math.abs(z - cz) <= r) return true
      // wings: two blocks proud on the east and west faces, y 34..70
      return y >= 34 && y <= 70 && Math.abs(z - cz) <= 1 && Math.abs(x - cx) <= r + 2 && r >= 1
    },
    skin: (c) => (c.h % 2 === 0 || c.u % 2 === 0 ? 'smooth_quartz' : 'gray_stained_glass'),
  }, registry)
  // The spire: aluminium panels to the ceiling.
  for (let y = top + 1; y <= 95; y++) {
    const r = y < 88 ? 1 : 0
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) s.set(cx + dx, y, cz + dz, 'light_gray_concrete')
  }
  s.set(cx, 95, cz, 'sea_lantern')
}

/* ------------------------------------------------------- east of Montgomery */

/** 44 Montgomery (1967, 43 floors, aluminium clad) on the corner, and the
 *  Hobart Building (Willis Polk, 1914) beside it on Market, terra-cotta clad
 *  with its lozenge tower rising from the centre. */
function eastOfMontgomery(s) {
  volume(s, {
    name: '44 Montgomery', box: [14, 0, 33, 40], y1: m(172) > 94 ? 94 : m(172), lit: 0.04,
    inside: (x, _y, z) => northOfMarket(x, z) && z <= x + 12,
    roof: 'light_gray_concrete',
    skin: gridSkin({ bay: 2, floor: 2, winRows: 1, pier: 'light_gray_concrete', spandrel: 'iron_block', glass: 'gray_stained_glass', base: 4, basePier: 'polished_andesite', band: 'polished_andesite' }),
  }, registry)
  const hb = m(86)
  volume(s, {
    name: 'Hobart Building', box: [0, 0, 12, 31], y1: hb, lit: 0.054,
    inside: (x, y, z) => {
      if (!northOfMarket(x, z)) return false
      if (y < hb - 18) return true
      return Math.abs(x - 6) + Math.abs(z - 16) <= 7                  // the lozenge
    },
    roof: 'cut_sandstone',
    skin: (c) => {
      if (c.h < 4) return c.u % 4 === 0 ? 'smooth_sandstone' : c.h === 3 ? 'cut_sandstone' : 'glass'
      if (c.h === hb - 19 || c.h === hb) return 'chiseled_sandstone'
      return c.u % 2 === 0 || c.h % 2 === 0 ? 'smooth_sandstone' : 'glass'
    },
  }, registry)
}

/* ------------------------------------------------------ west on the lot */

function westOnTheLot(s) {
  const lot = (x, z) => northOfMarket(x, z) && t(x, z) >= 2
  volume(s, {
    name: 'bank building west of One Post (OSM 32946665)', box: [128, 72, 152, 100], y1: m(43), lit: (hh) => (hh < 4 ? 0.5 : 0.054),
    inside: (x, _y, z) => lot(x, z), roof: 'smooth_stone',
    skin: gridSkin({ bay: 3, floor: 3, winRows: 2, pier: 'smooth_sandstone', spandrel: 'cut_sandstone', glass: 'glass', base: 4, basePier: 'polished_granite', band: 'polished_granite', top: 1, y1: m(43), crown: 'chiseled_sandstone' }),
  }, registry)
  volume(s, {
    name: '650 Market', box: [128, 101, 169, 167], y1: m(22), lit: (hh) => (hh < 4 ? 0.5 : 0.068),
    inside: (x, _y, z) => lot(x, z), roof: 'gray_concrete',
    skin: gridSkin({ bay: 4, floor: 3, winRows: 2, pier: 'light_gray_concrete', spandrel: 'light_gray_concrete', glass: 'glass', base: 4, basePier: 'polished_blackstone', band: 'polished_blackstone' }),
  }, registry)
  volume(s, {
    name: 'west of the bank (OSM, height untagged)', box: [153, 72, 169, 100], y1: 20, lit: 0.054,
    inside: (x, _y, z) => lot(x, z), roof: 'stone_bricks',
    skin: gridSkin({ bay: 3, floor: 3, winRows: 2, pier: 'bricks', spandrel: 'bricks', glass: 'glass', base: 4, basePier: 'stone_bricks', band: 'stone_bricks', top: 1, y1: 20, crown: 'stone_bricks' }),
  }, registry)
}

/* ------------------------------------------------------- south of Market */

function southOfMarketRow(s) {
  // The Palace Hotel (Trowbridge & Livingston, 1909, 9 floors, 37 m), with
  // the Garden Court's glass roof in the middle of the block.
  const ph = m(37)
  volume(s, {
    name: 'Palace Hotel', box: [28, 93, 92, 160], y1: ph, lit: (hh) => (hh < 3 ? 0.5 : 0.081),
    inside: (x, _y, z) => southOfMarket(x, z),
    roof: (x, z) => (Math.abs(x - 64) <= 7 && Math.abs(z - 132) <= 9 ? 'light_blue_stained_glass' : 'bricks'),
    skin: (c) => {
      if (c.h >= ph - 1) return c.h === ph ? 'cut_sandstone' : 'chiseled_sandstone'
      if (c.h < 3) return c.u % 4 === 0 ? 'smooth_sandstone' : c.h === 2 ? 'cut_sandstone' : 'glass'
      if (c.h === 3) return 'cut_sandstone'
      return c.u % 2 === 0 || c.h % 2 === 0 ? 'smooth_sandstone' : 'glass'
    },
  }, registry)
  // Glow under the Garden Court's glass.
  for (let z = 125; z <= 139; z += 3) for (let x = 58; x <= 70; x += 3) if (z >= x + 68) s.set(x, ph - 1, z, 'shroomlight')
  // A low block between the Palace and the plot edge.
  volume(s, {
    name: 'south of Market, west of the Palace', box: [93, 158, 104, 167], y1: 14, lit: 0.054,
    inside: (x, _y, z) => southOfMarket(x, z), roof: 'gray_concrete',
    skin: gridSkin({ bay: 3, floor: 3, winRows: 2, pier: 'bricks', glass: 'glass', base: 4, basePier: 'stone_bricks', band: 'stone_bricks' }),
  }, registry)
  // 33 New Montgomery (OSM 20 floors, 80 m), east of the Palace.
  volume(s, {
    name: '33 New Montgomery', box: [0, 108, 24, 140], y1: m(80), lit: 0.045, litKeys: WARM_ONLY,
    inside: (x, _y, z) => southOfMarket(x, z), roof: 'gray_concrete',
    skin: gridSkin({ bay: 2, floor: 2, winRows: 1, pier: 'white_concrete', spandrel: 'white_concrete', glass: 'light_blue_stained_glass', base: 4, basePier: 'polished_andesite', band: 'polished_andesite' }),
  }, registry)
  volume(s, {
    name: 'south of Market, the far corner', box: [0, 141, 27, 167], y1: 22, lit: 0.054,
    inside: (x, _y, z) => southOfMarket(x, z), roof: 'gray_concrete',
    skin: gridSkin({ bay: 3, floor: 3, winRows: 2, pier: 'smooth_sandstone', glass: 'glass', base: 4, basePier: 'polished_andesite', band: 'polished_andesite' }),
  }, registry)
}

/** Salesforce Tower, due east of One Post across Market (326 m, the tallest
 *  in the city): a rounded square that tapers, and the nine-floor LED crown
 *  ("Day for Night", Jim Campbell) lit at night. */
function salesforce(s) {
  const cx = 9, cz = 96, top = 95
  const r = (y) => 9 - 2.5 * (y / top)
  volume(s, {
    name: 'Salesforce Tower', box: [0, 87, 18, 105], y1: top, lit: (hh) => (hh > top - 9 ? 0.35 : 0.04), litKeys: WARM_ONLY,
    roof: 'white_concrete',
    inside: (x, y, z) => {
      const R = r(y), dx = Math.abs(x - cx) / R, dz = Math.abs(z - cz) / R
      return dx ** 4 + dz ** 4 <= 1
    },
    skin: (c) => {
      if (c.h > top - 9) return (c.u + c.h) % 2 ? 'white_stained_glass' : 'white_concrete'   // the open crown
      return c.h % 3 === 0 ? 'white_concrete' : 'light_gray_stained_glass'
    },
  }, registry)
}

/* ------------------------------------------------------------- streets */

/** Sutter St along the north, under the skyline, and the far Montgomery. */
function northStreets(s) {
  for (let x = 0; x < 170; x++) {
    for (let z = 15; z <= 25; z++) {
      const road = z >= 17 && z <= 23
      if (x >= 38 && x <= 47) continue
      s.set(x, -1, z, road ? 'gray_concrete' : (z === 16 || z === 24 ? 'polished_granite' : 'smooth_stone'))
    }
  }
  // Lamps on Sutter, lit.
  for (let x = 56; x < 170; x += 14) { s.pillar(x, 24, 0, 5, 'polished_deepslate'); s.set(x, 6, 24, 'glowstone') }
}

export function buildCity(s) {
  registry.length = 0
  northStreets(s)
  bankingHall(s)
  galleria(s)
  oneMontgomeryTower(s)
  california555(s)
  transamerica(s)
  eastOfMontgomery(s)
  westOnTheLot(s)
  southOfMarketRow(s)
  salesforce(s)
  return registry
}
