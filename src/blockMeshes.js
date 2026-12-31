// Non-cube block geometry and collision. noa renders blockMesh as thin instances (no AO)
// and its physics only knows full voxels, so non-cube blocks are solid:false and this module
// resolves their collision inside a wrapped noa.physics.tick, which runs before anything reads
// body.resting. noa's autoStep is a full-block step; Minecraft's is 0.6 (STEP_HEIGHT).

import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js'
import { installShapeTargeting } from './targeting.js'

// Shapes are box lists [x0,y0,z0,x1,y1,z1] in block-local 0..1 that drive both mesh and
// collision, transcribed from vanilla models. Stair corner shapes are not modelled.

// Facing unit vectors. East is -X and west is +X: Babylon is left-handed, so facing +Z (south)
// puts +X on your right (test/25-orientation.spec.js). See the compass note in debugScreen.js.
export const FACINGS = {
  north: [0, 0, -1],
  south: [0, 0, 1],
  west: [1, 0, 0],
  east: [-1, 0, 0],
}

const slabBoxes = (half) =>
  half === 'top' ? [[0, 0.5, 0, 1, 1, 1]] : [[0, 0, 0, 1, 0.5, 1]]

function stairBoxes(facing, half) {
  const [fx, , fz] = FACINGS[facing]
  const x0 = fx > 0 ? 0.5 : 0, x1 = fx < 0 ? 0.5 : 1
  const z0 = fz > 0 ? 0.5 : 0, z1 = fz < 0 ? 0.5 : 1
  return half === 'top'
    ? [[0, 0.5, 0, 1, 1, 1], [x0, 0, z0, x1, 0.5, z1]]
    : [[0, 0, 0, 1, 0.5, 1], [x0, 0.5, z0, x1, 1, z1]]
}

export const SHAPE_BOXES = {
  slab_bottom: slabBoxes('bottom'),
  slab_top: slabBoxes('top'),
}
for (const facing of Object.keys(FACINGS)) {
  for (const half of ['bottom', 'top']) {
    SHAPE_BOXES[`stairs_${facing}_${half}`] = stairBoxes(facing, half)
  }
}

// Vanilla template_torch.json (1.21.8) is one 2x2x10 box. Its side UVs fall out of the box slice.
SHAPE_BOXES.torch = [[7 / 16, 0, 7 / 16, 9 / 16, 10 / 16, 9 / 16]]

// Connected shapes: one id per connection mask, like vanilla blockstates. Mask bits are
// 0 north, 1 south, 2 east, 3 west. Geometry from 1.21 fence/pane models; arms stop at the post
// to avoid z-fighting.

// Collision that differs from the mesh (vanilla getCollisionShape): fences, walls and closed
// gates are 1.5 blocks tall so they cannot be jumped.
export const COLLISION_BOXES = {}
const TALL = 1.5
const CONNECT_DIRS = ['north', 'south', 'east', 'west']

const armSpan = (f, lo, hi) => (f > 0 ? [hi, 1] : f < 0 ? [0, lo] : null)

function connectedBoxes(mask, { postLo, postHi, armLo, armHi, bars }) {
  const boxes = [[postLo, 0, postLo, postHi, 1, postHi]]
  CONNECT_DIRS.forEach((dir, bit) => {
    if (!(mask & (1 << bit))) return
    const [fx, , fz] = FACINGS[dir]
    const xs = armSpan(fx, postLo, postHi) ?? [armLo, armHi]
    const zs = armSpan(fz, postLo, postHi) ?? [armLo, armHi]
    for (const [y0, y1] of bars) boxes.push([xs[0], y0, zs[0], xs[1], y1, zs[1]])
  })
  return boxes
}

const FENCE_GEOMETRY = {
  postLo: 6 / 16, postHi: 10 / 16, armLo: 7 / 16, armHi: 9 / 16,
  bars: [[6 / 16, 9 / 16], [12 / 16, 15 / 16]],
}
const PANE_GEOMETRY = {
  postLo: 7 / 16, postHi: 9 / 16, armLo: 7 / 16, armHi: 9 / 16,
  bars: [[0, 1]],
}
// Pane faces per template_glass_pane_post/side: glass on the wide faces, glass_pane_top on the rest.
const EDGE_POST = { up: 'edge', down: 'edge' }
const EDGE_Z_ARM = { up: 'edge', down: 'edge', north: 'edge', south: 'edge' }
const EDGE_X_ARM = { up: 'edge', down: 'edge', east: 'edge', west: 'edge' }
function paneBoxes(mask) {
  return connectedBoxes(mask, PANE_GEOMETRY).map((b, i) => {
    if (i === 0) return [...b, EDGE_POST]
    const alongZ = b[0] === PANE_GEOMETRY.armLo && b[3] === PANE_GEOMETRY.armHi
    return [...b, alongZ ? EDGE_Z_ARM : EDGE_X_ARM]
  })
}
const FENCE_COLLISION = { postLo: 6 / 16, postHi: 10 / 16, armLo: 6 / 16, armHi: 10 / 16, bars: [[0, TALL]] }
for (let mask = 0; mask < 16; mask++) {
  SHAPE_BOXES[`fence_${mask}`] = connectedBoxes(mask, FENCE_GEOMETRY)
  COLLISION_BOXES[`fence_${mask}`] = connectedBoxes(mask, FENCE_COLLISION)
    .map((b, i) => (i === 0 ? [b[0], 0, b[2], b[3], TALL, b[5]] : b))
  SHAPE_BOXES[`pane_${mask}`] = paneBoxes(mask)
}

// Walls (template_wall_post/_side/_side_tall). State = mask + 16 * tall + 32 * post.
// One tall flag covers all sides, unlike vanilla's per-side choice. Collision is
// makeShapes(4, 3, 24, 0, 24).
const WALL_STATES = 64
const wallState = (mask, tall, post) => mask + (tall ? 16 : 0) + (post ? 32 : 0)
function wallBoxes(state, { lo, hi, armLo, armHi, low, top }) {
  const mask = state & 15, tall = state & 16, post = state & 32
  const boxes = post ? [[lo, 0, lo, hi, top, hi]] : []
  const yTop = tall ? top : low
  const inner0 = post ? lo : 0.5, inner1 = post ? hi : 0.5
  CONNECT_DIRS.forEach((dir, bit) => {
    if (!(mask & (1 << bit))) return
    const [fx, , fz] = FACINGS[dir]
    const xs = fx > 0 ? [inner1, 1] : fx < 0 ? [0, inner0] : [armLo, armHi]
    const zs = fz > 0 ? [inner1, 1] : fz < 0 ? [0, inner0] : [armLo, armHi]
    boxes.push([xs[0], 0, zs[0], xs[1], yTop, zs[1]])
  })
  if (boxes.length === 0) boxes.push([lo, 0, lo, hi, top, hi])
  return boxes
}
for (let st = 0; st < WALL_STATES; st++) {
  SHAPE_BOXES[`wall_${st}`] = wallBoxes(st,
    { lo: 4 / 16, hi: 12 / 16, armLo: 5 / 16, armHi: 11 / 16, low: 14 / 16, top: 1 })
  COLLISION_BOXES[`wall_${st}`] = wallBoxes(st,
    { lo: 4 / 16, hi: 12 / 16, armLo: 5 / 16, armHi: 11 / 16, low: TALL, top: TALL })
}

SHAPE_BOXES.carpet = [[0, 0, 0, 1, 1 / 16, 1]]

// Wall torch (template_torch_wall.json, 1.21.8): from [-1,3.5,7] to [1,13.5,9], tilted 22.5 degrees
// about the wall plane. Facing names the direction the torch points away from the wall.

const WALL_TORCH_TILT = 22.5

export const SHAPE_ROTATION = {}

function wallTorch(facing) {
  const d = FACINGS[facing]
  const a = d[0] ? 0 : 2
  const s = d[a]
  const wall = (1 - s) / 2
  const p = a === 0 ? 2 : 0

  // Build the floor torch box unmoved, then rotate and translate it. The mesher cuts UVs from box
  // coordinates, so building the box at the wall would sample the wrong pixels.
  const lo = [0, 0, 0], hi = [0, 0, 0]
  lo[a] = 7 / 16; hi[a] = 9 / 16
  lo[1] = 0; hi[1] = 10 / 16
  lo[p] = 7 / 16; hi[p] = 9 / 16

  // Right-handed rotations: leaning toward +x needs a negative angle about z, toward +z a positive
  // one about x. Vanilla's a=0, s=+1 case is -22.5.
  const deg = WALL_TORCH_TILT * (a === 0 ? -s : s)
  const origin = [0.5, 0, 0.5]

  const translate = [0, 3.5 / 16, 0]
  translate[a] = wall - 0.5

  return { boxes: [[...lo, ...hi]], rotation: { axis: p, deg, origin, translate } }
}

for (const facing of Object.keys(FACINGS)) {
  const { boxes, rotation } = wallTorch(facing)
  SHAPE_BOXES[`torch_wall_${facing}`] = boxes
  SHAPE_ROTATION[`torch_wall_${facing}`] = rotation
}

// Signs, from 1.21 SignRenderer (the block model JSON has no geometry). Board addBox(-12,-14,-1,24,12,2),
// stick addBox(-1,-2,-1,2,14,2), all scaled by 2/3, pivot at block centre; wall signs also
// translate(0, -0.3125, -0.4375). The board pokes 4/3 px above its cell, as in vanilla.
// Standing signs take 16 rotations: segment = round((yaw + 180) * 16/360) & 15. Segment 0 is built
// as boxes and the rest are its vertices turned by 22.5 degree steps. Segment s faces noa's forward
// at heading s * 22.5 (0 south, 4 west, 8 north, 12 east in this world).

// Vanilla's sign in block pixels with the 2/3 applied. Thirds stay as fractions because a spec compares them.
export const SIGN_GEOMETRY = {
  BOARD_WIDTH: 16,
  BOARD_HEIGHT: 8,
  BOARD_THICKNESS: 4 / 3,
  POST: 4 / 3,
  POST_HEIGHT: 28 / 3,
  BOARD_BOTTOM: 28 / 3,
  BOARD_TOP: 52 / 3,
  WALL_BOARD_BOTTOM: 13 / 3,
  WALL_BOARD_TOP: 37 / 3,
  WALL_BACK: 1 / 3,
  WALL_FRONT: 5 / 3,
}

function signAxes(facing) {
  const d = FACINGS[facing]
  const a = d[0] ? 0 : 2
  return { a, p: a === 0 ? 2 : 0, s: d[a], wall: (1 - d[a]) / 2 }
}

const px = (v) => v / 16

