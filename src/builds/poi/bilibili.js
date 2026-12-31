/*
 * POI: BILIBILI. Evan's channel, as a giant television you walk into.
 *
 * Research: docs/pois/bilibili.md. The channel lives on a screen, so this is
 * a stylised set rather than a real building:
 *
 *   THE TV      a blocky TV, 54 x 36 with a 48 x 30 screen, two antennae, two
 *               legs. White body, pink bevel round the screen, blue base.
 *               The screen is a video playing: dark, with danmu (the
 *               comments that scroll across a Bilibili video) as rows of
 *               block lettering, and a progress bar along its foot.
 *   THE STUDIO  a creator's room set into the screen at real size, reached by
 *               a stair from the forecourt: desk, monitors, chair, camera on
 *               a tripod in a ring light, a shelf, acoustic panels. Evan's
 *               real setup is not in any source, so it is generic.
 *   THE CHART   ch3's follower chart, kept: one block of height per 10,000
 *               followers, one block along per two days. Day 13 is one block,
 *               day 72 is ten, today is a 28-tall tower (280,000) with a
 *               stair to its top. The axis breaks after day 72.
 *   THE HQ      two abstract "bili" towers behind the TV, top-heavy rounded
 *               volumes on narrow stems joined by a glass sky bridge, after
 *               the Yangpu campus's defining form. Not a measured model.
 *
 * Plus the like / coin / favourite triple as three round pads in front, and
 * a pink chair and a blue chair by the chart for 22 and 33, the platform's
 * two mascots, referenced only as two colours.
 *
 * Brand colours mapped to blocks (palette table in the research doc): pink
 * #FF6699 -> pink_concrete, blue #00AEEC -> light_blue_concrete, coin yellow
 * -> yellow_concrete, text black -> black_concrete. No logos, no character
 * art. The one name plaque is block lettering on the forecourt wall. Danmu
 * text is generic platform slang ("233333" is laughter, "666" is "nice",
 * "2233" nods to the 22 and 33 mascots, "HHHH" is laughter), never words put
 * in Evan's mouth. AWSL was dropped: a 3-wide W reads as H on the screen.
 *
 * LOCAL COORDINATES, 90 x 80 (run at PAD inside the grown plot, see below). y = 0 is the first air above the ground. The
 * visitor arrives at the south (high z) end facing -z. Facing -z, +x is on
 * the viewer's LEFT, so anything read left to right runs toward -x and block
 * lettering on a south-facing wall is mirrored (docs/builds/README.md).
 */
import { seat } from './interiors.js'
import { wordRows, wordWidth } from '../lettering.js'
import { cellHash } from '../night.js'
import { paintingSlot } from '../kit.js'
import { buildSkyline, PROM, TOWERS, wallX, ridgeY } from './bilibili-skyline.js'

/*
 * THE PLOT GREW (docs/pois/bilibili-additions.md): east for the Huangpu, the
 * Bund promenade and the Lujiazui skyline across it, north for headroom, west
 * for the Great Wall ridge. Everything below is still written in the old
 * 90 x 80 local coordinates; build() runs it at PAD, and meta adds PAD to
 * every point it exports. bilibili-skyline.js works in full plot coordinates.
 */
/* Symmetric about the old 90 x 80 centre ((192 - 90) / 2, (116 - 80) / 2):
 * poiGeometry centres the plot on the slot, so every old block keeps its
 * world coordinate and a saved position in the studio still lands there. */
