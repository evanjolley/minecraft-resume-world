// Preview-world plot layout as plain data with no imports: build files import Babylon by paths only vite resolves, so node cannot load them. `side` is the path side each build was designed for.
export const PREVIEW_WORLD = 'preview-chapters'
export const PREVIEW_SIZE = 256
export const PREVIEW_ORIGIN_X = 87
export const PREVIEW_ORIGIN_Z = 56
const PREVIEW_GROUND_Y = 136

export const PREVIEW_AT = {
  /* Hub-and-spoke POIs (src/builds/poi/), in their own local coordinates. */
  climb: { x0: 182, z0: 8, side: 'RIGHT' },
  bili: { x0: 108, z0: 100, side: 'RIGHT' },
}

export function previewWorldXYZ(id, x, y, z) {
  const p = PREVIEW_AT[id]
  return [p.x0 + x - PREVIEW_ORIGIN_X, PREVIEW_GROUND_Y + y, p.z0 + z - PREVIEW_ORIGIN_Z]
}
