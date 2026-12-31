/*
 * POI: THE CLIMB. A parkour tower through Evan's other interests, eight
 * stages of seven blocks each, then a summit at fifty-six.
 *
 * Research and the stage list: docs/pois/the-climb.md. This replaces
 * src/builds/ch6-the-climb.js for the hub-and-spoke world and keeps its
 * architecture, which was measured and tested: floating islands round a
 * central mast, every jump of a stage made OVER the island it starts from.
 * There is nothing under the route to catch you: a miss is caught by
 * src/climbRun.js instead, which puts you back at your checkpoint (easy
 * mode) or at the start (hard mode) before you land, so a miss costs time
 * and never health. The islands spiral twice round the mast (quadrants A B
 * C D, then A B C D again, 28 blocks higher).
 *
 *   stage  quad  H   interest              palette
 *   1      A     0   Minecraft since 2011  cobblestone, planks, grass
 *   2      B     7   Boys State            smooth sandstone, Legion blue, gold
 *   3      C    14   Citi Bike             Citi blue, asphalt
 *   4      D    21   piano                 white and black keys
 *   5      A    28   podcasts              grey, black, ON AIR red
 *   6      B    35   hiking                stone, moss, spruce
 *   7      C    42   Nebraska and Chiefs   scarlet, cream, red and gold
 *   8      D    49   Arsenal and Warriors  red and white; blue and gold
 *   summit      56
 *
 * Team stages are colours and shapes only: no crests, logos or names.
 *
 * ------------------------------------------------------------------------
 * FAIR, MEASURED. Jump limits measured in this engine with src/physics.js
 * (see the ch6 header and test/99-climb.spec.js), standing still on a pad:
 *
 *                 walking          sprinting
 *   flat          1 air block      3 (4 lands 0.19 past the lip: never used)
 *   up one        1                2 (3 lands 0.44 past the lip: never used)
 *
 * Walking flat was 2 until the jump timing matched vanilla's (test/85):
 * a standing walk jump reaches 1.29 blocks, and a 2-block gap from the
 * middle of a 2 x 2 pad sits right on that edge. The walking 2-gaps became
 * 1-gaps onto a pad one block longer, so every far edge, and every stage
 * after, is where it was.
 *
 * Stages 1 and 2 are walking only. Stages 3 to 8 allow sprint. No jump
 * rises more than one block, and every pad has four blocks of air over it.
 * `checkJumps()` below states the table as code; test/poi-the-climb.spec.js
 * enforces it in node and then plays every jump in the browser.
 * ------------------------------------------------------------------------
 * LOCAL COORDINATES. 74 x 76, y = 0 is the first air above the ground
 * (stamper convention). The ground plane is y = -1 and the moat is dug to
 * y = -3. The build ceiling is +63 (CEILING_Y = SURFACE_Y + 64 in
 * src/dimensions.js).
 *
 * Two signs only, Easy and Hard, in front of the start pad (src/climbRun.js
 * reads the right-click). The name plaque is block lettering on the wall by
 * the arrival. No facts on the course; the interests are from the corpus as
 * summarised in docs/pois/the-climb.md.
 */
import { wordRows, wordWidth } from '../lettering.js'
import { streetLamp, paintingSlot } from '../kit.js'
import { setSignText } from '../../signText.js'

export const SIZE = { w: 74, d: 76 }
export const meta = {
  size: { x: 74, y: 64, z: 76 },
  spawn: { x: 6.5, y: 0, z: 2.5, heading: 0 },      // facing +z, toward the start
  groundY: 0,
}

/** The island quadrants; the corridors x 35..37 and z 38..40 between them
 *  stay clear down to the moat. */
export const QUADS = {
  A: { x0: 2, x1: 34, z0: 7, z1: 37 },
  B: { x0: 38, x1: 71, z0: 7, z1: 37 },
  C: { x0: 38, x1: 71, z0: 41, z1: 73 },
  D: { x0: 2, x1: 34, z0: 41, z1: 73 },
}
const MAST = { x0: 35, x1: 37, z0: 38, z1: 40 }
export const SUMMIT = { x0: 31, x1: 41, z0: 34, z1: 44, H: 56 }
const RISE = 7

