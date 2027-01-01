// A* over voxels with Minecraft's moves: walk (8 dirs, no corner cutting), hop up 1, drop 1-3 (or 6 into water), swim, cardinal sprint-jump gaps.
// Pure functions of solidAt / fluidAt. tour.js's findPath is this without swimming and gaps.

const DROP_DOWN = 3
const WATER_DROP = 6

export function standable(x, y, z, solidAt, fluidAt = () => false) {
  return solidAt(x, y - 1, z) && !fluidAt(x, y - 1, z)
    && !solidAt(x, y, z) && !solidAt(x, y + 1, z)
    && !fluidAt(x, y, z) && !fluidAt(x, y + 1, z)
}

function swimmable(x, y, z, solidAt, fluidAt = () => false) {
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
export function findRoute(opts) {
  const run = searchRoute(opts)
  for (;;) {
    const r = run.next()
    if (r.done) return r.value
  }
}

// How many expansions between clock checks in findRouteAsync; each cost about 8 us in the Omaha probe.
const SLICE_NODES = 256

/**
 * findRoute, time-sliced: yields the main thread (a macrotask) whenever a
 * slice has run past sliceMs, so a long or hopeless search cannot freeze the
 * page. A full 120k-node search took about 0.9 s in one block before.
 *
 * @param {object} opts          findRoute's options
 * @param {number} [opts.sliceMs]
 * @param {AbortSignal} [opts.signal]  stops the search; resolves null
 * @returns {Promise<null | Array<{x:number,y:number,z:number,move:string,water:boolean}>>}
 */
export async function findRouteAsync({ sliceMs = 6, signal, ...opts }) {
  const run = searchRoute(opts)
  let t0 = performance.now()
  for (;;) {
    const r = run.next()
    if (r.done) return r.value
    if (performance.now() - t0 < sliceMs) continue
    await new Promise((res) => setTimeout(res, 0))
    if (signal?.aborted) return null
    t0 = performance.now()
  }
}

function* searchRoute({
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
    if (extraCost) g += extraCost(nx, ny, nz) ?? 0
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
    if (expanded % SLICE_NODES === 0) yield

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

    if (gaps && !n.water && !solidAt(n.x, n.y + 2, n.z)) {
      for (const [dx, dz] of CARDINAL) {
        const x1 = n.x + dx
        const z1 = n.z + dz
        if (standable(x1, n.y, z1, solidAt, fluidAt)) continue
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
