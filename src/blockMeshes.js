/*
 * Non-cube blocks: geometry, and the collision noa doesn't give us.
 *
 * blocks.js owns WHICH non-cube blocks exist. This file owns what they look
 * like and what it's like to walk on them.
 *
 *
 * WHAT NOA ACTUALLY SUPPORTS
 *
 * Rendering: `registerBlock(id, { blockMesh })` hands noa a Babylon mesh. Every
 * voxel of that id becomes a THIN INSTANCE of that one mesh, managed per chunk
 * by lib/objectMesher.js, drawn in one call per block id. It never touches the
 * terrain mesher, so a non-cube block gets no greedy merging and no ambient
 * occlusion -- AO is baked into terrain vertex colours during greedy meshing
 * and there is no hook to ask for it here. Lighting still matches, because
 * terrain and these meshes are both lit by the same Babylon DirectionalLight
 * off the same normals; only the corner darkening is missing.
 *
 * Collision: NOTHING. noa's physics is
 * voxel-physics-engine -> voxel-aabb-sweep, and the sweep's only question about
 * the world is `testSolid(x, y, z) -> boolean` over INTEGER voxel coords. A
 * voxel is a full unit cube or it is nothing. There is no per-block AABB
 * anywhere in noa, voxel-physics-engine or voxel-aabb-sweep, and
 * `registerBlock`'s `solid` flag is a boolean, not a shape.
 *
 * So the three options were:
 *   1. `solid: true`  -- a slab you stand half a block above. Visibly wrong.
 *   2. `solid: false` -- a slab you fall through. Visibly wrong.
 *   3. Resolve sub-voxel collision ourselves. Done here.
 *
 * Non-cube blocks are registered `solid: false`, so noa's sweep ignores them
 * completely, and this module owns 100% of their collision. Full cubes are
 * untouched -- they stay on noa's swept path, which is the one that decides
 * whether parkour feels right, and which nothing here should be trusted with.
 *
 * The hook is `noa.physics.tick`, wrapped rather than replaced. Engine.tick
 * runs physics BEFORE the entity systems that read `body.resting` (movement's
 * jump check, survival's fall damage, physics.js's footsteps), so correcting
 * inside that wrapper is indistinguishable from noa having done it. A
 * `noa.on('tick')` listener would have been the polite hook and is too late:
 * it fires last, after everything has already read a stale resting flag.
 *
 * Rejected: noa's own `body.autoStep`, which steps up to the next whole voxel
 * boundary. That is a 1-block step, which would let you walk up the parkour
 * course. Minecraft's step height is 0.6 and it is per-obstacle, which is
 * exactly what STEP_HEIGHT below is.
 */

import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js'
import { installShapeTargeting } from './targeting.js'

/* ------------------------------------------------------------------ *
 * Shapes.
 *
 * A shape is a list of boxes in block-local coordinates, [x0,y0,z0,x1,y1,z1]
 * with every component in 0..1. One list drives BOTH the mesh and the
 * collision, which is the only reason the two can't drift apart -- and
 * "the stairs render one way and collide another" is precisely the bug this
 * whole file exists to avoid.
 *
 * These are Minecraft's own boxes. A stair is a bottom slab plus a half-depth
 * step on the side it FACES: vanilla's stairs.json is
 * `from [0,0,0] to [16,8,16]` plus `from [8,8,0] to [16,16,16]` at facing=east,
 * so the tall half is on the facing side and you climb toward it.
 *
 * NOT modelled: stair corner shapes (inner/outer). Vanilla picks those from
 * the two neighbouring stairs, which is neighbour-dependent GEOMETRY -- see
 * the note about fences at the bottom of this file for why that is a
 * different and much larger problem than these two.
 * ------------------------------------------------------------------ */

/*
 * Unit vectors for the four horizontal facings, in Minecraft's names.
 *
 * EAST IS -X AND WEST IS +X, which looks like a typo and is not. Babylon's
 * scene is left-handed, so facing +Z (which this world calls south, and which
 * is noa's heading 0) puts +X on your RIGHT -- measured, in
 * test/25-orientation.spec.js -- and Minecraft facing south puts WEST on your
 * right. There is no assignment of the four names to the four axis directions
 * that both turns clockwise and keeps vanilla's `east = +X`; the long version
 * of that argument is the compass note in src/debugScreen.js.
 *
 * This table used to say `east: [1, 0, 0]` and `headingToFacing` below used to
 * call +X east to match, which is why stairs still placed correctly: the name
 * was mirrored and the geometry was mirrored to cancel it. Both were flipped
 * IN THE SAME COMMIT, which is the only safe way to touch either -- rename one
 * without the other and stairs place backwards while every test still passes,
 * because nothing in this repo ever compared a stair's name to Minecraft's.
 *
 * What the pairing buys now that it is honest: a stair state imported from a
 * real Minecraft build says `facing=east`, and east in this world is -X, and
 * that is where its tall half will be. Before this commit it would have been
 * built pointing the other way.
 */
export const FACINGS = {
  north: [0, 0, -1],
  south: [0, 0, 1],
  west: [1, 0, 0],
  east: [-1, 0, 0],
}

const slabBoxes = (half) =>
  half === 'top' ? [[0, 0.5, 0, 1, 1, 1]] : [[0, 0, 0, 1, 0.5, 1]]

function stairBoxes(facing, half) {
  // The step sits in the half of the footprint the stair faces...
  const [fx, , fz] = FACINGS[facing]
  const x0 = fx > 0 ? 0.5 : 0, x1 = fx < 0 ? 0.5 : 1
  const z0 = fz > 0 ? 0.5 : 0, z1 = fz < 0 ? 0.5 : 1
  // ...and "upside down" is the whole model mirrored through y = 0.5.
  return half === 'top'
    ? [[0, 0.5, 0, 1, 1, 1], [x0, 0, z0, x1, 0.5, z1]]
    : [[0, 0, 0, 1, 0.5, 1], [x0, 0.5, z0, x1, 1, z1]]
}

/** shape key -> boxes. Keys are `slab_<half>` and `stairs_<facing>_<half>`. */
export const SHAPE_BOXES = {
  slab_bottom: slabBoxes('bottom'),
  slab_top: slabBoxes('top'),
}
for (const facing of Object.keys(FACINGS)) {
  for (const half of ['bottom', 'top']) {
    SHAPE_BOXES[`stairs_${facing}_${half}`] = stairBoxes(facing, half)
  }
}

/*
 * The torch, and it is ONE BOX. That is worth saying out loud, because the
 * torch everybody remembers is two crossed transparent planes and a little
 * post, and that model is gone: modern `block/template_torch.json` (read out
 * of 1.21.8's jar, not from memory) is a single element
 *
 *     from [7, 0, 7] to [9, 10, 9]
 *
 * with all six faces textured and no planes at all. A 2x2 post, ten pixels
 * tall, sitting in the middle of the cell.
 *
 * THE UVS COME OUT RIGHT WITHOUT ASKING, which is luck worth recording so
 * nobody "fixes" it. Vanilla's side faces are `uv [7, 6, 9, 16]` -- columns
 * 7..9, rows 6..16 counted from the TOP of the image. This file's mesher cuts
 * every face from the slice of the texture its box occupies, and a box
 * spanning x 7..9 and y 0..10 is columns 7..9 and (Babylon uploads flipped,
 * so v = 0 is the bottom row) the bottom ten rows -- rows 6..16 from the top.
 * The same pixels, arrived at from the other end.
 *
 * The two faces that do NOT match are the cap and the underside, where
 * vanilla hand-picks `uv [7, 6, 9, 8]` and `[7, 13, 9, 15]` instead of the
 * natural slice's rows 7..9. Both are 2x2 pixels: one is the lit tip seen
 * from directly above, the other is against the floor. Reproducing them means
 * a per-face UV override in `buildShapeMesh` for a two-pixel difference
 * nobody can see. Rejected; if a sign ever needs real per-face UVs, that is
 * the change to make and this is the note that says it was considered.
 */
SHAPE_BOXES.torch = [[7 / 16, 0, 7 / 16, 9 / 16, 10 / 16, 9 / 16]]

/* ------------------------------------------------------------------ *
 * Connected shapes: fences, panes and iron bars, plus the carpet.
 *
 * The fence note at the bottom of this file lists "16 ids per material, one
 * per connection bitmask" as the first way out and rejects it because a fence
 * would change id whenever something is built next to it. That is exactly
 * what vanilla does -- `north/east/south/west` are blockstate properties
 * written to the save -- and persistence.js catches edits at setBlockID, so a
 * rewritten neighbour is saved like any other edit. Taken.
 *
 * CONNECT_DIRS is the bit order of the mask: bit 0 north, 1 south, 2 east,
 * 3 west, using FACINGS's offsets so geometry and the neighbour lookup agree.
 *
 * Vanilla geometry (block/oak_fence_post.json, oak_fence_side.json,
 * glass_pane_post.json, glass_pane_side.json, 1.21):
 *   fence post  [6,0,6]..[10,16,10]
 *   fence side  two bars [7,12,0]..[9,15,9] and [7,6,0]..[9,9,9]
 *   pane post   [7,0,7]..[9,16,9]
 *   pane side   [7,0,0]..[9,16,7]
 * The arms below stop at the post rather than overlapping it, which draws the
 * same pixels without z-fighting.
 *
 * Vanilla's fence COLLISION is 24 px tall so you cannot jump it
 * (CrossCollisionBlock.makeShapes(2, 2, 24, 0, 24) for FenceBlock: a 4 px
 * post and 4 px arms, both 0..24). That is COLLISION_BOXES below: the one
 * deliberate exception to "collision is the mesh", declared per shape the way
 * vanilla declares getCollisionShape separately from the model.
 * ------------------------------------------------------------------ */

/**
 * Shapes whose collision is NOT their mesh, keyed like SHAPE_BOXES. Vanilla's
 * getCollisionShape overrides: fences, walls and closed fence gates are
 * 1.5 blocks tall so a player cannot jump them. Targeting and the mesh still
 * use SHAPE_BOXES.
 */
export const COLLISION_BOXES = {}
const TALL = 1.5
const CONNECT_DIRS = ['north', 'south', 'east', 'west']

/** [lo, hi] of an arm along one axis: toward +1 runs post edge -> 1. */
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
/*
 * Pane faces: vanilla's template_glass_pane_post/side put `#pane` (glass) on
 * the two wide faces and `#edge` (glass_pane_top) on the top, the bottom and
 * the narrow faces. For an arm running along z the wide faces are east/west;
 * for one along x they are north/south; the post is 2x2 and all edge but
 * where an arm leaves it, which faceIsInterior already drops.
 */
const EDGE_POST = { up: 'edge', down: 'edge' }
const EDGE_Z_ARM = { up: 'edge', down: 'edge', north: 'edge', south: 'edge' }
const EDGE_X_ARM = { up: 'edge', down: 'edge', east: 'edge', west: 'edge' }
function paneBoxes(mask) {
  return connectedBoxes(mask, PANE_GEOMETRY).map((b, i) => {
    // The post: edge strip top and bottom; its free sides are vanilla's
    // `noside` models, which are the glass.
    if (i === 0) return [...b, EDGE_POST]
    const alongZ = b[0] === PANE_GEOMETRY.armLo && b[3] === PANE_GEOMETRY.armHi
    return [...b, alongZ ? EDGE_Z_ARM : EDGE_X_ARM]
  })
}
/* Fence collision: CrossCollisionBlock.makeShapes(2, 2, 24, 0, 24). */
const FENCE_COLLISION = { postLo: 6 / 16, postHi: 10 / 16, armLo: 6 / 16, armHi: 10 / 16, bars: [[0, TALL]] }
for (let mask = 0; mask < 16; mask++) {
  SHAPE_BOXES[`fence_${mask}`] = connectedBoxes(mask, FENCE_GEOMETRY)
  COLLISION_BOXES[`fence_${mask}`] = connectedBoxes(mask, FENCE_COLLISION)
    .map((b, i) => (i === 0 ? [b[0], 0, b[2], b[3], TALL, b[5]] : b))
  SHAPE_BOXES[`pane_${mask}`] = paneBoxes(mask)
}

/*
 * Walls (template_wall_post / _side / _side_tall, 1.21):
 *   post       [4,0,4]..[12,16,12]
 *   low side   [5,0,0]..[11,14,8]
 *   tall side  [5,0,0]..[11,16,8]
 * State = mask + 16 * tall + 32 * post, 64 ids per material. A side runs from
 * the cell edge to the post, or to the centre when there is no post (vanilla's
 * sides reach 8 and overlap; stopping short draws the same pixels).
 *
 * SIMPLIFICATION, recorded: vanilla picks low/tall PER SIDE from the shape of
 * the block above that side. Here one flag covers all four sides, which is
 * exact for the two cases that occur in builds (air above: all low; a full
 * cube or a wall above: all tall).
 *
 * Collision: CrossCollisionBlock-style makeShapes(4, 3, 24, 0, 24) for
 * WallBlock, i.e. post 4..12 and 6 px arms 5..11, all 24 px tall.
 */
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
  // A wall state with nothing in it (no post, no sides) cannot be reached by
  // the state rule, but give it the post so it is never an empty mesh.
  if (boxes.length === 0) boxes.push([lo, 0, lo, hi, top, hi])
  return boxes
}
for (let st = 0; st < WALL_STATES; st++) {
  SHAPE_BOXES[`wall_${st}`] = wallBoxes(st,
    { lo: 4 / 16, hi: 12 / 16, armLo: 5 / 16, armHi: 11 / 16, low: 14 / 16, top: 1 })
  COLLISION_BOXES[`wall_${st}`] = wallBoxes(st,
    { lo: 4 / 16, hi: 12 / 16, armLo: 5 / 16, armHi: 11 / 16, low: TALL, top: TALL })
}

/** block/carpet.json: from [0,0,0] to [16,1,16]. */
SHAPE_BOXES.carpet = [[0, 0, 0, 1, 1 / 16, 1]]

/* ------------------------------------------------------------------ *
 * Wall torches, and the first shape in this file that is not axis-aligned.
 *
 * A wall torch IS a transform of a floor torch, which is the whole reason
 * this is five block ids and not a research project. Compare the fence note
 * at the bottom of the file: a fence post with two arms and one with three
 * are not related by ANY transform, so they need different vertices and noa
 * gives every voxel of an id the same vertices. Four facings of one leaning
 * torch are one shape seen from four angles, which is exactly what this file
 * already does eight times over for stairs.
 *
 * VANILLA'S NUMBERS, from `block/template_torch_wall.json` in 1.21.8's jar:
 *
 *     from [-1, 3.5, 7] to [1, 13.5, 9]
 *     rotation { origin: [0, 3.5, 8], axis: "z", angle: -22.5 }
 *
 * Three things in there are worth reading twice. The box starts at x = -1, so
 * it hangs a pixel OUT of its own cell and into the wall -- that pixel is what
 * hides the join. It is 10 tall like the floor torch but starts at y = 3.5,
 * so the torch sits higher on a wall than on a floor. And the pivot is at the
 * wall plane, at the BOTTOM of the post, so the tilt swings the flame out
 * into the room rather than sliding the whole torch sideways.
 *
 * The angle is 22.5 degrees, which is not a number to guess at: eyeballing
 * an axis-aligned approximation gets you a stick glued flat to a wall, and
 * 22.5 is one of the five angles Minecraft's model format even permits.
 *
 * FACING NAMES THE DIRECTION THE TORCH POINTS, away from the wall holding it
 * -- vanilla's convention, confirmed from `blockstates/wall_torch.json`,
 * where facing=east is the unrotated model and the unrotated model leans
 * toward +x, which is east in Minecraft. It is NOT east here; see the FACINGS
 * note above for why east is -x in this world. Deriving the geometry from the
 * FACINGS vector rather than from the name is what keeps that one decision in
 * one place.
 * ------------------------------------------------------------------ */