export const STAGES = [
  { n: 1, name: 'Since 2011', quad: 'A', walk: true,
    top: 'grass', trim: 'cobblestone', pads: ['cobblestone', 'planks', 'oak_log', 'mossy_cobblestone'], lamp: 'glowstone' },
  { n: 2, name: 'Boys State', quad: 'B', walk: true,
    top: 'smooth_sandstone', trim: 'blue_concrete', pads: ['smooth_sandstone', 'blue_concrete'], lamp: 'sea_lantern' },
  { n: 3, name: 'Citi Bike', quad: 'C',
    top: 'gray_concrete', trim: 'light_blue_concrete', pads: ['blue_concrete'], lamp: 'sea_lantern' },
  { n: 4, name: 'Piano', quad: 'D',
    top: 'polished_blackstone', trim: 'white_concrete', pads: ['white_concrete', 'black_concrete'], lamp: 'sea_lantern' },
  { n: 5, name: 'Podcasts', quad: 'A',
    top: 'gray_concrete', trim: 'black_concrete', pads: ['gray_wool', 'black_concrete'], lamp: 'ochre_froglight' },
  { n: 6, name: 'Hiking', quad: 'B',
    top: 'moss_block', trim: 'coarse_dirt', pads: ['stone', 'andesite', 'mossy_cobblestone'], lamp: 'glowstone' },
  { n: 7, name: 'Football', quad: 'C',
    top: 'moss_block', trim: 'red_concrete', pads: ['red_concrete', 'white_terracotta', 'red_concrete', 'yellow_concrete'], lamp: 'glowstone' },
  { n: 8, name: 'Arsenal and Warriors', quad: 'D',
    top: 'white_concrete', trim: 'red_concrete', pads: ['red_concrete', 'white_concrete', 'blue_concrete', 'yellow_concrete'], lamp: 'sea_lantern' },
].map(st => ({ ...st, H: (st.n - 1) * RISE }))

/** Mast bands, bottom to top, seven blocks each (docs/pois/the-climb.md). */
const BANDS = [
  ['cobblestone'], ['smooth_sandstone', 'smooth_sandstone', 'blue_concrete'], ['light_blue_concrete'],
  ['white_concrete', 'black_concrete'], ['gray_concrete'], ['moss_block'], ['red_concrete'],
  ['blue_concrete', 'yellow_concrete'],
]

/* ====================================================================== *
 * THE ROUTE
 *
 * Each stage is a start rect and a list of moves. A move is
 * [direction, gap, rise, w, l]: `gap` air blocks in `direction`, up `rise`,
 * onto a pad `w` across and `l` along (default 2 x 2), centred on the line of
 * the pad before. The last move of a stage lands on the next island; that
 * rect is the next stage's start. Written as moves rather than coordinates so
 * the jump rule is visible in the source: every gap and rise is right there.
 * ====================================================================== */

const R = (x0, x1, z0, z1, y) => ({ x0, x1, z0, z1, y })
const DIRS = { 'x+': [1, 0], 'x-': [-1, 0], 'z+': [0, 1], 'z-': [0, -1] }

function place(from, [dir, gap, rise, w = 2, l = 2]) {
  const [dx, dz] = DIRS[dir]
  const y = from.y + rise
  if (dx) {
    const cz = Math.floor((from.z0 + from.z1) / 2), z0 = cz - Math.floor((w - 1) / 2)
    const x0 = dx > 0 ? from.x1 + gap + 1 : from.x0 - gap - l
    return R(x0, x0 + l - 1, z0, z0 + w - 1, y)
  }
  const cx = Math.floor((from.x0 + from.x1) / 2), x0 = cx - Math.floor((w - 1) / 2)
  const z0 = dz > 0 ? from.z1 + gap + 1 : from.z0 - gap - l
  return R(x0, x0 + w - 1, z0, z0 + l - 1, y)
}

