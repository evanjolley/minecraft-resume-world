// Bodies (entities with a physics component) in a world-space box. Items are excluded, like vanilla.

// From `position`, the global bottom-centre in world coordinates. body.aabb and _extents are in the rebased frame.
export function entityBox(noa, entity) {
  const p = noa.ents.getPositionData(entity)
  if (!p?.position) return null
  const hw = p.width / 2
  const [x, y, z] = p.position
  return {
    min: [x - hw, y, z - hw],
    max: [x + hw, y + p.height, z + hw],
  }
}

// Strict, so touching boxes do not overlap (you may build where you stand on top).
const overlaps = (a, b) =>
  a.min[0] < b.max[0] && a.max[0] > b.min[0] &&
  a.min[1] < b.max[1] && a.max[1] > b.min[1] &&
  a.min[2] < b.max[2] && a.max[2] > b.min[2]

export const everyBody = (noa) =>
  noa.ents.getStatesList(noa.ents.names.physics).map((s) => s.__id)

/**
 * @param {[number,number,number]} min  inclusive corner, world coordinates
 * @param {[number,number,number]} max  exclusive corner, world coordinates
 * @returns {number[]} entity ids
 */
export function entitiesInBox(noa, min, max) {
  const box = { min, max }
  const hits = []
  for (const id of everyBody(noa)) {
    const other = entityBox(noa, id)
    if (other && overlaps(other, box)) hits.push(id)
  }
  return hits
}

