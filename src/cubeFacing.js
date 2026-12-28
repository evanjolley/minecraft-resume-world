/*
 * ORIENTED FULL CUBES: which texture, turned which way, lands on each face of
 * a furnace facing east, a log lying along x, a glazed terracotta facing west.
 *
 * Vanilla does this with a model (per-face texture, uv flip, `rotation`) and a
 * blockstate that turns the whole model by `x` and `y` in 90 degree steps.
 * Without `uvlock` the textures turn WITH the faces, so a log lying along z
 * shows its bark turned 90 degrees on top and a glazed terracotta's pattern
 * spins with its facing.
 *
 * noa's terrain mesher draws every cube face with one fixed texture frame and
 * no per-face rotation, so a turned face is a turned COPY of the texture: a
 * derived material named `<texture>__o<code>`, built by
 * scripts/build-textures.mjs from the MATERIAL_RECIPES entry `{ base, orient }`.
 * Rejected: registering oriented cubes as non-cube shapes (buildShapeMesh can
 * rotate UVs per face), which would cost face culling, AO and greedy meshing
 * on every furnace and log in the world.
 *
 * Everything here is in MINECRAFT coordinates (east = +x, south = +z). This
 * world's +x is west, but noa's six face slots are named by compass in
 * blocks.js (faceMaterials), so the compass is all that crosses over.
 *
 * A face's texture FRAME is [u, v]: the world direction texture columns run
 * along (left to right) and rows run along (top to bottom), seen from outside.
 *
 * VANILLA frames are BlockElement's default UVs: up [from.x, from.z] puts the
 * image top at north; down [from.x, 16 - to.z] puts it at south; the sides
 * are upright with columns running left to right as seen from outside.
 *
 * NOA frames come from terrainMesher.js addPositionValues/addUVs (v = 0 is
 * image row 0, checked by grass_block_side drawing its fringe on top). They
 * match vanilla on five faces; on the UP face noa draws the image turned 180
 * degrees (top row at south, columns running west). test/136-block-facing
 * pins that with a screenshot of an observer's arrow.
 */

const E = [1, 0, 0], W = [-1, 0, 0], U = [0, 1, 0], D = [0, -1, 0], S = [0, 0, 1], N = [0, 0, -1]
const NORMAL = { up: U, down: D, north: N, south: S, east: E, west: W }

const VANILLA_FRAME = {
  up: [E, S], down: [E, N], north: [W, D], south: [E, D], east: [N, D], west: [S, D],
}
export const NOA_FRAME = { ...VANILLA_FRAME, up: [W, N] }

const neg = (a) => a.map(x => -x || 0)
const eq = (a, b) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2]
const faceOf = (n) => Object.keys(NORMAL).find(f => eq(NORMAL[f], n))

/* Blockstate turns, Minecraft's: y = 90 takes north to east (clockwise seen
 * from above), x = 90 takes north to down (observer facing=down is x 90). */
const turnY = ([x, y, z]) => [-z || 0, y, x]
const turnX = ([x, y, z]) => [x, z, -y || 0]
const times = (f, deg, v) => { for (let i = 0; i < ((deg / 90) % 4 + 4) % 4; i++) v = f(v); return v }

/*
 * Orientation codes: how a wanted frame [u', v'] reads in noa's frame [Uf, Vf].
 * Each of u', v' is one of +Uf (a), -Uf (b), +Vf (c), -Vf (d). 'ac' is "as
 * drawn", which needs no copy. Lower case only, because the code ends up in a
 * file name and macOS file systems ignore case.
 */
function codeFor(face, [u, v]) {
  const [Uf, Vf] = NOA_FRAME[face]
  const sym = (x) => eq(x, Uf) ? 'a' : eq(x, neg(Uf)) ? 'b' : eq(x, Vf) ? 'c' : eq(x, neg(Vf)) ? 'd' : '?'
  return sym(u) + sym(v)
}

/** Derived oriented texture name -> { base, orient }, for MATERIAL_RECIPES. */
export const ORIENTED_TEXTURES = new Map()

export const orientedName = (tex, code) => {
  if (code === 'ac') return tex
  const name = `${tex}__o${code}`
  ORIENTED_TEXTURES.set(name, { base: tex, orient: code })
  return name
}

/**
 * A model's six faces after a blockstate turn, as noa texture names.
 *
 * @param {Record<string, string | { tex: string, rot?: number, flipU?: boolean, flipV?: boolean }>} model
 *        vanilla model faces by face name: the texture and its face `rotation`
 *        (clockwise as seen) and uv flips
 * @param {{ x?: number, y?: number }} turn the blockstate's `x` and `y`
 * @returns {{ up, down, north, south, east, west }} texture names
 */
export function orientCube(model, { x = 0, y = 0 } = {}) {
  const out = {}
  for (const [face, spec] of Object.entries(model)) {
    const { tex, rot = 0, flipU = false, flipV = false } = typeof spec === 'string' ? { tex: spec } : spec
    let [u, v] = VANILLA_FRAME[face]
    if (flipU) u = neg(u)
    if (flipV) v = neg(v)
    // Face `rotation`: the picture turns clockwise, so its columns now run
    // the way its rows did and its rows run back along the old columns.
    for (let i = 0; i < (rot / 90) % 4; i++) [u, v] = [v, neg(u)]
    let n = NORMAL[face]
    const turn = (vec) => times(turnY, y, times(turnX, x, vec))
    n = turn(n); u = turn(u); v = turn(v)
    const to = faceOf(n)
    out[to] = orientedName(tex, codeFor(to, [u, v]))
  }
  return out
}

