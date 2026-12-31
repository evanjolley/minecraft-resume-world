import { findRoute } from './nav.js'

// Follows a route node by node and emits npc.js driver controls. Stuck recovery escalates: hop, replan,
// sidestep, give up (as Baritone and mineflayer-pathfinder do).

const NODE_REACHED = 0.4
const STALL_HOP_S = 0.7
const STALL_REPLAN_S = 1.6
const MAX_REPLANS = 3
const SIDESTEP_S = 0.5

// The visitor has no collision with him (noa gives collideEntities only to the player), so he stops and
// waits for a visitor in the way. Adding collideEntities would let the visitor shove him into walls.
const IN_WAY_AHEAD = 3 // route nodes checked ahead of him
const IN_WAY_NODE = 0.95 // visitor this close to a node blocks it
const IN_WAY_NEAR = 2.2 // ...and only once he is this close to the visitor
const REROUTE_AFTER_S = 0.6
const ARRIVE_AT_VISITOR = 1.3
const BLOCKED_GIVE_UP_S = 10
// Steep but finite, so a lone doorway still plans.
const visitorCost = (v) => (x, y, z) => (Math.hypot(x + 0.5 - v[0], z + 0.5 - v[2]) < IN_WAY_NODE + 0.3 ? 40 : 0)

