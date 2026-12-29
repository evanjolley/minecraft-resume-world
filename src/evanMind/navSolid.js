import { shapeBoxesFor, SHAPE_BOXES } from '../blockMeshes.js'

/*
 * WHAT BLOCKS HIM, for A* (nav.js) and the motor.
 *
 * The registry's solidity is noa's, and every non-cube block (slabs, stairs,
 * fences, glass panes, walls, doors, gates) is registered `solid: false`
 * because blockMeshes.js resolves their collision itself. Read straight, that
 * made all of them AIR to his pathfinder: he planned through a fence or a
 * pane, the physics stopped him against it, and he stood pushing into the
 * glass until the motor gave up. So a non-cube block is classified here from
 * the same collision boxes the physics uses:
 *
 *   low      nothing above 0.6 (slab, carpet, snow): stepped over, so air
 *   blocks   a body 0.6 wide cannot fit past what is above 0.6 (pane, fence,
 *            wall, a closed door or gate): solid
 *   tall     anything above 1.0 (fence, wall, closed gate, 1.5 high): the
 *            cell above counts as solid too, so he neither plans to stand on
 *            top of it nor to hop over it
 *
 * Doors and gates are told apart by state, not by geometry: a closed door is
 * a thin slab at one edge, which leaves room in the CELL, and the grid cannot
 * say that it is the edge you cannot cross.
 *
 * Rejected: making the shapes solid in the registry. noa's swept collision
 * would then treat a slab as a full cube, which is exactly what blockMeshes.js
 * exists to avoid.
 */

const BODY_WIDTH = 0.6
const STEP = 0.6

const keyOf = new Map()
const keys = () => {
  if (!keyOf.size) for (const k of Object.keys(SHAPE_BOXES)) keyOf.set(SHAPE_BOXES[k], k)
  return keyOf
}

/** The widest free gap in [0, 1] left by intervals [a, b]. */
function widestGap(intervals) {
  intervals.sort((p, q) => p[0] - q[0])
  let at = 0
  let best = 0
  for (const [a, b] of intervals) {
    best = Math.max(best, a - at)
    at = Math.max(at, b)
  }
  return Math.max(best, 1 - at)
}

/** { blocks, tall } for a list of collision boxes [x0,y0,z0,x1,y1,z1]. */
export function classifyBoxes(boxes, key = '') {
  if (!boxes?.length) return { blocks: false, tall: false }
  const high = boxes.filter((b) => b[4] > STEP)
  const tall = boxes.some((b) => b[4] > 1.001)
  if (!high.length) return { blocks: false, tall: false }
  if (/^door_.*_closed$/.test(key) || /^fence_gate_.*_closed/.test(key)) return { blocks: true, tall }
  if (/^door_/.test(key) || /^fence_gate_.*_open/.test(key)) return { blocks: false, tall: false }
  const gapX = widestGap(high.map((b) => [b[0], b[3]]))
  const gapZ = widestGap(high.map((b) => [b[2], b[5]]))
  return { blocks: gapX < BODY_WIDTH && gapZ < BODY_WIDTH, tall }
}

/**
 * @param {object} a
 * @param {(x:number,y:number,z:number)=>number} a.blockAt   block id
 * @param {(id:number)=>boolean} a.isSolid                   the registry's answer
 * @param {(id:number)=>Array|undefined} [a.boxesOf]         collision boxes
 * @returns {(x:number,y:number,z:number)=>boolean}
 */
export function navSolidAt({ blockAt, isSolid, boxesOf = shapeBoxesFor }) {
  const byId = new Map()
  const cls = (id) => {
    let c = byId.get(id)
    if (!c) {
      if (id === 0) c = { blocks: false, tall: false }
      else if (isSolid(id)) c = { blocks: true, tall: false }
      else {
        const boxes = boxesOf(id)
        c = classifyBoxes(boxes, keys().get(boxes) ?? '')
        /* No boxes may mean "not installed yet": ask again next time. */
        if (!boxes) return c
      }
      byId.set(id, c)
    }
    return c
  }
  return (x, y, z) => cls(blockAt(x, y, z)).blocks || cls(blockAt(x, y - 1, z)).tall
}