const MOVES = [
  /* 1. SINCE 2011, walking. Out of the start plaza east, a dogleg south
   * and back east, a stepping stone in the corridor, onto B. */
  { start: R(6, 10, 10, 14, -1), moves: [
    ['x+', 1, 1], ['x+', 1, 0, 2, 3], ['x+', 1, 1], ['z+', 1, 1], ['z+', 1, 0, 2, 3], ['z+', 1, 1],
    ['x+', 1, 1], ['x+', 1, 0, 2, 3], ['x+', 1, 1], ['x+', 1, 1], ['x+', 1, 0],
    /* Onto B's rim at x 38 over the corridor's x 37; seven long so the
     * centre stage 2 sets off from is still x 41. */
    ['x+', 1, 0, 4, 7],
  ] },
  /* 2. BOYS STATE, walking. Round the Capitol: north, east, south to the
   * corridor and over to C. */
  { moves: [
    ['z-', 1, 1], ['z-', 1, 0], ['x+', 1, 1], ['x+', 1, 0, 2, 3], ['x+', 1, 1], ['z+', 1, 0],
    ['z+', 1, 1], ['z+', 1, 0, 2, 3], ['z+', 1, 1], ['z+', 1, 1], ['z+', 1, 0, 2, 3], ['z+', 1, 1],
    ['z+', 1, 0, 4, 5],
  ] },
  /* 3. CITI BIKE, sprint. Parked bikes (1 x 3, wheels at the ends) and a
   * six-long dock rail, south then west over the corridor to D. */
  { moves: [
    ['z+', 1, 1, 1, 3], ['z+', 2, 0, 1, 3], ['x+', 2, 1, 3, 1], ['z+', 2, 0, 1, 6], ['z+', 2, 1, 1, 3],
    ['x-', 2, 1, 1, 3], ['x-', 2, 1, 1, 3], ['x-', 2, 1, 1, 3], ['x-', 1, 0, 1, 1],
    ['x-', 2, 1, 4, 4],
  ] },
  /* 4. PIANO, sprint. Keys west (white 3 across, black single and raised),
   * then north over the corridor to A. */
  { moves: [
    ['x-', 1, 1, 3, 1], ['x-', 1, 0, 3, 1], ['x-', 1, 1, 1, 1], ['x-', 1, 0, 3, 1], ['x-', 1, 1, 1, 1],
    ['x-', 1, 0, 3, 1], ['x-', 1, 0, 3, 1], ['x-', 1, 0, 3, 1], ['x-', 1, 0, 1, 1], ['x-', 1, 0, 3, 1],
    ['x-', 1, 0, 1, 1], ['x-', 1, 0, 3, 1], ['z-', 2, 1], ['z-', 3, 0], ['z-', 2, 1], ['z-', 3, 0],
    ['z-', 2, 1], ['z-', 2, 1],
    ['z-', 1, 0, 4, 4],
  ] },
  /* 5. PODCASTS, sprint. Past the microphone, north and east to B. */
  { moves: [
    ['z-', 2, 1], ['z-', 3, 0], ['x+', 2, 1], ['x+', 3, 0, 1, 1], ['z-', 2, 1], ['z-', 3, 0],
    ['x+', 2, 1], ['x+', 3, 0], ['x+', 2, 1], ['x+', 1, 0, 1, 1], ['x+', 2, 1],
    ['x+', 1, 1, 4, 4],
  ] },
  /* 6. HIKING, sprint. Boulders up a switchback trail, south to C. */
  { moves: [
    ['z-', 2, 1], ['x+', 3, 0], ['x+', 2, 1], ['x+', 2, 1, 1, 1], ['z+', 2, 1], ['x+', 3, 0],
    ['z+', 2, 1], ['z+', 3, 0], ['z+', 2, 1], ['z+', 3, 0], ['z+', 1, 0], ['z+', 1, 1],
    /* Onto C's rim at z 41, over a real gap: the 4 x 4 at z 42 left the
     * rim filling the gap and the last "jump" a walk. */
    ['z+', 1, 0, 4, 5],
  ] },
  /* 7. FOOTBALL, sprint. Scarlet and cream tiers, then red and gold, west
   * over the corridor to D. */
  { moves: [
    ['z+', 2, 1], ['z+', 3, 0], ['x+', 2, 1], ['z+', 2, 1], ['z+', 3, 0, 1, 1], ['x-', 2, 1],
    ['x-', 3, 0], ['x-', 2, 1], ['x-', 2, 1], ['x-', 3, 0], ['x-', 1, 0, 1, 1],
    ['x-', 2, 1, 4, 4],
  ] },
  /* 8. ARSENAL AND THE WARRIORS, sprint. Red and white pads, blue bridge
   * spans north, then east up onto the summit. */
  { moves: [
    ['x-', 2, 1], ['x-', 3, 0], ['z-', 2, 1], ['z-', 3, 0], ['z-', 2, 1, 2, 3], ['z-', 2, 1, 2, 4],
    ['x+', 2, 1, 1, 1], ['x+', 1, 1, 2, 2],
    /* Onto the summit's edge at x 31, over a real gap at x 30: the pad at
     * x 29-30 sat against the summit, so the last jump was a step. */
    ['x+', 1, 1, 2, 4],
  ] },
]

export const ROUTE = []
{
  let start = MOVES[0].start
  MOVES.forEach((m, i) => {
    const chain = [start]
    for (const mv of m.moves) chain.push(place(chain[chain.length - 1], mv))
    const end = chain.pop()
    ROUTE.push({ stage: i + 1, sprint: !STAGES[i].walk, start, pads: chain.slice(1), end })
    start = end
  })
}