function standingSignBoxes() {
  const a = 2, p = 0
  const G = SIGN_GEOMETRY
  const board = [0, 0, 0, 0, 0, 0]
  const post = [0, 0, 0, 0, 0, 0]
  board[p] = 0; board[p + 3] = 1
  board[a] = px(8 - G.BOARD_THICKNESS / 2); board[a + 3] = px(8 + G.BOARD_THICKNESS / 2)
  board[1] = px(G.BOARD_BOTTOM); board[4] = px(G.BOARD_TOP)
  for (const axis of [a, p]) {
    post[axis] = px(8 - G.POST / 2); post[axis + 3] = px(8 + G.POST / 2)
  }
  post[1] = 0; post[4] = px(G.POST_HEIGHT)
  return [board, post]
}

function wallSignBoxes(facing) {
  const { a, p, s, wall } = signAxes(facing)
  const G = SIGN_GEOMETRY
  const box = [0, 0, 0, 0, 0, 0]
  box[p] = 0; box[p + 3] = 1
  // Sorted because s is -1 on two facings and a box with lo > hi draws inside-out.
  const near = wall + s * px(G.WALL_BACK)
  const far = wall + s * px(G.WALL_FRONT)
  box[a] = Math.min(near, far); box[a + 3] = Math.max(near, far)
  box[1] = px(G.WALL_BOARD_BOTTOM); box[4] = px(G.WALL_BOARD_TOP)
  return [box]
}

export const SIGN_FACINGS = ['north', 'south', 'east', 'west']

export const SIGN_SEGMENTS = 16
const SEGMENT_RADIANS = (Math.PI * 2) / SIGN_SEGMENTS
const SEGMENT_DEGREES = 360 / SIGN_SEGMENTS

// noa's forward at the segment heading, rounded to zero at 1e-12 so compass segments are exactly
// axis-aligned (Math.sin(Math.PI) is 1.2e-16).
export function segmentNormal(segment) {
  const h = segment * SEGMENT_RADIANS
  const snap = (v) => (Math.abs(v) < 1e-12 ? 0 : v)
  return [snap(Math.sin(h)), 0, snap(Math.cos(h))]
}

// Vanilla convertToSegment(getRotation() + 180): a planted sign faces back at the player.
export function segmentFromHeading(heading) {
  return Math.round((heading + Math.PI) / SEGMENT_RADIANS) & (SIGN_SEGMENTS - 1)
}

// Rotation about the cell centre, applied last. Angle is +s * 22.5 so segment s faces forward(s * 22.5).
const signRotation = (segment) => ({
  axis: 1, deg: segment * SEGMENT_DEGREES, origin: [0.5, 0, 0.5],
})

export const signShapeKey = (segment) => `sign_r${segment}`

const SIGN_BASE_BOXES = standingSignBoxes()
for (let s = 0; s < SIGN_SEGMENTS; s++) {
  // One shared box list for all sixteen segments; nothing downstream mutates it.
  SHAPE_BOXES[signShapeKey(s)] = SIGN_BASE_BOXES
  SHAPE_ROTATION[signShapeKey(s)] = signRotation(s)
}
for (const facing of SIGN_FACINGS) {
  SHAPE_BOXES[`sign_wall_${facing}`] = wallSignBoxes(facing)
}

// Painting frame: one cell per block, full face, one pixel deep with the back flush to the wall
// (vanilla Painting.DEPTH = 0.0625). The picture is a separate mesh in paintingArt.js.

export const PAINTING_DEPTH = 1 / 16

function paintingWallBoxes(facing) {
  const { a, p, s, wall } = signAxes(facing)
  const box = [0, 0, 0, 0, 0, 0]
  box[p] = 0; box[p + 3] = 1
  box[1] = 0; box[4] = 1
  const far = wall + s * PAINTING_DEPTH
  box[a] = Math.min(wall, far); box[a + 3] = Math.max(wall, far)
  return [box]
}

export const paintingShapeKey = (facing) => `painting_wall_${facing}`

for (const facing of SIGN_FACINGS) {
  SHAPE_BOXES[paintingShapeKey(facing)] = paintingWallBoxes(facing)
}
// No TARGET_BOXES entry: a painting's interaction box is its rendered face.

// Bamboo plant (1.21.8 blockstates/bamboo.json multipart): a 3px full-height cane per block plus
// optional small/large leaf planes. The leaf planes are axis-aligned, not the 45 degree plant cross.

const BAMBOO_CANE = [6.5 / 16, 0, 6.5 / 16, 9.5 / 16, 1, 9.5 / 16]

// Degenerate (zero-thickness) boxes; buildShapeMesh skips their zero-area faces.
const BAMBOO_LEAF_PLANES = [
  [0.8 / 16, 0, 0.5, 15.2 / 16, 1, 0.5],
  [0.5, 0, 0.8 / 16, 0.5, 1, 15.2 / 16],
]

// Vanilla OffsetType.XZ: +/-0.25 block in 16 steps hashed from column x and z. noa gives every voxel
// of an id the same vertices, so four of those steps become four block ids instead.
const xzStep = (k) => (k / 15 - 0.5) * 0.5

// [k_x, k_z] indices into vanilla's 16-step ladder. Variant 0 is near-centre.
const BAMBOO_OFFSETS = [[7, 8], [1, 12], [13, 3], [5, 14]]
  .map(([kx, kz]) => [xzStep(kx), xzStep(kz)])

export const BAMBOO_VARIANTS = BAMBOO_OFFSETS.length

export const bambooShapeKey = (variant, leaves) =>
  `bamboo_${variant}_${leaves}`

export const BAMBOO_SAPLING_SHAPE = 'bamboo_sapling'

// The offset goes in rotation.translate, applied after UVs are cut, so moving the cane does not
// move its texture (the wall torch bug).
const bambooRotation = ([dx, dz]) => ({
  axis: 1, deg: 0, origin: [0.5, 0, 0.5], translate: [dx, 0, dz],
})

// The natural UV slice lands on a cane strip of bamboo_stalk.png. Vanilla's hand-picked cap UV is not
// reproduced; it is culled on all but the top block.
for (let v = 0; v < BAMBOO_VARIANTS; v++) {
  const rotation = bambooRotation(BAMBOO_OFFSETS[v])
  for (const leaves of ['none', 'small', 'large']) {
    const key = bambooShapeKey(v, leaves)
    SHAPE_BOXES[key] = leaves === 'none'
      ? [BAMBOO_CANE]
      : [BAMBOO_CANE, ...BAMBOO_LEAF_PLANES]
    SHAPE_ROTATION[key] = rotation
  }
}

// Sapling is tinted_cross geometry without the 45 degree turn, and without the XZ offset variants.
SHAPE_BOXES[BAMBOO_SAPLING_SHAPE] = [...BAMBOO_LEAF_PLANES]

// Ground plants. cross.json is two planes turned 45 degrees with rescale, so a meadow does not moire
// against the grid. One shape key per outline because targeting joins by box-list instance.
// All are pass-through (vanilla noCollission).
const CROSS_PLANES = [
  [0.8 / 16, 0, 0.5, 15.2 / 16, 1, 0.5],
  [0.5, 0, 0.8 / 16, 0.5, 1, 15.2 / 16],
]
const CROSS_ROTATION = { axis: 1, deg: 45, origin: [0.5, 0, 0.5], rescale: true }

export const PLANT_SHAPES = {
  /* TallGrassBlock / DeadBushBlock: box(2, 0, 2, 14, 13, 14). */
  grass: 'cross_grass',
  /* FlowerBlock: box(5, 0, 5, 11, 10, 11). */
  flower: 'cross_flower',
  /* MushroomBlock: box(5, 0, 5, 11, 6, 11). */
  mushroom: 'cross_mushroom',
  /* DoublePlantBlock halves: the full cell. */
  tall: 'cross_tall',
  // WaterlilyBlock: box(1, 0, 1, 15, 1.5, 15); the model is one flat plane at y = 0.25.
  lilyPad: 'lily_pad',
}
for (const key of [PLANT_SHAPES.grass, PLANT_SHAPES.flower, PLANT_SHAPES.mushroom, PLANT_SHAPES.tall]) {
  SHAPE_BOXES[key] = CROSS_PLANES.map((b) => [...b])
  SHAPE_ROTATION[key] = CROSS_ROTATION
}
SHAPE_BOXES[PLANT_SHAPES.lilyPad] = [[0, 0.25 / 16, 0, 1, 0.25 / 16, 1]]

export function facingFromNormal(normal) {
  for (const [name, v] of Object.entries(FACINGS)) {
    if (v[0] === normal[0] && v[2] === normal[2]) return name
  }
  return null
}

// Hand-built VertexData rather than CreateBox: Minecraft cuts each cuboid's UVs from the slice of the
// texture it occupies, which CreateBox cannot express.

