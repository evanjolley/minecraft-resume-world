// Guided tour: travel with the visitor to a place, then walk them to one of its features (meta.places or plot sides, evanMind/hubPois.js),
// waiting when they fall behind. Runs in the browser on the live voxels; no baked navmesh to regenerate when plots move.

// Search lives in evanMind/nav.js. The tour keeps conservative rules (walk, hop one, drop three, no water, no jumps) so a visitor can follow.
import { findRoute, findRouteAsync, standable } from './evanMind/nav.js'
import { PLACE_CHAPTER } from './evanToolDefs.js'
import { crumb } from './freezeLog.js'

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

// findPath without blocking the page: the search yields every few ms (a hopeless one used to hold the main thread about 1 s).
export async function findPathAsync({ from, to, solidAt, fluidAt = () => false, radius = 1.5, maxNodes = 120_000, signal }) {
  const route = await findRouteAsync({ from, to, solidAt, fluidAt, radius, maxNodes, swim: false, gaps: false, signal })
  return route?.map((n) => [n.x, n.y, n.z]) ?? null
}

// Thin a path to turns and height changes, at most maxGap apart, as checkpoints to look back from.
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

// Wider than npc.js's LEAVE_RADIUS, so he does not stop at every fence post.
const WAIT_RADIUS = 9
const GIVE_UP_MS = 45_000
// Longest wait for a place's named features after a trip; past it he tours the plot-bound placeholders.
const READY_MAX_MS = 5000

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

    crumb(`tour step ${placeId}`)
    let travelled = false
    if (pois.poiAt(visitor())?.id !== placeId) {
      if (!pois.canTeleport) throw new Error(`cannot travel to ${place.label} from here`)
      await pois.teleportPlayer(placeId)
      travelled = true
      check()
    }
    // Let the world swap settle (noa drops old chunks on its tick) and wait for the build's named places,
    // which arrive with its module; without them list() still gives plot-bound placeholders.
    if (travelled) {
      let stop
      const aborted = new Promise((r) => { stop = r; signal?.addEventListener('abort', r, { once: true }) })
      const named = (async () => { try { await pois.ready?.(placeId) } catch { /* he tours the placeholders */ } })()
      const ready = Promise.race([named, sleep(READY_MAX_MS), aborted])
      await Promise.race([Promise.all([sleep(600), ready]), aborted])
      signal?.removeEventListener('abort', stop)
      place = pois.get(placeId) ?? place
    }
    check()
    if (gap() > WAIT_RADIUS) { joinVisitor(); await sleep(100) }

    const features = place.features ?? []
    const base = {
      place: placeId, label: place.label, chapter: PLACE_CHAPTER[placeId] ?? null,
      travelled, features: features.map((f) => f.id),
    }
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

    const path = await findPathAsync({ from: npc.position, to: [feature.x, feature.z], solidAt, fluidAt, signal })
    check()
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
      check()
      await npc.walkTo([x + 0.5, z + 0.5], { radius: last ? 0.5 : 1.2 })
    }
    const withYou = gap() <= WAIT_RADIUS || (await waitForVisitor(check))
    return { arrived: true, ...base, feature: feature.id, featureLabel: feature.label, walked: true, visitorWithYou: withYou }
  }

  return { leadTo }
}
