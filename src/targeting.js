// Sub-voxel targeting: the crosshair hits the block's shape boxes, not its cell, as vanilla BlockGetter.clip / VoxelShape.clip (1.21) does.
// A miss inside a cell keeps marching. Replaces noa._localPick, which feeds the crosshair, highlight, mining, placement and debug screen.
// Not a noa.pick() loop: that restarts the walk and can only return cell-face normals, which placement orientation reads.

const EPS = 1e-4

/**
 * Clip a ray against one axis-aligned box: the slab method.
 *
 * Returns false on a miss. On a hit, `out.t` is the distance along `dir` at
 * which the ray enters the box and `out.axis`/`out.sign` name the face it
 * entered through (`axis` -1 meaning the ray started INSIDE the box, which
 * has no entry face and so no normal).
 *
 * @param {number[]} origin ray start
 * @param {number[]} dir unit direction
 * @param {number[]} lo box min, absolute
 * @param {number[]} hi box max, absolute
 * @param {number} maxT how far along the ray still counts
 * @param {{t:number, axis:number, sign:number}} out written in place
 */
function clipBox(origin, dir, lo, hi, maxT, out) {
  let tmin = 0, tmax = maxT
  let axis = -1, sign = 0

  for (let i = 0; i < 3; i++) {
    const d = dir[i]
    if (d > -1e-12 && d < 1e-12) {
      if (origin[i] < lo[i] || origin[i] > hi[i]) return false
      continue
    }
    const inv = 1 / d
    let near = (lo[i] - origin[i]) * inv
    let far = (hi[i] - origin[i]) * inv
    let s = -1
    if (near > far) { const t = near; near = far; far = t; s = 1 }
    if (near > tmin) { tmin = near; axis = i; sign = s }
    if (far < tmax) tmax = far
    if (tmin > tmax) return false
  }

  out.t = tmin
  out.axis = axis
  out.sign = sign
  return true
}

/**
 * Replace noa's voxel picker with one that tests each candidate voxel's real
 * shape boxes and keeps marching when the ray misses them.
 *
 * @param {*} noa
 * @param {(id:number) => number[][] | undefined} boxesFor block id -> the
 *        boxes it is TARGETED as, in block-local 0..1 coords, or undefined
 *        for anything that fills its cell.
 */
export function installShapeTargeting(noa, boxesFor) {
  const origin = [0, 0, 0]
  const dir = [0, 0, 0]
  const lo = [0, 0, 0]
  const hi = [0, 0, 0]
  const cell = [0, 0, 0]
  const clip = { t: 0, axis: -1, sign: 0 }
  // Only the camera's own pick writes noa._pickResult; placement reads its sub-voxel position. Other picks (noa's shadow component) get scratch.
  const ownResult = { _localPosition: [0, 0, 0], position: [0, 0, 0], normal: [0, 0, 0] }

  noa._localPick = (pos = null, dirIn = null, dist = -1, blockTestFunction = null) => {
    if (dist === 0) return null
    const testFn = blockTestFunction || noa.registry.getBlockSolidity
    const src = pos || noa.camera._localGetTargetPosition()
    const raw = dirIn || noa.camera.getDirection()
    if (!dist || dist < 0) dist = noa.blockTestDistance

    const len = Math.hypot(raw[0], raw[1], raw[2])
    if (!len) return null
    for (let i = 0; i < 3; i++) {
      origin[i] = src[i]
      dir[i] = raw[i] / len
    }

    // Amanatides & Woo traversal, as fast-voxel-raycast. A zero component yields Infinity, with no branch needed.
    let vx = Math.floor(origin[0]), vy = Math.floor(origin[1]), vz = Math.floor(origin[2])
    const stepX = Math.sign(dir[0]), stepY = Math.sign(dir[1]), stepZ = Math.sign(dir[2])
    const tDeltaX = Math.abs(1 / dir[0]), tDeltaY = Math.abs(1 / dir[1]), tDeltaZ = Math.abs(1 / dir[2])
    let tMaxX = boundary(origin[0], vx, dir[0])
    let tMaxY = boundary(origin[1], vy, dir[1])
    let tMaxZ = boundary(origin[2], vz, dir[2])

    const off = noa.worldOriginOffset
    const world = noa.world

    let tEntry = 0
    let entryAxis = -1, entrySign = 0

    let bestT = Infinity, bestAxis = -1, bestSign = 0
    let found = false

    while (tEntry <= dist) {
      // Shape boxes can stick out of their cell (a wall torch), so keep the best hit until the next cell starts beyond it.
      if (found && tEntry > bestT) break

      const id = world.getBlockID(vx + off[0], vy + off[1], vz + off[2])
      if (testFn(id)) {
        const boxes = boxesFor(id)
        if (!boxes) {
          if (tEntry < bestT) {
            bestT = tEntry; bestAxis = entryAxis; bestSign = entrySign
            cell[0] = vx; cell[1] = vy; cell[2] = vz
            found = true
          }
        } else {
          for (const b of boxes) {
            lo[0] = vx + b[0]; lo[1] = vy + b[1]; lo[2] = vz + b[2]
            hi[0] = vx + b[3]; hi[1] = vy + b[4]; hi[2] = vz + b[5]
            if (!clipBox(origin, dir, lo, hi, dist, clip)) continue
            if (clip.t >= bestT) continue
            bestT = clip.t; bestAxis = clip.axis; bestSign = clip.sign
            cell[0] = vx; cell[1] = vy; cell[2] = vz
            found = true
          }
        }
      }

      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        vx += stepX; tEntry = tMaxX; tMaxX += tDeltaX
        entryAxis = 0; entrySign = -stepX
      } else if (tMaxY < tMaxZ) {
        vy += stepY; tEntry = tMaxY; tMaxY += tDeltaY
        entryAxis = 1; entrySign = -stepY
      } else {
        vz += stepZ; tEntry = tMaxZ; tMaxZ += tDeltaZ
        entryAxis = 2; entrySign = -stepZ
      }
    }

    if (!found) return null

    const result = (pos || dirIn) ? ownResult : noa._pickResult
    const rpos = result._localPosition
    const rnorm = result.normal
    rnorm[0] = 0; rnorm[1] = 0; rnorm[2] = 0
    if (bestAxis >= 0) rnorm[bestAxis] = bestSign

    // noa's updateBlockTargets floors position to get adjacent, then subtracts the normal. So the struck axis is pushed to the centre of the
    // neighbouring cell, and the other two keep the sub-voxel hit, clamped into the cell (placement reads it for slab halves).
    for (let i = 0; i < 3; i++) {
      const p = origin[i] + dir[i] * bestT
      rpos[i] = Math.min(Math.max(p, cell[i] + EPS), cell[i] + 1 - EPS)
    }
    if (bestAxis >= 0) rpos[bestAxis] = cell[bestAxis] + bestSign + 0.5

    noa.localToGlobal(rpos, result.position)
    return result
  }
}

function boundary(p, v, d) {
  if (d > 0) return (v + 1 - p) / d
  if (d < 0) return (p - v) / -d
  return Infinity
}