// Per face: outward normal and the axes u and v increase along, as seen from outside. Top face v
// points north. Babylon flips Y on upload, so v = 1 is the top row of the image.
const FACES = [
  { name: 'west', n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },   // +x  west
  { name: 'east', n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },   // -x  east
  { name: 'up', n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  { name: 'down', n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { name: 'south', n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },   // +z  south
  { name: 'north', n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] }, // -z  north
]

// A box may carry a 7th element { up, down, north, ... } naming a texture slot per face; defaults are
// top, bottom and side. Multiple textures share one material as a composite strip, because
// objectMesher's thin-instance managers do not split sub-meshes.
const defaultSlot = (face) => (face === 'up' ? 'top' : face === 'down' ? 'bottom' : 'side')
const slotOfFace = (box, face) => box[6]?.[face] ?? defaultSlot(face)

export function shapeSlots(boxes) {
  const out = []
  for (const box of boxes) {
    for (const f of FACES) {
      const s = slotOfFace(box, f.name)
      if (!out.includes(s)) out.push(s)
    }
  }
  return out
}

/* Inset of a composite column's UV edge, so NEAREST never samples the next texture. */
const COLUMN_INSET = 1 / 4096

const axisOf = (vec) => (vec[0] ? 0 : vec[1] ? 1 : 2)

const coordAlong = (p, dir) => {
  const c = p[axisOf(dir)]
  return (dir[0] + dir[1] + dir[2]) > 0 ? c : 1 - c
}

// Faces hidden inside another box of the same shape (stairs). Saves geometry only.
function faceIsInterior(box, face, others) {
  // A box turned on its own (box[9]) neither hides nor is hidden.
  if (box[9]) return false
  const a = axisOf(face.n)
  const plane = face.n[a] > 0 ? box[a + 3] : box[a]
  for (const o of others) {
    if (o === box || o[9]) continue
    const meets = face.n[a] > 0 ? o[a] === plane : o[a + 3] === plane
    if (!meets) continue
    let covered = true
    for (let i = 0; i < 3; i++) {
      if (i === a) continue
      if (o[i] > box[i] || o[i + 3] < box[i + 3]) { covered = false; break }
    }
    if (covered) return true
  }
  return false
}

// Mesh local frame is noa's: x and z in -0.5..0.5, y in 0..1.
// Every call must produce a fresh geometry: objectMesher dedupes managers by mesh.geometry identity.
export function buildShapeMesh(scene, name, boxes, material, rotation = null, columns = null) {
  const positions = [], normals = [], uvs = [], indices = []
  const columnOf = (box, face) => (columns ? columns.index[slotOfFace(box, face.name)] ?? 0 : 0)

  for (const box of boxes) {
    const boxFirst = positions.length
    for (const face of FACES) {
      if (faceIsInterior(box, face, boxes)) continue
      // Degenerate boxes (plant planes) have four zero-area faces; skip them.
      const uSpan = box[axisOf(face.u) + 3] - box[axisOf(face.u)]
      const vSpan = box[axisOf(face.v) + 3] - box[axisOf(face.v)]
      if (uSpan === 0 || vSpan === 0) continue
      // Draw only one face of a zero-thickness plane; cutout materials disable backface culling, and the
      // second quad doubled plant fill cost.
      const na = axisOf(face.n)
      if (box[na] === box[na + 3] && face.n[na] < 0) continue

      const a = axisOf(face.n)
      const plane = face.n[a] > 0 ? box[a + 3] : box[a]
      const ua = axisOf(face.u), va = axisOf(face.v)

      // Corners [right-bottom, left-bottom, left-top, right-top], triangles 0-1-2 / 0-2-3: clockwise from
      // outside, Babylon's front face in a left-handed scene.
      const uPos = face.u[ua] > 0 ? [box[ua + 3], box[ua]] : [box[ua], box[ua + 3]]
      const vPos = face.v[va] > 0 ? [box[va], box[va + 3]] : [box[va + 3], box[va]]
      const corners = [
        [uPos[0], vPos[0]], [uPos[1], vPos[0]], [uPos[1], vPos[1]], [uPos[0], vPos[1]],
      ]

      const first = positions.length / 3
      const col = columnOf(box, face)
      const uvRot = box[7]?.[face.name] ?? 0
      for (const [uc, vc] of corners) {
        const p = []
        p[a] = plane
        p[ua] = uc
        p[va] = vc
        positions.push(p[0] - 0.5, p[1], p[2] - 0.5)
        normals.push(face.n[0], face.n[1], face.n[2])
        let tu = coordAlong(p, face.u), tv = coordAlong(p, face.v)
        // box[7] = { face: degrees }: vanilla per-face rotation, clockwise.
        // box[8] = { face: [u0,v0,u1,v1] }: vanilla per-face uv in pixels, v down the image.
        const uvBox = box[8]?.[face.name]
        if (uvBox) {
          const k = corners.findIndex(c => c[0] === uc && c[1] === vc)
          const fu = k === 0 || k === 3 ? 1 : 0, fv = k >= 2 ? 1 : 0
          tu = (uvBox[0] + fu * (uvBox[2] - uvBox[0])) / 16
          tv = 1 - (uvBox[3] + fv * (uvBox[1] - uvBox[3])) / 16
        }
        for (let r = 0; r < uvRot; r += 90) [tu, tv] = [1 - tv, tu]
        if (columns) {
          tu = Math.min(Math.max(tu, COLUMN_INSET), 1 - COLUMN_INSET)
          tu = (col + tu) / columns.count
        }
        uvs.push(tu, tv)
      }
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
    // box[9] = { axis, deg, origin }: vanilla per-element rotation. Such a shape must not collide as its
    // boxes and must declare TARGET_BOXES.
    if (box[9]) {
      const pos = positions.slice(boxFirst), nor = normals.slice(boxFirst)
      rotateVertices(pos, nor, box[9])
      for (let i = 0; i < pos.length; i++) { positions[boxFirst + i] = pos[i]; normals[boxFirst + i] = nor[i] }
    }
  }

  // Rotation applies to finished vertices. A rotated shape must not collide, because collision reads
  // the unrotated boxes; blocks.js enforces this at registration.
  if (rotation) rotateVertices(positions, normals, rotation)
  // Translation after rotation and after UVs are cut (see wallTorch).
  if (rotation?.translate) {
    const [tx, ty, tz] = rotation.translate
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] += tx; positions[i + 1] += ty; positions[i + 2] += tz
    }
  }

  const mesh = new Mesh(name, scene)
  const data = new VertexData()
  data.positions = positions
  data.normals = normals
  data.uvs = uvs
  data.indices = indices
  data.applyToMesh(mesh)
  mesh.material = material
  return mesh
}

// Rotate vertices in place about one axis. Normals rotate about nothing.
function rotateVertices(positions, normals, rotation) {
  const { axis, deg, origin } = rotation
  const rad = (deg * Math.PI) / 180
  const sin = Math.sin(rad), cos = Math.cos(rad)
  const [i, j] = axis === 0 ? [1, 2] : axis === 1 ? [2, 0] : [0, 1]
  const o = [origin[0] - 0.5, origin[1], origin[2] - 0.5]

  for (let k = 0; k < positions.length; k += 3) {
    const u = positions[k + i] - o[i], v = positions[k + j] - o[j]
    positions[k + i] = o[i] + u * cos - v * sin
    positions[k + j] = o[j] + u * sin + v * cos
    const nu = normals[k + i], nv = normals[k + j]
    normals[k + i] = nu * cos - nv * sin
    normals[k + j] = nu * sin + nv * cos
  }
  /* Vanilla's `rescale: true`: the two axes the rotation moves are scaled by
   * 1 / cos(angle) about the origin, so a turned plane still spans the cell.
   * Positions only; a scaled normal would no longer be unit length. */
  if (rotation.rescale) {
    const s = 1 / Math.cos(rad)
    for (let k = 0; k < positions.length; k += 3) {
      positions[k + i] = o[i] + (positions[k + i] - o[i]) * s
      positions[k + j] = o[j] + (positions[k + j] - o[j]) * s
    }
  }
}

// One material per texture name (and cutout flag), shared across shapes. noa's atlas material is
// closure-private, so these use the per-name 16x16 PNGs and add no atlas layers.
// Cutout is opt-in alpha testing (hasAlpha, alphaCutOff 0.4), not blending, with backface culling off.
export function createMaterialCache(noa) {
  const scene = noa.rendering.getScene()
  const path = noa.registry._texturePath ?? '/textures/'
  const cache = new Map()
  return (textureName, { cutout = false, translucent = false } = {}) => {
    if (Array.isArray(textureName)) {
      if (textureName.length === 1) textureName = textureName[0]
      else return compositeMaterial(noa, scene, path, cache, textureName, cutout, translucent)
    }
    const key = `${textureName}${cutout ? '|cutout' : ''}${translucent ? '|blend' : ''}`
    let mat = cache.get(key)
    if (mat) return mat
    mat = noa.rendering.makeStandardMaterial(`noncube-${key}`)
    // NEAREST for pixel art. invertY must stay true (Babylon's default) so v = 0 is the bottom row.
    const tex = new Texture(
      `${path}${textureName}.png`, scene, false, true, Texture.NEAREST_SAMPLINGMODE)
    mat.diffuseTexture = tex
    if (cutout) {
      tex.hasAlpha = true
      mat.backFaceCulling = false
    }
    // Translucent (stained glass panes): fractional alpha, so it blends.
    if (translucent) {
      tex.hasAlpha = true
      mat.useAlphaFromDiffuseTexture = true
    }
    mat.freeze()
    cache.set(key, mat)
    return mat
  }
}

// Several 16x16 textures side by side in one canvas texture. Draws nothing until all images load.
function compositeMaterial(noa, scene, path, cache, names, cutout, translucent = false) {
  const key = `${names.join('+')}${cutout ? '|cutout' : ''}${translucent ? '|blend' : ''}`
  let mat = cache.get(key)
  if (mat) return mat
  mat = noa.rendering.makeStandardMaterial(`noncube-${key}`)
  const tex = new DynamicTexture(`composite-${key}`, { width: 16 * names.length, height: 16 },
    scene, false, Texture.NEAREST_SAMPLINGMODE)
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE
  const ctx = tex.getContext()
  ctx.imageSmoothingEnabled = false
  let pending = names.length
  names.forEach((n, i) => {
    const img = new Image()
    img.onload = () => {
      ctx.drawImage(img, 0, 0, 16, 16, i * 16, 0, 16, 16)
      if (--pending === 0) tex.update(true)
    }
    img.onerror = () => { if (--pending === 0) tex.update(true) }
    img.src = `${path}${n}.png`
  })
  tex.hasAlpha = true
  mat.diffuseTexture = tex
  if (cutout) mat.backFaceCulling = false
  if (translucent) mat.useAlphaFromDiffuseTexture = true
  cache.set(key, mat)
  return mat
}

// Workaround for noa + Babylon 6.49: thinInstanceBufferUpdated('matrix') does not re-upload, so a
// mesh with fewer than 8 instances stays invisible. Re-setting the buffer uploads it, and the live
// instance count must be restored afterwards or unused slots draw at the origin.
export function installThinInstanceUploadFix(noa) {
  const mesher = noa._objectMesher
  const original = mesher.buildObjectMeshes.bind(mesher)

  const reupload = (mesh) => {
    const count = mesh?.thinInstanceCount
    if (!count) return
    const data = mesh._thinInstanceDataStorage?.matrixData
    if (!data) return
    mesh.thinInstanceSetBuffer('matrix', data)
    mesh.thinInstanceCount = count
  }

  // Patch only meshes noa marks dirty, by replacing thinInstanceBufferUpdated per mesh. Re-setting
  // every buffer per chunk build was quadratic and dominated boot time.
  const patched = new WeakSet()
  const patch = (mesh) => {
    if (!mesh || patched.has(mesh)) return false
    patched.add(mesh)
    const updated = mesh.thinInstanceBufferUpdated.bind(mesh)
    mesh.thinInstanceBufferUpdated = (kind) => {
      if (kind === 'matrix') reupload(mesh)
      else updated(kind)
    }
    return true
  }

  mesher.buildObjectMeshes = () => {
    for (const mesh of mesher.allBaseMeshes) patch(mesh)
    original()
    for (const mesh of mesher.allBaseMeshes) if (patch(mesh)) reupload(mesh)
  }
}

// Shapes with no collision at all, drawn in full (vanilla noCollission). A shape either collides as
// exactly its mesh or not at all. They stay in shapeById so they can still be targeted and mined.
export const PASS_THROUGH_SHAPES = new Set([
  'torch', 'torch_wall_north', 'torch_wall_south', 'torch_wall_east', 'torch_wall_west',
  ...SIGN_FACINGS.map((f) => `sign_wall_${f}`),
  ...Array.from({ length: SIGN_SEGMENTS }, (_, s) => signShapeKey(s)),
  // Paintings: vanilla Entity.canBeCollidedWith is false.
  ...SIGN_FACINGS.map(paintingShapeKey),
  // Bamboo collides in vanilla (3x16x3, moved by its offset), but here the offset lives in
  // rotation.translate and not in the box list, so a collider would not match the visible cane.
  // A deliberate deviation until translate reaches the box list.
  ...Array.from({ length: BAMBOO_VARIANTS }, (_, v) =>
    ['none', 'small', 'large'].map((l) => bambooShapeKey(v, l))).flat(),
  BAMBOO_SAPLING_SHAPE,
  ...Object.values(PLANT_SHAPES),
])

