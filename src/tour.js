/*
 * THE GUIDED TOUR: take the visitor to a place, and lead them around it.
 *
 * The world is hub and spoke (src/poi.js): every place in Evan's life is its
 * own small world, reached the way /tp reaches it. So a tour stop is a trip
 * plus a walk. He travels with the visitor to the place, then walks them up
 * to one of its features (a build's meta.places, or the sides of the plot,
 * from src/evanMind/hubPois.js), waiting when they fall behind.
 *
 * The walk is the old plot tour's A*, kept below.
 *
 * docs/FUTURE.md settled the navigation question before anything was built:
 * "Leading a visitor from one build to another over a voxel grid is A*, with
 * movement rules that know about jumping and falling." This is that, at the
 * smallest size that works on this world:
 *
 *   - A node is a place he can STAND: a column (x, z) and a feet height y,
 *     with something solid under the feet and two blocks of air (not water)
 *     at the feet and the head.
 *   - From a node he can step to any of the eight neighbours whose standing
 *     height is at most ONE block up (the same hop npc.js already makes) or
 *     up to THREE down (a drop that costs no health in Minecraft). Diagonals
 *     need both orthogonal neighbours clear, so he never clips a corner.
 *   - Costs are distance, plus a little for climbing and for dropping, so the
 *     route prefers the path and the level ground when they are close to as
 *     short.
 *
 * It runs in the BROWSER, on the visitor's own world, because that is where
 * the world is (the server never sees a voxel). Pure functions of a `solidAt`
 * / `fluidAt` pair, so a spec can run it against a hand-drawn grid with no
 * engine at all.
 *
 * Rejected: a navmesh or a precomputed road graph. The landscape agent can
 * move every plot and re-cut the path in a commit, and a baked graph would
 * be one more thing to regenerate. A* over the live voxels needs nothing
 * regenerated, ever, and the features come from the builds.
 */

/* ------------------------------------------------------------------ *
 * A*
 * ------------------------------------------------------------------ */

/*
 * The search itself moved to src/evanMind/nav.js when AI Evan grew a mind of
 * his own and needed swimming and gap jumps as well. The tour keeps the
 * conservative rules it was written against (walk, hop one, drop three, no
 * water, no jumps), because a visitor being led has to be able to follow.
 */
import { findRoute, standable } from './evanMind/nav.js'
import { PLACE_CHAPTER } from './evanToolDefs.js'

export { standable }

/**
 * Find a walkable route from a standing position to a target column.
 * Same contract as before the move: block positions, start excluded.
 *
 * @returns {null | Array<[number, number, number]>}
 */
export function findPath({ from, to, solidAt, fluidAt = () => false, radius = 1.5, maxNodes = 120_000 }) {
  const route = findRoute({ from, to, solidAt, fluidAt, radius, maxNodes, swim: false, gaps: false })
  return route && route.map((n) => [n.x, n.y, n.z])
}

/**
 * Thin a block-by-block path to the points where he has to change direction
 * or height, and never more than `maxGap` blocks apart -- so the walk has
 * natural checkpoints to look back for the visitor.
 */
export function waypoints(path, maxGap = 8) {
  const out = []
  let dir = null
  let since = 0
  for (let i = 0; i < path.length; i++) {
    const p = path[i]
    const next = path[i + 1]
    since++
    if (!next) { out.push(p); break }
    const d = `${Math.sign(next[0] - p[0])},${Math.sign(next[2] - p[2])},${next[1] - p[1]}`
    if ((dir !== null && d !== dir) || next[1] !== p[1] || since >= maxGap) {
      out.push(p)
      since = 0
    }
    dir = d
  }
  return out
}

/* ------------------------------------------------------------------ *
 * Leading
 * ------------------------------------------------------------------ */

/* How far behind the visitor may fall before he stops to wait. A little
 * wider than npc.js's LEAVE_RADIUS, because a guide who waits at every
 * fence post is an obstacle, not a guide. */
const WAIT_RADIUS = 9
/* How long he waits before deciding they are not coming. */
const GIVE_UP_MS = 45_000

/**
 * The tour guide. Travels with the visitor to a place, then plans a route
 * to one of its features and walks it, checkpoint by checkpoint, pausing
 * whenever the visitor is too far behind.
 *
 * @param {object} a
 * @param {object} a.npc                { position, walkTo([x,z], opts) }
 * @param {() => number[]} a.visitor    visitor's position
 * @param {object} a.pois               evanMind/poi.js directory (get, poiAt, canTeleport, teleportPlayer)
 * @param {() => void} a.joinVisitor    put him down beside the visitor (evanMind joinPlayer)
 * @param {Function} a.solidAt
 * @param {Function} [a.fluidAt]
 * @param {(ms:number) => Promise} [a.sleep]
 * @param {() => number} [a.clock]
 */
