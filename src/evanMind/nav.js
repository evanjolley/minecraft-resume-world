/*
 * NAVIGATION: A* over the voxel grid with Minecraft's movement rules.
 *
 * The same idea as Mindcraft's mineflayer-pathfinder and Baritone, at the size
 * this world needs. A node is a place a 2-tall body can BE with its feet at
 * (x, y, z): standing on something solid, or swimming in water. Edges are the
 * moves a player actually makes:
 *
 *   walk    level neighbour, 8 directions, no corner cutting
 *   up      one block up (a hop), needs headroom above where he stands
 *   drop    down 1-3 blocks onto ground (no fall damage), up to 6 into water
 *   swim    water to water, or climbing out of it onto a 1-block lip
 *   jump    a sprint-jump across a gap: 1-2 blocks level, 1 block up, or
 *           1-2 blocks with a 1-block drop. Cardinal only, clear air above.
 *
 * Pure functions of `solidAt` / `fluidAt` (integer block coordinates), so a
 * spec runs it on a hand-drawn grid with no engine. src/tour.js's findPath is
 * this with swimming and gap jumps switched off, which is what its tests pin.
 *
 * Rejected: a navmesh or baked road graph. Visitors mine and build, and the
 * hub-and-spoke rebuild moves every POI; A* over live voxels never goes stale.
 */

export const STEP_UP = 1
export const DROP_DOWN = 3
export const WATER_DROP = 6

/** Feet at y, solid floor, two blocks of dry air. */
export function standable(x, y, z, solidAt, fluidAt = () => false) {
  return solidAt(x, y - 1, z) && !fluidAt(x, y - 1, z)
    && !solidAt(x, y, z) && !solidAt(x, y + 1, z)
    && !fluidAt(x, y, z) && !fluidAt(x, y + 1, z)
}

/** Feet in water at y with no solid block in the body's two cells. */
export function swimmable(x, y, z, solidAt, fluidAt = () => false) {
  return fluidAt(x, y, z) && !solidAt(x, y, z) && !solidAt(x, y + 1, z)
}

class Heap {
  constructor() { this.a = [] }
  get size() { return this.a.length }
  push(n) {
    const a = this.a
    a.push(n)
    let i = a.length - 1
    while (i > 0) {
      const p = (i - 1) >> 1
      if (a[p].f <= a[i].f) break
      ;[a[p], a[i]] = [a[i], a[p]]
      i = p
    }
  }
  pop() {
    const a = this.a
    const top = a[0]
    const last = a.pop()
    if (a.length) {
      a[0] = last
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        const r = l + 1
        let m = i
        if (l < a.length && a[l].f < a[m].f) m = l
        if (r < a.length && a[r].f < a[m].f) m = r
        if (m === i) break
        ;[a[m], a[i]] = [a[i], a[m]]
        i = m
      }
    }
    return top
  }
}

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
const CARDINAL = DIRS.slice(0, 4)

/**
 * Where can a body that is at feet height y end up in column (x, z)?
 * Returns { y, move, water } or null. Level first, then up, then down.
 */
function arrive(x, y, z, solidAt, fluidAt, { swim, fromWater }) {
  if (standable(x, y, z, solidAt, fluidAt)) return { y, move: fromWater ? 'swim' : 'walk', water: false }
  if (swim && swimmable(x, y, z, solidAt, fluidAt)) return { y, move: 'swim', water: true }
  if (standable(x, y + 1, z, solidAt, fluidAt)) return { y: y + 1, move: 'up', water: false }
  if (swim && swimmable(x, y + 1, z, solidAt, fluidAt) && fromWater) return { y: y + 1, move: 'swim', water: true }
  const maxDrop = swim ? WATER_DROP : DROP_DOWN
  for (let d = 1; d <= maxDrop; d++) {
    if (solidAt(x, y - d + 1, z)) return null // a wall, not a ledge
    if (d <= DROP_DOWN && standable(x, y - d, z, solidAt, fluidAt)) {
      return { y: y - d, move: 'drop', water: false }
    }
    if (swim && swimmable(x, y - d, z, solidAt, fluidAt)) return { y: y - d, move: 'drop', water: true }
    if (fromWater && d >= 1) return null // swimming down is a swim edge, not a drop
  }
  return null
}