/** Vanilla's tilt, in degrees. */
const WALL_TORCH_TILT = 22.5

/**
 * Where a shape's mesh is rotated after it is built, keyed like SHAPE_BOXES.
 * Absent for every axis-aligned shape, which is all of them but these four.
 */
export const SHAPE_ROTATION = {}

function wallTorch(facing) {
  const d = FACINGS[facing]
  // The axis the torch points along, and which way along it.
  const a = d[0] ? 0 : 2
  const s = d[a]
  // The wall plane in block-local coordinates: 0 at the -axis face, 1 at +.
  const wall = (1 - s) / 2
  // The other horizontal axis, which the post is centred on and which the
  // tilt turns about.
  const p = a === 0 ? 2 : 0

  /*
   * THE BOX IS THE FLOOR TORCH'S, UNMOVED, and it is moved afterwards. This
   * used to be built where the torch ends up -- lo[a] = wall - 1/16, lo[1] =
   * 3.5/16 -- and it drew the wrong pixels on all four walls. Reported from
   * play as "the texture when a torch is placed on a wall is also incorrect",
   * and the cause is three lines up the file from where it looked like it was.
   *
   * THIS MESHER CUTS A FACE'S UVs FROM THE BOX'S OWN COORDINATES.
   * `coordAlong` is literally `p[axis]`, which is the rule that makes a
   * bottom slab show the bottom half of its texture with nobody writing a UV
   * down. It also means MOVING A BOX MOVES ITS TEXTURE. The floor torch's box
   * spans 7/16..9/16 and 0..10/16, which samples columns 7..9 and the bottom
   * ten rows -- vanilla's `uv [7, 6, 9, 16]` arrived at from the other end,
   * as the note above says. Slide that box to the wall plane and it samples
   * columns -1..1 instead (which wrap, so you get the texture's far edge),
   * and rows 3.5..13.5 instead of 0..10, which cuts the bottom off the post
   * and puts the flame halfway down it.
   *
   * And vanilla is unambiguous that the two torches share their pixels:
   * `block/template_torch_wall.json` gives all four SIDE faces
   * `uv [7, 6, 9, 16]` -- the floor torch's exact slice -- refetched from
   * sis1cat/minecraftsodium-1.21.8 rather than remembered, because this
   * repo has taken two wrong "corrections" from a 1.8.9 mirror before.
   *
   * So a wall torch is now literally the floor torch, turned about its foot
   * and then carried to the wall: same vertices, same UVs, one translation.
   * The pivot goes with it -- rotating about the box's own foot and then
   * translating is the same transform as translating and then rotating about
   * vanilla's `origin: [0, 3.5, 8]`, which is what makes this a refactor of
   * where the numbers live rather than a change to the geometry.
   */
  const lo = [0, 0, 0], hi = [0, 0, 0]
  lo[a] = 7 / 16; hi[a] = 9 / 16
  lo[1] = 0; hi[1] = 10 / 16
  lo[p] = 7 / 16; hi[p] = 9 / 16

  /*
   * Sign of the tilt. Both rotations are right-handed about a positive axis,
   * and the top of the post starts directly above the pivot:
   *   about z, a point at (0, h) goes to (-h sin0, h cos0) -- so to lean
   *   toward +x the angle must be NEGATIVE;
   *   about x, a point at (h, 0) goes to (h cos0, h sin0) in (y, z) -- so to
   *   lean toward +z the angle must be POSITIVE.
   * Vanilla's own model is the a=0, s=+1 case and says -22.5, which is the
   * check that this table is not mirrored.
   */
  const deg = WALL_TORCH_TILT * (a === 0 ? -s : s)
  // The foot of the post, at the centre of the cell, BEFORE it is carried to
  // the wall. Vanilla's origin [0, 3.5, 8] is this point after the move.
  const origin = [0.5, 0, 0.5]

  /*
   * ...and where it goes afterwards. Along the facing axis, from the middle
   * of the cell to the wall -- half a block, in whichever direction the wall
   * is. Up, by the 3.5 pixels vanilla's box starts at, which is why a torch
   * sits higher on a wall than on a floor.
   */
  const translate = [0, 3.5 / 16, 0]
  translate[a] = wall - 0.5

  return { boxes: [[...lo, ...hi]], rotation: { axis: p, deg, origin, translate } }
}

for (const facing of Object.keys(FACINGS)) {
  const { boxes, rotation } = wallTorch(facing)
  SHAPE_BOXES[`torch_wall_${facing}`] = boxes
  SHAPE_ROTATION[`torch_wall_${facing}`] = rotation
}

/* ------------------------------------------------------------------ *
 * Signs, and the geometry is vanilla's rather than a plausible guess.
 *
 * READ OUT OF 1.21 SOURCE, not the wiki -- minecraft.wiki's Sign article
 * carries no geometry at all. Two Mojang-mapped mirrors were read and every
 * constant below is byte-identical between them: `Yeet-Masta/MCP-1.21`
 * (1.21.0/1.21.1) and `sis1cat/minecraftsodium-1.21.8` (1.21.8). The block
 * model JSON is a decoy -- `models/block/oak_sign.json` is nothing but a
 * `particle` texture, and `blockstates/oak_sign.json` maps all sixteen
 * rotations to it with no rotation of its own. EVERY visible pixel of a sign
 * comes from the block-entity renderer, so the numbers live in Java:
 *
 *   SignRenderer.createSignLayer()
 *     "sign"  addBox(-12, -14, -1, 24, 12, 2)
 *     "stick" addBox( -1,  -2, -1,  2, 14, 2)
 *   SignRenderer.RENDER_SCALE = 0.6666667F        // 2/3, and it is applied
 *   renderSign: poseStack.scale(f, -f, -f)        // to EVERYTHING
 *   translateSign: translate(0.5, 0.5, 0.5)       // pivot = block centre
 *     ...and for a wall sign only: translate(0, -0.3125, -0.4375)
 *
 * Multiply through and the sign everyone recognises falls out: a board
 * EXACTLY one block wide and half a block tall, 1 1/3 pixels thick, on a
 * 1 1/3 pixel post. The two-thirds is why a sign is not 24 pixels wide.
 *
 * THE BOARD POKES OUT OF ITS OWN CELL and that is not a bug in this
 * transcription. 24 model px tall of board and stick above a pivot at y=8
 * reaches y = 17 1/3 px, one and a third pixels above the block boundary.
 * Vanilla does this; a sign with a block directly above it visibly clips
 * into it. Clamping to 16 would have been the tidy-looking wrong answer.
 *
 * SIXTEEN ROTATIONS, and this section used to say four.
 *
 * Evan's fourth report on signs was "only bidrection, should face based on
 * the angle I place them at", and he is describing exactly what the old note
 * here predicted out loud: a sign planted while facing north-east squares up
 * to north instead of splitting the difference.
 *
 * The old note declined sixteen for a reason that was good and turned out to
 * be answerable. It said a rotated shape "is the one thing in this file whose
 * collision and hitbox have to be declared separately, because buildShapeMesh
 * turns finished vertices rather than boxes", and that sixteen rotations
 * therefore meant twelve shapes drawn one way and aimed at another.
 *
 * WHAT DISSOLVES IT IS VANILLA'S OWN ANSWER, which is that a standing sign's
 * outline does not rotate AT ALL:
 *
 *     SignBlock.java     SHAPE = Block.box(4, 0, 4, 12, 16, 12)
 *
 * One constant, no `Shapes.rotateHorizontal`, shared by all sixteen states.
 * You aim at the COLUMN OF AIR the sign stands in, which is the note under
 * TARGET_BOXES below and is the only way a sign across a path is clickable.
 * So the "declared separately" cost the old note was pricing is a cost this
 * family was already paying with four rotations -- TARGET_BOXES already had
 * a sign entry, and it is the same box for sixteen as it was for four.
 *
 * And the collision half is empty: signs are `.noCollission()` and live in
 * PASS_THROUGH_SHAPES, so there is no collider to disagree with a mesh. The
 * hard case is not being solved here. It genuinely is not present.
 *
 * VANILLA'S NUMBERS, verified from `sis1cat/minecraftsodium-1.21.8` rather
 * than remembered (and NOT from the 1.8.9 mirror, which has produced two
 * wrong corrections in this repo):
 *
 *   StandingSignBlock.getStateForPlacement
 *     ROTATION = RotationSegment.convertToSegment(ctx.getRotation() + 180)
 *   SegmentedAnglePrecision(4)   -> 16 segments, mask 15
 *     fromDegrees(f) = Math.round(f * 16/360) & 15
 *   AbstractSignRenderer.render
 *     translateSign(pose, -signBlock.getYRotationDegrees(state), state)
 *
 * The `+ 180` is the same fact blocks.js's OPPOSITE map encoded: a sign you
 * have just planted faces BACK at you. Sixteen segments is that idea at four
 * times the resolution, so the negation moves from a name lookup to an angle.
 *
 * ONE BASE SHAPE, TURNED SIXTEEN WAYS, rather than sixteen box lists. Four
 * facings could be written as four axis-aligned box lists because four
 * facings are axis-aligned; twelve of sixteen are not, and a box list cannot
 * hold a rotation -- that is what axis-aligned means. So segment 0 is built
 * as boxes and the other fifteen are the same vertices turned about the
 * block's centre by 22.5-degree steps, which is what the wall torch above
 * already does for its tilt.
 *
 * A SIDE EFFECT WORTH KNOWING, because it changes pixels: this mesher cuts a
 * face's UVs from its BOX, so the four old facings sampled the plank texture
 * along whichever axis each board spanned -- subtly different wood on a north
 * sign and an east one. All sixteen now share segment 0's cut, so every sign
 * in the world shows the same grain, which is what vanilla does and what the
 * old arrangement only looked like it did.
 *
 * SEGMENT NAMES THE DIRECTION THE BOARD FACES, as an angle rather than a
 * name: segment s faces along noa's forward at heading s * 22.5 degrees. The
 * four that have compass names still land on them -- 0 is south, 4 is west,
 * 8 is north, 12 is east -- and those are this world's names, not vanilla's,
 * because east is -x here. Deriving from the heading rather than from a typed
 * table is the same discipline the FACINGS note above insists on, and at
 * sixteen entries a typed table would be sixteen chances to mirror it.
 * ------------------------------------------------------------------ */

/**
 * Vanilla's sign, in block pixels, with the 2/3 already multiplied in.
 * Thirds are kept as fractions rather than decimals: 4/3 is exact and
 * 1.333 is not, and these numbers are compared against in a spec.
 */
export const SIGN_GEOMETRY = {
  /** 24 model px * 2/3 = one whole block. */
  BOARD_WIDTH: 16,
  /** 12 * 2/3. */
  BOARD_HEIGHT: 8,
  /** 2 * 2/3. */
  BOARD_THICKNESS: 4 / 3,
  /** The post is 2x2 model px, so 4/3 square, and 14 tall -> 28/3. */
  POST: 4 / 3,
  POST_HEIGHT: 28 / 3,
  /** Board y for a standing sign: sits on top of the post and overshoots. */
  BOARD_BOTTOM: 28 / 3,
  BOARD_TOP: 52 / 3,
  /** Board y for a wall sign, which the -0.3125 block drop moves down to. */
  WALL_BOARD_BOTTOM: 13 / 3,
  WALL_BOARD_TOP: 37 / 3,
  /** A wall sign's board, measured outward from the wall it hangs on. */
  WALL_BACK: 1 / 3,
  WALL_FRONT: 5 / 3,
}

/**
 * The two horizontal axes for a facing: the one it points along, and the one
 * the board spans. `wall` is where the supporting block's face is, in
 * block-local 0..1, for the wall variants.
 */
function signAxes(facing) {
  const d = FACINGS[facing]
  const a = d[0] ? 0 : 2
  return { a, p: a === 0 ? 2 : 0, s: d[a], wall: (1 - d[a]) / 2 }
}

const px = (v) => v / 16

/**
 * Segment 0's boxes: the board facing +z, which is this world's south and is
 * noa's forward at heading 0. Every other segment is these vertices turned.
 */
function standingSignBoxes() {
  // a is the axis the board faces along (+z), p the one it spans (x).
  const a = 2, p = 0
  const G = SIGN_GEOMETRY
  const board = [0, 0, 0, 0, 0, 0]
  const post = [0, 0, 0, 0, 0, 0]
  // The board spans the whole cell across, and is a thin slice through the
  // middle along the facing axis.
  board[p] = 0; board[p + 3] = 1
  board[a] = px(8 - G.BOARD_THICKNESS / 2); board[a + 3] = px(8 + G.BOARD_THICKNESS / 2)
  board[1] = px(G.BOARD_BOTTOM); board[4] = px(G.BOARD_TOP)
  // The post is square and centred, so it is the same box for all four
  // facings -- written from the axes anyway so it cannot drift.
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
  // Measured outward from the wall plane along the facing, then sorted --
  // `s` is -1 on two of the four facings and a box with lo > hi draws
  // inside-out.
  const near = wall + s * px(G.WALL_BACK)
  const far = wall + s * px(G.WALL_FRONT)
  box[a] = Math.min(near, far); box[a + 3] = Math.max(near, far)
  box[1] = px(G.WALL_BOARD_BOTTOM); box[4] = px(G.WALL_BOARD_TOP)
  return [box]
}

/** The four facings a WALL sign can take, in the order blocks.js assigns ids. */
export const SIGN_FACINGS = ['north', 'south', 'east', 'west']

/** Vanilla's ROTATION_16, and the mask its arithmetic is done under. */
export const SIGN_SEGMENTS = 16
const SEGMENT_RADIANS = (Math.PI * 2) / SIGN_SEGMENTS
const SEGMENT_DEGREES = 360 / SIGN_SEGMENTS

/**
 * The unit vector a segment's board faces, which is noa's forward at that
 * segment's heading: forward(h) = (sin h, 0, cos h).
 *
 * Rounded to zero at 1e-12, because the four compass segments have to come
 * out EXACTLY axis-aligned. Math.cos(Math.PI) is -1 but Math.sin(Math.PI) is
 * 1.2e-16, and signText.js's wall-sign branch and every spec that compares a
 * normal to FACINGS would be comparing against a number that is nearly but
 * not quite zero.
 */
export function segmentNormal(segment) {
  const h = segment * SEGMENT_RADIANS
  const snap = (v) => (Math.abs(v) < 1e-12 ? 0 : v)
  return [snap(Math.sin(h)), 0, snap(Math.cos(h))]
}

/**
 * Which segment a sign planted by a player at this heading takes.
 *
 * Vanilla is `convertToSegment(getRotation() + 180)`, i.e. round the yaw
 * turned half way round into sixteenths. The half turn is the "a sign faces
 * back at you" rule, and it is applied here ONCE rather than being applied to
 * an angle and then again to a name.
 */