export const PAD = { x: 51, z: 18 }
export const SIZE = { w: 192, d: 116 }
const sh = (p) => ({ ...p, x: p.x + PAD.x, z: p.z + PAD.z })
const ST = TOWERS.shanghai
export const meta = {
  size: { x: SIZE.w, y: 96, z: SIZE.d },
  spawn: sh({ x: 50.5, y: 0, z: 66.5, heading: 197 * Math.PI / 180 }),   // matches src/poi.js: toward the TV
  groundY: 0,
  /* Named spots for AI Evan's "where are we" (src/evanMind/hubPois.js reads
   * the keys as labels). Plot coordinates, already padded. */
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

/* ====================================================================== */

function ground(s) {
  // Forecourt in front of the screen, and the walk in from the arrival.
  s.rect([14, 22], [75, 44], -1, C.grey)
  for (let x = 14; x <= 75; x++) { s.set(x, -1, 22, C.white); s.set(x, -1, 44, C.white) }
  s.rect([42, 45], [48, 66], -1, C.grey)
  s.rect([43, 45], [47, 66], -1, C.white)
  // Lamps along the forecourt's back edge light the screen at night.
  for (let x = 16; x <= 74; x += 6) s.set(x, -1, 24, C.lamp)
  // Path lights flush in the walk's edges, from the arrival to the forecourt.
  for (let z = 48; z <= 66; z += 6) { s.set(42, -1, z, C.lamp); s.set(48, -1, z, C.lamp) }
}

/** Inside a rounded rectangle with corner radius r. */
function rounded(a, b, a0, a1, b0, b1, r) {
  if (a < a0 || a > a1 || b < b0 || b > b1) return false
  const ca = a < a0 + r ? a0 + r : a > a1 - r ? a1 - r : a
  const cb = b < b0 + r ? b0 + r : b > b1 - r ? b1 - r : b
  return Math.hypot(a - ca, b - cb) <= r + 0.3
}
const inFace = (x, y) => rounded(x, y, TV.x0, TV.x1, TV.y0, TV.y1, TV.R)
const inScreen = (x, y) => x >= SCREEN.x0 && x <= SCREEN.x1 && y >= SCREEN.y0 && y <= SCREEN.y1

/* ====================================================================== *
 * THE TV
 * ====================================================================== */

function tv(s) {
  const { x0, x1, y0, y1, z0, z1 } = TV
  const edge = (x, y) => inFace(x, y)
    && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => !inFace(x + dx, y + dy))

  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      if (!inFace(x, y)) continue
      const base = y <= y0 + 1 ? C.blue : C.white
      // Shell: back face, and the outline carried through the full depth.
      s.set(x, y, z0, C.white)
      if (edge(x, y)) s.box([x, y, z0], [x, y, z1], base)
      // Front face: the rim, a pink bevel, and the recessed screen.
      if (inScreen(x, y)) {
        s.set(x, y, z1 - 1, C.black)
      } else {
        const bevel = x >= SCREEN.x0 - 1 && x <= SCREEN.x1 + 1 && y >= SCREEN.y0 - 1 && y <= SCREEN.y1 + 1
        s.set(x, y, z1, bevel ? C.pink : base)
        s.set(x, y, z1 - 1, bevel ? C.pink : base)
      }
    }
  }

  /* The progress bar along the screen's foot, one row up from the bottom.
   * Played from the viewer's left (+x): pink to three quarters, grey after,
   * a white knob where it stands. */
  const knob = SCREEN.x1 - Math.round((SCREEN.x1 - SCREEN.x0) * 0.75)
  for (let x = SCREEN.x0; x <= SCREEN.x1; x++) s.set(x, 8, z1 - 1, x > knob ? C.pink : C.grey)
  s.box([knob - 1, 8, z1 - 1], [knob, 9, z1 - 1], C.white)

  /* Legs: two 3 x 3 blue stubs. */
  for (const lx of [26, 61]) s.box([lx, 0, 14], [lx + 2, y0 - 1, 16], C.blue)

  /* Antennae: two thick diagonals leaning out from the top centre, each
   * tipped with a pink ball. */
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

/* ====================================================================== *
 * THE STUDIO
 * ====================================================================== */