// Minecraft's player step height.
const STEP_HEIGHT = 0.6

const EPS = 1e-4

// Cap on one tick's scan, insurance against a teleport.
const MAX_SCAN = 32

const overlaps = (aMin, aMax, bMin, bMax) => aMin < bMax - EPS && aMax > bMin + EPS

// Sub-boxes in noa's local (origin-rebased) coordinates, the physics bodies' frame.
function collectBoxes(noa, shapeById, lo, hi, out) {
  out.length = 0
  const off = noa.worldOriginOffset
  const world = noa.world
  for (let i = 0; i < 3; i++) {
    if (hi[i] - lo[i] > MAX_SCAN) return out
  }
  for (let x = lo[0]; x <= hi[0]; x++) {
    for (let y = lo[1]; y <= hi[1]; y++) {
      for (let z = lo[2]; z <= hi[2]; z++) {
        const id = world.getBlockID(x + off[0], y + off[1], z + off[2])
        const boxes = shapeById[id]
        if (!boxes) continue
        for (const b of boxes) {
          out.push([x + b[0], y + b[1], z + b[2], x + b[3], y + b[4], z + b[5]])
        }
      }
    }
  }
  return out
}

const boxIntersectsBody = (b, base, max) =>
  overlaps(base[0], max[0], b[0], b[3]) &&
  overlaps(base[1], max[1], b[1], b[4]) &&
  overlaps(base[2], max[2], b[2], b[5])

function fitsAt(noa, boxes, base, max, y) {
  const lo = [base[0], y, base[2]]
  const hi = [max[0], y + (max[1] - base[1]), max[2]]
  for (const b of boxes) {
    if (boxIntersectsBody(b, lo, hi)) return false
  }
  // Use the live testSolid so a spectator's noclip override is honoured.
  const solid = noa.physics.testSolid
  for (let x = Math.floor(lo[0]); x <= Math.floor(hi[0] - EPS); x++) {
    for (let y2 = Math.floor(lo[1]); y2 <= Math.floor(hi[1] - EPS); y2++) {
      for (let z = Math.floor(lo[2]); z <= Math.floor(hi[2] - EPS); z++) {
        if (solid(x, y2, z)) return false
      }
    }
  }
  return true
}

// Vanilla canPlayerFitWithinBlocksAndEntitiesWhen (may a crouching player stand up). Deflated by EPS
// because touching is not overlapping.
export function bodyFitsHeight(noa, body, height) {
  const { base, max } = body.aabb
  const lo = [base[0] + EPS, base[1] + EPS, base[2] + EPS]
  const hi = [max[0] - EPS, base[1] + height - EPS, max[2] - EPS]
  const from = [Math.floor(lo[0]), Math.floor(lo[1]) - 1, Math.floor(lo[2])]
  const boxes = shapeLookup && noa.physics.testSolid === solidTestSeen
    ? collectBoxes(noa, shapeLookup, from, hi.map(Math.floor), []) : []
  return fitsAt(noa, boxes, lo, hi, lo[1])
}

// Top of the sub-box exactly underfoot, or null.
function findSupport(boxes, base, max) {
  for (const b of boxes) {
    if (Math.abs(b[4] - base[1]) > EPS) continue
    if (!overlaps(base[0], max[0], b[0], b[3])) continue
    if (!overlaps(base[2], max[2], b[2], b[5])) continue
    return b[4]
  }
  return null
}

// Resolve one body against the sub-boxes the way voxel-physics-engine would. Returns the support height or null.
function resolveBody(noa, shapeById, body, prevBase, scratch) {
  const box = body.aabb
  const base = box.base, max = box.max

  // The -EPS is load-bearing: a body on a stair's upper step rests on a box in the voxel below.
  const lo = [
    Math.floor(Math.min(base[0], prevBase[0]) - EPS),
    Math.floor(Math.min(base[1], prevBase[1]) - EPS),
    Math.floor(Math.min(base[2], prevBase[2]) - EPS),
  ]
  const hi = [
    Math.floor(Math.max(max[0], prevBase[0] + box.vec[0]) - EPS),
    Math.floor(Math.max(max[1], prevBase[1] + box.vec[1]) - EPS),
    Math.floor(Math.max(max[2], prevBase[2] + box.vec[2]) - EPS),
  ]
  // Fences and walls collide 1.5 blocks tall, so support can be two voxels below.
  lo[1] -= 1
  const boxes = collectBoxes(noa, shapeById, lo, hi, scratch)
  if (boxes.length === 0) return null

  const shift = (axis, d) => { base[axis] += d; max[axis] += d }

  // Vertical is swept, not by penetration, so a fast fall cannot tunnel through a slab.
  const dy = base[1] - prevBase[1]
  if (dy < 0) {
    let landing = -Infinity
    for (const b of boxes) {
      if (!overlaps(base[0], max[0], b[0], b[3])) continue
      if (!overlaps(base[2], max[2], b[2], b[5])) continue
      if (b[4] <= prevBase[1] + EPS && b[4] > base[1] - EPS) landing = Math.max(landing, b[4])
    }
    if (landing > -Infinity) {
      shift(1, landing - base[1])
      body.velocity[1] = 0
      body.resting[1] = -1
    }
  } else if (dy > 0) {
    let ceiling = Infinity
    const prevTop = prevBase[1] + box.vec[1]
    for (const b of boxes) {
      if (!overlaps(base[0], max[0], b[0], b[3])) continue
      if (!overlaps(base[2], max[2], b[2], b[5])) continue
      if (b[1] >= prevTop - EPS && b[1] < max[1] + EPS) ceiling = Math.min(ceiling, b[1])
    }
    if (ceiling < Infinity) {
      shift(1, ceiling - max[1])
      body.velocity[1] = 0
      body.resting[1] = 1
    }
  }

  // Settle grounded state before the horizontal pass, which decides step versus wall.
  if (findSupport(boxes, base, max) !== null) body.resting[1] = -1

  // Horizontal by penetration (speed is under a fifth of a block per tick). Several passes because one
  // push can move the body into another box.
  for (let pass = 0; pass < 4; pass++) {
    let hit = null
    let worst = 0
    for (const b of boxes) {
      if (!boxIntersectsBody(b, base, max)) continue
      const depth = Math.min(max[0] - b[0], b[3] - base[0], max[2] - b[2], b[5] - base[2])
      if (depth > worst) { worst = depth; hit = b }
    }
    if (!hit) break

    // Step up within STEP_HEIGHT, only when grounded so a jump is not a free climb.
    const rise = hit[4] - base[1]
    if (body.resting[1] < 0 && rise > EPS && rise <= STEP_HEIGHT &&
        fitsAt(noa, boxes, base, max, hit[4])) {
      shift(1, rise)
      continue
    }

    const outs = [
      { axis: 0, d: hit[0] - max[0] }, { axis: 0, d: hit[3] - base[0] },
      { axis: 2, d: hit[2] - max[2] }, { axis: 2, d: hit[5] - base[2] },
    ]
    let best = outs[0]
    for (const o of outs) if (Math.abs(o.d) < Math.abs(best.d)) best = o
    shift(best.axis, best.d)
    body.velocity[best.axis] = 0
    body.resting[best.axis] = best.d > 0 ? -1 : 1
  }

  const support = findSupport(boxes, base, max)
  if (support !== null) body.resting[1] = -1
  return support
}

// Step onto a full cube from a non-integer feet height (vanilla maxUpStep 0.6 applies to cubes too).
// As in Entity.collide: only for a grounded body blocked horizontally, move up then across.
// move is the unblocked horizontal displacement. Returns the new feet height, or null.
function stepOntoCube(noa, shapeById, body, move, scratch) {
  const { base, max } = body.aabb
  const top = Math.floor(base[1] + EPS) + 1
  const rise = top - base[1]
  if (rise <= EPS || rise > STEP_HEIGHT) return null
  const blocked = [0, 2].filter(a => body.resting[a] !== 0 && move[a] !== 0 &&
    Math.sign(move[a]) === body.resting[a])
  if (blocked.length === 0) return null
  const d = [0, 0, 0]
  for (const a of blocked) d[a] = move[a]
  const mBase = [base[0] + d[0], base[1], base[2] + d[2]]
  const mMax = [max[0] + d[0], max[1], max[2] + d[2]]
  const lo = [
    Math.floor(Math.min(base[0], mBase[0]) - EPS), Math.floor(base[1] - EPS) - 1,
    Math.floor(Math.min(base[2], mBase[2]) - EPS)]
  const hi = [
    Math.floor(Math.max(max[0], mMax[0]) + EPS), Math.floor(top + (max[1] - base[1]) + EPS),
    Math.floor(Math.max(max[2], mMax[2]) + EPS)]
  const boxes = collectBoxes(noa, shapeById, lo, hi, scratch)
  if (fitsAt(noa, boxes, mBase, mMax, base[1] + EPS)) return null
  if (!fitsAt(noa, boxes, base, max, top)) return null
  if (!fitsAt(noa, boxes, mBase, mMax, top)) return null
  base[1] = top
  max[1] = top + (mMax[1] - mBase[1])
  for (const a of blocked) { base[a] += d[a]; max[a] += d[a] }
  return top
}

// Lateral friction copied from voxel-physics-engine's applyFrictionByAxis. Supplying the normal force
// removes the gravity velocity noa derives friction from.
function applyStandingFriction(body, dvFromGravity) {
  if (!body.friction) return
  const dvMax = Math.abs(body.friction * dvFromGravity)
  const vCurr = Math.hypot(body.velocity[0], body.velocity[2])
  if (vCurr < 1e-5) return
  const scaler = vCurr > dvMax ? (vCurr - dvMax) / vCurr : 0
  body.velocity[0] *= scaler
  body.velocity[2] *= scaler
}

/**
 * Wrap noa's physics step so non-cube blocks collide.
 *
 * @param {*} noa
 * @param {any[]} shapeById sparse array: block id -> boxes, or undefined
 */
// Captured at install so other systems (dropped items) can ask about real solidity.
let shapeLookup = []
let solidTestSeen = null

// Collision sub-boxes for an id: undefined for cubes, air and pass-through shapes.
export const shapeBoxesFor = (id) => shapeLookup[id]

// Targeting boxes. Vanilla has three shapes per block (outline, collision, model). Pass-through shapes
// are targetable, and rotated shapes must declare their own outline box.

