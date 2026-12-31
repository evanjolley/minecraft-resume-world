// POI bilibili: Evan's channel as a giant TV you walk into, a stylised set. Research and brand palette in docs/pois/bilibili.md.
// No logos or character art. Danmu is generic platform slang, never words put in Evan's mouth. Chart is one block per 10,000 followers.
// Local 90 x 80, y = 0 the first air. The visitor faces -z, so +x is the viewer's LEFT and lettering on a south-facing wall is mirrored (docs/builds/README.md).
import { seat } from './interiors.js'
import { wordRows, wordWidth } from '../lettering.js'
import { cellHash } from '../night.js'
import { paintingSlot } from '../kit.js'
import { buildSkyline, PROM, TOWERS, wallX, ridgeY } from './bilibili-skyline.js'

// Plot grew per docs/pois/bilibili-additions.md; this file keeps the old 90 x 80 coordinates and build() offsets them by PAD.
// PAD is symmetric about the old centre so poiGeometry keeps every old block's world coordinate.
export const PAD = { x: 51, z: 18 }
export const SIZE = { w: 192, d: 116 }
const sh = (p) => ({ ...p, x: p.x + PAD.x, z: p.z + PAD.z })
const ST = TOWERS.shanghai
export const meta = {
  size: { x: SIZE.w, y: 96, z: SIZE.d },
  spawn: sh({ x: 50.5, y: 0, z: 66.5, heading: 197 * Math.PI / 180 }),   // matches src/poi.js: toward the TV
  groundY: 0,
  /* Keys are labels for src/evanMind/hubPois.js. Plot coordinates, already padded. */
  places: {
    'the-bund': { x: PROM.x0 + 3.5, y: PROM.top + 1, z: 68.5, heading: 270 * Math.PI / 180 },
    'oriental-pearl': { x: TOWERS.pearl.x + 0.5, y: 0, z: TOWERS.pearl.z + 11.5, heading: Math.PI },
    'shanghai-tower': { x: ST.x + 0.5, y: 0, z: ST.z - 12.5, heading: 0 },
    'great-wall': { x: Math.round(wallX(34)) + 0.5, y: Math.round(ridgeY(0.5)) + 7, z: 34.5, heading: Math.PI },
    'studio': sh({ x: 44.5, y: 9, z: 18.5, heading: Math.PI }),
  },
}

const C = {
  pink: 'pink_concrete',
  blue: 'light_blue_concrete',
  white: 'white_concrete',
  black: 'black_concrete',
  grey: 'light_gray_concrete',
  coin: 'yellow_concrete',
  lamp: 'sea_lantern',
  glass: 'light_gray_stained_glass',
}

/* THE TV: face profile x 18..71, y 4..39 (legs under it), body z 10..21,
 * front face at z = 21. Screen x 21..68, y 7..36, recessed to z = 20. */
export const TV = { x0: 18, x1: 71, y0: 4, y1: 39, z0: 10, z1: 21, R: 4 }
export const SCREEN = { x0: 21, x1: 68, y0: 7, y1: 36 }
/* THE STUDIO: a room behind the screen, floor at y = 8, open to the front
 * through the screen at x 38..51, y 9..13. */
export const STUDIO = { x0: 37, x1: 52, y0: 8, y1: 14, z0: 10, z1: 20 }
const STAIR = { x0: 42, x1: 47 }

export function build(s) {
  buildSkyline(s)
  set(s.at(PAD.x, 0, PAD.z, 'bilibili/set'))
}

function set(s) {
  ground(s)
  hq(s)
  tv(s)
  studio(s)
  stair(s)
  danmu(s)
  triple(s)
  chart(s)
  plaque(s)
}

function ground(s) {
  s.rect([14, 22], [75, 44], -1, C.grey)
  for (let x = 14; x <= 75; x++) { s.set(x, -1, 22, C.white); s.set(x, -1, 44, C.white) }
  s.rect([42, 45], [48, 66], -1, C.grey)
  s.rect([43, 45], [47, 66], -1, C.white)
  for (let x = 16; x <= 74; x += 6) s.set(x, -1, 24, C.lamp)
  for (let z = 48; z <= 66; z += 6) { s.set(42, -1, z, C.lamp); s.set(48, -1, z, C.lamp) }
}