export function segmentFromHeading(heading) {
  return Math.round((heading + Math.PI) / SEGMENT_RADIANS) & (SIGN_SEGMENTS - 1)
}

/**
 * Turning the sign is the LAST thing that happens to it, about the centre of
 * its own cell, exactly as vanilla's `translate(0.5,0.5,0.5)` then
 * `mulPose(YP.rotationDegrees(-getYRotationDegrees))` does.
 *
 * The sign of the angle is not a guess. rotateVertices about axis 1 moves
 * (z, x) as (u, v), so a point at z = 1 goes to (z cos, x = sin) -- which is
 * forward(deg) precisely. Segment s must face forward(s * 22.5), so the
 * angle is +s * 22.5 and not -s * 22.5. The four compass segments are the
 * check: segment 8 comes out at (0, 0, -1), which is north, and north is the
 * facing a player looking south used to get from the OPPOSITE map.
 */
const signRotation = (segment) => ({
  axis: 1, deg: segment * SEGMENT_DEGREES, origin: [0.5, 0, 0.5],
})

/** Shape keys. `sign_r<segment>` for standing, `sign_wall_<facing>` on a wall. */
export const signShapeKey = (segment) => `sign_r${segment}`

const SIGN_BASE_BOXES = standingSignBoxes()
for (let s = 0; s < SIGN_SEGMENTS; s++) {
  /*
   * The SAME box list object for all sixteen, which is safe only because
   * nothing downstream mutates it and is the point: sixteen copies would be
   * sixteen places for the board to drift. The rotation is what differs, and
   * segment 0 declares deg 0 rather than opting out, so every standing sign
   * takes the identical code path and the TARGET_BOXES invariant below
   * checks all sixteen instead of fifteen.
   */
  SHAPE_BOXES[signShapeKey(s)] = SIGN_BASE_BOXES
  SHAPE_ROTATION[signShapeKey(s)] = signRotation(s)
}
for (const facing of SIGN_FACINGS) {
  SHAPE_BOXES[`sign_wall_${facing}`] = wallSignBoxes(facing)
}

/* ------------------------------------------------------------------ *
 * A PAINTING'S FRAME, which is a much simpler shape than a sign's and is
 * here for the same reason: it is the same geometry on every wall, so it is
 * the one part of a painting a thin instance can express.
 *
 * ONE CELL OF FRAME PER BLOCK. A painting is a RECTANGLE of these -- a 3x2
 * is six blocks of the same id side by side -- and the picture that spans
 * them is a separate mesh in src/paintingArt.js. That split is forced: noa
 * varies position, rotation and scale per voxel and nothing else, and six
 * voxels showing one photograph is not a transform of anything.
 *
 * FULL FACE, ONE PIXEL DEEP, flush against the wall. Vanilla's
 * `Painting.DEPTH = 0.0625F` (1.21.8 Painting.java), and its bounding box
 * confirms the placement: `Vec3.atCenterOf(pos).relative(direction, -0.46875)`
 * puts the centre 0.5 - 0.46875 = 0.03125 off the wall, which is exactly half
 * of 0.0625 -- so the BACK face is flush with the wall and the front stands
 * one pixel out. Transcribed, not tuned.
 * ------------------------------------------------------------------ */

/** Vanilla `Painting.DEPTH`, in blocks. One pixel. */
export const PAINTING_DEPTH = 1 / 16

function paintingWallBoxes(facing) {
  const { a, p, s, wall } = signAxes(facing)
  const box = [0, 0, 0, 0, 0, 0]
  // The whole face of the cell: a painting tiles edge to edge with itself.
  box[p] = 0; box[p + 3] = 1
  box[1] = 0; box[4] = 1
  // Sorted, because `s` is -1 on two of the four facings and a box with
  // lo > hi draws inside-out -- the same trap wallSignBoxes documents.
  const far = wall + s * PAINTING_DEPTH
  box[a] = Math.min(wall, far); box[a + 3] = Math.max(wall, far)
  return [box]
}

/** Paintings and ladders hang on the four SIGN_FACINGS, in that order (blocks.js assigns ids by it). */
export const paintingShapeKey = (facing) => `painting_wall_${facing}`

for (const facing of SIGN_FACINGS) {
  SHAPE_BOXES[paintingShapeKey(facing)] = paintingWallBoxes(facing)
}
/*
 * NO TARGET_BOXES ENTRY, and that is the interesting half. A sign needs one
 * because vanilla's interaction shape is not its rendered board (4.5..12.5
 * against 4 1/3..12 1/3). A painting's is: you aim at the picture, the
 * picture fills the cell, and the box above IS the picture. So the crosshair
 * lands on exactly what you can see, and the outline it draws is one cell of
 * the real rectangle rather than an approximation of it.
 */

/* ------------------------------------------------------------------ *
 * Bamboo, the PLANT, and the first shape in this file that is not one
 * lump -- a thin cane with two crossed leaf planes through it.
 *
 * The owner's report was "bamboo texture is wrong", and it was not a
 * texture. `bamboo_block` (blocks.js, id 219) is the 1.20 WOOD SET: a solid
 * cube of bundled canes, a hay bale made of bamboo. Stacking seven of them
 * gives you a chunky pillar, which is what he was looking at. The plant is a
 * different block entirely and had never been registered.
 *
 * EVERY NUMBER BELOW IS READ OUT OF 1.21.8, and out of two sources that
 * agree. The models and blockstates come from the jar on this machine
 * (`~/Library/Application Support/minecraft/versions/1.21.8/1.21.8.jar`,
 * the same jar `npm run textures` extracts art from); the Java constants
 * come from `sis1cat/minecraftsodium-1.21.8`, Mojang-mapped. NOT from the
 * 1.8.9 mirror, which has handed this repo three wrong "corrections" now.
 *
 * `blockstates/bamboo.json` is a MULTIPART, which is the shape of the whole
 * problem:
 *
 *     when age=0 -> one of [bamboo1_age0 .. bamboo4_age0]
 *     when age=1 -> one of [bamboo1_age1 .. bamboo4_age1]
 *     when leaves=small -> block/bamboo_small_leaves   (as well)
 *     when leaves=large -> block/bamboo_large_leaves   (as well)
 *
 * So a bamboo block is a cane PLUS, optionally, a leaf model on top of it.
 * Two models, two textures, one cell.
 *
 * THE CANE, from `models/block/bamboo1_age1.json`:
 *
 *     from [6.5, 0, 6.5] to [9.5, 16, 9.5]
 *
 * Three pixels square and the FULL height of the cell -- which is the fact
 * that makes a tall stalk a column of separate blocks rather than one tall
 * anything. There is no height property; `BambooStalkBlock.MAX_HEIGHT = 16`
 * counts blocks, and `getHeightAboveUpToMax` walks neighbours to find out
 * how tall a stalk already is.
 *
 * THE LEAVES, from `models/block/bamboo_large_leaves.json` (the small file
 * is byte-identical but for the texture id):
 *
 *     from [0.8, 0, 8] to [15.2, 16, 8]     north + south
 *     from [8, 0, 0.8] to [8, 16, 15.2]     west + east
 *
 * Two crossed planes, and they are AXIS-ALIGNED -- not the 45-degree cross
 * every other plant in Minecraft uses. Worth saying because getting that
 * wrong is invisible in a screenshot of one stalk and obvious in a thicket,
 * where a whole stand of 45-degree crosses moires against the block grid.
 *
 * `shade: false` and `ambientocclusion: false` on both leaf elements: the
 * fronds are drawn at full brightness with no directional shading. This file
 * has no per-face shade control, and blockLight.js lights an object mesh as
 * a whole, so that is already how it comes out. Recorded rather than
 * implemented.
 * ------------------------------------------------------------------ */

/** Vanilla's thick cane, `bamboo1_age1.json`: 3px square, full height. */
const BAMBOO_CANE = [6.5 / 16, 0, 6.5 / 16, 9.5 / 16, 1, 9.5 / 16]

/**
 * Vanilla's two crossed leaf planes. Both are DEGENERATE boxes -- zero
 * extent on one axis -- which is a first for this file and is why
 * buildShapeMesh now skips zero-area faces.
 */
const BAMBOO_LEAF_PLANES = [
  [0.8 / 16, 0, 0.5, 15.2 / 16, 1, 0.5],
  [0.5, 0, 0.8 / 16, 0.5, 1, 15.2 / 16],
]

/*
 * THE OFFSET, which is the single thing that decides whether a stand of
 * bamboo reads as bamboo or as a lattice.
 *
 * `Blocks.java` registers BAMBOO with `.offsetType(BlockBehaviour.OffsetType.XZ)`,
 * and `BlockBehaviour.java` spells out what that does:
 *
 *     long l = Mth.getSeed(pos.getX(), 0, pos.getZ());
 *     float f = block.getMaxHorizontalOffset();            // 0.25F, not overridden
 *     double d = Mth.clamp(((float)(l & 15L) / 15F - 0.5) * 0.5, -f, f);
 *     double e = Mth.clamp(((float)(l >> 8 & 15L) / 15F - 0.5) * 0.5, -f, f);
 *
 * Sixteen steps spanning exactly +/-0.25 of a block on x and z (the clamp
 * never bites), hashed from the column's x and z ONLY -- so every block of
 * one stalk shifts together and the stalk next door does not. No y term.
 *
 * THE MODEL ITSELF IS CENTRED. All eight cane models sit on x = z = 8; every
 * pixel of the jitter comes from this function. Worth pinning down because
 * "bamboo is drawn off-centre in its cell" is true of what you SEE and false
 * of the model, and only one of those is somewhere you can go and read it.
 *
 * A PER-POSITION HASH IS NOT EXPRESSIBLE HERE. noa gives every voxel of a
 * block id the same vertices -- the constraint the fence note at the bottom
 * of this file is about, and the reason stairs are eight ids. So the hash
 * becomes what this file always turns per-position variation into: block
 * ids. Four of vanilla's sixteen steps, spread around the cell, and the
 * world generator picks one per stalk instead of Mth.getSeed.
 *
 * Four rather than sixteen because sixteen steps x three leaf states is 48
 * block ids to break up a grid that four already breaks up, and ids are save
 * data. If a thicket ever reads as four repeating stalks, this constant is
 * the one-line change.
 */
const xzStep = (k) => (k / 15 - 0.5) * 0.5

/**
 * The four offsets, as [k_x, k_z] indices into vanilla's own 16-step ladder,
 * so these are literally values vanilla produces rather than numbers that
 * look like them. Variant 1 is the near-centre pair and is the canonical
 * `bamboo` key; the other three are spread to opposite corners.
 */
const BAMBOO_OFFSETS = [[7, 8], [1, 12], [13, 3], [5, 14]]
  .map(([kx, kz]) => [xzStep(kx), xzStep(kz)])

/** How many stalk variants there are. blocks.js builds its ids off this. */
export const BAMBOO_VARIANTS = BAMBOO_OFFSETS.length

/** Shape key for one cane: variant index 0..3, leaves 'none'|'small'|'large'. */
export const bambooShapeKey = (variant, leaves) =>
  `bamboo_${variant}_${leaves}`

/** ...and the sapling, which has exactly one shape. */
export const BAMBOO_SAPLING_SHAPE = 'bamboo_sapling'

/*
 * THE TORCH'S TRAP, WITH BAMBOO'S NAME ON IT.
 *
 * This mesher cuts a face's UVs from the box's own coordinates -- `coordAlong`
 * is literally `p[axis]` -- so MOVING A BOX MOVES ITS TEXTURE. That is the
 * wall-torch bug, and an offset thin cane is the identical shape of mistake:
 * slide the cane 4 pixels and it stops sampling columns 6.5..9.5 of
 * `bamboo_stalk.png` and starts sampling 10.5..13.5, which on that texture is
 * a flat filler column and the 3x3 corner the cap UV comes out of. A stand of
 * bamboo where four stalks in sixteen are the wrong pixels.
 *
 * So the offset goes in `rotation.translate`, which buildShapeMesh applies
 * AFTER the UVs are cut, exactly as the wall torch does. Zero degrees about
 * an axis that therefore does not matter: this is a translation wearing the
 * rotation record's coat, and the alternative -- a fifth field on
 * SHAPE_ROTATION, or a parallel SHAPE_TRANSLATION table -- is a second place
 * for "where a shape ends up" to live. One table, one answer.
 */
const bambooRotation = ([dx, dz]) => ({
  axis: 1, deg: 0, origin: [0.5, 0, 0.5], translate: [dx, 0, dz],
})

/*
 * WHAT THE NATURAL UV SLICE ACTUALLY LANDS ON, checked rather than hoped for,
 * because the torch note's "it came out right without asking" is luck that
 * has to be re-earned per texture.
 *
 * The cane spans 6.5..9.5, so it samples columns 6.5..9.5 of a 16-wide
 * texture. `bamboo_stalk.png` is four cane strips side by side -- vanilla's
 * four age=1 variants take uv [0,0,3,16], [3,..,6,..], [6,..,9,..] and
 * [9,..,12,..] out of it -- so the natural slice is variant 3's strip shifted
 * half a pixel. Same art, same cane, a different one of the four Mojang drew.
 * Every column 0..11 of that file is cane; there is nothing to land wrong on.
 *
 * The CAP is the one face that does not match. Vanilla hand-picks
 * uv [13, 0, 16, 3] for `up` and [13, 4, 16, 7] for `down`, a 3x3 corner with
 * the node ring on it, while the natural slice takes rows 6.5..9.5 of the
 * cane. Not reproduced, for the reason the torch note gives and one more:
 * both faces carry `cullface` in vanilla, so on every block of a stalk but
 * the very top one they are not drawn at all. A 3x3 patch on one face of the
 * topmost segment, which in a mature stalk is under the large leaves.
 */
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

/*
 * The sapling: `models/block/bamboo_sapling.json` is
 * `{"parent": "block/tinted_cross", "textures": {"cross": "block/bamboo_stage0"}}`.
 *
 * `block/tinted_cross` is the SAME two planes as the leaves -- 0.8..15.2 on
 * one axis, through the centre of the other -- plus
 * `rotation {origin:[8,8,8], axis:"y", angle:45, rescale:true}`.
 *
 * THE 45 DEGREES IS DROPPED, deliberately, and this is the one piece of
 * vanilla geometry in this section that is not transcribed. `rescale: true`
 * scales the turned element out to the cell corners by sqrt(2), and
 * rotateVertices() turns vertices without scaling them -- so a faithful
 * version needs a scale term this file does not have, for a sprout eleven
 * pixels tall. Axis-aligned crossed planes are what the LEAVES use two
 * paragraphs up, they are already in this file, and at a sapling's size the
 * difference is which way a 5-pixel shoot faces. Named here so the next
 * person knows it was a choice: if `rescale` ever lands, this is a one-line
 * revert.
 *
 * It does not take the XZ offset variants. Vanilla gives the sapling
 * OffsetType.XZ too, but a sapling is ground cover scattered between stalks
 * rather than a column that has to miss its neighbours, and four more ids to
 * jitter a sprout is not a trade worth making.
 */
SHAPE_BOXES[BAMBOO_SAPLING_SHAPE] = [...BAMBOO_LEAF_PLANES]