// Vanilla outline boxes, fatter than the model. BaseTorchBlock: box(6, 0, 6, 10, 10, 10).
const TARGET_BOXES = {
  torch: [[6 / 16, 0, 6 / 16, 10 / 16, 10 / 16, 10 / 16]],
}

// WallTorchBlock: rotateHorizontal(boxZ(5, 3, 13, 11, 16)). Derived from FACINGS since east is -x here.
for (const facing of Object.keys(FACINGS)) {
  const d = FACINGS[facing]
  const a = d[0] ? 0 : 2
  const s = d[a]
  const p = a === 0 ? 2 : 0
  const wall = (1 - s) / 2
  const lo = [0, 0, 0], hi = [0, 0, 0]
  lo[a] = wall ? 11 / 16 : 0
  hi[a] = wall ? 1 : 5 / 16
  lo[1] = 3 / 16; hi[1] = 13 / 16
  lo[p] = 5.5 / 16; hi[p] = 10.5 / 16
  TARGET_BOXES[`torch_wall_${facing}`] = [[...lo, ...hi]]
}

// SignBlock.SHAPE = box(4, 0, 4, 12, 16, 12), one unrotated box for all sixteen segments.
// WallSignBlock's boxes are transcribed as is.
for (let s = 0; s < SIGN_SEGMENTS; s++) {
  TARGET_BOXES[signShapeKey(s)] = [[4 / 16, 0, 4 / 16, 12 / 16, 1, 12 / 16]]
}
for (const facing of SIGN_FACINGS) {
  const { a, p, s, wall } = signAxes(facing)
  const lo = [0, 0, 0], hi = [0, 0, 0]
  lo[p] = 0; hi[p] = 1
  const inner = wall + s * (2 / 16)
  lo[a] = Math.min(wall, inner); hi[a] = Math.max(wall, inner)
  lo[1] = 4.5 / 16; hi[1] = 12.5 / 16
  TARGET_BOXES[`sign_wall_${facing}`] = [[...lo, ...hi]]
}

// BambooStalkBlock: outline column 6 px bare, 10 px with large leaves, moved by the offset.
for (let v = 0; v < BAMBOO_VARIANTS; v++) {
  const [dx, dz] = BAMBOO_OFFSETS[v]
  for (const [leaves, w] of [['none', 6], ['small', 6], ['large', 10]]) {
    const h = w / 32
    TARGET_BOXES[bambooShapeKey(v, leaves)] =
      [[0.5 + dx - h, 0, 0.5 + dz - h, 0.5 + dx + h, 1, 0.5 + dz + h]]
  }
}
// BambooSaplingBlock: box(4, 0, 4, 12, 12, 12).
TARGET_BOXES[BAMBOO_SAPLING_SHAPE] = [[4 / 16, 0, 4 / 16, 12 / 16, 12 / 16, 12 / 16]]

/* The plants' outlines, from the vanilla block classes named at PLANT_SHAPES. */
TARGET_BOXES[PLANT_SHAPES.grass] = [[2 / 16, 0, 2 / 16, 14 / 16, 13 / 16, 14 / 16]]
TARGET_BOXES[PLANT_SHAPES.flower] = [[5 / 16, 0, 5 / 16, 11 / 16, 10 / 16, 11 / 16]]
TARGET_BOXES[PLANT_SHAPES.mushroom] = [[5 / 16, 0, 5 / 16, 11 / 16, 6 / 16, 11 / 16]]
TARGET_BOXES[PLANT_SHAPES.tall] = [[2 / 16, 0, 2 / 16, 14 / 16, 1, 14 / 16]]
TARGET_BOXES[PLANT_SHAPES.lilyPad] = [[1 / 16, 0, 1 / 16, 15 / 16, 1.5 / 16, 15 / 16]]

// Blocks part 3 (ladders, snow, plates, buttons, gates, trapdoors, rails, crops), from 1.21.8 models.
// Boxes are vanilla pixels for facing south (+z) and turned by turnBox. Vanilla x is mirrored here,
// which is harmless because every shape below is x-symmetric.

/** A pixel box [x0,y0,z0,x1,y1,z1] (0..16) turned from facing south to `facing`, in 0..1 units. */
function turnBox(box, facing) {
  const [x0, y0, z0, x1, y1, z1] = box.slice(0, 6).map(px)
  const turn = {
    south: (x, z) => [x, z],
    north: (x, z) => [1 - x, 1 - z],
    west: (x, z) => [z, 1 - x],
    east: (x, z) => [1 - z, x],
  }[facing]
  const [ax, az] = turn(x0, z0), [bx, bz] = turn(x1, z1)
  const out = [Math.min(ax, bx), y0, Math.min(az, bz), Math.max(ax, bx), y1, Math.max(az, bz)]
  const rename = TURN_FACES[facing]
  if (box.slice(6, 9).some(Boolean)) {
    for (let i = 6; i <= 8; i++) {
      out.push(box[i] ? Object.fromEntries(Object.entries(box[i]).map(([f, v]) => [rename[f] ?? f, v])) : null)
    }
  }
  return out
}
const TURN_FACES = {
  south: {},
  north: { north: 'south', south: 'north', east: 'west', west: 'east' },
  east: { south: 'east', north: 'west', west: 'south', east: 'north' },
  west: { south: 'west', north: 'east', west: 'north', east: 'south' },
}

// Ladder: the mesh is a plane 0.8 px off the wall; collision and outline are the 3 px LadderBlock slab.
export const ladderShapeKey = (facing) => `ladder_${facing}`
for (const f of SIGN_FACINGS) {
  SHAPE_BOXES[ladderShapeKey(f)] = [turnBox([0, 0, 0.8, 16, 16, 0.8], f)]
  COLLISION_BOXES[ladderShapeKey(f)] = [turnBox([0, 0, 0, 16, 16, 3], f)]
  TARGET_BOXES[ladderShapeKey(f)] = COLLISION_BOXES[ladderShapeKey(f)]
}

// Snow layer collision is one layer lower than the model, as in SnowLayerBlock.
export const snowShapeKey = (layers) => `snow_${layers}`
for (let n = 1; n <= 8; n++) {
  SHAPE_BOXES[snowShapeKey(n)] = [[0, 0, 0, 1, (2 * n) / 16, 1]]
  COLLISION_BOXES[snowShapeKey(n)] = n === 1 ? [] : [[0, 0, 0, 1, (2 * (n - 1)) / 16, 1]]
}

/* PRESSURE PLATE. pressure_plate_up.json: [1,0,1]..[15,1,15]. noCollission. */
SHAPE_BOXES.pressure_plate = [[px(1), 0, px(1), px(15), px(1), px(15)]]

/*
 * BUTTONS. button.json: [5,0,6]..[11,2,10] on the floor; the blockstate
 * turns it x=90 onto a wall (2 px deep against the wall, y 6..10) and x=180
 * onto the ceiling. Floor and ceiling keep the long side across the player's
 * facing, so there are two of each (north/south and east/west).
 */
export const BUTTON_STATES = [
  ...SIGN_FACINGS.map(f => ['wall', f]),
  ['floor', 'south'], ['floor', 'east'], ['ceiling', 'south'], ['ceiling', 'east'],
]
export const buttonShapeKey = (face, facing) => `button_${face}_${facing}`
for (const [face, f] of BUTTON_STATES) {
  const box = face === 'wall' ? [5, 6, 0, 11, 10, 2]
    : face === 'floor' ? [5, 0, 6, 11, 2, 10] : [5, 14, 6, 11, 16, 10]
  SHAPE_BOXES[buttonShapeKey(face, f)] = [turnBox(box, f)]
  const pressed = face === 'wall' ? [5, 6, 0, 11, 10, 1]
    : face === 'floor' ? [5, 0, 6, 11, 1, 10] : [5, 15, 6, 11, 16, 10]
  SHAPE_BOXES[`${buttonShapeKey(face, f)}_pressed`] = [turnBox(pressed, f)]
}

SHAPE_BOXES.pressure_plate_down = [[px(1), 0, px(1), px(15), px(0.5), px(15)]]

// Fence gates (template_fence_gate(_open)): leaves at z 7..9, open swings them to z 9..15.
// Closed collision is 24 px tall across z 6..10; open has none.
const GATE_CLOSED = [
  [0, 5, 7, 2, 16, 9], [14, 5, 7, 16, 16, 9], [6, 6, 7, 8, 15, 9], [8, 6, 7, 10, 15, 9],
  [2, 6, 7, 6, 9, 9], [2, 12, 7, 6, 15, 9], [10, 6, 7, 14, 9, 9], [10, 12, 7, 14, 15, 9],
]
const GATE_OPEN = [
  [0, 5, 7, 2, 16, 9], [14, 5, 7, 16, 16, 9], [0, 6, 13, 2, 15, 15], [14, 6, 13, 16, 15, 15],
  [0, 6, 9, 2, 9, 13], [0, 12, 9, 2, 15, 13], [14, 6, 9, 16, 9, 13], [14, 12, 9, 16, 15, 13],
]
export const gateShapeKey = (facing, open) => `fence_gate_${facing}_${open ? 'open' : 'closed'}`
for (const f of SIGN_FACINGS) {
  SHAPE_BOXES[gateShapeKey(f, false)] = GATE_CLOSED.map(b => turnBox(b, f))
  SHAPE_BOXES[gateShapeKey(f, true)] = GATE_OPEN.map(b => turnBox(b, f))
  COLLISION_BOXES[gateShapeKey(f, false)] = [turnBox([0, 0, 6, 16, 24, 10], f)]
  COLLISION_BOXES[gateShapeKey(f, true)] = []
  const lower = (b) => { const t = turnBox(b, f); return [t[0], t[1] - px(3), t[2], t[3], t[4] - px(3), t[5]] }
  SHAPE_BOXES[`${gateShapeKey(f, false)}_wall`] = GATE_CLOSED.map(lower)
  SHAPE_BOXES[`${gateShapeKey(f, true)}_wall`] = GATE_OPEN.map(lower)
  COLLISION_BOXES[`${gateShapeKey(f, false)}_wall`] = COLLISION_BOXES[gateShapeKey(f, false)]
  COLLISION_BOXES[`${gateShapeKey(f, true)}_wall`] = []
}

// Trapdoors: 3 px slab on floor, ceiling, or (open) against the wall opposite its facing.
// 16 states: facing x half x open.
export const TRAPDOOR_STATES = SIGN_FACINGS.flatMap(f =>
  ['bottom', 'top'].flatMap(h => [false, true].map(o => [f, h, o])))
export const trapdoorShapeKey = (f, half, open) => `trapdoor_${f}_${half}${open ? '_open' : ''}`
for (const [f, half, open] of TRAPDOOR_STATES) {
  SHAPE_BOXES[trapdoorShapeKey(f, half, open)] = open
    ? [turnBox([0, 0, 0, 16, 16, 3], f)]
    : [half === 'top' ? [0, px(13), 0, 1, 1, 1] : [0, 0, 0, 1, px(3), 1]]
}