/** Model builders for the vanilla parents these blocks use. */
export const MODELS = {
  /* orientable / orientable_with_bottom: front on north. */
  orientable: ({ top, bottom = top, side, front }) =>
    ({ up: top, down: bottom, north: front, south: side, east: side, west: side }),
  /* orientable_vertical (dispenser_vertical): front on top, side elsewhere. */
  vertical: ({ side, front }) =>
    ({ up: front, down: side, north: side, south: side, east: side, west: side }),
  /* cube_column / cube_bottom_top */
  column: ({ top, bottom = top, side }) =>
    ({ up: top, down: bottom, north: side, south: side, east: side, west: side }),
  /* cube_column_horizontal: the end on up (turned 180) and down. */
  columnHorizontal: ({ top, bottom = top, side }) => ({
    up: { tex: top, rot: 180 }, down: bottom, north: side, south: side, east: side, west: side,
  }),
  /* observer.json: up is uv-flipped [0, 16, 16, 0]. */
  observer: ({ top, side, front, back }) => ({
    up: { tex: top, flipV: true }, down: top, north: front, south: back, east: side, west: side,
  }),
  /* template_piston: side turned so the head band points north everywhere. */
  piston: ({ platform, bottom, side }) => ({
    up: side, down: { tex: side, rot: 180 }, north: platform, south: bottom,
    west: { tex: side, rot: 270 }, east: { tex: side, rot: 90 },
  }),
  /* cube_column_uv_locked_x/_y/_z (cherry and bamboo logs): no turn, the
   * faces are drawn per axis. */
  columnUvLocked: ({ top, side }, axis) => {
    const end = (f) => (axis === 'x' ? f === 'east' || f === 'west' : axis === 'z' ? f === 'north' || f === 'south' : f === 'up' || f === 'down')
    const rot = (f) => (axis === 'x' ? (f === 'east' || f === 'west' ? 0 : 90) : axis === 'z' ? (f === 'east' || f === 'west' ? 90 : 0) : 0)
    return Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west']
      .map(f => [f, { tex: end(f) ? top : side, rot: rot(f) }]))
  },
  /* template_glazed_terracotta */
  glazed: ({ pattern }) => ({
    up: pattern, down: pattern, north: { tex: pattern, rot: 90 }, south: { tex: pattern, rot: 270 },
    west: pattern, east: { tex: pattern, rot: 180 },
  }),
}

/*
 * Blockstate turns per state, read from the 1.21.8 blockstates/ (not copied:
 * these are the x/y numbers only).
 */
export const HORIZONTAL_TURNS = { north: { y: 0 }, east: { y: 90 }, south: { y: 180 }, west: { y: 270 } }
/* glazed terracotta's model is drawn facing south */
export const GLAZED_TURNS = { south: { y: 0 }, west: { y: 90 }, north: { y: 180 }, east: { y: 270 } }
/* observer, piston, dispenser horizontal model: front north; up/down by x */
export const SIX_TURNS = { ...HORIZONTAL_TURNS, down: { x: 90 }, up: { x: 270 } }
/* dispenser/dropper: up and down use the _vertical model, x 0 / 180 */
export const DISPENSER_VERTICAL_TURNS = { up: { x: 0 }, down: { x: 180 } }
/* barrel: cube_bottom_top, up is the default */
export const BARREL_TURNS = {
  up: {}, down: { x: 180 }, north: { x: 90 }, south: { x: 90, y: 180 },
  east: { x: 90, y: 90 }, west: { x: 90, y: 270 },
}
export const AXIS_TURNS = { y: {}, z: { x: 90 }, x: { x: 90, y: 90 } }

/* ------------------------------------------------------------------ *
 * Placement: vanilla's getStateForPlacement, from the camera.
 * ------------------------------------------------------------------ */

/** The compass name of the camera's look direction, horizontal or not
 *  (Direction.orderedByNearest(entity)[0]). noa heading 0 looks +z = south,
 *  positive pitch looks down. */
export function nearestLookingDirection(heading, pitch) {
  const h = Math.cos(pitch)
  const look = [Math.sin(heading) * h, -Math.sin(pitch), Math.cos(heading) * h]
  const ax = Math.abs(look[0]), ay = Math.abs(look[1]), az = Math.abs(look[2])
  if (ay > ax && ay > az) return look[1] > 0 ? 'up' : 'down'
  // noa x is west
  if (ax > az) return look[0] > 0 ? 'west' : 'east'
  return look[2] > 0 ? 'south' : 'north'
}

export const OPPOSITE = { north: 'south', south: 'north', east: 'west', west: 'east', up: 'down', down: 'up' }

/** RotatedPillarBlock: the axis of the clicked face, from its noa normal. */
export const axisFromNormal = (normal) => (normal[1] ? 'y' : normal[0] ? 'x' : 'z')