function rounded(a, b, a0, a1, b0, b1, r) {
  if (a < a0 || a > a1 || b < b0 || b > b1) return false
  const ca = a < a0 + r ? a0 + r : a > a1 - r ? a1 - r : a
  const cb = b < b0 + r ? b0 + r : b > b1 - r ? b1 - r : b
  return Math.hypot(a - ca, b - cb) <= r + 0.3
}
const inFace = (x, y) => rounded(x, y, TV.x0, TV.x1, TV.y0, TV.y1, TV.R)
const inScreen = (x, y) => x >= SCREEN.x0 && x <= SCREEN.x1 && y >= SCREEN.y0 && y <= SCREEN.y1

function tv(s) {
  const { x0, x1, y0, y1, z0, z1 } = TV
  const edge = (x, y) => inFace(x, y)
    && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !inFace(x + dx, y + dy))

  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      if (!inFace(x, y)) continue
      const base = y <= y0 + 1 ? C.blue : C.white
      s.set(x, y, z0, C.white)
      if (edge(x, y)) s.box([x, y, z0], [x, y, z1], base)
      if (inScreen(x, y)) {
        s.set(x, y, z1 - 1, C.black)
      } else {
        const bevel = x >= SCREEN.x0 - 1 && x <= SCREEN.x1 + 1 && y >= SCREEN.y0 - 1 && y <= SCREEN.y1 + 1
        s.set(x, y, z1, bevel ? C.pink : base)
        s.set(x, y, z1 - 1, bevel ? C.pink : base)
      }
    }
  }

  const knob = SCREEN.x1 - Math.round((SCREEN.x1 - SCREEN.x0) * 0.75)
  for (let x = SCREEN.x0; x <= SCREEN.x1; x++) s.set(x, 8, z1 - 1, x > knob ? C.pink : C.grey)
  s.box([knob - 1, 8, z1 - 1], [knob, 9, z1 - 1], C.white)

  for (const lx of [26, 61]) s.box([lx, 0, 14], [lx + 2, y0 - 1, 16], C.blue)

  const cx = (x0 + x1) / 2
  for (const dir of [1, -1]) {
    const start = dir > 0 ? Math.ceil(cx) + 2 : Math.floor(cx) - 2
    for (let i = 0; i < 14; i++) {
      for (const t of [0, 1]) s.box([start + dir * (i + t), y1 + 1 + i, 18], [start + dir * (i + t), y1 + 1 + i, 19], C.white)
    }
    const tip = start + dir * 14
    s.box([tip, y1 + 14, 17], [tip + dir, y1 + 15, 20], C.pink)
  }
}