// Rails (rail_flat.json): one plane at y = 1 px. east_west turns the up face's UVs 90 degrees.
SHAPE_BOXES.rail_north_south = [[0, px(1), 0, 1, px(1), 1]]
SHAPE_BOXES.rail_east_west = [[0, px(1), 0, 1, px(1), 1, null, { up: 90, down: 90 }]]
TARGET_BOXES.rail_north_south = [[0, 0, 0, 1, px(2), 1]]
TARGET_BOXES.rail_east_west = TARGET_BOXES.rail_north_south

// Crops (crop.json): four planes at 4 and 12 px. Built at y 0..16 for whole-sprite UVs, then dropped
// 1 px by the translate, as vanilla's y -1 does.
export const CROP_SHAPE = 'crop'
SHAPE_BOXES[CROP_SHAPE] = [
  [px(4), 0, 0, px(4), 1, 1], [px(12), 0, 0, px(12), 1, 1],
  [0, 0, px(4), 1, 1, px(4)], [0, 0, px(12), 1, 1, px(12)],
]
SHAPE_ROTATION[CROP_SHAPE] = { axis: 1, deg: 0, origin: [0.5, 0, 0.5], translate: [0, -px(1), 0] }
TARGET_BOXES[CROP_SHAPE] = [[0, 0, 0, 1, px(8), 1]]

SHAPE_BOXES.farmland = [[0, 0, 0, 1, px(15), 1]]

// Blocks part 4: doors, lanterns, levers (1.21.8 models). These boxes are in this world's frame
// (x 0 is east), because a door's hinge side is not x-symmetric.

// Doors: one 3 px slab. Facing south, closed sits on the north edge, open left along the east side,
// open right along the west side.
const DOOR_SHAPES = ['closed', 'open_left', 'open_right']
export const doorShapeKey = (facing, which) => `door_${facing}_${which}`
for (const f of SIGN_FACINGS) {
  const south = { closed: [0, 0, 0, 16, 16, 3], open_left: [0, 0, 0, 3, 16, 16], open_right: [13, 0, 0, 16, 16, 16] }
  for (const which of DOOR_SHAPES) SHAPE_BOXES[doorShapeKey(f, which)] = [turnBox(south[which], f)]
}

// Lanterns (template_lantern): body, cap and two 45 degree chain planes, with vanilla's explicit
// per-face uv (box[8]) since the texture is a packed sheet. Shape excludes the chain.
const lanternSides = (uv) => ({ north: uv, south: uv, east: uv, west: uv })
const CHAIN_TURN = { axis: 1, deg: 45, origin: [0.5, 0.5, 0.5] }
function lanternBoxes(hanging) {
  const lift = hanging ? 1 : 0
  const body = [px(5), px(0 + lift), px(5), px(11), px(7 + lift), px(11), null, null,
    { ...lanternSides([0, 2, 6, 9]), up: [0, 9, 6, 15], down: [0, 9, 6, 15] }]
  const cap = [px(6), px(7 + lift), px(6), px(10), px(9 + lift), px(10), null, null,
    { ...lanternSides([1, 0, 5, 2]), up: [1, 10, 5, 14], down: [1, 10, 5, 14] }]
  const chainA = hanging
    ? [px(6.5), px(11), 0.5, px(9.5), px(15), 0.5, null, null, { south: [11, 1, 14, 5], north: [14, 1, 11, 5] }, CHAIN_TURN]
    : [px(6.5), px(9), 0.5, px(9.5), px(11), 0.5, null, null, { south: [11, 1, 14, 3], north: [14, 1, 11, 3] }, CHAIN_TURN]
  const chainB = hanging
    ? [0.5, px(10), px(6.5), 0.5, px(16), px(9.5), null, null, { west: [11, 6, 14, 12], east: [14, 6, 11, 12] }, CHAIN_TURN]
    : [0.5, px(9), px(6.5), 0.5, px(11), px(9.5), null, null, { west: [11, 10, 14, 12], east: [14, 10, 11, 12] }, CHAIN_TURN]
  return [body, cap, chainA, chainB]
}
for (const hanging of [false, true]) {
  const key = hanging ? 'lantern_hanging' : 'lantern'
  SHAPE_BOXES[key] = lanternBoxes(hanging)
  COLLISION_BOXES[key] = SHAPE_BOXES[key].slice(0, 2).map(b => b.slice(0, 6))
  TARGET_BOXES[key] = COLLISION_BOXES[key]
}

// Levers: cobblestone base and a handle tilted 45 degrees about x through [8,1,8], per-box rotation.
// facing is where the handle leans when off. No collision.
export const LEVER_POSITIONS = [
  ...SIGN_FACINGS.map(f => ['wall', f]), ...SIGN_FACINGS.map(f => ['floor', f]),
  ...SIGN_FACINGS.map(f => ['ceiling', f]),
]
export const leverShapeKey = (face, facing, on) => `lever_${face}_${facing}${on ? '_on' : ''}`
const LEVER_HANDLE_UV = { ...lanternSides([7, 6, 9, 16]), up: [7, 6, 9, 8], down: [7, 6, 9, 8] }
const LEVER_HANDLE_SLOT = { up: 'lever', down: 'lever', north: 'lever', south: 'lever', east: 'lever', west: 'lever' }
const LEAN = {
  floor: { south: [0, 1], north: [0, -1], east: [2, 1], west: [2, -1] },
  ceiling: { south: [0, -1], north: [0, 1], east: [2, -1], west: [2, 1] },
  wall: { south: [0, -1], north: [0, 1], east: [2, -1], west: [2, 1] },
}
for (const [face, f] of LEVER_POSITIONS) {
  for (const on of [false, true]) {
    const [axis, sign] = LEAN[face][f]
    let base, handle, origin
    if (face === 'wall') {
      base = turnBox([5, 4, 0, 11, 12, 3], f)
      handle = turnBox([7, 7, 1, 9, 9, 11], f)
      const o = turnBox([8, 8, 1, 8, 8, 1], f)
      origin = [o[0], o[1], o[2]]
    } else if (face === 'floor') {
      base = turnBox([5, 0, 4, 11, 3, 12], f)
      handle = [px(7), px(1), px(7), px(9), px(11), px(9)]
      origin = [0.5, px(1), 0.5]
    } else {
      base = turnBox([5, 13, 4, 11, 16, 12], f)
      handle = [px(7), px(5), px(7), px(9), px(15), px(9)]
      origin = [0.5, px(15), 0.5]
    }
    handle = [...handle.slice(0, 6), LEVER_HANDLE_SLOT, null, LEVER_HANDLE_UV,
      { axis, deg: 45 * sign * (on ? -1 : 1), origin }]
    const key = leverShapeKey(face, f, on)
    SHAPE_BOXES[key] = [base.slice(0, 6), handle]
    TARGET_BOXES[key] = [base.slice(0, 6)]
    PASS_THROUGH_SHAPES.add(key)
  }
}

for (const key of [

  'pressure_plate', 'pressure_plate_down', ...BUTTON_STATES.map(([a, b]) => buttonShapeKey(a, b)),
  ...BUTTON_STATES.map(([a, b]) => `${buttonShapeKey(a, b)}_pressed`),
  'rail_north_south', 'rail_east_west', CROP_SHAPE,
]) PASS_THROUGH_SHAPES.add(key)


// Blocks part 6: hanging signs, banners, beds, chests (block-entity renderer ModelPart boxes) and the
// remaining rails, as pixel boxes in the south frame turned with turnBox.

function turnRotated(box, facing, rot) {
  const out = turnBox(box, facing)
  while (out.length < 9) out.push(null)
  const [ox, , oz] = rot.origin
  const t = { south: [ox, oz], north: [1 - ox, 1 - oz], west: [oz, 1 - ox], east: [1 - oz, ox] }[facing]
  out[9] = { ...rot, origin: [t[0], rot.origin[1], t[1]] }
  return out
}

// Hanging signs (HangingSignRenderer): board 14x10, plank only on the wall kind, chains as crossed planes.
// The attached ceiling kind uses the V chain plane instead. Built facing south and rotated in 16 segments.
const HANGING_SLOT = { up: 'chain', down: 'chain', north: 'chain', south: 'chain', east: 'chain', west: 'chain' }
function hangingSignBoxes(facing, wall) {
  const top = wall ? 14 : 16
  const boxes = [turnBox([1, 0, 7, 15, 10, 9], facing)]
  if (wall) boxes.push(turnBox([0, 14, 6, 16, 16, 10], facing))
  for (const cx of [3, 13]) {
    for (const deg of [45, -45]) {
      boxes.push(turnRotated([cx - 1.5, 10, 8, cx + 1.5, top, 8, HANGING_SLOT],
        facing, { axis: 1, deg, origin: [px(cx), 0, 0.5] }))
    }
  }
  return boxes
}
export const hangingSignShapeKey = (facing, wall) => `hanging_sign_${wall ? 'wall_' : ''}${facing}`
for (const f of SIGN_FACINGS) {
  for (const wall of [false, true]) {
    const key = hangingSignShapeKey(f, wall)
    SHAPE_BOXES[key] = hangingSignBoxes(f, wall)
    TARGET_BOXES[key] = [turnBox(wall ? [0, 0, 6, 16, 16, 10] : [1, 0, 7, 15, 16, 9], f)]
    PASS_THROUGH_SHAPES.add(key)
  }
}

export const attachedHangingSignShapeKey = (segment) => `hanging_sign_attached_r${segment}`
// The V chain is drawn as two 3 px strips rather than a textured 12x6 plane.
const ATTACHED_HANGING_BOXES = [
  turnBox([1, 0, 7, 15, 10, 9], 'south'),
  ...[40, -40].map(deg => turnRotated([6.5, 8, 8, 9.5, 16, 8, HANGING_SLOT], 'south',
    { axis: 2, deg, origin: [0.5, 1, 0.5] })),
]
for (let s = 0; s < SIGN_SEGMENTS; s++) {
  const key = attachedHangingSignShapeKey(s)
  SHAPE_BOXES[key] = ATTACHED_HANGING_BOXES
  SHAPE_ROTATION[key] = signRotation(s)
  // CeilingHangingSignBlock.getShape: board box on compass rotations, else a 10-wide column.
  // Target boxes do not rotate with the mesh. Segment 0 faces +z and 4 faces +x.
  TARGET_BOXES[key] = s % 4 === 0
    ? [s % 8 === 0 ? [px(1), 0, px(7), px(15), px(10), px(9)] : [px(7), 0, px(1), px(9), px(10), px(15)]]
    : [[px(3), 0, px(3), px(13), 1, px(13)]]
  PASS_THROUGH_SHAPES.add(key)
}