/* ------------------------------------------------------------------ *
 * Ground plants: grass, ferns, flowers, mushrooms, the double-tall
 * plants and the lily pad. Added for the landscape pass, which needed
 * vanilla's ground cover and found none in this table.
 *
 * THE CROSS. `models/block/cross.json` (and `tinted_cross.json`, the same
 * geometry with tintindex on the faces) is two planes:
 *
 *     from [0.8, 0, 8] to [15.2, 16, 8]     rotation y 45, rescale true
 *     from [8, 0, 0.8] to [8, 16, 15.2]     rotation y 45, rescale true
 *
 * This time the 45 degrees IS transcribed, unlike the bamboo sapling above.
 * A field of grass is the case that note predicted: axis-aligned crosses
 * moire against the block grid across a meadow, and a meadow is exactly what
 * this pass plants. `rescale` is the scale term the sapling note says was
 * missing, and it is now in rotateVertices: vanilla's
 * FaceBakery.applyElementRotation scales the two axes the rotation moves by
 * 1 / cos(angle), so a 45-degree plane reaches the cell corners.
 *
 * ONE SHAPE KEY PER OUTLINE, because the targeting join in
 * installNonCubeCollision is by box-list INSTANCE: four keys sharing one
 * array would collapse into one outline. Each gets its own copy.
 *
 * All of them are pass-through. Every plant here is `.noCollission()` in
 * vanilla's Blocks.java, and a rotated shape may not collide anyway.
 * ------------------------------------------------------------------ */
const CROSS_PLANES = [
  [0.8 / 16, 0, 0.5, 15.2 / 16, 1, 0.5],
  [0.5, 0, 0.8 / 16, 0.5, 1, 15.2 / 16],
]
const CROSS_ROTATION = { axis: 1, deg: 45, origin: [0.5, 0, 0.5], rescale: true }

/** Shape keys for the plants, by outline. */
export const PLANT_SHAPES = {
  /* TallGrassBlock / DeadBushBlock: box(2, 0, 2, 14, 13, 14). */
  grass: 'cross_grass',
  /* FlowerBlock: box(5, 0, 5, 11, 10, 11). */
  flower: 'cross_flower',
  /* MushroomBlock: box(5, 0, 5, 11, 6, 11). */
  mushroom: 'cross_mushroom',
  /* DoublePlantBlock halves: the full cell. */
  tall: 'cross_tall',
  /* WaterlilyBlock: box(1, 0, 1, 15, 1.5, 15); the model is one flat plane
   * at y = 0.25 (`models/block/lily_pad.json`, from [0, 0.25, 0] to
   * [16, 0.25, 16], up and down faces only). */
  lilyPad: 'lily_pad',
}
for (const key of [PLANT_SHAPES.grass, PLANT_SHAPES.flower, PLANT_SHAPES.mushroom, PLANT_SHAPES.tall]) {
  SHAPE_BOXES[key] = CROSS_PLANES.map((b) => [...b])
  SHAPE_ROTATION[key] = CROSS_ROTATION
}
SHAPE_BOXES[PLANT_SHAPES.lilyPad] = [[0, 0.25 / 16, 0, 1, 0.25 / 16, 1]]

/**
 * The facing name for a block face's outward normal, or null for up and down.
 * The inverse of the FACINGS table, and the thing that turns "which face did
 * you click" into "which variant do you get".
 */
export function facingFromNormal(normal) {
  for (const [name, v] of Object.entries(FACINGS)) {
    if (v[0] === normal[0] && v[2] === normal[2]) return name
  }
  return null
}

/* ------------------------------------------------------------------ *
 * Meshing.
 *
 * Hand-built VertexData rather than CreateBox, for two reasons that are both
 * about UVs. Minecraft cuts a cuboid's texture from the SLICE of the parent
 * block's texture that the cuboid occupies -- a bottom slab's side shows the
 * bottom half of the texture, not the whole texture squashed to half height --
 * and Babylon's box builder can only put an axis-aligned rectangle on a whole
 * face. Second, CreateBox's per-face UV orientation is inconsistent between
 * its `wrap` and non-`wrap` layouts, so "which way up is this texture" would
 * have been a per-face lookup table anyway.
 * ------------------------------------------------------------------ */

/*
 * Per face: outward normal, and the block-local axes that texture u and v
 * increase along. u runs right and v runs up as seen from OUTSIDE the block,
 * with the top face's v pointing north -- Minecraft's convention. Babylon
 * uploads textures with UNPACK_FLIP_Y, so v = 1 is the top row of the image.
 *
 * NOT TOUCHED by the terrain X flip, and worth one line so nobody goes hunting.
 * These u directions are stated in engine coordinates, and a left-handed render
 * mirrors them on screen the same way it mirrors everything else -- so every
 * side face here draws its texture left-right flipped against what vanilla
 * draws. That was true before the flip and is true after it; the flip moved
 * BLOCKS, not the UVs inside one. It is invisible on Minecraft's textures,
 * which have no text and no handed detail, and fixing it means negating the
 * x component of u on every face and rebaselining every screenshot in the
 * suite. Not worth it until something in the atlas is actually handed.
 */
const FACES = [
  { name: 'west', n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },   // +x  west
  { name: 'east', n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },   // -x  east
  { name: 'up', n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },     // +y  top
  { name: 'down', n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },   // -y  bottom
  { name: 'south', n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },   // +z  south
  { name: 'north', n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] }, // -z  north
]

/*
 * PER-FACE TEXTURE SLOTS, the vanilla model's `#top` / `#side` / `#edge`.
 *
 * A box may carry a 7th element, `{ up, down, north, south, east, west }`,
 * naming a texture SLOT per face; absent faces fall back to `top` for up,
 * `bottom` for down and `side` for the four sides. A block definition then
 * fills the slots with texture names (`def.top`, `def.tex.edge`, or `def.all`
 * for every slot). One slot name is the whole single-texture case, so the 280
 * slabs and stairs that only ever had `all` build exactly as before.
 *
 * More than one texture on one shape is done with ONE material holding the
 * textures side by side (createMaterialCache's composite strip) and the UVs
 * squeezed into each texture's column. Rejected: a MultiMaterial with
 * sub-meshes, which objectMesher's thin-instance managers do not split by.
 */
const defaultSlot = (face) => (face === 'up' ? 'top' : face === 'down' ? 'bottom' : 'side')
const slotOfFace = (box, face) => box[6]?.[face] ?? defaultSlot(face)

/** Every slot name a box list uses, in first-seen order. */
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

/** Where a point lands on a face's u or v axis, as a 0..1 texture coord. */
const coordAlong = (p, dir) => {
  const c = p[axisOf(dir)]
  return (dir[0] + dir[1] + dir[2]) > 0 ? c : 1 - c
}

/**
 * Is this face buried inside another box of the same shape?
 *
 * Only matters for stairs, whose two boxes meet at y = 0.5. Backface culling
 * would hide the pair anyway, so this is about not paying for geometry nobody
 * can ever see rather than about correctness.
 */
function faceIsInterior(box, face, others) {
  // A box turned on its own (box[9]) is not where its numbers say, so it
  // neither hides nor is hidden (the hanging sign's crossed chain planes
  // share one unturned box and used to cull each other).
  if (box[9]) return false
  const a = axisOf(face.n)
  const plane = face.n[a] > 0 ? box[a + 3] : box[a]
  for (const o of others) {
    if (o === box || o[9]) continue
    // The neighbour must start exactly where this face ends...
    const meets = face.n[a] > 0 ? o[a] === plane : o[a + 3] === plane
    if (!meets) continue
    // ...and cover it completely on the other two axes.
    let covered = true
    for (let i = 0; i < 3; i++) {
      if (i === a) continue
      if (o[i] > box[i] || o[i + 3] < box[i + 3]) { covered = false; break }
    }
    if (covered) return true
  }
  return false
}

/**
 * Build one Babylon mesh for a shape.
 *
 * The mesh's local frame is noa's: objectMesher puts the instance origin at
 * (voxel x + 0.5, voxel y, voxel z + 0.5), so x and z run -0.5..0.5 and y runs
 * 0..1.
 *
 * EVERY CALL MUST PRODUCE A FRESH GEOMETRY. objectMesher dedupes its instance
 * managers by `mesh.geometry` identity, so two block ids sharing one geometry
 * would silently collapse into one manager and one of them would render as the
 * other. That rules out `mesh.clone()` for, say, the four facings of a stair.
 */