export function createPlaceGuide({ npc, visitor, pois, joinVisitor, solidAt, fluidAt, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), clock = () => performance.now() }) {
  const gap = () => {
    const [ax, , az] = visitor()
    const [bx, , bz] = npc.position
    return Math.hypot(ax - bx, az - bz)
  }

  async function waitForVisitor(check) {
    const start = clock()
    while (gap() > WAIT_RADIUS) {
      if (clock() - start > GIVE_UP_MS) return false
      await sleep(250)
      check()
    }
    return true
  }

  /**
   * @param {{ signal?: AbortSignal }} [opts]  the turn's abort signal: once
   *   the conversation ends the tour stops at its next pause (npc.js stops a
   *   leg already walking) and throws an AbortError.
   * @returns {Promise<object>} the take_to_place tool result
   */
  async function leadTo(placeId, featureId = null, { signal } = {}) {
    const check = () => {
      if (signal?.aborted) throw Object.assign(new Error('the conversation ended'), { name: 'AbortError' })
    }
    let place = pois.get(placeId)
    if (!place) throw new Error(`no place called ${placeId}; known: ${pois.list().map((p) => p.id).join(', ')}`)

    /* 1. The trip. Only when the visitor is somewhere else: a second stop at
     * the same place is a walk, not a teleport back to its entrance. */
    let travelled = false
    if (pois.poiAt(visitor())?.id !== placeId) {
      if (!pois.canTeleport) throw new Error(`cannot travel to ${place.label} from here`)
      await pois.teleportPlayer(placeId)
      travelled = true
      check()
    }
    /* A moment for the new world to settle: the trip swaps noa's world, and
     * noa drops the old chunks on its own tick (npc.js relocate has the
     * story). npc.js also moves him on that tick, to the same offset from
     * the new spawn he keeps everywhere, which is usually beside them already.
     * A build's named places are read from its module once the visitor is
     * there (hubPois.js); the module was just loaded for the trip, so after
     * this wait they are in the list. */
    if (travelled) { pois.get(placeId); await sleep(600); place = pois.get(placeId) ?? place }
    /* He comes along: put him beside them, the way a friend who typed the
     * same /tp would land. Also when he wandered off at this place. */
    check()
    if (gap() > WAIT_RADIUS) { joinVisitor(); await sleep(100) }

    const features = place.features ?? []
    const base = {
      place: placeId, label: place.label, chapter: PLACE_CHAPTER[placeId] ?? null,
      travelled, features: features.map((f) => f.id),
    }
    /* Not told which: the one nearest where they stand, so the first stop at
     * a place is a short walk to something, not a trek across the plot. */
    const nearest = () => {
      const [vx, , vz] = visitor()
      let best = null
      for (const f of features) if (!best || Math.hypot(f.x - vx, f.z - vz) < Math.hypot(best.x - vx, best.z - vz)) best = f
      return best
    }
    const feature = featureId ? features.find((f) => f.id === featureId) : nearest()
    if (featureId && !feature) {
      throw new Error(`${place.label} has no feature called ${featureId}; known: ${base.features.join(', ')}`)
    }
    if (!feature) return { arrived: true, ...base, visitorWithYou: gap() <= WAIT_RADIUS }

    /* 2. The walk. No route is not a failure of the trip: they are at the
     * place, he just cannot reach that spot, and the model can pick another. */
    const path = findPath({ from: npc.position, to: [feature.x, feature.z], solidAt, fluidAt })
    if (!path) {
      return { arrived: true, ...base, feature: feature.id, walked: false, note: `no walkable route to ${feature.label}`, visitorWithYou: gap() <= WAIT_RADIUS }
    }
    const points = waypoints(path)
    for (let i = 0; i < points.length; i++) {
      check()
      if (!(await waitForVisitor(check))) {
        return { arrived: false, ...base, feature: feature.id, visitorWithYou: false, reason: 'the visitor stopped following' }
      }
      const [x, , z] = points[i]
      const last = i === points.length - 1
      /* Through-points are passed loosely, so he keeps walking instead of
       * stopping dead every eight blocks; only the last one is exact. */
      check()
      await npc.walkTo([x + 0.5, z + 0.5], { radius: last ? 0.5 : 1.2 })
    }
    const withYou = gap() <= WAIT_RADIUS || (await waitForVisitor(check))
    return { arrived: true, ...base, feature: feature.id, featureLabel: feature.label, walked: true, visitorWithYou: withYou }
  }

  return { leadTo }
}