// Banners (BannerModel): pole, bar and flag scaled 2/3 with y and z flipped about the block centre.
// A wall banner hangs below its own cell, as in vanilla. No wind sway.
const T3 = (v) => v * 2 / 3
const FULL_UV = { north: [0, 0, 16, 16], south: [0, 0, 16, 16], east: [0, 0, 1, 16], west: [0, 0, 1, 16], up: [0, 0, 16, 1], down: [0, 0, 16, 1] }
const POLE_SLOT = { up: 'pole', down: 'pole', north: 'pole', south: 'pole', east: 'pole', west: 'pole' }
const POLE_UV = { north: [7, 0, 9, 16], south: [7, 0, 9, 16], east: [7, 0, 9, 16], west: [7, 0, 9, 16] }
export const BANNER_GEOMETRY = {
  pole: [8 - T3(1), 0, 8 - T3(1), 8 + T3(1), 8 + T3(30), 8 + T3(1)],
  bar: [8 - T3(10), 8 + T3(30), 8 - T3(1), 8 + T3(10), 8 + T3(32), 8 + T3(1)],
  flag: [8 - T3(10), 8 - T3(8), 8 + T3(1), 8 + T3(10), 8 + T3(32), 8 + T3(2)],
}
const pxBox = (b) => b.map(px)
const STANDING_BANNER = [
  [...pxBox(BANNER_GEOMETRY.pole), POLE_SLOT, null, POLE_UV],
  [...pxBox(BANNER_GEOMETRY.bar), POLE_SLOT],
  [...pxBox(BANNER_GEOMETRY.flag), null, null, FULL_UV],
]
const WALL_BANNER_Y = 16 * (0.5 - 1 / 6 - 0.3125) - 8 // model origin shift, px
const WALL_BANNER_Z = 16 * (0.5 - 0.4375) - 8
const wallBannerBox = ([x0, y0, z0, x1, y1, z1]) =>
  [x0, y0 + WALL_BANNER_Y, z0 + WALL_BANNER_Z, x1, y1 + WALL_BANNER_Y, z1 + WALL_BANNER_Z]
export const bannerShapeKey = (segment) => `banner_r${segment}`
export const wallBannerShapeKey = (facing) => `banner_wall_${facing}`
for (let s = 0; s < SIGN_SEGMENTS; s++) {
  SHAPE_BOXES[bannerShapeKey(s)] = STANDING_BANNER
  SHAPE_ROTATION[bannerShapeKey(s)] = signRotation(s)
  TARGET_BOXES[bannerShapeKey(s)] = [[px(4), 0, px(4), px(12), 1, px(12)]]
  PASS_THROUGH_SHAPES.add(bannerShapeKey(s))
}
for (const f of SIGN_FACINGS) {
  const key = wallBannerShapeKey(f)
  SHAPE_BOXES[key] = [
    [...turnBox(wallBannerBox(BANNER_GEOMETRY.bar), f), POLE_SLOT],
    turnBox([...wallBannerBox(BANNER_GEOMETRY.flag), null, null, FULL_UV], f),
  ]
  TARGET_BOXES[key] = [turnBox([0, 0, 0, 16, 12.5, 2], f)]
  PASS_THROUGH_SHAPES.add(key)
}

// Beds (BedRenderer): 16x16x6 mattress on 3 px legs. Facing is where the head points.
// Collision is BedBlock's box(0,0,0,16,9,16).
const LEG = { up: 'legs', down: 'legs', north: 'legs', south: 'legs', east: 'legs', west: 'legs' }
export const BED_PARTS = ['foot', 'head']
export const bedShapeKey = (facing, part) => `bed_${part}_${facing}`
for (const f of SIGN_FACINGS) {
  for (const part of BED_PARTS) {
    const z = part === 'head' ? [13, 16] : [0, 3]
    const mattress = part === 'head'
      ? [[0, 3, 0, 16, 9, 10], [0, 3, 10, 16, 9, 16, { up: 'pillow' }]]
      : [[0, 3, 0, 16, 9, 16]]
    const key = bedShapeKey(f, part)
    SHAPE_BOXES[key] = [
      ...mattress.map(b => turnBox(b, f)),
      turnBox([0, 0, z[0], 3, 3, z[1], LEG], f),
      turnBox([13, 0, z[0], 16, 3, z[1], LEG], f),
    ]
    COLLISION_BOXES[key] = [[0, 0, 0, 1, px(9), 1]]
    TARGET_BOXES[key] = COLLISION_BOXES[key]
  }
}

// Chests (ChestModel): base 0..10 px, lid 9..14, lock on the front. Lid turns about the back top edge
// through CHEST_LID_DEGREES. Doubles are two halves meeting at x 16.
export const CHEST_LID_DEGREES = [0, 30, 60, 90]
export const CHEST_KINDS = ['single', 'pos', 'neg']
export const chestShapeKey = (facing, kind, stage) => `chest_${kind}_${facing}_${stage}`
const LOCK = { up: 'lock', down: 'lock', north: 'lock', south: 'lock', east: 'lock', west: 'lock' }
const CHEST_HINGE = { south: [0.5, px(1)], north: [0.5, px(15)], west: [px(1), 0.5], east: [px(15), 0.5] }
for (const f of SIGN_FACINGS) {
  const axis = f === 'south' || f === 'north' ? 0 : 2
  const sign = f === 'south' || f === 'east' ? -1 : 1
  const [hx, hz] = CHEST_HINGE[f]
  for (const kind of CHEST_KINDS) {
    const [x0, x1] = kind === 'single' ? [1, 15] : kind === 'pos' ? [1, 16] : [0, 15]
    const [l0, l1] = kind === 'single' ? [7, 9] : kind === 'pos' ? [15, 16] : [0, 1]
    CHEST_LID_DEGREES.forEach((deg, stage) => {
      const rot = deg ? { axis, deg: sign * deg, origin: [hx, px(9), hz] } : null
      const lid = turnBox([x0, 9, 1, x1, 14, 15], f)
      const lock = turnBox([l0, 7, 15, l1, 11, 16, LOCK], f)
      const withRot = (b) => { if (!rot) return b; const o = [...b]; while (o.length < 9) o.push(null); o[9] = rot; return o }
      const key = chestShapeKey(f, kind, stage)
      SHAPE_BOXES[key] = [turnBox([x0, 0, 1, x1, 10, 15], f), withRot(lid), withRot(lock)]
      COLLISION_BOXES[key] = [turnBox([x0, 0, 1, x1, 14, 15], f)]
      TARGET_BOXES[key] = COLLISION_BOXES[key]
    })
  }
}

// Ascending rails: one plane turned 45 degrees with rescale. Curves use rail_corner mirrored by explicit
// uv for the mirrored x axis. All noCollission.
export const RAIL_SHAPES = ['north_south', 'east_west', 'ascending_north', 'ascending_south',
  'ascending_east', 'ascending_west', 'south_east', 'south_west', 'north_west', 'north_east']
const RAISED = {
  ascending_north: { axis: 0, deg: 45, uv: null },
  ascending_south: { axis: 0, deg: -45, uv: null },
  ascending_east: { axis: 2, deg: -45, uv: { up: 90, down: 90 } },
  ascending_west: { axis: 2, deg: 45, uv: { up: 90, down: 90 } },
}
for (const [shape, r] of Object.entries(RAISED)) {
  SHAPE_BOXES[`rail_${shape}`] = [[0, px(9), 0, 1, px(9), 1, null, r.uv, null,
    { axis: r.axis, deg: r.deg, origin: [0.5, px(9), 0.5], rescale: true }]]
  TARGET_BOXES[`rail_${shape}`] = [[0, 0, 0, 1, 0.5, 1]]
  PASS_THROUGH_SHAPES.add(`rail_${shape}`)
}
const CURVE_UV = { south_east: 0, south_west: 90, north_west: 180, north_east: 270 }
for (const [shape, rot] of Object.entries(CURVE_UV)) {
  SHAPE_BOXES[`rail_${shape}`] = [[0, px(1), 0, 1, px(1), 1, null, { up: rot, down: rot }, { up: [16, 0, 0, 16], down: [16, 0, 0, 16] }]]
  TARGET_BOXES[`rail_${shape}`] = TARGET_BOXES.rail_north_south
  PASS_THROUGH_SHAPES.add(`rail_${shape}`)
}

for (const key of Object.keys(SHAPE_ROTATION)) {
  if (!TARGET_BOXES[key]) {
    throw new Error(`rotated shape "${key}" must declare TARGET_BOXES, or its hitbox is a lie`)
  }
}

/** @type {any[]} sparse: block id -> the boxes the crosshair tests against. */
let targetLookup = []

export const targetShapeBoxesFor = (id) => targetLookup[id]

/**
 * @param {*} noa
 * @param {any[]} shapeById sparse array: block id -> boxes, or undefined
 * @param {Set<number>} passThrough ids whose shape is drawn but never collided
 */
