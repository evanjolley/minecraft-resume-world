import { CreateLineSystem } from '@babylonjs/core/Meshes/Builders/linesBuilder'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { targetShapeBoxesFor } from './blockMeshes.js'
import { isPaintingId, paintingNormal } from './blocks.js'
import { paintingAt, viewerRight } from './paintingArt.js'

// Selection outline: a wireframe of the block's shape, as LevelRenderer.renderHitOutline draws (RGBA 0,0,0,0.4).
// Departures: each box draws its own 12 edges (vanilla suppresses flush seams); the line is opaque because a
// 1 px line at 0.4 vanishes here; z-fighting is avoided by moving the origin toward the camera by
// distance/4096 (vanilla's VIEW_OFFSET_Z_LAYERING) instead of inflating the box.

/** Vanilla is 0.4, which is invisible on a 1 px line. */
const OUTLINE_ALPHA = 1

const VIEW_OFFSET = 1 / 4096

const FULL_CUBE = [[0, 0, 0, 1, 1, 1]]

// A painting is outlined as one rectangle from its anchor cell (bottom-left as seen), since breaking any cell
// removes the whole painting. `right` and the normal come from paintingArt.js, not from the facing name.
const paintingOutline = (id, position) => {
  if (!isPaintingId(id)) return null
  const p = paintingAt(position[0], position[1], position[2])
  // A painting block with no art is a bare frame, one cell.
  if (!p) return null

  const right = viewerRight(paintingNormal(id))
  const cell = (targetShapeBoxesFor(id) ?? FULL_CUBE)[0]
  const box = [...cell]

  const r = right[0] ? 0 : 2
  if (right[r] > 0) box[r + 3] += p.w - 1
  else box[r] -= p.w - 1
  box[4] += p.h - 1

  const [ax, ay, az] = p.anchor.split(',').map(Number)
  return { key: `${id}:${p.w}x${p.h}`, boxes: [box], origin: [ax, ay, az] }
}

export function installHighlightStyle(noa) {
  // Removing noa's own highlight listener means its plane is never created.
  noa.off('targetBlockChanged', noa.defaultBlockHighlightFunction)

  let mesh = null
  /** Cache key for `mesh`: block id, or id plus size for a painting. */
  let builtFor = null
  const local = [0, 0, 0]

  // Rebuilt only when the shape changes; moving targets just move the mesh.
  const build = (key, boxes) => {
    if (mesh) mesh.dispose()
    const lines = []
    for (const [x0, y0, z0, x1, y1, z1] of boxes) {
      const v = (x, y, z) => new Vector3(x, y, z)
      for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
        lines.push([v(x, y0, z), v(x, y1, z)])
      }
      for (const y of [y0, y1]) {
        lines.push([v(x0, y, z0), v(x1, y, z0), v(x1, y, z1), v(x0, y, z1), v(x0, y, z0)])
      }
    }
    mesh = CreateLineSystem('block-highlight', { lines }, noa.rendering.getScene())
    mesh.color = new Color3(0, 0, 0)
    mesh.alpha = OUTLINE_ALPHA
    // Never pickable, or it would block the ray to the block it outlines.
    mesh.isPickable = false
    // Vertices are block-local 0..1; the mesh is moved each frame.
    noa.rendering.addMeshToScene(mesh, false, [0, 0, 0])
    builtFor = key
  }

  // beforeRender, not tick, or the outline lags a frame on fast turns.
  noa.on('beforeRender', () => {
    const target = noa.targetedBlock
    if (!target) {
      if (mesh) mesh.setEnabled(false)
      return
    }
    // For a painting, the anchor differs from target.position.
    const painting = paintingOutline(target.blockID, target.position)
    const key = painting ? painting.key : String(target.blockID)
    if (key !== builtFor) {
      build(key, painting ? painting.boxes : (targetShapeBoxesFor(target.blockID) ?? FULL_CUBE))
    }

    noa.globalToLocal(painting ? painting.origin : target.position, null, local)
    // VIEW_OFFSET toward the camera, see the header.
    const eye = noa.camera._localGetPosition()
    mesh.position.copyFromFloats(
      local[0] + (eye[0] - local[0]) * VIEW_OFFSET,
      local[1] + (eye[1] - local[1]) * VIEW_OFFSET,
      local[2] + (eye[2] - local[2]) * VIEW_OFFSET,
    )
    mesh.setEnabled(true)
  })
}