/** Every jump, flattened. */
export const JUMPS = ROUTE.flatMap(({ stage, sprint, start, pads, end }) => {
  const chain = [start, ...pads, end]
  return chain.slice(1).map((to, i) => ({ stage, sprint, n: i + 1, from: chain[i], to }))
})

/*
 * CHECKPOINTS, read by src/climbRun.js. Index 0 is the start pad; index n is
 * the landing stage n ends on (the start of stage n + 1), which carries a
 * respawn anchor flush in its floor. `stand` is where a reset puts your feet
 * (plot-local, the middle of the pad) and `heading` faces the stage's first
 * jump, so you come back looking up the course.
 */
const HEADING = { 'x+': Math.PI / 2, 'x-': -Math.PI / 2, 'z+': 0, 'z-': Math.PI }
const middle = (r) => [(r.x0 + r.x1 + 1) / 2, r.y + 1, (r.z0 + r.z1 + 1) / 2]
export const CHECKPOINTS = ROUTE.map((r, i) => ({
  n: i,
  stand: middle(r.start),
  anchor: i === 0 ? null : [r.start.x0 + 1, r.start.y, r.start.z0 + 1],
  heading: HEADING[MOVES[i].moves[0][0]],
}))
/** The two mode signs, plot-local, in front of the start pad. */
export const MODE_SIGNS = { easy: [7, 0, 9], hard: [9, 0, 9] }

/** Air blocks between two rectangles along x and z (negative = overlap). */
export function gaps(a, b) {
  return {
    x: Math.max(b.x0 - a.x1, a.x0 - b.x1) - 1,
    z: Math.max(b.z0 - a.z1, a.z0 - b.z1) - 1,
  }
}

/** The measured table, as code. Returns a list of broken rules. */
export function checkJumps(jumps = JUMPS) {
  const bad = []
  for (const j of jumps) {
    const g = gaps(j.from, j.to)
    const dy = j.to.y - j.from.y
    const span = Math.max(g.x, g.z)
    const diagonal = g.x >= 0 && g.z >= 0
    const limit = j.sprint ? (dy > 0 ? 2 : 3) : 1
    const id = `stage ${j.stage} jump ${j.n}`
    if (dy > 1) bad.push(`${id} rises ${dy}`)
    if (span > limit) bad.push(`${id} spans ${span} (limit ${limit}, rise ${dy})`)
    if (diagonal) bad.push(`${id} is diagonal`)
    if (span < 1) bad.push(`${id} is a step, not a jump`)
  }
  ROUTE.forEach((r, i) => {
    const st = STAGES[i]
    if (r.start.y !== st.H - 1) bad.push(`stage ${st.n} starts at ${r.start.y}, not ${st.H - 1}`)
    const want = i === 7 ? SUMMIT.H - 1 : st.H + RISE - 1
    if (r.end.y !== want) bad.push(`stage ${st.n} ends at ${r.end.y}, not ${want}`)
    const q = QUADS[st.quad]
    for (const p of r.pads) {
      const inQ = p.x0 >= q.x0 && p.x1 <= q.x1 && p.z0 >= q.z0 && p.z1 <= q.z1
      const inCorr = (p.x0 >= 35 && p.x1 <= 37) || (p.z0 >= 38 && p.z1 <= 40)
      if (!inQ && !(inCorr && p === r.pads[r.pads.length - 1])) bad.push(`stage ${st.n} pad ${JSON.stringify(p)} leaves quadrant ${st.quad}`)
    }
    const nq = i === 7 ? SUMMIT : QUADS[STAGES[i + 1].quad]
    const e = r.end
    if (!(e.x0 >= nq.x0 && e.x1 <= nq.x1 && e.z0 >= nq.z0 && e.z1 <= nq.z1)) bad.push(`stage ${st.n} end ${JSON.stringify(e)} is not on the next island`)
  })
  return bad
}

export function build(s) {
  const bad = checkJumps()
  if (bad.length) throw new Error(`[the-climb] route breaks the jump table:\n${bad.join('\n')}`)
  moat(s)
  stage1Ground(s)
  for (const st of STAGES.slice(1)) island(s, st)
  mast(s)
  summit(s)
  course(s)
  start(s)
  setPieces(s)
  diving(s)
}

/* ====================================================================== *
 * GEOMETRY HELPERS (from ch6)
 * ====================================================================== */

const key = (x, z) => `${x},${z}`

function distToRect(x, z, r) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1)
  const dz = Math.max(r.z0 - z, 0, z - r.z1)
  return Math.hypot(dx, dz)
}