function studio(s) {
  const { x0, x1, y0, y1, z0, z1 } = STUDIO
  s.hollow([x0, y0, z0], [x1, y1, z1], { walls: C.white, floor: 'birch_planks', ceiling: C.white, inside: 'air' })
  s.box([x0 + 1, y0 + 1, z0], [x1 - 1, y1 - 1, z0], C.blue)
  // The TV's back is two thick behind the studio so the room is closed.
  s.box([x0, y0, z0 - 1], [x1, y1, z0 - 1], C.white)
  s.clear([x0 + 1, y0 + 1, z1], [x1 - 1, y1 - 1, z1])
  s.box([x0 + 1, y0, z1], [x1 - 1, y0, z1], 'birch_planks')
  for (let x = x0 + 2; x <= x1 - 2; x += 4) s.set(x, y1, z0 + 5, 'glowstone')

  const f = y0 + 1
  const pic = { x: 46, y: f + 1, z: z0 + 1, w: 5, h: 3 }
  const fx0 = pic.x - pic.w, fx1 = pic.x + 1
  for (let x = fx0; x <= fx1; x++) for (let y = pic.y - 1; y <= pic.y + pic.h; y++) {
    if (x === fx0 || x === fx1 || y === pic.y - 1 || y === pic.y + pic.h) s.set(x, y, z0, C.pink)
  }
  for (const x of [fx0 - 1, fx1 + 1]) s.set(x, pic.y + 1, z0, C.lamp)
  s.box([41, f, z0 + 2], [45, f, z0 + 3], 'spruce_planks')
  s.set(43, f + 1, z0 + 3, 'polished_blackstone_brick_slab')
  s.set(43, f, z0 + 4, 'pink_wool'); s.set(43, f, z0 + 5, 'pink_wool')
  paintingSlot(s, { name: 'bilibili_video', w: pic.w, h: pic.h, at: [pic.x, pic.y, pic.z], facing: 'south', sign: [45, f, z0 + 4] })
  s.box([x1 - 1, f, z0 + 2], [x1 - 1, f + 2, z0 + 5], 'bookshelf')
  s.set(x1 - 1, f + 3, z0 + 3, 'oak_leaves')
  const camx = 48, camz = z0 + 7
  s.pillar(camx, camz, f, f + 1, 'polished_blackstone')
  s.set(camx, f + 2, camz, C.black)
  for (const [dx, dy] of [[-1, 1], [0, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [0, -1], [1, -1]]) s.set(camx + dx, f + 2 + dy, camz + 1, C.lamp)
  s.box([41, f, z0 + 4], [45, f, z0 + 5], 'pink_carpet')
  s.set(43, f, z0 + 4, 'pink_wool'); s.set(43, f, z0 + 5, 'pink_wool')
  for (const z of [z0 + 2, z0 + 5, z0 + 8]) s.box([x0 + 1, f + 1, z], [x0 + 1, f + 2, z], z % 2 ? 'pink_wool' : 'light_blue_wool')
  s.box([x0 + 2, f, z0 + 6], [x0 + 2, f, z0 + 8], 'spruce_slab_top')
  for (const z of [z0 + 6, z0 + 7]) s.set(x0 + 2, f + 1, z, 'dark_oak_trapdoor_west_bottom_open')
  s.set(x0 + 2, f + 1, z0 + 8, 'iron_bars')
  s.box([x0 + 3, f, z0 + 6], [x0 + 4, f, z0 + 8], 'light_blue_carpet')
  s.set(x0 + 3, f, z0 + 7, seat('dark_oak', 'east'))
  s.box([x1 - 3, f, z1 - 3], [x1 - 1, f, z1 - 2], 'light_blue_carpet')
  for (const x of [x1 - 2, x1 - 1]) s.set(x, f, z1 - 1, seat('quartz', 'south'))
}

function stair(s) {
  const top = STUDIO.y0
  const steps = (top + 1) * 2
  for (let i = 0; i < steps; i++) {
    const z = TV.z1 + steps - i
    const h = (i + 1) / 2
    const full = Math.floor(h) - 1
    for (let x = STAIR.x0; x <= STAIR.x1; x++) {
      if (full >= 0) s.box([x, 0, z], [x, full, z], 'smooth_quartz')
      if (h % 1) s.set(x, full + 1, z, 'smooth_quartz_slab')
    }
    const mark = i % 8 === 1 ? 'pearlescent_froglight' : C.pink
    if (i % 4 === 1) { s.set(STAIR.x0 - 1, Math.max(0, full + 1), z, mark); s.set(STAIR.x1 + 1, Math.max(0, full + 1), z, mark) }
  }
  s.box([STAIR.x0, TV.y0, TV.z1 - 1], [STAIR.x1, top, TV.z1], 'smooth_quartz')
}

// Danmu rows, mirrored because the screen is read facing -z.

const DANMU = [
  { text: '233333', y: 31, x: 26, key: C.white },
  { text: '2233', y: 31, x: 53, key: C.pink },   // not AWSL: a 3-wide W reads as H
  { text: '666', y: 24, x: 30, key: C.coin },
  { text: '2333', y: 24, x: 52, key: C.white },
  { text: 'HHHH', y: 17, x: 23, key: C.blue },
  { text: '233', y: 17, x: 54, key: C.white },
]

function danmu(s) {
  for (const d of DANMU) {
    const w = wordWidth(d.text)
    // `x` is the line's low-x end, the viewer's right.
    if (d.x < SCREEN.x0 || d.x + w - 1 > SCREEN.x1) throw new Error(`[bilibili] danmu ${d.text} runs off the screen`)
    s.pattern({ at: [d.x, d.y, TV.z1 - 1], plane: 'xy', legend: { '#': d.key }, rows: wordRows(d.text, true) })
  }
}

function triple(s) {
  const disc = (cx, cz, key) => {
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
      if (Math.abs(dx) + Math.abs(dz) <= 3) s.set(cx + dx, -1, cz + dz, key)
    }
    s.set(cx, -1, cz, C.lamp)
  }
  disc(68, 33, C.pink)
  disc(61, 33, C.coin)
  disc(54, 33, C.pink)
}