/**
 * Find a route from a feet position to a target column.
 *
 * @param {object} a
 * @param {number[]} a.from          [x, y, z] feet (floats fine)
 * @param {number[]} a.to            [x, z]
 * @param {Function} a.solidAt
 * @param {Function} [a.fluidAt]
 * @param {number} [a.radius]        arrive within this horizontal distance
 * @param {boolean} [a.swim]         allow water nodes (default true)
 * @param {boolean} [a.gaps]         allow sprint-jumps over gaps (default true)
 * @param {(x,y,z)=>number} [a.extraCost]  e.g. a penalty for standing in the player's way
 * @param {number} [a.maxNodes]
 * @returns {null | Array<{x:number,y:number,z:number,move:string,water:boolean}>} start excluded
 */
export function findRoute({
  from, to, solidAt, fluidAt = () => false, radius = 1.5,
  swim = true, gaps = true, extraCost = null, maxNodes = 120_000,
}) {
  const sx = Math.floor(from[0])
  const sz = Math.floor(from[2])
  const fy = Math.floor(from[1] + 0.1)
  const start = settle(sx, fy, sz, solidAt, fluidAt, swim)
  if (!start) return null
  const sy = start.y
  const [tx, tz] = to
  const h = (x, z) => Math.hypot(x + 0.5 - tx, z + 0.5 - tz)
  const key = (x, y, z) => `${x},${y},${z}`

  const open = new Heap()
  const best = new Map()
  const parent = new Map()
  const info = new Map()
  const startK = key(sx, sy, sz)
  best.set(startK, 0)
  info.set(startK, { x: sx, y: sy, z: sz, move: 'start', water: start.water })
  open.push({ x: sx, y: sy, z: sz, water: start.water, g: 0, f: h(sx, sz), k: startK })
  let expanded = 0

  const consider = (n, nx, ny, nz, move, water, step) => {
    let g = n.g + step
    if (extraCost) g += extraCost(nx, ny, nz) || 0
    const k = key(nx, ny, nz)
    if (g >= (best.get(k) ?? Infinity)) return
    best.set(k, g)
    parent.set(k, n.k)
    info.set(k, { x: nx, y: ny, z: nz, move, water })
    open.push({ x: nx, y: ny, z: nz, water, g, f: g + h(nx, nz), k })
  }

  while (open.size) {
    const n = open.pop()
    if (n.g > (best.get(n.k) ?? Infinity)) continue
    if (h(n.x, n.z) <= radius) return unwind(parent, info, n.k, startK)
    if (++expanded > maxNodes) return null

    for (const [dx, dz] of DIRS) {
      const nx = n.x + dx
      const nz = n.z + dz
      const a = arrive(nx, n.y, nz, solidAt, fluidAt, { swim, fromWater: n.water })
      if (!a) continue
      if (dx && dz) {
        const y = Math.max(n.y, a.y)
        if (solidAt(n.x + dx, y, n.z) || solidAt(n.x + dx, y + 1, n.z)
          || solidAt(n.x, y, n.z + dz) || solidAt(n.x, y + 1, n.z + dz)) continue
      }
      if (a.y > n.y && solidAt(n.x, n.y + 2, n.z)) continue // no room to hop
      const step = (dx && dz ? Math.SQRT2 : 1)
        + (a.y > n.y ? 0.6 : 0)
        + (a.y < n.y ? 0.3 * (n.y - a.y) : 0)
        + (a.water ? 1.5 : 0) // swimming is slow; prefer a dry route of similar length
      consider(n, nx, a.y, nz, a.move, a.water, step)
    }

    /* Gap jumps: only from dry ground, only straight, only over a real gap. */
    if (gaps && !n.water && !solidAt(n.x, n.y + 2, n.z)) {
      for (const [dx, dz] of CARDINAL) {
        const x1 = n.x + dx
        const z1 = n.z + dz
        /* Walkable next door means no jump is needed. */
        if (standable(x1, n.y, z1, solidAt, fluidAt)) continue
        /* A drop of at most 1 next door is also walkable: only jump real holes. */
        if (standable(x1, n.y - 1, z1, solidAt, fluidAt)) continue
        for (let k = 2; k <= 3; k++) {
          let clear = true
          for (let j = 1; j < k && clear; j++) {
            const cx = n.x + dx * j
            const cz = n.z + dz * j
            for (let yy = n.y; yy <= n.y + 2; yy++) if (solidAt(cx, yy, cz)) clear = false
          }
          if (!clear) break
          const lx = n.x + dx * k
          const lz = n.z + dz * k
          const options = k === 2 ? [0, 1, -1] : [0, -1]
          for (const dy of options) {
            const ly = n.y + dy
            if (dy > 0 && solidAt(lx, ly + 1, lz)) continue
            if (!standable(lx, ly, lz, solidAt, fluidAt)) continue
            /* Head clearance over the landing for the arc. */
            if (solidAt(lx, Math.max(ly, n.y) + 2, lz) && dy >= 0) continue
            consider(n, lx, ly, lz, 'jump', false, k + 2 + (dy > 0 ? 1 : 0))
            break
          }
        }
      }
    }
  }
  return null
}