/** Extra ground on an island for its set piece, off the route. */
const LOBES = {
  2: [R(62, 68, 26, 32)],
  3: [R(69, 69, 45, 48)],
  4: [R(5, 7, 71, 72)],
  5: [R(13, 15, 32, 34)],
  6: [R(68, 70, 9, 11)],
  7: [R(70, 70, 58, 62)],
  8: [R(18, 18, 46, 46), R(25, 25, 46, 46)],
}

const routeFrom = (st) => ROUTE[st.n - 1]
const routeTo = (st) => ROUTE[st.n - 2]

/** An island: every cell within 4.5 of the pads of the stage that starts on
 *  it, or of the landing the previous stage arrives on, clipped to the
 *  quadrant. The island is the shape of the climb over it. */
export function footprint(st) {
  const q = QUADS[st.quad]
  const r = routeFrom(st)
  const rects = [...r.pads, r.start]
  if (routeTo(st)) rects.push(routeTo(st).end)
  const lobes = LOBES[st.n] ?? []
  const cells = new Set()
  for (let x = q.x0; x <= q.x1; x++) {
    for (let z = q.z0; z <= q.z1; z++) {
      if (rects.some(rc => distToRect(x, z, rc) <= 4.5) || lobes.some(rc => distToRect(x, z, rc) <= 1.5)) cells.add(key(x, z))
    }
  }
  return cells
}

function rimDistance(cells) {
  const d = new Map()
  let frontier = []
  const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]]
  for (const c of cells) {
    const [x, z] = c.split(',').map(Number)
    if (N4.some(([dx, dz]) => !cells.has(key(x + dx, z + dz)))) { d.set(c, 1); frontier.push(c) }
  }
  let step = 1
  while (frontier.length) {
    const next = []
    for (const c of frontier) {
      const [x, z] = c.split(',').map(Number)
      for (const [dx, dz] of N4) {
        const k = key(x + dx, z + dz)
        if (cells.has(k) && !d.has(k)) { d.set(k, step + 1); next.push(k) }
      }
    }
    frontier = next
    step++
  }
  return d
}

