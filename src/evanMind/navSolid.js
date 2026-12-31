import { shapeBoxesFor, SHAPE_BOXES } from '../blockMeshes.js'

// Non-cube blocks are solid:false in the registry, so classify them from their collision boxes for A*:
// nothing above 0.6 is air; a gap under 0.6 wide is solid; anything above 1.0 makes the cell above solid too.

const BODY_WIDTH = 0.6
const STEP = 0.6

const keyOf = new Map()
const keys = () => {
  if (!keyOf.size) for (const k of Object.keys(SHAPE_BOXES)) keyOf.set(SHAPE_BOXES[k], k)
  return keyOf
}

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

function classifyBoxes(boxes, key = '') {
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