export function buildShapeMesh(scene, name, boxes, material, rotation = null, columns = null) {
  const positions = [], normals = [], uvs = [], indices = []
  // `columns`: slot name -> column index, plus `.count`, for a composite
  // texture (see the slot note above FACES). Null is a single texture.
  const columnOf = (box, face) => (columns ? columns.index[slotOfFace(box, face.name)] ?? 0 : 0)

  for (const box of boxes) {
    const boxFirst = positions.length
    for (const face of FACES) {
      if (faceIsInterior(box, face, boxes)) continue
      /*
       * A DEGENERATE BOX has four faces with no area, and bamboo is the first
       * shape in this file to have one: vanilla's leaf planes are
       * `from [0.8, 0, 8] to [15.2, 16, 8]`, zero thick, because a plant frond
       * in Minecraft is a plane rather than a slab. The two faces across the
       * flat axis are the plane and are wanted (both of them -- a cutout
       * material turns backface culling off, so a frond is visible from
       * behind, which is the whole point of drawing a plane). The other four
       * are zero-area quads: invisible, but four vertices and two triangles
       * each, uploaded once per voxel of every bamboo block in a jungle.
       */
      const uSpan = box[axisOf(face.u) + 3] - box[axisOf(face.u)]
      const vSpan = box[axisOf(face.v) + 3] - box[axisOf(face.v)]
      if (uSpan === 0 || vSpan === 0) continue
      /*
       * AND ONLY ONE OF THE TWO FACES OF A PLANE. The two quads across a
       * zero-thickness box sit at the same place facing opposite ways, and
       * every material that draws a plane is a cutout with backface culling
       * OFF -- so a single quad already shows from both sides, and the
       * second drew every plant pixel twice. Measured when the landscape's
       * grass arrived: on SwiftShader the doubled fill was the frame rate.
       */
      const na = axisOf(face.n)
      if (box[na] === box[na + 3] && face.n[na] < 0) continue

      const a = axisOf(face.n)
      const plane = face.n[a] > 0 ? box[a + 3] : box[a]
      const ua = axisOf(face.u), va = axisOf(face.v)

      // Corner order is [right-bottom, left-bottom, left-top, right-top] and
      // the triangles are 0-1-2 / 0-2-3, which is clockwise seen from outside
      // -- Babylon's front-face winding in its default left-handed scene.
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
        // Vanilla's per-face `rotation`, clockwise in 90 degree steps, applied
        // about the texture centre (box[7] = { face: degrees }).
        /*
         * Vanilla's explicit per-face `uv` (box[8] = { face: [u0,v0,u1,v1] },
         * in pixels, v down the image), for models whose faces are cut
         * from a packed sheet rather than from where the box sits: the
         * lantern, the lever handle. Corner k of the quad takes the matching
         * corner of the rectangle; u0 > u1 mirrors, as in vanilla.
         */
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
    /*
     * A per-box rotation (box[9] = { axis, deg, origin }), vanilla's element
     * `rotation`, for models where one element is turned and the rest are
     * not: the lever's handle, the lantern's chain. Same maths as the
     * whole-shape rotation below, applied to this box's vertices only. A
     * shape using it must not collide as its boxes (declare COLLISION_BOXES
     * or make it pass-through) and must declare TARGET_BOXES.
     */
    if (box[9]) {
      const pos = positions.slice(boxFirst), nor = normals.slice(boxFirst)
      rotateVertices(pos, nor, box[9])
      for (let i = 0; i < pos.length; i++) { positions[boxFirst + i] = pos[i]; normals[boxFirst + i] = nor[i] }
    }
  }

  /*
   * The tilt, applied to the finished vertices rather than to the boxes,
   * because a box list cannot hold one -- every entry in it is a min and a
   * max on three axes, which is the definition of axis-aligned.
   *
   * AND THAT IS WHY A ROTATED SHAPE MUST NOT COLLIDE. The collision resolver
   * reads the same box list this mesh was built from, so the instant the mesh
   * is turned and the boxes are not, the two have drifted -- which is the one
   * thing this file exists to prevent. The check below is the invariant
   * restated as code: you may rotate a shape only if the shape has opted out
   * of collision entirely, and blocks.js throws at registration rather than
   * shipping a torch you can trip over in a place it does not appear to be.
   *
   * The road not taken is worth a line: noa's `onCustomMeshCreate` hands out
   * a TransformNode per voxel, so the rotation COULD live there instead of in
   * the vertices. It would be the same pixels and one more moving part, and
   * it would make the mesh a lie about itself -- `buildShapeMesh` would hand
   * back geometry that is only correct once somebody else turns it.
   */
  if (rotation) rotateVertices(positions, normals, rotation)
  /*
   * And the translation, AFTER the rotation and after the UVs are cut, which
   * is the whole point of having one: a box that is drawn somewhere other
   * than where its texture comes from cannot be expressed as a box. See
   * wallTorch() for the bug that made this necessary.
   */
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

/**
 * Turn a finished vertex list about one axis-aligned axis, in place.
 *
 * Positions rotate about `origin`; normals rotate about nothing, because a
 * direction has no position -- rotating them about the origin too would move
 * them off the unit sphere and light the faces wrong.
 */
function rotateVertices(positions, normals, rotation) {
  const { axis, deg, origin } = rotation
  const rad = (deg * Math.PI) / 180
  const sin = Math.sin(rad), cos = Math.cos(rad)
  // The two axes that MOVE, in right-handed order, for each axis of rotation.
  const [i, j] = axis === 0 ? [1, 2] : axis === 1 ? [2, 0] : [0, 1]
  // Mesh space is block space shifted: x and z run -0.5..0.5, y runs 0..1.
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

/**
 * One Babylon material per texture NAME, shared across every shape that uses
 * it -- 10 oak stair/slab variants are 10 meshes but one material.
 *
 * Road not taken: noa's own paged atlas material, which would have made these
 * pixel-identical to terrain and cost zero extra texture fetches. It is not
 * reachable: `TerrainMatManager` and the Babylon material plugin that samples
 * the atlas are both closure-private inside noa's terrainMesher, and its
 * materials are created lazily while terrain meshes, so there is nothing to
 * ask for at registration time. The per-name 16x16 PNGs used here are already
 * emitted by the build for blockIcon.js's CSS cubes.
 *
 * Note this means non-cube blocks add ZERO layers to the paged atlas. The
 * 128-layers-per-page budget is untouched by anything in this file.
 *
 *
 * CUTOUT, THE SECOND KIND OF MATERIAL, and it is a general capability rather
 * than one block's special case.
 *
 * Every material this cache made used to be opaque, because every shape in
 * this file was a solid cuboid of a solid block's texture. A torch is not: it
 * is a 16x16 sprite that is mostly nothing, and drawn opaque the nothing is a
 * black rectangle with a torch in it. The same is true of the NEXT non-cube
 * this file gets -- docs/FUTURE.md item 1 is signs, whose texture is a plank
 * on a post and transparent everywhere else -- so the flag lives on the cache
 * and any shape can ask for it.
 *
 * Asking is opt-IN, and that is the load-bearing half: the cache is shared by
 * all 280 slab and stair variants, and a cutout flag set on the cache instead
 * of per call would have quietly moved every one of them onto the alpha path.
 * The cache key carries the flag, so `materialFor('torch', { cutout: true })`
 * and `materialFor('torch')` are two different materials and neither can be
 * handed out in place of the other.
 *
 * CUTOUT, NOT BLEND, and blocks.js's installAlphaPageMaterials note is the
 * long version: `diffuseTexture.hasAlpha` alone buys alpha TESTING -- the
 * shader compiles ALPHATEST and discards any texel under `alphaCutOff` (0.4)
 * -- and leaves everything that survives fully opaque. That is exactly right
 * for art whose alpha is only ever 0 or 255, which is what a torch sprite is.
 * It also costs no depth sorting, which blending would, and a blended torch
 * seen through another blended torch is a sorting bug waiting to be reported.
 *
 * `useAlphaFromDiffuseTexture` is therefore deliberately NOT set here; that is
 * the flag that turns the same texture into a blend, and water is the only
 * material in this world that wants it.
 *
 * backFaceCulling off, because a cutout shape is thin enough to see the inside
 * of. A torch is a 2x2 pixel post: stand beside one and the far face is what
 * you are looking at through the near face's discarded texels.
 */
export function createMaterialCache(noa) {
  const scene = noa.rendering.getScene()
  // noa prefixes this onto every material's textureURL; reuse it so both
  // paths agree about where textures live.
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
    /*
     * NEAREST, or 16x16 pixel art turns to soup the moment it is minified.
     *
     * AND invertY TRUE, which this argument list used to say FALSE, and the
     * torch is what found it. Babylon's fourth positional argument is
     * `invertY` and it defaults to true: v = 0 is the BOTTOM row of the
     * image, which is what the FACES table at the top of this file has always
     * said it assumed. Passing false silently turned every non-cube texture
     * upside down.
     *
     * It was invisible for 280 slabs and stairs because their textures are
     * cobblestone, planks and brick -- flip one and you get a different
     * arrangement of the same noise, and the only real symptom was that a
     * bottom slab showed the TOP half of its texture where Minecraft shows
     * the bottom. A torch is the first texture here that is 2 pixels of art
     * and 252 of nothing, so on a torch the bug is the whole picture: the
     * flame rendered at the FOOT of the post and the post's lower half
     * vanished into the transparent rows the flip had moved down there.
     *
     * So this is a fix to the 280 as well, in the direction of Minecraft's
     * own rule, and it is one character.
     */
    const tex = new Texture(
      `${path}${textureName}.png`, scene, false, true, Texture.NEAREST_SAMPLINGMODE)
    mat.diffuseTexture = tex
    if (cutout) {
      tex.hasAlpha = true
      mat.backFaceCulling = false
    }
    // TRANSLUCENT is the third kind: stained glass panes, whose alpha is
    // fractional and has to blend (vanilla's TRANSLUCENT pipeline).
    if (translucent) {
      tex.hasAlpha = true
      mat.useAlphaFromDiffuseTexture = true
    }
    mat.freeze()
    cache.set(key, mat)
    return mat
  }
}

/**
 * Several 16x16 textures side by side in one canvas-backed texture, for a
 * shape whose faces use more than one (a sandstone stair's top, bottom and
 * side; a pane's glass and its edge strip). The canvas fills in once every
 * image has loaded; until then the material draws nothing, for a frame.
 */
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
  // Alpha TEST either way: the composite canvas always has an alpha channel,
  // and opaque art simply never falls under the cutoff.
  if (cutout) mat.backFaceCulling = false
  if (translucent) mat.useAlphaFromDiffuseTexture = true
  cache.set(key, mat)
  return mat
}

/**
 * Force noa's thin-instance buffers to actually reach the GPU.
 *
 * THIS IS A WORKAROUND FOR A BUG IN noa + Babylon 6.49, and without it half
 * the non-cube blocks in the world are invisible.
 *
 * objectMesher allocates a matrix buffer at capacity 8 and hands it to Babylon
 * BEFORE writing any instance into it, then relies on
 * `mesh.thinInstanceBufferUpdated('matrix')` to push the real matrices up
 * afterwards. On Babylon 6.49 that call does nothing observable: the GPU keeps
 * the zeroed buffer from the first upload. The only reason this isn't obvious
 * in noa's own demos is that it self-corrects once the instance count passes 8
 * -- growing the buffer re-uploads it -- so a wall of a hundred slabs looks
 * fine and a single slab is invisible.
 *
 * Measured, since the symptom is baffling on its own: one brick slab placed
 * alone rendered nothing at all; eleven more placed beside it made all twelve
 * appear at once.
 *
 * Re-setting the buffer is what re-uploads it. `thinInstanceSetBuffer` also
 * resets the instance count to the buffer's capacity, so the live count has to
 * be put back or the seven unused slots draw as ghost blocks at the origin.
 *
 * Rejected: calling `thinInstanceBufferUpdated` a second time (measured: no
 * effect), and patching noa in node_modules (invisible to anyone who reinstalls).
 */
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

  /*
   * ONLY THE BUFFERS THAT CHANGED, which is the efficiency half of this fix
   * and was found by profiling a boot.
   *
   * The first version re-set EVERY base mesh's buffer after every
   * buildObjectMeshes call -- and noa calls that each time a chunk's object
   * blocks change, which during boot is every chunk. So each chunk that
   * loaded re-uploaded every instance of every plant, slab and torch in the
   * whole loaded world: quadratic in the number of object blocks. With a
   * bamboo jungle that was already the single largest cost of booting
   * (WebGL bufferData, 14.5 s of a 40 s profile under SwiftShader), and the
   * landscape's grass and flowers doubled it.
   *
   * noa marks exactly the meshes that changed: InstanceManager.updateMatrix
   * calls `thinInstanceBufferUpdated('matrix')` only when its manager is
   * dirty. So that call -- the one that does nothing on Babylon 6.49 -- is
   * the one replaced, per mesh, with the re-set that works, and a clean
   * mesh is never touched. A mesh noa creates between two builds is patched
   * at the start of the next one, before noa's own pass reaches it.
   */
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

/* ------------------------------------------------------------------ *
 * Collision.
 * ------------------------------------------------------------------ */

/*
 * THE OPT-OUT, and read the invariant it is opting out of first.
 *
 * One box list drives BOTH the mesh and the collision. That is the whole
 * reason this file exists -- "the stairs render one way and collide another"
 * is the bug it was written to make impossible -- and nothing below weakens
 * it for slabs, for stairs, or for anything that arrives later and says
 * nothing.
 *
 * But some shapes are not things you bump into. You walk THROUGH a torch in
 * Minecraft, and through a sign, and through a flower; vanilla gives all
 * three an empty collision shape while drawing them in full. So the opt-out
 * is not "this shape's boxes are different from its mesh" -- that is the
 * drift the invariant forbids -- it is "this shape has NO collision at all".
 * A shape either collides as exactly what it looks like, or it does not
 * collide. There is no third answer here and there should not be one.
 *
 * Declared per SHAPE KEY rather than per block id, so it is a fact about the
 * geometry (a torch is a torch) rather than a list blocks.js has to remember
 * to keep in step. blocks.js turns the keys into ids in the same loop that
 * builds shapeById, and hands them here.
 *
 * NOT non-solid: these blocks stay in `shapeById`, so blocks.js's
 * `blockTargetIdCheck` still lets the crosshair land on one and you can still
 * mine it. What they leave is the physics resolver and `shapeBoxesFor`, which
 * is also what dropped items sweep against -- an item that landed on top of a
 * torch would be resting on nothing.
 *
 * Signs are next and will be in this set for the same reason (docs/FUTURE.md
 * item 1). It is a capability of the file, not a torch's special case.
 */
export const PASS_THROUGH_SHAPES = new Set([
  'torch', 'torch_wall_north', 'torch_wall_south', 'torch_wall_east', 'torch_wall_west',
  /*
   * And signs, which is the second family to take this opt-out and the
   * reason the note above says "capability" rather than "torch". Vanilla
   * registers both sign blocks `.noCollission()` (1.21 `Blocks.java`, the
   * OAK_SIGN and OAK_WALL_SIGN rows), so a sign is walked through exactly
   * like a torch. Nothing in this file changed to accept them.
   */
  ...SIGN_FACINGS.map((f) => `sign_wall_${f}`),
  // Sixteen standing rotations, generated from the same constant the shapes
  // are, so a seventeenth would be in this set without anyone remembering to
  // add it -- which is the failure mode a hand-typed list of four had.
  ...Array.from({ length: SIGN_SEGMENTS }, (_, s) => signShapeKey(s)),
  /*
   * And paintings, the third family to take this opt-out. Vanilla's is not a
   * block at all, so there is no `.noCollission()` row to cite -- the
   * equivalent is `Entity.canBeCollidedWith` returning false, which neither
   * Painting nor HangingEntity nor BlockAttachedEntity overrides. You walk
   * through a painting in Minecraft; you walk through one here.
   */
  ...SIGN_FACINGS.map(paintingShapeKey),
  /*
   * And bamboo, the fourth family -- but for a DIFFERENT reason than the
   * three above, and the difference is worth the paragraph because the task
   * that asked for this block asserted the opposite.
   *
   * BAMBOO COLLIDES IN VANILLA. `BambooStalkBlock.java` (1.21.8):
   *
   *     private static final VoxelShape SHAPE_COLLISION = Block.column(3, 0, 16);
   *     protected VoxelShape getCollisionShape(...) {
   *       return SHAPE_COLLISION.move(blockState.getOffset(blockPos));
   *     }
   *
   * -- a 3x16x3 column, box(6.5, 0, 6.5, 9.5, 16, 9.5), which is the cane
   * exactly. Only `bamboo_sapling` is registered `.noCollission()`. Walking
   * into a bamboo stalk in Minecraft stops you, and getting stuck in a bamboo
   * jungle is a thing people complain about.
   *
   * It is opted out here anyway, and the `.move(getOffset(pos))` in that
   * snippet is why. Vanilla moves the collider WITH the jitter; this file
   * cannot, because the jitter lives in `rotation.translate`, which moves the
   * finished vertices and not the box list -- and the box list is what
   * installNonCubeCollision() collides against. The choice is therefore not
   * "collision or no collision", it is "no collision, or a 3-pixel post
   * standing up to 4 pixels from the cane you can see". This file exists to
   * stop exactly that drift, and blocks.js throws at registration rather than
   * let a rotated-or-moved shape collide at all.
   *
   * So: recorded as a deviation, not as vanilla. The day translate reaches
   * the box list, these twelve come out of this set and the sapling stays.
   */
  ...Array.from({ length: BAMBOO_VARIANTS }, (_, v) =>
    ['none', 'small', 'large'].map((l) => bambooShapeKey(v, l))).flat(),
  // The sapling is the one that IS vanilla: `Blocks.BAMBOO_SAPLING` carries
  // `.noCollission()` in the same properties chain as `.offsetType(XZ)`.
  BAMBOO_SAPLING_SHAPE,
  /* And the ground plants, every one `.noCollission()` in vanilla. */
  ...Object.values(PLANT_SHAPES),
])

/** Minecraft's player step height: any rise up to 0.6, so a slab or a half-block, never a full 1.0. */
const STEP_HEIGHT = 0.6

/*
 * Slop, in blocks. Big enough to swallow the float error in a player who has
 * been resting on y = 64.5 for a thousand ticks, small enough to be invisible.
 */
const EPS = 1e-4

/*
 * Cap on how far a single tick's sweep is allowed to scan. A player falling
 * the full height of the island tops out near two blocks per tick, so this is
 * pure insurance against a teleport turning one tick into a million voxel
 * reads.
 */
const MAX_SCAN = 32

const overlaps = (aMin, aMax, bMin, bMax) => aMin < bMax - EPS && aMax > bMin + EPS

/**
 * Every sub-box of every non-cube block intersecting a region, in noa's LOCAL
 * (origin-rebased) coordinates -- the same frame the physics bodies live in.
 */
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

/** Would the body, moved to this Y, be clear of every sub-box and of terrain? */
function fitsAt(noa, boxes, base, max, y) {
  const lo = [base[0], y, base[2]]
  const hi = [max[0], y + (max[1] - base[1]), max[2]]
  for (const b of boxes) {
    if (boxIntersectsBody(b, lo, hi)) return false
  }
  // Full cubes are still noa's, so ask noa -- and ask through the live
  // `testSolid`, so a spectator's noclip override is honoured here too.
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

/**
 * Would this body fit where its feet are if it were `height` tall?
 *
 * Vanilla's canPlayerFitWithinBlocksAndEntitiesWhen, which decides whether a
 * crouching player may stand up. It has to see slabs and stairs as well as
 * cubes, because a 1.5-block gap only exists under a slab.
 *
 * The box is deflated by EPS on every side: a body resting on a floor or
 * pressed against a wall touches it, and touching is not overlapping.
 */
export function bodyFitsHeight(noa, body, height) {
  const { base, max } = body.aabb
  const lo = [base[0] + EPS, base[1] + EPS, base[2] + EPS]
  const hi = [max[0] - EPS, base[1] + height - EPS, max[2] - EPS]
  // One voxel lower than the feet, like resolveBody, for boxes taller than 1.
  const from = [Math.floor(lo[0]), Math.floor(lo[1]) - 1, Math.floor(lo[2])]
  // A spectator's noclip swaps testSolid out, and shapes must not block one.
  const boxes = shapeLookup && noa.physics.testSolid === solidTestSeen
    ? collectBoxes(noa, shapeLookup, from, hi.map(Math.floor), []) : []
  return fitsAt(noa, boxes, lo, hi, lo[1])
}

/**
 * The top of the sub-box the body is standing on, or null.
 *
 * "Standing on" is a box whose top is exactly underfoot, which is the one
 * shape all three ways of getting there share: landing on it, being stepped
 * up onto it, and having simply not moved since last tick.
 */
function findSupport(boxes, base, max) {
  for (const b of boxes) {
    if (Math.abs(b[4] - base[1]) > EPS) continue
    if (!overlaps(base[0], max[0], b[0], b[3])) continue
    if (!overlaps(base[2], max[2], b[2], b[5])) continue
    return b[4]
  }
  return null
}

/**
 * Resolve one body against the sub-boxes, given where it was before noa moved
 * it. Mutates the body's AABB, velocity and resting flags exactly as
 * voxel-physics-engine's own collision pass would, and returns the height of
 * the sub-box it ends up standing on (or null).
 */
function resolveBody(noa, shapeById, body, prevBase, scratch) {
  const box = body.aabb
  const base = box.base, max = box.max

  /*
   * The -EPS on `lo` is load-bearing, not defensive rounding. A body standing
   * on a stair's upper step rests at a whole number, and the box holding it up
   * lives in the voxel BELOW that number -- so flooring the feet exactly would
   * scan from the voxel above its own support and conclude it was in mid-air.
   * The symptom was a player who climbed two steps and then refused the third.
   */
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
  // One voxel lower than the feet: a fence or wall collides 1.5 blocks tall,
  // so the box holding you up can live two voxels below your head.
  lo[1] -= 1
  const boxes = collectBoxes(noa, shapeById, lo, hi, scratch)
  if (boxes.length === 0) return null

  const shift = (axis, d) => { base[axis] += d; max[axis] += d }

  /*
   * 1. Vertical, SWEPT rather than by penetration depth.
   *
   * Penetration alone would let a fast fall tunnel straight through a slab:
   * at 50 blocks/sec a tick moves nearly two blocks and the half-block target
   * is simply never overlapped on any frame we look at. Comparing where the
   * feet WERE against where they are now catches the crossing regardless of
   * speed, which is the same thing voxel-aabb-sweep does for whole cubes.
   */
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

  /*
   * Grounded state has to be settled BEFORE the horizontal pass, because
   * that is what decides whether a step is climbed or walked into. It cannot
   * wait until the end: a body held up by the normal force below never moves
   * vertically at all, so neither branch above fires and `resting[1]` would
   * still read as airborne -- which is exactly the bug that made a player on
   * a slab refuse to step onto the stair in front of them.
   */
  if (findSupport(boxes, base, max) !== null) body.resting[1] = -1

  /*
   * 2. Horizontal, by penetration -- and this is where stairs are climbed.
   *
   * Horizontal speed is bounded by sprinting (5.6 blocks/sec, under a fifth of
   * a block per tick), so there is nothing to tunnel through and penetration
   * depth is both simpler and stabler than a second sweep.
   *
   * The loop runs a few times because resolving against one box can push the
   * body into another -- an inside corner of two stairs is the ordinary case.
   */
  for (let pass = 0; pass < 4; pass++) {
    let hit = null
    let worst = 0
    for (const b of boxes) {
      if (!boxIntersectsBody(b, base, max)) continue
      // Pick the deepest intrusion, so a graze never wins over a real wall.
      const depth = Math.min(max[0] - b[0], b[3] - base[0], max[2] - b[2], b[5] - base[2])
      if (depth > worst) { worst = depth; hit = b }
    }
    if (!hit) break

    // Step up, if this is a step and not a wall. Minecraft allows it whenever
    // the rise is within the step height; requiring `resting[1] < 0` as well
    // keeps a jump from being converted into a free climb mid-air.
    const rise = hit[4] - base[1]
    if (body.resting[1] < 0 && rise > EPS && rise <= STEP_HEIGHT &&
        fitsAt(noa, boxes, base, max, hit[4])) {
      shift(1, rise)
      continue
    }

    // Otherwise push out along whichever horizontal axis is least buried.
    // Four candidate escapes, signed: negative moves the body toward -axis.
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

  // 3. Asked again, because a step-up moved the body onto a different box.
  const support = findSupport(boxes, base, max)
  if (support !== null) body.resting[1] = -1
  return support
}

/*
 * STEPPING ONTO A FULL CUBE, from a feet height that is not a whole number.
 *
 * resolveBody climbs sub-boxes, and nothing climbed cubes, because from a
 * whole-number floor a cube is a 1.0 rise and that is a wall. Stand on a
 * slab and the next cube is only 0.5 above your feet -- the Bilibili stair
 * goes slab, block, slab, block -- and noa's sweep, which owns cubes, stopped
 * you dead at it. Vanilla's maxUpStep is 0.6 for every obstacle whatever
 * height the feet start at, so this is the cube half of the same rule.
 *
 * Done the way Entity.collide does it: only for a body that was on the
 * ground when the tick began and was blocked horizontally by it; move up
 * first (headroom over where you stand), then across the rest of the blocked
 * move (clear at the new height), and only if the move was actually blocked
 * at the old height. A 1.0 rise is never tried, because the only height
 * offered is the top of the voxel row the feet are in.
 *
 * `move` is the horizontal displacement the tick would have made had nothing
 * been in the way. Returns the new feet height, or null.
 */
function stepOntoCube(noa, shapeById, body, move, scratch) {
  const { base, max } = body.aabb
  const top = Math.floor(base[1] + EPS) + 1
  const rise = top - base[1]
  if (rise <= EPS || rise > STEP_HEIGHT) return null
  const blocked = [0, 2].filter(a => body.resting[a] !== 0 && move[a] !== 0 &&
    Math.sign(move[a]) === body.resting[a])
  if (blocked.length === 0) return null
  // Only the blocked axes are carried forward: noa already moved the others.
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
  // A real step: in the way at the feet, clear one rise up, room to rise into.
  if (fitsAt(noa, boxes, mBase, mMax, base[1] + EPS)) return null
  if (!fitsAt(noa, boxes, base, max, top)) return null
  if (!fitsAt(noa, boxes, mBase, mMax, top)) return null
  base[1] = top
  max[1] = top + (mMax[1] - mBase[1])
  for (const a of blocked) { base[a] += d[a]; max[a] += d[a] }
  return top
}

/**
 * The lateral friction noa would have derived from a tick of gravity.
 *
 * Copied from voxel-physics-engine's applyFrictionByAxis, because supplying
 * the normal force (see below) removes the very velocity change noa computes
 * standing friction from -- without this you would coast across a slab floor
 * like ice the moment you let go of the key.
 */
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
/*
 * The shape table, captured at install so other systems can ask about real
 * solidity rather than noa's boolean.
 *
 * noa's registry answers `getBlockSolidity(id)` with a boolean, and non-cube
 * blocks register as NOT solid so noa's own sweep leaves them alone. Anything
 * else doing its own collision -- dropped items, for one -- would otherwise
 * see a staircase as empty air and fall straight through it.
 */
let shapeLookup = []
/** The solidity test in force when nobody is noclipping. */
let solidTestSeen = null

/**
 * The sub-boxes a block id COLLIDES as: undefined for cubes, for air, and for
 * a pass-through shape, which is drawn and never bumped into.
 */
export const shapeBoxesFor = (id) => shapeLookup[id]

/* ------------------------------------------------------------------ *
 * The THIRD view of the one table: what the crosshair aims at.
 *
 * Collision has read these boxes since non-cube blocks landed; targeting did
 * not, and that is the entire bug src/targeting.js exists to close -- you
 * could break a slab by clicking the air above it, because noa's picker only
 * ever asked whether a voxel's id was targetable. Both halves read this file
 * now, which is the only arrangement in which they cannot disagree.
 *
 * WHICH IS ALSO WHAT VANILLA DOES, and it is worth knowing that vanilla has
 * THREE shapes per block, not two. `ClipContext.Block.OUTLINE` picks against
 * `getShape`, `COLLIDER` collides against `getCollisionShape`, and they are
 * different functions -- a torch is `noCollission()`, so its collision shape
 * is `Shapes.empty()` while its outline shape is a real box you must aim at.
 * Read in 1.21.8: `world/level/ClipContext.java` and
 * `world/level/block/state/BlockBehaviour.java`.
 *
 * So this view differs from the collision one in exactly two ways.
 *
 * 1. PASS-THROUGH SHAPES ARE IN IT. You walk through a torch and you still
 *    have to be able to mine one, so the collision view's holes are filled
 *    back in here. This is the distinction the PASS_THROUGH_SHAPES note
 *    above is about, and it is vanilla's `getShape` vs `getCollisionShape`
 *    split exactly: opting out of collision is not opting out of existing.
 *
 * 2. A ROTATED SHAPE DECLARES ITS OWN. A wall torch's boxes are the
 *    PRE-ROTATION post -- a 2/16 sliver pressed flat against the wall --
 *    because buildShapeMesh turns the finished vertices rather than the boxes
 *    (a box list cannot hold a rotation; that is what axis-aligned means).
 *    Aim at the torch you can SEE, leaning out into the room, and that sliver
 *    is not where you are pointing.
 *
 *    Vanilla has the same mismatch and does not solve it by deriving anything
 *    from the model: `WallTorchBlock` simply declares an AABB. That is what
 *    TARGET_BOXES below is. The rule is enforced rather than remembered --
 *    see the throw under the table.
 * ------------------------------------------------------------------ */

/*
 * Vanilla's own outline boxes, which are NOT the model and are deliberately
 * fatter than it. 1.21.8 `BaseTorchBlock.java` is
 *
 *     Block.column(4, 0, 10)   ==   box(6, 0, 6, 10, 10, 10)
 *
 * while the model is a 2-pixel post from [7,0,7] to [9,10,9]. Four pixels
 * wide to aim at, two pixels wide to look at: a torch you can actually click
 * across a room. Reproducing the model here instead would have been the
 * obvious thing and would have made torches HARDER to hit than vanilla.
 *
 * Keyed by shape key, in the same block-local 0..1 coordinates as SHAPE_BOXES.
 */
const TARGET_BOXES = {
  torch: [[6 / 16, 0, 6 / 16, 10 / 16, 10 / 16, 10 / 16]],
}

/*
 * 1.21.8 `WallTorchBlock.java`:
 *
 *     Shapes.rotateHorizontal(Block.boxZ(5, 3, 13, 11, 16))
 *
 * which expands for facing=north to box(5.5, 3, 11, 10.5, 13, 16): five
 * pixels wide, ten tall starting at y=3, and five DEEP measured inward from
 * the wall. That depth is the tilt's reach written down as a box.
 *
 * Derived from the FACINGS vector rather than from the facing's NAME, for the
 * same reason wallTorch() above is: this world's east is -x, so a table typed
 * out per name would be mirrored the moment anyone trusted it.
 */
for (const facing of Object.keys(FACINGS)) {
  const d = FACINGS[facing]
  const a = d[0] ? 0 : 2       // the axis the torch points along
  const s = d[a]               // and which way along it
  const p = a === 0 ? 2 : 0    // the other horizontal axis
  const wall = (1 - s) / 2     // 1 when it points -axis, 0 when it points +
  const lo = [0, 0, 0], hi = [0, 0, 0]
  // Five pixels inward from the wall, whichever wall that is.
  lo[a] = wall ? 11 / 16 : 0
  hi[a] = wall ? 1 : 5 / 16
  lo[1] = 3 / 16; hi[1] = 13 / 16
  lo[p] = 5.5 / 16; hi[p] = 10.5 / 16
  TARGET_BOXES[`torch_wall_${facing}`] = [[...lo, ...hi]]
}

/*
 * A sign's outline, which is a THIRD shape again -- not the model, and not
 * the same as a torch's relationship to its model either.
 *
 * 1.21 `SignBlock.java`:  SHAPE = Block.box(4, 0, 4, 12, 16, 12)
 *
 * Eight pixels square and the FULL height of the block, for a sign whose
 * board is one pixel and a third thick and whose post is one and a third
 * wide. So vanilla lets you aim at the column of air a sign stands in, which
 * is the only way a sign on the far side of a path is clickable at all.
 *
 * `WallSignBlock.java` declares its four instead, and they are NOT the
 * rendered board: y 4.5..12.5 against the board's 4 1/3..12 1/3, and two
 * pixels deep against the board's one and a third. A sixth of a pixel of
 * slack in vanilla's own numbers, transcribed rather than tidied.
 */
/*
 * ONE BOX FOR ALL SIXTEEN, and that is vanilla rather than a simplification.
 * `SignBlock.SHAPE` is a single constant with no `Shapes.rotateHorizontal`
 * around it, so a sign turned 22.5 degrees is aimed at through the same
 * axis-aligned column as an unturned one. This is the fact that made sixteen
 * rotations affordable at all -- see the section head above.
 */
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

/*
 * Bamboo's outline, and vanilla gives the plant THREE of them -- a fourth
 * distinct shape family after the torch's, the sign's and the painting's.
 *
 * `BambooStalkBlock.java` (1.21.8):
 *
 *     SHAPE_SMALL = Block.column(6, 0, 16);     // box( 5, 0,  5, 11, 16, 11)
 *     SHAPE_LARGE = Block.column(10, 0, 16);    // box( 3, 0,  3, 13, 16, 13)
 *     getShape(): LEAVES == LARGE ? SHAPE_LARGE : SHAPE_SMALL,
 *                 then .move(state.getOffset(pos))
 *
 * (`Block.column(d, e, f)` is `box(8 - d/2, e, 8 - d/2, 8 + d/2, f, 8 + d/2)`,
 * Block.java L173.) So the outline GROWS WITH THE LEAVES: a bare cane is
 * aimed at through a 6-pixel column, a leafy one through a 10-pixel column,
 * and neither is the 3-pixel cane you can see. That is the same bargain the
 * torch's 4-pixel outline over a 2-pixel post makes -- reproducing the model
 * here would give a thin stalk that is almost impossible to click across a
 * clearing, which is the specific thing worth checking by hand once a thicket
 * exists. src/targeting.js is what draws it.
 *
 * AND THE OFFSET MOVES IT, `.move(getOffset(pos))` in vanilla's own getShape.
 * Declared offset here rather than centred, because unlike collision there is
 * nothing stopping it: TARGET_BOXES is a separate declaration by design (see
 * the sign note above), so the outline can follow the mesh even though the
 * collider cannot.
 */
for (let v = 0; v < BAMBOO_VARIANTS; v++) {
  const [dx, dz] = BAMBOO_OFFSETS[v]
  for (const [leaves, w] of [['none', 6], ['small', 6], ['large', 10]]) {
    const h = w / 32
    TARGET_BOXES[bambooShapeKey(v, leaves)] =
      [[0.5 + dx - h, 0, 0.5 + dz - h, 0.5 + dx + h, 1, 0.5 + dz + h]]
  }
}
/*
 * `BambooSaplingBlock.java`:  SHAPE = Block.column(8, 0, 12)
 * = box(4, 0, 4, 12, 12, 12). Eight pixels square and TWELVE tall -- the one
 * outline in this file that stops short of the top of its cell, because a
 * sprout does.
 */
TARGET_BOXES[BAMBOO_SAPLING_SHAPE] = [[4 / 16, 0, 4 / 16, 12 / 16, 12 / 16, 12 / 16]]

/* The plants' outlines, from the vanilla block classes named at PLANT_SHAPES. */
TARGET_BOXES[PLANT_SHAPES.grass] = [[2 / 16, 0, 2 / 16, 14 / 16, 13 / 16, 14 / 16]]
TARGET_BOXES[PLANT_SHAPES.flower] = [[5 / 16, 0, 5 / 16, 11 / 16, 10 / 16, 11 / 16]]
TARGET_BOXES[PLANT_SHAPES.mushroom] = [[5 / 16, 0, 5 / 16, 11 / 16, 6 / 16, 11 / 16]]
TARGET_BOXES[PLANT_SHAPES.tall] = [[2 / 16, 0, 2 / 16, 14 / 16, 1, 14 / 16]]
TARGET_BOXES[PLANT_SHAPES.lilyPad] = [[1 / 16, 0, 1 / 16, 15 / 16, 1.5 / 16, 15 / 16]]

/*
 * The invariant, checked at load rather than remembered. A rotated shape's
 * box list describes a shape that is not where it is drawn, so targeting it
 * by that list would put the crosshair somewhere the player cannot see. The
 * next rotated shape to land in this file gets a stack trace instead of a
 * hitbox glued to a wall.
 */
/* ------------------------------------------------------------------ *
 * Blocks part 3: ladders, snow layers, pressure plates, buttons, fence
 * gates, trapdoors, rails and crops. Geometry from the 1.21.8 jar's
 * models/block (ladder, snow_height*, pressure_plate_up, button,
 * template_fence_gate(_open), template_trapdoor_*, rail_flat, crop) and
 * the matching blockstates.
 *
 * Boxes are written in vanilla pixels for facing SOUTH (+z here) and turned
 * with turnBox for the other three. Vanilla's x runs east and this world's
 * runs west (see FACINGS), so the numbers are mirrored in x; every shape in
 * this section is symmetric in x, so the mirror draws the same pixels.
 * ------------------------------------------------------------------ */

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
  // Per-face extras (slots, UV rotation, explicit UVs) follow their face round.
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

/*
 * LADDER. models/block/ladder.json is one plane at z = 15.2 for facing
 * north, i.e. 0.8 px off the wall it hangs on; LadderBlock's shape is the
 * 3 px slab against that wall (NORTH_AABB = box(0, 0, 13, 16, 16, 16)). The
 * plane is the mesh; the slab is collision and the outline. Facing south
 * hangs on the north wall, which is z = 0..3 in the south frame.
 */
export const ladderShapeKey = (facing) => `ladder_${facing}`
for (const f of SIGN_FACINGS) {
  SHAPE_BOXES[ladderShapeKey(f)] = [turnBox([0, 0, 0.8, 16, 16, 0.8], f)]
  COLLISION_BOXES[ladderShapeKey(f)] = [turnBox([0, 0, 0, 16, 16, 3], f)]
  TARGET_BOXES[ladderShapeKey(f)] = COLLISION_BOXES[ladderShapeKey(f)]
}

/*
 * SNOW LAYERS. snow_height<2n>.json: from [0,0,0] to [16,2n,16]; the
 * 8-layer state is the snow block model. SnowLayerBlock's collision is one
 * layer LOWER than the model (layers 1 has none), which is why you sink
 * into fresh snow.
 */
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
  // button_pressed.json: 1 px deep instead of 2.
  const pressed = face === 'wall' ? [5, 6, 0, 11, 10, 1]
    : face === 'floor' ? [5, 0, 6, 11, 1, 10] : [5, 15, 6, 11, 16, 10]
  SHAPE_BOXES[`${buttonShapeKey(face, f)}_pressed`] = [turnBox(pressed, f)]
}

/* pressure_plate_down.json: [1,0,1]..[15,0.5,15]. */
SHAPE_BOXES.pressure_plate_down = [[px(1), 0, px(1), px(15), px(0.5), px(15)]]

/*
 * FENCE GATES. template_fence_gate.json for facing south: two posts at the
 * ends (y 5..16), two inner posts and four rails, all in z 7..9. Open
 * (template_fence_gate_open.json) swings the two leaves to z 9..15, toward
 * the facing. FenceGateBlock's closed collision is 24 px tall across
 * z 6..10 and an open gate has none. The in_wall variant (3 px lower next
 * to a wall) is not modelled.
 */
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
  // template_fence_gate_wall(_open): the same model 3 px lower (in_wall);
  // FenceGateBlock keeps the full collision either way.
  const lower = (b) => { const t = turnBox(b, f); return [t[0], t[1] - px(3), t[2], t[3], t[4] - px(3), t[5]] }
  SHAPE_BOXES[`${gateShapeKey(f, false)}_wall`] = GATE_CLOSED.map(lower)
  SHAPE_BOXES[`${gateShapeKey(f, true)}_wall`] = GATE_OPEN.map(lower)
  COLLISION_BOXES[`${gateShapeKey(f, false)}_wall`] = COLLISION_BOXES[gateShapeKey(f, false)]
  COLLISION_BOXES[`${gateShapeKey(f, true)}_wall`] = []
}

/*
 * TRAPDOORS. template_trapdoor_bottom/top/open: a 3 px slab on the floor,
 * under the ceiling, or (open) against the wall OPPOSITE its facing
 * (oak_trapdoor.json: facing=north,open=true is the open model at y=0,
 * [0,0,13]..[16,16,16], the south side). 16 states: facing x half x open.
 */
export const TRAPDOOR_STATES = SIGN_FACINGS.flatMap(f =>
  ['bottom', 'top'].flatMap(h => [false, true].map(o => [f, h, o])))
export const trapdoorShapeKey = (f, half, open) => `trapdoor_${f}_${half}${open ? '_open' : ''}`
for (const [f, half, open] of TRAPDOOR_STATES) {
  SHAPE_BOXES[trapdoorShapeKey(f, half, open)] = open
    ? [turnBox([0, 0, 0, 16, 16, 3], f)]
    : [half === 'top' ? [0, px(13), 0, 1, 1, 1] : [0, 0, 0, 1, px(3), 1]]
}

/*
 * RAILS. rail_flat.json: one plane at y = 1 px, up and down faces. The
 * north_south state draws the texture as is; east_west is the same model at
 * y = 90, which here is a 90 degree turn of the up face's UVs. Slopes and
 * curves are not modelled. noCollission.
 */
SHAPE_BOXES.rail_north_south = [[0, px(1), 0, 1, px(1), 1]]
SHAPE_BOXES.rail_east_west = [[0, px(1), 0, 1, px(1), 1, null, { up: 90, down: 90 }]]
TARGET_BOXES.rail_north_south = [[0, 0, 0, 1, px(2), 1]]
TARGET_BOXES.rail_east_west = TARGET_BOXES.rail_north_south

/*
 * CROPS. crop.json: four planes at x = 4, x = 12, z = 4, z = 12 running
 * y -1..15, the hash-sign wheat silhouette. Built at y 0..16 so the UVs are
 * the whole sprite and dropped 1 px by the translate, as vanilla's -1 does.
 * CropBlock's outline grows with age (2 px per stage); one 0..8 px outline
 * per stage pair is close enough to aim at and is what TARGET_BOXES says.
 */
export const CROP_SHAPE = 'crop'
SHAPE_BOXES[CROP_SHAPE] = [
  [px(4), 0, 0, px(4), 1, 1], [px(12), 0, 0, px(12), 1, 1],
  [0, 0, px(4), 1, 1, px(4)], [0, 0, px(12), 1, 1, px(12)],
]
SHAPE_ROTATION[CROP_SHAPE] = { axis: 1, deg: 0, origin: [0.5, 0, 0.5], translate: [0, -px(1), 0] }
TARGET_BOXES[CROP_SHAPE] = [[0, 0, 0, 1, px(8), 1]]

/* FARMLAND. farmland.json: [0,0,0]..[16,15,16]; FarmBlock.SHAPE is the same box. */
SHAPE_BOXES.farmland = [[0, 0, 0, 1, px(15), 1]]

/* ------------------------------------------------------------------ *
 * Blocks part 4: doors, lanterns, levers. Read against the 1.21.8 jar's
 * models/block (door_bottom_left(_open), door_*_right(_open),
 * template_lantern, template_hanging_lantern, lever, lever_on) and the
 * blockstates (oak_door, lantern, lever).
 *
 * UNLIKE part 3 these boxes are written in THIS WORLD's frame (x 0 is the
 * east side, since +x is west), because a door is not symmetric in x: its
 * hinge side matters. turnBox is a true rotation in that frame.
 * ------------------------------------------------------------------ */

/*
 * DOORS. Every door model is one 3 px slab, [0,0,0]..[3,16,16], turned by
 * the blockstate. Worked through for facing south: closed sits on the
 * north edge (the side the player placed it from), open with a LEFT hinge
 * lies along the east side (the player's left looking south), open RIGHT
 * along the west side. DoorBlock's collision is the same slab.
 */
const DOOR_SHAPES = ['closed', 'open_left', 'open_right']
export const doorShapeKey = (facing, which) => `door_${facing}_${which}`
for (const f of SIGN_FACINGS) {
  const south = { closed: [0, 0, 0, 16, 16, 3], open_left: [0, 0, 0, 3, 16, 16], open_right: [13, 0, 0, 16, 16, 16] }
  for (const which of DOOR_SHAPES) SHAPE_BOXES[doorShapeKey(f, which)] = [turnBox(south[which], f)]
}

/*
 * LANTERNS. template_lantern: body [5,0,5]..[11,7,11], cap [6,7,6]..[10,9,10]
 * and two chain planes turned 45 degrees about y; the hanging model lifts
 * the body 1 px and runs the chain to the ceiling. Every face carries
 * vanilla's explicit `uv` (box[8]) because the lantern texture is a packed
 * sheet, not a picture of a side. LanternBlock's shape (collision and
 * outline) is the body and cap without the chain.
 */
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

/*
 * LEVERS. lever.json / lever_on.json: a cobblestone base [5,0,4]..[11,3,12]
 * and a handle [7,1,7]..[9,11,9] tilted 45 degrees about x through
 * [8,1,8], one way when off and the other when on. The blockstate turns the
 * pair onto walls (x=90) and ceilings (x=180); here each of the 12
 * positions is written out with the handle's own per-box rotation, since a
 * box list cannot hold a turned element. `facing` is the way the handle
 * leans when OFF (toward the facing; on leans away). No collision.
 */
export const LEVER_POSITIONS = [
  ...SIGN_FACINGS.map(f => ['wall', f]), ...SIGN_FACINGS.map(f => ['floor', f]),
  ...SIGN_FACINGS.map(f => ['ceiling', f]),
]
export const leverShapeKey = (face, facing, on) => `lever_${face}_${facing}${on ? '_on' : ''}`
const LEVER_HANDLE_UV = { ...lanternSides([7, 6, 9, 16]), up: [7, 6, 9, 8], down: [7, 6, 9, 8] }
const LEVER_HANDLE_SLOT = { up: 'lever', down: 'lever', north: 'lever', south: 'lever', east: 'lever', west: 'lever' }
/* [axis, sign] so that +45 * sign leans the handle's free end toward `dir`. */
const LEAN = {
  floor: { south: [0, 1], north: [0, -1], east: [2, 1], west: [2, -1] },
  ceiling: { south: [0, -1], north: [0, 1], east: [2, -1], west: [2, 1] },
  // On a wall the handle sticks out along the facing and leans up (off) or down.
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


/* ------------------------------------------------------------------ *
 * BLOCKS PART 6: hanging signs, banners, beds, chests and the rail shapes
 * flat rails left out. Vanilla draws the first four with block-entity
 * renderers (HangingSignRenderer, BannerRenderer, BedRenderer,
 * ChestRenderer); their ModelPart boxes are transcribed here as pixel boxes
 * in the south frame and turned with turnBox, like every part 3 shape.
 * Rails are models/block/rail_*.json and template_rail_raised_*.json.
 * ------------------------------------------------------------------ */

/** turnBox, plus a per-box rotation (box[9]) about y whose origin turns too. */
function turnRotated(box, facing, rot) {
  const out = turnBox(box, facing)
  while (out.length < 9) out.push(null)
  const [ox, , oz] = rot.origin
  const t = { south: [ox, oz], north: [1 - ox, 1 - oz], west: [oz, 1 - ox], east: [1 - oz, ox] }[facing]
  out[9] = { ...rot, origin: [t[0], rot.origin[1], t[1]] }
  return out
}

/*
 * HANGING SIGNS (HangingSignRenderer.createHangingSignLayer): board
 * box(-7,0,-1, 14,10,2), plank box(-8,-6,-2, 16,2,4) on the wall kind only,
 * and the normal chains, two 3x6 planes per side at x = +-5 crossed at
 * +-45 degrees. translate(0.5, 0.9375, 0.5) then (0, -0.3125, 0), y down:
 * the board runs y 0..10 px and the chains 10..16 (10..14 under a plank).
 * The `attached` ceiling kind swaps the normal chains for vChains, one 12x6
 * plane box(-6,-6,0, 12,6,0) in the board's own plane: x 2..14, y 10..16 px
 * once translated (drawn as the V it shows, see ATTACHED_HANGING_BOXES). It turns through all sixteen rotations about the cell
 * centre, as a standing sign does, so it is built facing south and rotated.
 */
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
    // CeilingHangingSignBlock SHAPE box(1,0,7,15,10,9) turned; wall adds the plank.
    TARGET_BOXES[key] = [turnBox(wall ? [0, 0, 6, 16, 16, 10] : [1, 0, 7, 15, 16, 9], f)]
    PASS_THROUGH_SHAPES.add(key)
  }
}