/** Settle a start position onto the nearest node in its own column. */
function settle(x, y, z, solidAt, fluidAt, swim) {
  if (standable(x, y, z, solidAt, fluidAt)) return { y, water: false }
  if (swim && swimmable(x, y, z, solidAt, fluidAt)) return { y, water: true }
  if (standable(x, y + 1, z, solidAt, fluidAt)) return { y: y + 1, water: false }
  for (let d = 1; d <= DROP_DOWN; d++) {
    if (solidAt(x, y - d + 1, z)) return null
    if (standable(x, y - d, z, solidAt, fluidAt)) return { y: y - d, water: false }
    if (swim && swimmable(x, y - d, z, solidAt, fluidAt)) return { y: y - d, water: true }
  }
  return null
}

function unwind(parent, info, k, startK) {
  const out = []
  while (k && k !== startK) {
    out.push(info.get(k))
    k = parent.get(k)
  }
  return out.reverse()
}

/**
 * Nearest standable cell to a point, searching outward in rings. Used to turn
 * "somewhere near the player" or "a spot by that build" into a real node.
 */
export function nearestStandable(x, y, z, solidAt, fluidAt, { maxR = 6, dy = 4, accept = () => true } = {}) {
  const bx = Math.floor(x)
  const bz = Math.floor(z)
  const by = Math.floor(y)
  for (let r = 0; r <= maxR; r++) {
    let found = null
    let bestD = Infinity
    for (let ix = -r; ix <= r; ix++) {
      for (let iz = -r; iz <= r; iz++) {
        if (Math.max(Math.abs(ix), Math.abs(iz)) !== r) continue
        for (let oy = 0; oy <= dy; oy++) {
          for (const s of oy ? [1, -1] : [1]) {
            const yy = by + oy * s
            const cx = bx + ix
            const cz = bz + iz
            if (!standable(cx, yy, cz, solidAt, fluidAt) || !accept(cx, yy, cz)) continue
            const d = Math.hypot(cx + 0.5 - x, cz + 0.5 - z) + Math.abs(yy - y) * 0.5
            if (d < bestD) { bestD = d; found = [cx, yy, cz] }
          }
        }
      }
    }
    if (found) return found
  }
  return null
}
