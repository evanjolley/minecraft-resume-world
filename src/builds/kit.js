/*
 * SMALL PIECES SHARED BY CHAPTERS 4 AND 5: a labelled wall sign and a street
 * tree.
 *
 * Kept tiny and data-free on purpose. Each is the same few lines both
 * buildings would otherwise carry a copy of.
 */
import { setSignText } from '../signText.js'

/**
 * A wall sign, placed and labelled from one set of numbers.
 *
 * `facing` is the way the TEXT faces -- a sign on the north side of a wall
 * faces 'north' -- and in this engine 'west' is +x and 'east' is -x
 * (blockMeshes.js FACINGS). The block it hangs on is on the opposite side
 * and must be solid; setSignText derives its own handedness, so the words
 * are never mirrored.
 */
export function wallSign(s, x, y, z, facing, lines) {
  s.set(x, y, z, `oak_wall_sign_${facing}`)
  setSignText(...s.toWorld(x, y, z), lines)
}

/** A small street tree: a four-high trunk and a rounded crown. Needs two
 *  blocks of room on every side at y = 4. */
export function tree(s, x, z, { log = 'oak_log', leaves = 'oak_leaves' } = {}) {
  s.pillar(x, z, 0, 3, log)
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      s.set(x + dx, 4, z + dz, leaves)
      if (Math.abs(dx) + Math.abs(dz) < 2) s.set(x + dx, 5, z + dz, leaves)
    }
  }
  for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) s.set(x + dx, 4, z + dz, leaves)
}