export function createMotor({ npc, solidAt, fluidAt, maxNodes = 30_000, random = Math.random, visitor = () => npc.visitorPosition ?? null }) {
  let job = null

  const finish = (result) => {
    const j = job
    job = null
    j?.resolve(result)
  }

  function go(target, { radius = 1, sprint = false, extraCost = null } = {}) {
    if (job) finish({ arrived: false, reason: 'replaced' })
    return new Promise((resolve) => {
      job = {
        target: [target[0], target[target.length === 3 ? 2 : 1]],
        radius, sprint, extraCost, resolve,
        route: null, i: 0, best: Infinity, stalled: 0, replans: 0, sidestep: 0, sideHeading: 0,
        waited: 0, rerouted: false,
      }
      if (!plan()) finish({ arrived: false, reason: 'no route' })
    })
  }

  function plan(avoid = null) {
    const j = job
    const from = npc.position
    const here = Math.hypot(from[0] - j.target[0], from[2] - j.target[1])
    if (here <= j.radius) { j.route = []; return true }
    const base = j.extraCost
    const extraCost = avoid ? (base ? (x, y, z) => (base(x, y, z) || 0) + avoid(x, y, z) : avoid) : base
    const route = findRoute({
      from, to: j.target, solidAt, fluidAt, radius: j.radius, extraCost, maxNodes,
    })
    if (!route) return false
    j.route = route
    j.i = 0
    j.best = Infinity
    j.stalled = 0
    return true
  }

  function stop() {
    if (job) finish({ arrived: false, reason: 'stopped' })
  }

  function inTheWay(p) {
    const v = visitor()
    if (!v || Math.abs(v[1] - p[1]) > 2) return null
    const vx = v[0] - p[0]
    const vz = v[2] - p[2]
    const dv = Math.hypot(vx, vz)
    if (dv > IN_WAY_NEAR || dv < 0.5) return null
    const route = job.route
    for (let k = job.i; k < Math.min(route.length, job.i + IN_WAY_AHEAD); k++) {
      const nx = route[k].x + 0.5 - p[0]
      const nz = route[k].z + 0.5 - p[2]
      if (Math.hypot(nx - vx, nz - vz) < IN_WAY_NODE && nx * vx + nz * vz > 0) return v
    }
    return null
  }

  function tick(secs) {
    const j = job
    if (!j) return null
    const p = npc.position
    const finalD = Math.hypot(p[0] - j.target[0], p[2] - j.target[1])
    if (finalD <= j.radius && npc.onGround !== false) {
      finish({ arrived: true })
      return null
    }
    const route = j.route
    while (j.i < route.length) {
      const n = route[j.i]
      const d = Math.hypot(p[0] - (n.x + 0.5), p[2] - (n.z + 0.5))
      const dy = Math.abs(p[1] - n.y)
      if (d < NODE_REACHED && (dy < 0.9 || n.water)) { j.i++; j.best = Infinity; j.stalled = 0 } else break
    }
    if (j.i >= route.length) {
      if (finalD <= j.radius + 0.6) { finish({ arrived: true }); return null }
      if (!plan()) { finish({ arrived: false, reason: 'no route' }); return null }
      return { running: false }
    }

    // Waiting does not count as a stall, so no hop or sidestep.
    const v = inTheWay(p)
    const atVisitor = v && Math.hypot(v[0] - j.target[0], v[2] - j.target[1]) < j.radius + 1.5
    if (atVisitor && Math.hypot(v[0] - p[0], v[2] - p[2]) < ARRIVE_AT_VISITOR) {
      finish({ arrived: true })
      return null
    }
    if (v && !atVisitor) {
      j.waited += secs
      j.stalled = 0
      j.best = Infinity
      if (j.waited > BLOCKED_GIVE_UP_S) { finish({ arrived: false, reason: 'the visitor is in the way' }); return null }
      if (!j.rerouted && j.waited > REROUTE_AFTER_S) {
        j.rerouted = true
        plan(visitorCost(v)) // no route keeps the old one: he waits on it
      }
      return { heading: Math.atan2(v[0] - p[0], v[2] - p[2]), running: false }
    }
    if (j.waited > 0) { j.waited = 0; j.rerouted = false }

    const n = route[j.i]
    const prev = j.i > 0 ? route[j.i - 1] : { x: Math.floor(p[0]), y: Math.floor(p[1] + 0.1), z: Math.floor(p[2]) }
    const cx = n.x + 0.5
    const cz = n.z + 0.5
    const d = Math.hypot(cx - p[0], cz - p[2])
    let heading = Math.atan2(cx - p[0], cz - p[2])

    if (d < j.best - 0.04) { j.best = d; j.stalled = 0 } else j.stalled += secs

    if (j.sidestep > 0) {
      j.sidestep -= secs
      return { heading: j.sideHeading, running: true, jump: true }
    }
    if (j.stalled > STALL_REPLAN_S) {
      j.replans++
      if (j.replans > MAX_REPLANS) { finish({ arrived: false, reason: 'stuck' }); return null }
      if (j.replans === MAX_REPLANS) {
        j.sidestep = SIDESTEP_S
        j.sideHeading = heading + (random() < 0.5 ? 1 : -1) * Math.PI / 2
      }
      if (!plan()) { finish({ arrived: false, reason: 'no route' }); return null }
      return { running: false }
    }

    const upcoming = route[j.i + 1]
    const jumpNext = n.move === 'jump' || upcoming?.move === 'jump'
    const longWay = j.sprint && route.length - j.i > 6
    const sprint = (jumpNext || longWay) && !n.water
    let jump = false
    let swimUp = false
    const inWater = !!npc.inWater

    if (n.move === 'up' && d < 1.4) jump = true
    if (n.move === 'jump') {
      // Take off at the edge of the block, the first point ahead with no floor.
      const ax = Math.floor(p[0] + Math.sin(heading) * 0.45)
      const az = Math.floor(p[2] + Math.cos(heading) * 0.45)
      const fy = Math.floor(p[1] + 0.1)
      const edge = !solidAt(ax, fy - 1, az) || (ax === n.x && az === n.z)
      const offTakeoff = Math.hypot(p[0] - (prev.x + 0.5), p[2] - (prev.z + 0.5)) > 0.25
      if (edge && offTakeoff) jump = true
      heading = Math.atan2(cx - (prev.x + 0.5), cz - (prev.z + 0.5))
    }
    if (inWater) {
      swimUp = n.y >= Math.floor(p[1]) || n.move === 'up' || !n.water
      if (!n.water && d < 1.4) jump = true
    }
    if (j.stalled > STALL_HOP_S) jump = true

    return { heading, running: true, sprint, jump, swimUp }
  }

  return {
    go, stop, tick,
    get busy() { return job !== null },
    get route() { return job?.route ?? null },
    get target() { return job?.target ?? null },
    get progress() { return job ? { i: job.i, of: job.route?.length ?? 0, replans: job.replans } : null },
  }
}