const hash = (x, z, salt = 0) => {
  let h = (x * 374761393 + z * 668265263 + salt * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

const padKey = (st, i) => st.pads[i % st.pads.length]

/* ====================================================================== *
 * GROUND, MOAT, ISLANDS
 * ====================================================================== */

/** Stage 1 runs over the ground: plain grass, no pool under it. */
function stage1Ground(s) {
  s.rect([0, 0], [73, 75], -1, 'grass')
}

function moat(s) {
  s.box([35, -3, 7], [37, -1, 73], 'water')
  s.box([2, -3, 38], [71, -1, 40], 'water')
  for (let z = 10; z <= 70; z += 8) {
    if (z >= 36 && z <= 42) continue
    s.box([35, -3, z], [35, -2, z], 'dirt')
    s.box([37, -3, z], [37, -2, z], 'dirt')
  }
  for (let x = 5; x <= 70; x += 8) {
    if (x >= 33 && x <= 39) continue
    s.box([x, -3, 38], [x, -2, 38], 'dirt')
    s.box([x, -3, 40], [x, -2, 40], 'dirt')
  }
  for (let z = 9; z <= 72; z += 6) if (z < 37 || z > 41) s.set(36, -3, z, 'sea_lantern')
  for (let x = 4; x <= 70; x += 6) if (x < 34 || x > 38) s.set(x, -3, 39, 'sea_lantern')
}

function island(s, st) {
  const cells = footprint(st)
  const rim = rimDistance(cells)
  const top = st.H - 1
  for (const c of cells) {
    const [x, z] = c.split(',').map(Number)
    const d = rim.get(c)
    const below = 2 + Math.min(3, Math.floor((d - 1) / 2))
    for (let y = top - below; y < top; y++) {
      const depth = top - y
      let k = depth === 1 ? 'dirt' : 'stone'
      if (depth > 1 && hash(x, z, y) < 0.08) k = 'andesite'
      if (depth > 2 && hash(x, z, y + 99) < 0.03) k = 'coal_ore'
      if (y === top - below) k = hash(x, z, 7) < 0.5 ? 'cobblestone' : 'stone'
      s.set(x, y, z, k)
    }
    s.set(x, top, z, d === 1 ? st.trim : st.top)
  }
  for (const c of cells) {
    const [x, z] = c.split(',').map(Number)
    if (rim.get(c) === 1 && (x + z) % 5 === 0) s.set(x, top, z, st.lamp)
  }
}

/* ====================================================================== *
 * MAST AND SUMMIT
 * ====================================================================== */

function mast(s) {
  for (let y = -1; y <= SUMMIT.H - 4; y++) {
    const b = BANDS[Math.min(7, Math.floor(Math.max(0, y) / RISE))]
    s.box([MAST.x0, y, MAST.z0], [MAST.x1, y, MAST.z1], b[(y + 7) % b.length])
  }
  for (let y = RISE - 1; y < SUMMIT.H - 3; y += RISE) {
    s.set(MAST.x0 + 1, y, MAST.z0, 'sea_lantern')
    s.set(MAST.x0 + 1, y, MAST.z1, 'sea_lantern')
    s.set(MAST.x0, y, MAST.z0 + 1, 'sea_lantern')
    s.set(MAST.x1, y, MAST.z0 + 1, 'sea_lantern')
  }
}

function summit(s) {
  const { x0, x1, z0, z1, H } = SUMMIT
  const top = H - 1
  s.box([x0 + 1, top - 1, z0 + 1], [x1 - 1, top - 1, z1 - 1], 'smooth_stone')
  s.box([x0 + 3, top - 2, z0 + 3], [x1 - 3, top - 2, z1 - 3], 'smooth_stone')
  s.rect([x0, z0], [x1, z1], top, 'polished_diorite')
  for (let x = x0; x <= x1; x++) { s.set(x, top, z0, 'gold_block'); s.set(x, top, z1, 'gold_block') }
  for (let z = z0; z <= z1; z++) { s.set(x0, top, z, 'gold_block'); s.set(x1, top, z, 'gold_block') }

  // The trophy from ch6: a gold cup with a diamond in the bowl.
  const cx = 36, cz = 39
  s.box([cx - 1, H, cz - 1], [cx + 1, H, cz + 1], 'polished_blackstone')
  s.set(cx, H + 1, cz, 'gold_block')
  s.box([cx - 1, H + 2, cz - 1], [cx + 1, H + 2, cz + 1], 'gold_block')
  s.set(cx, H + 2, cz, 'diamond_block')
  for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.set(cx + dx, H + 3, cz + dz, 'gold_block')

  // A lit column to the ceiling at the back corner, seen from the hub.
  s.pillar(x1 - 1, z1 - 1, H, 63, 'glowstone')
  s.pillar(x1 - 1, z0 + 1, H, H + 3, 'quartz_pillar')
  s.set(x1 - 1, H + 4, z0 + 1, 'sea_lantern')

  // Knee rail on the far sides; the arrival side and the board stay open.
  s.box([x0 + 1, H, z0], [x1, H, z0], 'polished_andesite_slab_top')
  s.box([x1, H, z0], [x1, H, z1], 'polished_andesite_slab_top')
}

/* ====================================================================== *
 * THE COURSE
 * ====================================================================== */

function course(s) {
  ROUTE.forEach((r) => {
    const st = STAGES[r.stage - 1]
    r.pads.forEach((p, i) => {
      s.box([p.x0, p.y, p.z0], [p.x1, p.y, p.z1], padKey(st, i))
      if (p.y > 0) s.set(p.x0, p.y - 1, p.z0, st.lamp)
    })
    // The landing on the next island is a lit checkpoint square, with a
    // respawn anchor set flush into its floor (CHECKPOINTS below).
    const e = r.end
    if (r.stage < 8) {
      s.box([e.x0, e.y, e.z0], [e.x1, e.y, e.z1], STAGES[r.stage].trim)
      s.set(e.x1 - 1, e.y, e.z1 - 1, STAGES[r.stage].lamp)
      s.set(...CHECKPOINTS[r.stage].anchor, 'respawn_anchor')
    }
  })
  // Stage-specific pad details.
  citiBikes(s)
  pianoKeys(s)
}

/** Each 1 x 3 bike pad gets black wheels at its ends. */
function citiBikes(s) {
  for (const p of ROUTE[2].pads) {
    const long = p.x1 - p.x0 === 2 ? 'x' : p.z1 - p.z0 === 2 ? 'z' : null
    if (!long) continue
    if (long === 'x') { s.set(p.x0, p.y, p.z0, 'black_concrete'); s.set(p.x1, p.y, p.z0, 'black_concrete') } else { s.set(p.x0, p.y, p.z0, 'black_concrete'); s.set(p.x0, p.y, p.z1, 'black_concrete') }
  }
}

/** One-block pads on the piano stage are the black keys. */
function pianoKeys(s) {
  for (const p of ROUTE[3].pads) {
    const one = p.x0 === p.x1 && p.z0 === p.z1
    s.box([p.x0, p.y, p.z0], [p.x1, p.y, p.z1], one ? 'black_concrete' : 'white_concrete')
  }
}

/* ====================================================================== *
 * THE START AND THE NAME PLAQUE
 * ====================================================================== */

function start(s) {
  const r = ROUTE[0].start
  s.rect([r.x0, r.z0], [r.x1, r.z1], -1, 'cobblestone')
  s.rect([r.x0 + 1, r.z0 + 1], [r.x1 - 1, r.z1 - 1], -1, 'planks')
  s.set(r.x0 + 2, -1, r.z0 + 2, 'glowstone')
  s.rect([4, 0], [r.x1, r.z0 - 1], -1, 'gravel')
  // Lanterns on posts either side of the walk in, at the start pad.
  for (const x of [3, r.x1 + 1]) streetLamp(s, x, r.z0 - 1)
  /* The mode choice: two standing signs facing the walk in (segment 8 faces
   * -z, back at the arrival), on the gravel just short of the start pad. */
  for (const [mode, [x, y, z]] of Object.entries(MODE_SIGNS)) {
    s.set(x, y, z, 'oak_sign_r8')
    setSignText(...s.toWorld(x, y, z), ['', mode === 'easy' ? 'Easy' : 'Hard', '', ''])
  }

  /* THE NAME PLAQUE, the only words here: block letters on a cobblestone
   * wall north of the course, read from the arrival facing +z, where +x is
   * on the viewer's right, so the text is not mirrored. */
  const text = 'THE CLIMB'
  const w = wordWidth(text), x0 = 13, z = 4
  s.box([x0 - 1, 0, z + 1], [x0 + w, 7, z + 1], 'cobblestone')
  s.box([x0 - 1, 8, z + 1], [x0 + w, 8, z + 1], 'mossy_cobblestone')
  s.pattern({ at: [x0, 2, z], plane: 'xy', legend: { '#': 'gold_block' }, rows: wordRows(text) })
  s.set(x0 - 1, 1, z, 'glowstone'); s.set(x0 + w, 1, z, 'glowstone')

  /* A PICTURE SLOT on the left of the walk in, facing it (+x): a short
   * cobblestone wall with glowstone at each end of its cap, like the plaque.
   * Evan's picture hangs only once 'the_climb' is a row in src/paintings.js.
   * No caption: this POI has no signs (header). */
  for (let pz = 4; pz <= 8; pz++) {
    s.set(1, 0, pz, 'mossy_cobblestone')
    s.box([1, 1, pz], [1, 2, pz], 'cobblestone')
    s.set(1, 3, pz, pz === 4 || pz === 8 ? 'glowstone' : 'mossy_cobblestone')
  }
  paintingSlot(s, { name: 'the_climb', w: 3, h: 2, at: [2, 1, 5], facing: 'west' })
}

/* ====================================================================== *
 * SET PIECES, one per stage, off the route
 * ====================================================================== */

/** Throw unless every cell of a box is island top (or ground for stage 1)
 *  and clear of the route's headroom. */
function guard(st, x0, x1, z0, z1, what) {
  const cells = st.n === 1 ? null : footprint(st)
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      if (cells && !cells.has(key(x, z))) throw new Error(`[the-climb] ${what} at (${x}, ${z}) is off the ${st.name} island`)
      for (const r of ROUTE) {
        for (const p of [...r.pads, r.end, r.start]) {
          if (distToRect(x, z, p) < 2 && p.y >= st.H - 2 && p.y <= st.H + 12) {
            throw new Error(`[the-climb] ${what} at (${x}, ${z}) crowds the route near ${JSON.stringify(p)}`)
          }
        }
      }
    }
  }
}