// Chart behind the arrival. Facing +z, +x is the viewer's right: day 0 at x = 8, two days a block.

const AXIS_Z = 71
const DAY0 = 8
const dayX = (d) => DAY0 + Math.round(d / 2)
const TODAY = 78

function chart(s) {
  s.rect([DAY0 - 1, AXIS_Z - 2], [TODAY + 4, AXIS_Z + 2], -1, C.grey)
  for (let d = 0; d <= 72; d += 10) s.set(dayX(d), -1, AXIS_Z + 2, 'gray_concrete')
  for (let y = 0; y <= 27; y++) s.set(DAY0 - 1, y, AXIS_Z, y === 9 || y === 19 ? 'gold_block' : y === 27 ? C.pink : C.white)
  s.set(DAY0 - 1, 28, AXIS_Z, C.lamp)

  const x13 = dayX(13)
  s.set(x13, 0, AXIS_Z, C.pink)
  s.set(x13, -1, AXIS_Z + 1, C.lamp)
  const x72 = dayX(72)
  s.box([x72, 0, AXIS_Z - 1], [x72, 8, AXIS_Z + 1], C.pink)
  s.box([x72, 9, AXIS_Z - 1], [x72, 9, AXIS_Z + 1], 'gold_block')

  for (let x = x13 + 1; x < x72; x++) {
    const h = Math.min(9, Math.floor((x - x13) / 3))
    s.box([x, 0, AXIS_Z - 1], [x, h, AXIS_Z], C.white)
  }

  s.box([x72 + 1, 9, AXIS_Z - 1], [TODAY - 3, 9, AXIS_Z], C.white)
  for (let x = x72 + 1; x <= TODAY - 3; x++) if (x % 4) s.set(x, 10, AXIS_Z + 1, C.grey)

  s.box([TODAY - 1, 0, AXIS_Z - 1], [TODAY + 1, 27, AXIS_Z + 1], C.pink)
  const ring = []
  for (let z = AXIS_Z; z >= AXIS_Z - 2; z--) ring.push([TODAY - 2, z])
  for (let x = TODAY - 1; x <= TODAY + 2; x++) ring.push([x, AXIS_Z - 2])
  for (let z = AXIS_Z - 1; z <= AXIS_Z + 2; z++) ring.push([TODAY + 2, z])
  for (let x = TODAY + 1; x >= TODAY - 2; x--) ring.push([x, AXIS_Z + 2])
  ring.push([TODAY - 2, AXIS_Z + 1])
  // Two wide so the spiral is a stair, not a ledge.
  for (let i = 0; i < 18; i++) {
    const [x, z] = ring[i % ring.length]
    s.set(x, 10 + i, z, C.white)
    const dx = Math.abs(x - TODAY) === 2 ? Math.sign(x - TODAY) : 0
    const dz = Math.abs(z - AXIS_Z) === 2 ? Math.sign(z - AXIS_Z) : 0
    if (dx) s.set(x + dx, 10 + i, z, C.white)
    if (dz) s.set(x, 10 + i, z + dz, C.white)
    if (dx && dz) s.set(x + dx, 10 + i, z + dz, C.white)
  }
  s.box([TODAY - 2, 28, AXIS_Z - 2], [TODAY + 2, 28, AXIS_Z + 2], C.pink)
  s.hollow([TODAY - 2, 29, AXIS_Z - 2], [TODAY + 2, 29, AXIS_Z + 2], { walls: C.white })
  s.clear([TODAY - 2, 28, AXIS_Z - 1], [TODAY - 2, 29, AXIS_Z])
  s.set(TODAY, 28, AXIS_Z, C.lamp)

  for (let x = DAY0; x <= TODAY - 4; x += 6) { s.pillar(x, AXIS_Z + 4, 0, 2, 'polished_blackstone'); s.set(x, 3, AXIS_Z + 4, C.lamp) }

  for (const [x, key] of [[60, 'pink_wool'], [63, 'light_blue_wool']]) {
    s.set(x, 0, AXIS_Z - 5, key); s.set(x, 0, AXIS_Z - 6, key); s.set(x, 1, AXIS_Z - 6, key)
  }
}

