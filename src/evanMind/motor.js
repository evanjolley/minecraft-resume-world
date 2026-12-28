import { findRoute } from './nav.js'

/*
 * THE MOTOR: follows a route node by node, every tick, and turns it into the
 * controls npc.js's driver seat reads ({ heading, running, sprint, jump,
 * crouch, swimUp }).
 *
 * Minecraft movement, decided per tick:
 *   - hop when the next node is one block up and he is close to it
 *   - sprint into a gap jump and leave the ground AT THE EDGE, not before
 *   - hold "space" in water so he swims at the surface and climbs out
 *   - drops need nothing: walking off the ledge is the move
 *
 * Stuck recovery, in escalating order (Baritone and mineflayer-pathfinder do
 * the same ladder): an unstick hop, then a replan from where he actually is,
 * then a short sidestep, then give up and report it so the goal layer picks
 * something else. He never stands pushing into a wall.
 */

const NODE_REACHED = 0.4
const STALL_HOP_S = 0.7
const STALL_REPLAN_S = 1.6
const MAX_REPLANS = 3
const SIDESTEP_S = 0.5

export function createMotor({ npc, solidAt, fluidAt, maxNodes = 30_000, random = Math.random }) {
  let job = null

  const finish = (result) => {
    const j = job
    job = null
    j?.resolve(result)
  }

  /**
   * Go to a column (or a column near a point). Resolves, never rejects:
   * { arrived: true } or { arrived: false, reason }.
   */
  function go(target, { radius = 1, sprint = false, extraCost = null } = {}) {
    if (job) finish({ arrived: false, reason: 'replaced' })
    return new Promise((resolve) => {
      job = {
        target: [target[0], target[target.length === 3 ? 2 : 1]],
        radius, sprint, extraCost, resolve,
        route: null, i: 0, best: Infinity, stalled: 0, replans: 0, sidestep: 0, sideHeading: 0,
      }
      if (!plan()) finish({ arrived: false, reason: 'no route' })
    })
  }

  function plan() {
    const j = job
    const from = npc.position
    const here = Math.hypot(from[0] - j.target[0], from[2] - j.target[1])
    if (here <= j.radius) { j.route = []; return true }
    const route = findRoute({
      from, to: j.target, solidAt, fluidAt, radius: j.radius, extraCost: j.extraCost, maxNodes,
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

  /** One tick of control, or null when idle. */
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
    /* Advance past nodes already reached. */
    while (j.i < route.length) {
      const n = route[j.i]
      const d = Math.hypot(p[0] - (n.x + 0.5), p[2] - (n.z + 0.5))
      const dy = Math.abs(p[1] - n.y)
      if (d < NODE_REACHED && (dy < 0.9 || n.water)) { j.i++; j.best = Infinity; j.stalled = 0 } else break
    }
    if (j.i >= route.length) {
      /* Route used up but not within radius (target moved, or radius tight):
       * walk the last bit straight. */
      if (finalD <= j.radius + 0.6) { finish({ arrived: true }); return null }
      if (!plan()) { finish({ arrived: false, reason: 'no route' }); return null }
      return { running: false }
    }

    const n = route[j.i]
    const prev = j.i > 0 ? route[j.i - 1] : { x: Math.floor(p[0]), y: Math.floor(p[1] + 0.1), z: Math.floor(p[2]) }
    const cx = n.x + 0.5
    const cz = n.z + 0.5
    const d = Math.hypot(cx - p[0], cz - p[2])
    let heading = Math.atan2(cx - p[0], cz - p[2])

    /* Stall bookkeeping against the CURRENT node. */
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
      /* Leave the ground at the edge of the takeoff block: the first point
       * ahead of him with no floor under it. */
      const ax = Math.floor(p[0] + Math.sin(heading) * 0.45)
      const az = Math.floor(p[2] + Math.cos(heading) * 0.45)
      const fy = Math.floor(p[1] + 0.1)
      const edge = !solidAt(ax, fy - 1, az) || (ax === n.x && az === n.z)
      const offTakeoff = Math.hypot(p[0] - (prev.x + 0.5), p[2] - (prev.z + 0.5)) > 0.25
      if (edge && offTakeoff) jump = true
      /* Line the run-up with the jump axis: aim at the landing, not past it. */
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