function setPieces(s) {
  const [s1, s2, s3, s4, s5, s6, s7, s8] = STAGES

  /* 1. SINCE 2011: a first-night dirt hut with a crafting table. */
  guard(s1, 3, 7, 26, 30, 'the hut')
  s.hollow([3, 0, 26], [7, 3, 30], { walls: 'planks', ceiling: 'cobblestone', inside: 'air' })
  s.clear([5, 0, 26], [5, 1, 26])
  s.set(4, 0, 29, 'crafting_table')
  s.set(6, 2, 29, 'glowstone')
  for (const [x, z] of [[9, 30], [10, 28], [12, 31]]) { s.pillar(x, z, 0, 3, 'oak_log'); s.box([x - 1, 4, z - 1], [x + 1, 5, z + 1], 'oak_leaves'); s.set(x, 6, z, 'oak_leaves') }

  /* 2. BOYS STATE: the Nebraska Capitol in miniature, a low square base,
   * a tower and a gold dome with a figure on it for the Sower. */
  {
    const H = s2.H, cx = 65, cz = 29
    guard(s2, cx - 3, cx + 3, cz - 3, cz + 3, 'the Capitol')
    s.box([cx - 3, H, cz - 3], [cx + 3, H + 1, cz + 3], 'smooth_sandstone')
    s.box([cx - 1, H + 2, cz - 1], [cx + 1, H + 11, cz + 1], 'smooth_sandstone')
    for (let y = H + 4; y <= H + 10; y += 2) for (const [dx, dz] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) s.set(cx + dx, y, cz + dz, 'blue_concrete')
    s.box([cx - 1, H + 12, cz - 1], [cx + 1, H + 12, cz + 1], 'gold_block')
    s.set(cx, H + 13, cz, 'gold_block'); s.set(cx, H + 14, cz, 'gold_block')
  }

  /* 3. CITI BIKE: a dock kiosk by the landing. */
  {
    const H = s3.H, x = 69, z = 45
    guard(s3, x, x, z, z + 3, 'the bike dock')
    s.pillar(x, z, H, H + 2, 'blue_concrete'); s.set(x, H + 2, z, 'light_blue_stained_glass')
    for (let i = 1; i <= 3; i++) s.set(x, H, z + i, 'light_gray_concrete')
  }

  /* 4. PIANO: a note block on a black lid. */
  {
    const H = s4.H, x = 5, z = 72
    guard(s4, x, x + 2, z - 1, z, 'the piano lid')
    s.box([x, H, z - 1], [x + 2, H, z], 'black_concrete')
    s.set(x + 1, H + 1, z, 'note_block')
  }

  /* 5. PODCASTS: a microphone on a stand, the head four tall. */
  {
    const H = s5.H, x = 14, z = 33
    guard(s5, x - 1, x + 1, z - 1, z + 1, 'the microphone')
    s.pillar(x, z, H, H + 3, 'polished_blackstone')
    s.box([x - 1, H + 4, z - 1], [x + 1, H + 7, z + 1], 'gray_concrete')
    s.box([x - 1, H + 8, z], [x + 1, H + 8, z], 'gray_concrete')
    s.set(x, H + 5, z - 2, 'black_stained_glass')
    s.set(x + 1, H, z + 2, 'ochre_froglight'); s.set(x + 1, H + 1, z + 2, 'red_concrete')
  }

  /* 6. HIKING: spruce, rock and dry grass. */
  for (const [x, z] of [[69, 10]]) {
    guard(s6, x - 1, x + 1, z - 1, z + 1, 'the spruce')
    const H = s6.H
    s.pillar(x, z, H, H + 5, 'spruce_log')
    for (let y = H + 2; y <= H + 6; y++) {
      const r = y > H + 4 ? 0 : 1
      s.box([x - r, y, z - r], [x + r, y, z + r], 'spruce_leaves'); s.set(x, y, z, 'spruce_log')
    }
    s.set(x, H + 7, z, 'spruce_leaves')
  }

  /* 7. FOOTBALL: a gold goalpost broadside to the hub. */
  {
    const H = s7.H, x = 70
    guard(s7, x, x, 58, 62, 'the goalpost')
    s.pillar(x, 60, H, H + 2, 'yellow_concrete')
    s.box([x, H + 3, 58], [x, H + 3, 62], 'yellow_concrete')
    s.pillar(x, 58, H + 4, H + 6, 'yellow_concrete'); s.pillar(x, 62, H + 4, H + 6, 'yellow_concrete')
  }

  /* 8. WARRIORS: two gold bridge towers either side of the blue deck. */
  {
    const H = s8.H
    for (const [x, z] of [[18, 46], [25, 46]]) {
      guard(s8, x, x, z, z, 'the bridge tower')
      s.pillar(x, z, H, H + 7, 'yellow_concrete')
      s.set(x, H + 8, z, 'sea_lantern')
    }
  }
}

/* ====================================================================== *
 * THE WAY DOWN: a board off the summit over the corridor, as in ch6.
 * ====================================================================== */

function diving(s) {
  const z = 39, y = SUMMIT.H - 1
  s.box([SUMMIT.x0 - 4, y, z], [SUMMIT.x0 - 1, y, z], 'spruce_planks')
  s.set(SUMMIT.x0 - 4, y - 1, z, 'glowstone')
}