function studio(s) {
  const { x0, x1, y0, y1, z0, z1 } = STUDIO
  s.hollow([x0, y0, z0], [x1, y1, z1], { walls: C.white, floor: 'birch_planks', ceiling: C.white, inside: 'air' })
  // Accent wall at the back, and the opening through the screen.
  s.box([x0 + 1, y0 + 1, z0], [x1 - 1, y1 - 1, z0], C.blue)
  // the TV's back is two thick behind the studio, so the room is a room
  s.box([x0, y0, z0 - 1], [x1, y1, z0 - 1], C.white)
  s.clear([x0 + 1, y0 + 1, z1], [x1 - 1, y1 - 1, z1])
  s.box([x0 + 1, y0, z1], [x1 - 1, y0, z1], 'birch_planks')
  for (let x = x0 + 2; x <= x1 - 2; x += 4) s.set(x, y1, z0 + 5, 'glowstone')

  const f = y0 + 1                                        // standing height
  /* The painting: a frame from one of Evan's real videos, centred on the
   * accent wall above the desk, where the background of a video would be.
   * `pic.x, pic.y` is its bottom-left as the viewer sees it; the picture runs
   * toward low x (the viewer's right, looking -z). Pink frame and two sea
   * lanterns in the wall plane, so it reads from the forecourt through the
   * screen opening and at night. */
  const pic = { x: 46, y: f + 1, z: z0 + 1, w: 5, h: 3 }
  const fx0 = pic.x - pic.w, fx1 = pic.x + 1                // frame columns
  for (let x = fx0; x <= fx1; x++) for (let y = pic.y - 1; y <= pic.y + pic.h; y++) {
    if (x === fx0 || x === fx1 || y === pic.y - 1 || y === pic.y + pic.h) s.set(x, y, z0, C.pink)
  }
  for (const x of [fx0 - 1, fx1 + 1]) s.set(x, pic.y + 1, z0, C.lamp)
  // The desk, pulled a block off the wall so nothing stands in front of the
  // picture: a laptop on it, a pink chair, the sign on its front.
  s.box([41, f, z0 + 2], [45, f, z0 + 3], 'spruce_planks')
  s.set(43, f + 1, z0 + 3, 'polished_blackstone_brick_slab')
  // a low chair, so its back does not hide the picture from the doorway
  s.set(43, f, z0 + 4, 'pink_wool'); s.set(43, f, z0 + 5, 'pink_wool')
  paintingSlot(s, { name: 'bilibili_video', w: pic.w, h: pic.h, at: [pic.x, pic.y, pic.z], facing: 'south', sign: [45, f, z0 + 4] })
  // A shelf of books on one side wall, a plant on it.
  s.box([x1 - 1, f, z0 + 2], [x1 - 1, f + 2, z0 + 5], 'bookshelf')
  s.set(x1 - 1, f + 3, z0 + 3, 'oak_leaves')
  // Acoustic panels on the other.
  // Camera on a tripod, in a ring light, facing the chair.
  const camx = 48, camz = z0 + 7
  s.pillar(camx, camz, f, f + 1, 'polished_blackstone')
  s.set(camx, f + 2, camz, C.black)
  for (const [dx, dy] of [[-1, 1], [0, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [0, -1], [1, -1]]) s.set(camx + dx, f + 2 + dy, camz + 1, C.lamp)
  // A pink rug under the host's chair, acoustic panels in the brand's colours.
  s.box([41, f, z0 + 4], [45, f, z0 + 5], 'pink_carpet')
  s.set(43, f, z0 + 4, 'pink_wool'); s.set(43, f, z0 + 5, 'pink_wool')
  for (const z of [z0 + 2, z0 + 5, z0 + 8]) s.box([x0 + 1, f + 1, z], [x0 + 1, f + 2, z], z % 2 ? 'pink_wool' : 'light_blue_wool')
  // An editing station on the panel wall: two screens, a mic on a stand, a chair.
  s.box([x0 + 2, f, z0 + 6], [x0 + 2, f, z0 + 8], 'spruce_slab_top')
  for (const z of [z0 + 6, z0 + 7]) s.set(x0 + 2, f + 1, z, 'dark_oak_trapdoor_west_bottom_open')
  s.set(x0 + 2, f + 1, z0 + 8, 'iron_bars')                 // the mic, beside a panel
  s.box([x0 + 3, f, z0 + 6], [x0 + 4, f, z0 + 8], 'light_blue_carpet')
  s.set(x0 + 3, f, z0 + 7, seat('dark_oak', 'east'))
  // Guest seats by the bookshelf, facing the desk, on a blue rug.
  s.box([x1 - 3, f, z1 - 3], [x1 - 1, f, z1 - 2], 'light_blue_carpet')
  for (const x of [x1 - 2, x1 - 1]) s.set(x, f, z1 - 1, seat('quartz', 'south'))
}

/** A stair of slabs and blocks from the forecourt up to the studio floor,
 *  half a block a step so it walks without jumping. */
function stair(s) {
  const top = STUDIO.y0                                   // the floor's block
  const steps = (top + 1) * 2                             // half-blocks to climb
  for (let i = 0; i < steps; i++) {
    const z = TV.z1 + steps - i                            // climbs toward -z
    const h = (i + 1) / 2                                   // standing height on this step
    const full = Math.floor(h) - 1
    for (let x = STAIR.x0; x <= STAIR.x1; x++) {
      if (full >= 0) s.box([x, 0, z], [x, full, z], 'smooth_quartz')
      if (h % 1) s.set(x, full + 1, z, 'smooth_quartz_slab')
    }
    // Pink markers up both sides; every other one glows, so the stair
    // reads at night and no step is in the dark.
    const mark = i % 8 === 1 ? 'pearlescent_froglight' : C.pink
    if (i % 4 === 1) { s.set(STAIR.x0 - 1, Math.max(0, full + 1), z, mark); s.set(STAIR.x1 + 1, Math.max(0, full + 1), z, mark) }
  }
  // The threshold through the rim, level with the floor.
  s.box([STAIR.x0, TV.y0, TV.z1 - 1], [STAIR.x1, top, TV.z1], 'smooth_quartz')
}

/* ====================================================================== *
 * DANMU: rows of block lettering on the screen, staggered as if scrolling
 * right to left. Mirrored, because the screen is read facing -z.
 * ====================================================================== */

const DANMU = [
  { text: '233333', y: 31, x: 26, key: C.white },
  { text: '2233', y: 31, x: 53, key: C.pink },   // not AWSL: a 3-wide W reads as H
  { text: '666', y: 24, x: 30, key: C.coin },
  { text: '2333', y: 24, x: 52, key: C.white },
  { text: 'HHHH', y: 17, x: 23, key: C.blue },   // hhhh, danmu laughter
  { text: '233', y: 17, x: 54, key: C.white },
]

function danmu(s) {
  for (const d of DANMU) {
    const w = wordWidth(d.text)
    // `x` is the line's low-x end, which is the viewer's right.
    if (d.x < SCREEN.x0 || d.x + w - 1 > SCREEN.x1) throw new Error(`[bilibili] danmu ${d.text} runs off the screen`)
    s.pattern({ at: [d.x, d.y, TV.z1 - 1], plane: 'xy', legend: { '#': d.key }, rows: wordRows(d.text, true) })
  }
}

/* The like / coin / favourite triple: three round pads in the forecourt. */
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

/* ====================================================================== *
 * THE CHART, from ch3, BEHIND the arrival so it never stands between the
 * visitor and the screen: turn round to read it. Facing +z, +x is on the
 * viewer's right, so time runs toward +x: day 0 at x = 8, two days a block,
 * day 72 at x = 44, today at x = 78. Only day 13, day 72 and today are
 * data; the stair between is a walk.
 * ====================================================================== */

const AXIS_Z = 71
const DAY0 = 8
const dayX = (d) => DAY0 + Math.round(d / 2)
const TODAY = 78

function chart(s) {
  s.rect([DAY0 - 1, AXIS_Z - 2], [TODAY + 4, AXIS_Z + 2], -1, C.grey)
  for (let d = 0; d <= 72; d += 10) s.set(dayX(d), -1, AXIS_Z + 2, 'gray_concrete')
  // The follower axis at day 0: white, gold at 100k and 200k, pink at 280k.
  for (let y = 0; y <= 27; y++) s.set(DAY0 - 1, y, AXIS_Z, y === 9 || y === 19 ? 'gold_block' : y === 27 ? C.pink : C.white)
  s.set(DAY0 - 1, 28, AXIS_Z, C.lamp)

  const x13 = dayX(13)
  s.set(x13, 0, AXIS_Z, C.pink)
  s.set(x13, -1, AXIS_Z + 1, C.lamp)
  const x72 = dayX(72)
  s.box([x72, 0, AXIS_Z - 1], [x72, 8, AXIS_Z + 1], C.pink)
  s.box([x72, 9, AXIS_Z - 1], [x72, 9, AXIS_Z + 1], 'gold_block')

  // The walk up from day 13 to day 72, one block up every three along.
  for (let x = x13 + 1; x < x72; x++) {
    const h = Math.min(9, Math.floor((x - x13) / 3))
    s.box([x, 0, AXIS_Z - 1], [x, h, AXIS_Z], C.white)   // two wide, not a tightrope
  }

  // The break: a bridge at the same height, a rail with gaps in it.
  s.box([x72 + 1, 9, AXIS_Z - 1], [TODAY - 3, 9, AXIS_Z], C.white)
  for (let x = x72 + 1; x <= TODAY - 3; x++) if (x % 4) s.set(x, 10, AXIS_Z + 1, C.grey)

  // Today: 28 tall, 280,000, with a ring stair from the bridge to the top.
  s.box([TODAY - 1, 0, AXIS_Z - 1], [TODAY + 1, 27, AXIS_Z + 1], C.pink)
  /* The ring, from the bridge end (-x side), mirrored from ch3's. */
  const ring = []
  for (let z = AXIS_Z; z >= AXIS_Z - 2; z--) ring.push([TODAY - 2, z])
  for (let x = TODAY - 1; x <= TODAY + 2; x++) ring.push([x, AXIS_Z - 2])
  for (let z = AXIS_Z - 1; z <= AXIS_Z + 2; z++) ring.push([TODAY + 2, z])
  for (let x = TODAY + 1; x >= TODAY - 2; x--) ring.push([x, AXIS_Z + 2])
  ring.push([TODAY - 2, AXIS_Z + 1])
  /* Two wide: each step also gets the block one further out from the
   * tower (both ways at a corner), so the spiral is a stair and not a
   * single-block ledge. */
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

  // Lamps along the axis, on its far side.
  for (let x = DAY0; x <= TODAY - 4; x += 6) { s.pillar(x, AXIS_Z + 4, 0, 2, 'polished_blackstone'); s.set(x, 3, AXIS_Z + 4, C.lamp) }

  // 22 and 33: a pink chair and a blue chair facing the chart.
  for (const [x, key] of [[60, 'pink_wool'], [63, 'light_blue_wool']]) {
    s.set(x, 0, AXIS_Z - 5, key); s.set(x, 0, AXIS_Z - 6, key); s.set(x, 1, AXIS_Z - 6, key)
  }
}

/* ====================================================================== *
 * THE HQ: two "bili" towers behind the TV and a glass sky bridge.
 * ====================================================================== */

function bili(s, { x0, x1, z0, z1, stem, top }) {
  const cx = Math.round((x0 + x1) / 2), cz = Math.round((z0 + z1) / 2)
  // The stem: a rounded square, 6 across, under the middle.
  for (let x = cx - 3; x <= cx + 3; x++) {
    for (let z = cz - 3; z <= cz + 3; z++) {
      if (rounded(x, z, cx - 3, cx + 2, cz - 3, cz + 2, 2)) s.pillar(x, z, 0, stem - 1, C.grey)
    }
  }
  /* The volume: rounded in plan, its bottom and top courses pulled in by
   * one so the edges read as filleted. Glass bands every third course. */
  for (let y = stem; y <= top; y++) {
    const i = y === stem || y === top ? 1 : 0
    const inV = (x, z) => rounded(x, z, x0 + i, x1 - i, z0 + i, z1 - i, 3)
    for (let x = x0; x <= x1; x++) {
      for (let z = z0; z <= z1; z++) {
        if (!inV(x, z)) continue
        const shell = !inV(x - 1, z) || !inV(x + 1, z) || !inV(x, z - 1) || !inV(x, z + 1)
        if (shell || i) s.set(x, y, z, shell && !i && (y - stem) % 3 === 1 ? C.glass : C.white)
        // night: some rooms lit just inside the glass bands
        else if ((y - stem) % 3 === 1 && (!inV(x - 2, z) || !inV(x + 2, z) || !inV(x, z - 2) || !inV(x, z + 2))
          && cellHash(x >> 1, y, z >> 1, 11) < 0.2) s.set(x, y, z, 'shroomlight')
      }
    }
  }
}

function hq(s) {
  bili(s, { x0: 74, x1: 88, z0: 0, z1: 12, stem: 20, top: 47 })
  bili(s, { x0: 1, x1: 12, z0: 0, z1: 10, stem: 16, top: 46 })
  // The sky bridge, glass, at y 42..44, through the gap behind the TV.
  s.box([13, 41, 4], [73, 41, 6], C.grey)
  s.box([13, 42, 4], [73, 44, 4], C.glass)
  s.box([13, 42, 6], [73, 44, 6], C.glass)
  s.box([13, 45, 4], [73, 45, 6], C.white)
}

/* ====================================================================== *
 * THE NAME PLAQUE: block letters on a low wall at the forecourt's front,
 * read from the arrival (facing -z), so mirrored.
 * ====================================================================== */

function plaque(s) {
  const text = 'BILIBILI'
  const w = wordWidth(text)
  const x0 = 11, z = 46
  // a solid block three deep with a pink cap, not a sheet
  s.box([x0 - 1, 0, z - 3], [x0 + w, 6, z - 1], C.white)
  s.box([x0 - 2, 7, z - 4], [x0 + w + 1, 7, z], C.pink)
  s.box([x0 - 2, 0, z - 4], [x0 - 2, 6, z], C.pink)
  s.box([x0 + w + 1, 0, z - 4], [x0 + w + 1, 6, z], C.pink)
  // lit from the ground in front at night
  for (let x = x0 + 1; x < x0 + w; x += 4) s.set(x, -1, z + 1, C.lamp)
  s.pattern({ at: [x0, 1, z], plane: 'xy', legend: { '#': C.blue }, rows: wordRows(text, true) })
}