export function installNonCubeCollision(noa, shapeById, passThrough = new Set(), collisionOverride = []) {
  // Collision view: holes for pass-through ids, the same array instances for everyone else.
  const collideById = shapeById.map((boxes, id) =>
    (passThrough.has(id) ? undefined : collisionOverride[id] ?? boxes))
  shapeLookup = collideById

  // Targeting view: every id keeps its boxes unless its shape declared a target box.
  // Joined by array instance, since shapeById stores SHAPE_BOXES's own arrays.
  const targetOf = new Map()
  for (const key of Object.keys(TARGET_BOXES)) targetOf.set(SHAPE_BOXES[key], TARGET_BOXES[key])
  targetLookup = shapeById.map((boxes) => targetOf.get(boxes) ?? boxes)
  installShapeTargeting(noa, targetShapeBoxesFor)
  const physics = noa.physics
  const originalTick = physics.tick.bind(physics)

  // Spectator noclip swaps noa.physics.testSolid; comparing against the captured one detects it.
  const realSolidTest = physics.testSolid
  solidTestSeen = realSolidTest

  const prev = new WeakMap()
  const before = new WeakMap()
  const support = new WeakMap()
  const propped = new Set()
  const scratch = []

  physics.tick = (dt) => {
    propped.clear()
    for (const body of physics.bodies) {
      let p = prev.get(body)
      if (!p) prev.set(body, p = [0, 0, 0])
      p[0] = body.aabb.base[0]
      p[1] = body.aabb.base[1]
      p[2] = body.aabb.base[2]
      // Captured now because noa zeroes a blocked axis.
      let s = before.get(body)
      if (!s) before.set(body, s = [false, 0, 0])
      const m = body.mass > 0 ? body.mass : 1
      s[0] = body.resting[1] < 0
      s[1] = body.velocity[0] + body._forces[0] / m * (dt / 1000) + body._impulses[0] / m
      s[2] = body.velocity[2] + body._forces[2] / m * (dt / 1000) + body._impulses[2] / m

      // Normal force: a body resting on a sub-box gets gravity cancelled, otherwise it dips into the voxel
      // below during noa's cube sweep and stops against flush cubes. Not applied on a jump tick, because
      // the jump impulse in physics.js is calibrated against one tick of gravity.
      // Noclip drops the support too, or a spectator could not descend.
      if (physics.testSolid !== realSolidTest) { support.delete(body); continue }
      const h = support.get(body)
      if (h === undefined || body.mass <= 0) continue
      if (Math.abs(body.aabb.base[1] - h) > EPS) continue
      if (body.velocity[1] > 0 || body._impulses[1] > 0) continue
      body.velocity[1] = 0
      body.applyForce([0, -physics.gravity[1] * body.gravityMultiplier * body.mass, 0])
      propped.add(body)
    }

    originalTick(dt)

    if (physics.testSolid !== realSolidTest) return
    const dvFromGravity = physics.gravity[1] * (dt / 1000)
    for (const body of physics.bodies) {
      if (body.mass <= 0) continue
      let h = resolveBody(noa, collideById, body, prev.get(body), scratch)
      const s = before.get(body)
      if (s[0] && body.velocity[1] <= 0) {
        const sec = dt / 1000
        const stepped = stepOntoCube(noa, collideById, body, [s[1] * sec, 0, s[2] * sec], scratch)
        if (stepped !== null) {
          // Holding the new height as support props the body for one tick.
          for (const a of [0, 2]) {
            const v = s[a === 0 ? 1 : 2]
            if (body.resting[a] !== 0 && body.resting[a] === Math.sign(v)) { body.velocity[a] = v; body.resting[a] = 0 }
          }
          body.resting[1] = -1
          body._markActive?.()
          h = stepped
        }
      }
      if (h === null) support.delete(body)
      else support.set(body, h)
      if (propped.has(body)) applyStandingFriction(body, dvFromGravity * body.gravityMultiplier)
    }
  }
}

// Placement orientation happens in noa.setBlock, the funnel every placement passes through. Only a
// family's canonical id is rewritten, so imported builds can address exact states.

const TWO_PI = Math.PI * 2

// noa's forward is (sin h, 0, cos h), so quarter turns are +Z south, +X west, -Z north, -X east.
// Keep in step with FACINGS.
function headingToFacing(heading) {
  const h = ((heading % TWO_PI) + TWO_PI) % TWO_PI
  const octant = Math.round(h / (Math.PI / 2)) % 4
  return ['south', 'west', 'north', 'east'][octant]
}

// Minecraft's rule: top face gives a bottom slab, bottom face a top slab, side splits at the midpoint.
function halfFromTarget(normal, hitY) {
  if (normal[1] > 0) return 'bottom'
  if (normal[1] < 0) return 'top'
  return (hitY - Math.floor(hitY)) > 0.5 ? 'top' : 'bottom'
}

/**
 * @param {*} noa
 * @param {Map<number, (facing: string, half: string, normal: number[],
 *        heading: number) => number>} variantOf
 *        canonical block id -> resolver for the id to place instead
 *
 * The resolver gets the clicked face's NORMAL as well, because not every
 * family picks its variant from the same thing. A stair takes its facing from
 * where the player is LOOKING (vanilla: you build a staircase by walking up
 * it, not by aiming at a wall); a torch takes it from the face you clicked,
 * because the face is the wall it hangs on. Both answers are the same
 * question asked of different data, so both are passed and each family reads
 * the one it means.
 *
 * AND THE RAW HEADING, which the sign is the first family to want. `facing`
 * is the heading already thrown away down to four names, and a sign has
 * sixteen rotations -- so quantising here and re-expanding there would cost
 * exactly the precision Evan reported missing. Passed ALONGSIDE `facing`
 * rather than instead of it: stairs and torches are genuinely four-valued and
 * making each of them redo `headingToFacing` is how four copies of a compass
 * table get born.
 */
export function installPlacementOrientation(noa, variantOf) {
  const originalSetBlock = noa.setBlock.bind(noa)
  // Command writes skip the hook: vanilla /setblock and /fill use the default state.
  let defaultState = false
  noa.withDefaultState = (fn) => {
    const was = defaultState
    defaultState = true
    try { return fn() } finally { defaultState = was }
  }

  noa.setBlock = (id, x, y, z) => {
    const resolve = variantOf.get(id)
    if (!resolve || defaultState) return originalSetBlock(id, x, y, z)

    const target = noa.targetedBlock
    const normal = target ? target.normal : [0, 1, 0]
    // _pickResult.position is the precise hit point that targetedBlock rounds away.
    const hitY = target ? noa._pickResult.position[1] : 0

    const heading = noa.camera.heading
    // Sneaking is vanilla's isSecondaryUseActive.
    const solid = (id) => noa.registry.getBlockSolidity(id)
    const ctx = {
      x, y, z, get: (a, b, c) => noa.getBlock(a, b, c), solid,
      solidAt: (a, b, c) => solid(noa.getBlock(a, b, c)),
      sneaking: !!noa.inputs?.state?.sneak,
    }
    return originalSetBlock(
      resolve(headingToFacing(heading), halfFromTarget(normal, hitY), normal, heading, noa.camera.pitch, ctx),
      x, y, z)
  }
}

// Attachment, vanilla canSurvive: a block needing a solid neighbour breaks and drops when it goes.
// The sweep runs after every write, so it also rejects unsupported placements. Support means a full
// cube, narrower than vanilla (a torch will not stay on a slab).

const NEIGHBOURS = [
  [0, -1, 0], [0, 1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
]

/**
 * @param {*} noa
 * @param {Map<number, number[]>} supportOffset block id -> the [dx,dy,dz] of
 *        the neighbour that must be solid for it to stay
 * @param {(x: number, y: number, z: number) => void} breakBlock how to take one
 *        off the world so that it DROPS -- the authority's break path
 */
export function installAttachment(noa, supportOffset, breakBlock, rules = new Map()) {
  if (supportOffset.size === 0 && rules.size === 0) return
  const originalSetBlock = noa.setBlock.bind(noa)
  const solid = noa.registry.getBlockSolidity.bind(noa.registry)
  const get = (x, y, z) => noa.getBlock(x, y, z)

  const supported = (x, y, z) => {
    const id = noa.getBlock(x, y, z)
    const rule = rules.get(id)
    if (rule) return rule(get, x, y, z, (a, b, c) => solid(noa.getBlock(a, b, c)))
    const off = supportOffset.get(id)
    if (!off) return true
    return solid(noa.getBlock(x + off[0], y + off[1], z + off[2]))
  }

  // breakBlock re-enters noa.setBlock through the authority; the guard keeps one sweep at a time.
  let sweeping = false

  noa.setBlock = (id, x, y, z) => {
    const result = originalSetBlock(id, x, y, z)
    if (sweeping) return result
    sweeping = true
    try {
      if (!supported(x, y, z)) breakBlock(x, y, z)
      for (const [dx, dy, dz] of NEIGHBOURS) {
        if (!supported(x + dx, y + dy, z + dz)) breakBlock(x + dx, y + dy, z + dz)
      }
      for (let yy = y + 1; yy <= y + 32; yy++) {
        const above = noa.getBlock(x, yy, z)
        if (above === 0 && yy === y + 1) continue
        if (!rules.has(above) || supported(x, yy, z)) break
        breakBlock(x, yy, z)
      }
    } finally {
      sweeping = false
    }
    return result
  }
}

// Connections: fences, panes, bars and walls pick their mask from neighbours. A changed mask is
// written through the inner setBlock so it skips placement, attachment and drops.
// exclude is vanilla's isExceptionForConnection list.
function connectionMask(noa, connectOf, exclude, x, y, z, info) {
  const solid = noa.registry.getBlockSolidity.bind(noa.registry)
  let mask = 0
  CONNECT_DIRS.forEach((dir, bit) => {
    const [dx, , dz] = FACINGS[dir]
    const n = noa.getBlock(x + dx, y, z + dz)
    const other = connectOf.get(n)
    // FenceGateBlock.connectsToDirection: fences and walls join a gate whose
    // facing is square to the direction they reach it in. Panes do not.
    const joins = other?.cls === 'gate'
      ? info.cls !== 'pane' && (FACINGS[other.facing][0] === 0) !== (dx === 0)
      : other
        ? info.accepts.has(other.cls)
        : n !== 0 && solid(n) && !exclude.has(n)
    if (joins) mask |= 1 << bit
  })
  return mask
}

// Wall state (WallBlock.updateShape with one tall flag). The post is dropped only on a straight run
// with no wall post above.
function wallStateAt(noa, connectOf, exclude, x, y, z, info) {
  const mask = connectionMask(noa, connectOf, exclude, x, y, z, info)
  const above = noa.getBlock(x, y + 1, z)
  const aboveInfo = connectOf.get(above)
  const aboveIsWall = aboveInfo?.cls === 'wall'
  const tall = aboveIsWall || (above !== 0 && !aboveInfo && noa.registry.getBlockSolidity(above))
  const straight = mask === 0b0011 || mask === 0b1100
  const abovePost = aboveIsWall && ((above - aboveInfo.base) & 32) !== 0
  return wallState(mask, tall, !straight || abovePost)
}

export function installConnections(noa, connectOf, exclude) {
  if (connectOf.size === 0) return
  const originalSetBlock = noa.setBlock.bind(noa)
  const remask = (x, y, z) => {
    const info = connectOf.get(noa.getBlock(x, y, z))
    if (!info) return
    if (info.cls === 'gate') {
      // FenceGateBlock in_wall: a wall on either side (square to the facing).
      const [fx, , fz] = FACINGS[info.facing]
      const isWall = (dx, dz) => connectOf.get(noa.getBlock(x + dx, y, z + dz))?.cls === 'wall'
      const inWall = isWall(fz, fx) || isWall(-fz, -fx)
      const want = (inWall ? info.wallBase : info.normalBase) + info.s
      if (want !== noa.getBlock(x, y, z)) originalSetBlock(want, x, y, z)
      return
    }
    const state = info.cls === 'wall'
      ? wallStateAt(noa, connectOf, exclude, x, y, z, info)
      : connectionMask(noa, connectOf, exclude, x, y, z, info)
    const want = info.base + state
    if (want !== noa.getBlock(x, y, z)) originalSetBlock(want, x, y, z)
  }
  noa.setBlock = (id, x, y, z) => {
    const result = originalSetBlock(id, x, y, z)
    remask(x, y, z)
    for (const dir of CONNECT_DIRS) {
      const [dx, , dz] = FACINGS[dir]
      remask(x + dx, y, z + dz)
    }
    // Walls are re-checked top-down so a column settles in one write.
    remask(x, y - 1, z)
    return result
  }
}