export const attachedHangingSignShapeKey = (segment) => `hanging_sign_attached_r${segment}`
/* The V: vanilla draws it as a texture on that 12x6 plane. With the chain
 * slot a plain iron face here, the plane is drawn as the V itself, two 3 px
 * strips from the top centre out to the board's corners (about 40 degrees
 * off vertical: 5 px across for 6 down), the normal chains' width. */
const ATTACHED_HANGING_BOXES = [
  turnBox([1, 0, 7, 15, 10, 9], 'south'),
  ...[40, -40].map(deg => turnRotated([6.5, 8, 8, 9.5, 16, 8, HANGING_SLOT], 'south',
    { axis: 2, deg, origin: [0.5, 1, 0.5] })),
]
for (let s = 0; s < SIGN_SEGMENTS; s++) {
  const key = attachedHangingSignShapeKey(s)
  SHAPE_BOXES[key] = ATTACHED_HANGING_BOXES
  SHAPE_ROTATION[key] = signRotation(s)
  /* CeilingHangingSignBlock.getShape: the board box (column(14, 2, 0, 10),
   * turned) on the four compass rotations, else the 10-wide full-height
   * column. The target boxes are not rotated with the mesh, so a compass
   * rotation names its own axis here. Segment 0 faces +z and 4 faces +x. */
  TARGET_BOXES[key] = s % 4 === 0
    ? [s % 8 === 0 ? [px(1), 0, px(7), px(15), px(10), px(9)] : [px(7), 0, px(1), px(9), px(10), px(15)]]
    : [[px(3), 0, px(3), px(13), 1, px(13)]]
  PASS_THROUGH_SHAPES.add(key)
}