function bili(s, { x0, x1, z0, z1, stem, top }) {
  const cx = Math.round((x0 + x1) / 2), cz = Math.round((z0 + z1) / 2)
  for (let x = cx - 3; x <= cx + 3; x++) {
    for (let z = cz - 3; z <= cz + 3; z++) {
      if (rounded(x, z, cx - 3, cx + 2, cz - 3, cz + 2, 2)) s.pillar(x, z, 0, stem - 1, C.grey)
    }
  }
  for (let y = stem; y <= top; y++) {
    const i = y === stem || y === top ? 1 : 0
    const inV = (x, z) => rounded(x, z, x0 + i, x1 - i, z0 + i, z1 - i, 3)
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        if (!inV(x, z)) continue
        const shell = !inV(x - 1, z) || !inV(x + 1, z) || !inV(x, z - 1) || !inV(x, z + 1)
        if (shell || i) s.set(x, y, z, shell && !i && (y - stem) % 3 === 1 ? C.glass : C.white)
        else if ((y - stem) % 3 === 1 && (!inV(x - 2, z) || !inV(x + 2, z) || !inV(x, z - 2) || !inV(x, z + 2))
          && cellHash(x >> 1, y, z >> 1, 11) < 0.2) s.set(x, y, z, 'shroomlight')
      }
    }
  }
}

function hq(s) {
  bili(s, { x0: 74, x1: 88, z0: 0, z1: 12, stem: 20, top: 47 })
  bili(s, { x0: 1, x1: 12, z0: 0, z1: 10, stem: 16, top: 46 })
  s.box([13, 41, 4], [73, 41, 6], C.grey)
  s.box([13, 42, 4], [73, 44, 4], C.glass)
  s.box([13, 42, 6], [73, 44, 6], C.glass)
  s.box([13, 45, 4], [73, 45, 6], C.white)
}

function plaque(s) {
  const text = 'BILIBILI'
  const w = wordWidth(text)
  const x0 = 11, z = 46
  s.box([x0 - 1, 0, z - 3], [x0 + w, 6, z - 1], C.white)
  s.box([x0 - 2, 7, z - 4], [x0 + w + 1, 7, z], C.pink)
  s.box([x0 - 2, 0, z - 4], [x0 - 2, 6, z], C.pink)
  s.box([x0 + w + 1, 0, z - 4], [x0 + w + 1, 6, z], C.pink)
  for (let x = x0 + 1; x < x0 + w; x += 4) s.set(x, -1, z + 1, C.lamp)
  s.pattern({ at: [x0, 1, z], plane: 'xy', legend: { '#': C.blue }, rows: wordRows(text, true) })
}