/*
 * BANNERS (BannerRenderer / BannerModel): pole box(-1,-30,-1, 2,42,2), bar
 * box(-10,-32,-1, 20,2,2), flag box(-10,0,-2, 20,40,1) at y -32, all scaled
 * 2/3 with y and z flipped about the block centre. That makes the standing
 * pole 0..28 px, the bar 28..29.3 and the flag 2.7..29.3, in front (+z) of
 * the pole. A wall banner drops the pole and moves the rest to
 * (0.5, -0.1667 - 0.3125, 0.5 - 0.4375): the flag hangs 1.7..2.3 px off the
 * wall from 21.7 px down to -5 px, below its own cell, as in vanilla.
 * The flag's faces take the whole texture (explicit uv) because it is
 * taller than a block. The wind sway (flag xRot) is not modelled.
 */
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
  // BannerBlock SHAPE: box(4, 0, 4, 12, 16, 12).
  TARGET_BOXES[bannerShapeKey(s)] = [[px(4), 0, px(4), px(12), 1, px(12)]]
  PASS_THROUGH_SHAPES.add(bannerShapeKey(s))
}
for (const f of SIGN_FACINGS) {
  const key = wallBannerShapeKey(f)
  SHAPE_BOXES[key] = [
    [...turnBox(wallBannerBox(BANNER_GEOMETRY.bar), f), POLE_SLOT],
    turnBox([...wallBannerBox(BANNER_GEOMETRY.flag), null, null, FULL_UV], f),
  ]
  // WallBannerBlock SOUTH: box(0, 0, 0, 16, 12.5, 2).
  TARGET_BOXES[key] = [turnBox([0, 0, 0, 16, 12.5, 2], f)]
  PASS_THROUGH_SHAPES.add(key)
}

/*
 * BEDS (BedRenderer.createHeadLayer / createFootLayer): a 16x16x6 mattress
 * on 3 px legs, mattress top at 9 px; each half carries the two legs at its
 * own end. Facing is the way the head points, so in the south frame the
 * head half's legs sit at z 13..16 and the foot half's at z 0..3. The
 * pillow is the white band of the entity texture, drawn as a `pillow` slot
 * on the head's top. Collision is BedBlock's box(0,0,0,16,9,16) slab.
 */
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

/*
 * CHESTS (ChestModel): bottom box(1,0,1, 14,10,14), lid box(1,0,0, 14,5,14)
 * at (0,9,1), lock box(7,-2,14, 2,4,1) on the lid, in the south frame with
 * the front at +z: base 0..10 px, lid 9..14, lock 7..11 on the front face.
 * The lid and lock turn about the back top edge (y 9, z 1), front up, by
 * `stage` of CHEST_LID_DEGREES -- the lid animation is the block stepping
 * through these as ChestLidController's openness runs 0..1.
 * A double chest is two halves: the half whose partner is on the south
 * frame's +x side runs to x 16 and carries its half of the lock at 15..16;
 * the other mirrors it. Collision is ChestBlock's box(1,0,1,15,14,15),
 * widened to the partner's edge on a double.
 */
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

/*
 * RAIL SHAPES the flat pair left out. Ascending: template_rail_raised_ne /
 * _sw, one plane at y 9 turned 45 degrees about its centre with rescale, so
 * it runs from 1 px at the low end to 17 px at the high one (outline: half
 * a block, BaseRailBlock HALF_BLOCK_AABB). Curves: rail_curved.json with
 * texture rail_corner; vanilla's sprite joins south and east in a +x-east
 * frame, so here (x mirrored) it is mirrored with explicit uv and then
 * turned. Every one is noCollission.
 */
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

/**
 * The sub-boxes a block id is TARGETED as: undefined for anything that fills
 * its whole cell, which the picker treats as a plain voxel.
 */
export const targetShapeBoxesFor = (id) => targetLookup[id]

/**
 * @param {*} noa
 * @param {any[]} shapeById sparse array: block id -> boxes, or undefined
 * @param {Set<number>} passThrough ids whose shape is drawn but never collided
 */
export function installNonCubeCollision(noa, shapeById, passThrough = new Set(), collisionOverride = []) {
  /*
   * The collision view of the one table. Holes for the pass-through ids and
   * the SAME array instances for everyone else -- a copy of the boxes would
   * be a second place for a shape to live, which is the drift the whole file
   * is guarding against.
   */
  const collideById = shapeById.map((boxes, id) =>
    (passThrough.has(id) ? undefined : collisionOverride[id] ?? boxes))
  shapeLookup = collideById

  /*
   * The targeting view, built from the same array. Every id keeps its boxes
   * -- including the pass-through ones, which is the point -- unless its
   * shape declared a target box of its own.
   *
   * Joined by the boxes ARRAY INSTANCE rather than by shape key, which is
   * what lets this happen here with no help from blocks.js: shapeById stores
   * the very arrays SHAPE_BOXES holds, so identity is a free join that cannot
   * drift out of step with a renamed key.
   */
  const targetOf = new Map()
  for (const key of Object.keys(TARGET_BOXES)) targetOf.set(SHAPE_BOXES[key], TARGET_BOXES[key])
  targetLookup = shapeById.map((boxes) => targetOf.get(boxes) ?? boxes)
  installShapeTargeting(noa, targetShapeBoxesFor)
  const physics = noa.physics
  const originalTick = physics.tick.bind(physics)

  /*
   * physics.js's spectator noclip works by swapping `noa.physics.testSolid`
   * for one that says nothing is solid. That is the whole of noclip, and it
   * would leave a spectator stopped dead by a slab unless we notice. Comparing
   * against the function we captured is the cheapest honest test for "someone
   * else is driving solidity now".
   */
  const realSolidTest = physics.testSolid
  solidTestSeen = realSolidTest

  const prev = new WeakMap()
  /** body -> [grounded, vx, vz]: what the tick began with, for stepOntoCube. */
  const before = new WeakMap()
  /** body -> the sub-box top it was resting on at the end of the last tick. */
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
      /*
       * The horizontal velocity this tick will integrate to, captured now
       * because noa zeroes a blocked axis. It is not body.velocity alone:
       * pressed against a wall that axis is already 0, and what is pushing
       * you into the step is this tick's movement force.
       */
      let s = before.get(body)
      if (!s) before.set(body, s = [false, 0, 0])
      const m = body.mass > 0 ? body.mass : 1
      s[0] = body.resting[1] < 0
      s[1] = body.velocity[0] + body._forces[0] / m * (dt / 1000) + body._impulses[0] / m
      s[2] = body.velocity[2] + body._forces[2] / m * (dt / 1000) + body._impulses[2] / m

      /*
       * THE NORMAL FORCE, and the subtlest thing in this file.
       *
       * Correcting after the fact is not enough on its own. noa still runs a
       * full tick of gravity first, so a body standing on a slab dips ~0.035
       * blocks into the voxel below before we put it back -- and during that
       * dip noa's OWN cube sweep is running. Any solid block flush under the
       * surface you are standing on (the wall under a staircase, the stone
       * beside a top slab) is then a wall at ankle height, and you stop dead
       * against thin air. Measured: a player climbing a supported staircase
       * froze at exactly the voxel boundary, every time.
       *
       * So instead of letting the dip happen and fixing it, don't let it
       * happen: a body resting on a sub-box gets the upward force its support
       * is exerting on it, which is what a floor physically does and what noa
       * does implicitly for solid voxels. Net vertical acceleration is zero
       * and the body holds its exact height through the sweep.
       *
       * NOT applied when an upward impulse is pending, which is the tick a
       * jump launches. The jump impulse in physics.js is CALIBRATED against
       * one tick of gravity being applied at launch (see its comment);
       * cancelling gravity on that tick would quietly raise every jump apex
       * and break the parkour the whole world is designed around.
       */
      /*
       * Noclip drops the prop too. Without this a spectator who entered the
       * mode standing on a sub-box (the hub's centre column) kept that stale
       * support, had velocity[1] zeroed every tick, and Shift never took him
       * down. 10-gamemode "flies through solid terrain" pins it.
       */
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
          // Carry on at the speed you had, standing on the step. Holding the
          // new height as `support` props the body for one tick, so it cannot
          // dip back below the cube's top before it is over it.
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

/* ------------------------------------------------------------------ *
 * Placement orientation.
 *
 * Stairs and slabs are only worth having if placing one puts it the way you
 * meant. That decision belongs to the code that handles a right-click, which
 * is interact.js -- and interact.js has no concept of a block with variants
 * and isn't this change's to edit. So the rewrite happens at the other end,
 * in `noa.setBlock`, which is the single funnel every placement passes
 * through (interact.js -> authority.js -> main.js's world adapter -> here).
 *
 * The cost of doing it here rather than at the click: `/setblock` and `/fill`
 * go through the same funnel, so filling a region with stairs orients them all
 * to wherever you happen to be looking. That is odd but harmless, and only the
 * FAMILY'S CANONICAL ID is rewritten -- a specific variant passes through
 * untouched, so importing a real Minecraft build (which is the point of all
 * this) can address every state directly.
 * ------------------------------------------------------------------ */

const TWO_PI = Math.PI * 2

/*
 * Player heading -> cardinal direction. noa's forward is (sin h, 0, cos h),
 * so the quarter turns are +Z, +X, -Z, -X and the names are this world's:
 * south, west, north, east. See the FACINGS table above for why +X is west,
 * and change the two together or not at all.
 *
 * This is the same table as `FACING` in main.js and `FACINGS` in
 * debugScreen.js. Reported rather than merged: the three answer different
 * questions (which shape to place, who is facing where in the roster, what to
 * print on F3) and folding them into one export would couple a rendering
 * detail to a HUD string. They now at least AGREE, which they did not before.
 */
function headingToFacing(heading) {
  const h = ((heading % TWO_PI) + TWO_PI) % TWO_PI
  const octant = Math.round(h / (Math.PI / 2)) % 4
  return ['south', 'west', 'north', 'east'][octant]
}

/**
 * Which half a slab or stair lands in, from the face that was clicked and
 * where on it. Minecraft's rule exactly: the top face gives you a bottom
 * slab, the bottom face gives you a top slab, and a side face splits on
 * whether you clicked above or below its midpoint.
 */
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
  /*
   * Command writes skip the hook. Vanilla's /setblock and /fill parse a
   * BlockStateArgument, so `/fill ... oak_log` is axis=y and `stone_stairs`
   * is facing=north, half=bottom whatever the camera is doing; the canonical
   * id here IS that default state. A flag rather than a second entry point
   * because the other setBlock wrappers (attachment, signs) must still run.
   */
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
    // No target and not a command: a scripted placement. Face the way the
    // player is looking and put it in the bottom half.
    const normal = target ? target.normal : [0, 1, 0]
    // `_pickResult.position` is the precise hit point from the pick that
    // produced `targetedBlock` this tick -- the sub-voxel detail that
    // `targetedBlock` itself rounds away.
    const hitY = target ? noa._pickResult.position[1] : 0

    const heading = noa.camera.heading
    /* Where it is going and what is around it, for the blocks whose state
     * depends on neighbours at placement (hanging signs). Sneaking is
     * vanilla's isSecondaryUseActive. */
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

/* ------------------------------------------------------------------ *
 * Attachment: the blocks that need something to hold them up.
 *
 * THE FIRST NEIGHBOUR-DEPENDENT BEHAVIOUR IN THIS WORLD, and it is worth
 * being precise about how that differs from the fence problem at the bottom
 * of this file. A fence needs neighbour-dependent GEOMETRY -- what it looks
 * like changes when something is built next to it, which noa cannot express
 * because every voxel of an id shares one mesh. A torch needs
 * neighbour-dependent EXISTENCE: it looks the same forever and simply stops
 * being there when its wall goes. Nothing about the mesh changes, so nothing
 * about the engine's one-mesh-per-id rule is in the way.
 *
 * Vanilla calls this `canSurvive`, checks it on every neighbour update, and
 * on a false answer breaks the block and drops it. This is that, narrowed to
 * the one shape of support a torch has: ONE neighbour, at a fixed offset.
 * A sign on a wall is the same shape of rule and will reuse this; a sugar
 * cane that wants "water within one block" is not, and would want its own.
 *
 * IT DROPS, it does not vanish. That is the whole reason the break goes
 * through a callback instead of a bare `setBlock(0)`: the caller hands us the
 * authority's own break path, so the torch pops as an item exactly the way a
 * mined one does, honours creative's no-drops rule, and is announced to every
 * listener that cares. Writing air here would have been one line and would
 * have eaten the torch.
 *
 * IT ALSO VALIDATES PLACEMENT, and that was not extra code. The sweep runs
 * after every write, not only after a break, so a torch placed where nothing
 * can hold it is taken back off in the same breath -- which is what makes
 * "click a ceiling with a torch" behave when the placement seam has no way to
 * say no. One rule, both directions.
 *
 * WHAT COUNTS AS SUPPORT is noa's own solidity, which means a full cube. That
 * is narrower than vanilla, where a torch stands on a bottom slab's sturdy
 * top face; here a slab is registered non-solid (the whole reason this file
 * has a collision resolver at all) and a torch will not stay on one. Named
 * rather than hidden: the fix is a "does this shape fill the face I need"
 * question asked of SHAPE_BOXES, and it is not worth building until something
 * asks for it.
 * ------------------------------------------------------------------ */

/** The six neighbours, in the order the sweep visits them. */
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

  /** Is the block at these coordinates still held up? */
  const supported = (x, y, z) => {
    const id = noa.getBlock(x, y, z)
    // A rule (crop on farmland, cane by water) replaces "solid neighbour".
    const rule = rules.get(id)
    if (rule) return rule(get, x, y, z, (a, b, c) => solid(noa.getBlock(a, b, c)))
    const off = supportOffset.get(id)
    if (!off) return true
    return solid(noa.getBlock(x + off[0], y + off[1], z + off[2]))
  }

  /*
   * Re-entrancy is real and is not a hypothetical: `breakBlock` goes back
   * through the authority, which comes back through `noa.setBlock`, which is
   * this function. The guard keeps one sweep running at a time and lets the
   * inner write land without starting a second one -- the outer sweep has
   * not finished its six neighbours yet and will see the result anyway.
   */
  let sweeping = false

  noa.setBlock = (id, x, y, z) => {
    const result = originalSetBlock(id, x, y, z)
    if (sweeping) return result
    sweeping = true
    try {
      // The block just written (did we place a torch on nothing?) and then
      // the six around it (did we take something's wall away?).
      if (!supported(x, y, z)) breakBlock(x, y, z)
      for (const [dx, dy, dz] of NEIGHBOURS) {
        if (!supported(x + dx, y + dy, z + dz)) breakBlock(x + dx, y + dy, z + dz)
      }
      // A rule block popping can take the one above with it (a cane column
      // whose bottom goes): walk straight up while the next one fails too.
      // (The sweep above already took y + 1, so an air cell there is skipped.)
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

/* ------------------------------------------------------------------ *
 * Connections: fences, panes and bars pick their mask from their neighbours.
 *
 * `connectOf` maps block id -> { cls, base, accepts }: `base` is the mask-0
 * id of its material (mask m is base + m), `cls` the connection class it
 * belongs to, and `accepts` the classes it joins besides full cubes. After
 * every write, the written cell and its four horizontal neighbours are
 * re-masked, and a changed mask is written through the INNER setBlock so the
 * rewrite does not re-enter placement, attachment or drops. persistence.js
 * hooks setBlockID below all of this, so the new mask is saved.
 *
 * Vanilla's `isExceptionForConnection` keeps fences and panes off leaves,
 * barriers, pumpkins and melons even though those are full cubes; `exclude`
 * is that list as ids.
 * ------------------------------------------------------------------ */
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

/*
 * A wall's state from its neighbours and the block above (WallBlock
 * .updateShape, simplified to one tall flag; see the wall note by its
 * shapes). Post: kept unless the wall is a straight run (exactly north+south
 * or exactly east+west) with no wall post above it to carry up.
 */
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
    // A wall below reads this cell for its tall flag and its post. Walls are
    // re-checked top-down so a column of walls settles in one write.
    remask(x, y - 1, z)
    return result
  }
}

/* ------------------------------------------------------------------ *
 * Why there are no fences, walls, panes or bars here. (SUPERSEDED for
 * fences, panes and bars by the connection code above; walls still apply.)
 *
 * Those four connect to their neighbours, and a connection is different
 * GEOMETRY, not a different transform. noa draws every voxel of a block id as
 * a thin instance of one shared mesh: objectMesher's `onCustomMeshCreate` hook
 * hands you a TransformNode, so position, rotation and scale can vary per
 * voxel and vertices cannot. A fence post with two arms and a fence post with
 * three are not related by any transform.
 *
 * That leaves three ways out, and all three are a bigger project than this one:
 *
 *   - 16 block ids per fence material, one per connection bitmask, rebuilt on
 *     every neighbour change. The ids are affordable; the rewriting is not,
 *     because block ids are save data and a fence would change id whenever
 *     something was built next to it.
 *   - A parallel instanced-mesh system outside noa, driven by the registry's
 *     onSet/onUnset/onLoad/onUnload handlers. Workable, and it has to
 *     reimplement objectMesher's origin rebasing -- noa shifts every instance
 *     matrix when the player wanders 25 blocks from the origin and offers no
 *     hook to shift ours with them.
 *   - Ship them unconnected. A lone post looks like a stick and a lone pane
 *     looks like a pane; a run of either looks broken.
 *
 * Stairs and slabs need none of that, which is why they are what shipped.
 * ------------------------------------------------------------------ */
