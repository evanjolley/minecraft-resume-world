/*
 * POIs AND TRAVEL: the seam to the hub-and-spoke world.
 *
 * Another agent is building /hub and /tp <poi>. Until that lands this module
 * is the adapter: a directory of POIs (today the tour's plot stops plus the
 * spawn) and goToPoi(id), which walks if the POI is in reach and teleports
 * through whatever teleport API has been registered.
 *
 * TO WIRE THE HUB IN, from the hub module, once:
 *
 *   import { registerPoiProvider } from './evanMind/poi.js'
 *   registerPoiProvider({
 *     list: () => [{ id, label, x, y, z, aliases?, features?: [{ id, label, x, y, z }] }],
 *     teleportPlayer: async (id) => { ...same thing /tp <id> does... },
 *   })
 *
 * Nothing else changes: the mind reads list() for the summary and the menu,
 * and teleport_with_player / guide_to call teleportPlayer when it exists.
 */

let provider = null
let standing = null

/**
 * Called by the hub/tp module (main.js, with evanMind/hubPois.js). Replaces
 * the default directory. `null` puts back the standing provider, so a spec
 * that swaps in its own test POIs and clears them afterwards leaves the hub's
 * places in place, not the bare fallback.
 *
 * @param {object|null} p
 * @param {{ standing?: boolean }} [opts]  standing: this is the world's own provider
 */
export function registerPoiProvider(p, { standing: isStanding = false } = {}) {
  const ok = p && typeof p.list === 'function' ? p : null
  if (isStanding) standing = ok
  provider = ok ?? standing
}

/**
 * @param {object} a
 * @param {() => object|null} a.stops   tour plot stops table (or null outside the overworld)
 * @param {() => number[]} [a.spawn]    the spawn / hub point
 */
export function createPoiDirectory({ stops = () => null, spawn = null } = {}) {
  const fallbackList = () => {
    const out = []
    if (spawn) {
      const [x, y, z] = spawn()
      out.push({ id: 'spawn', label: 'spawn', aliases: ['hub', 'start'], x, y, z, features: [] })
    }
    const t = stops() ?? {}
    for (const s of Object.values(t)) {
      out.push({ id: s.id, label: s.label, x: s.x, y: s.y ?? null, z: s.z, features: s.features ?? [] })
    }
    return out
  }

  const list = () => (provider ? provider.list() : fallbackList())
  const get = (id) => list().find((p) => p.id === id) ?? null

  /** The POI a point is at, if within `r` blocks of one. */
  function poiAt(pos, r = 14) {
    let best = null
    let bestD = Infinity
    for (const p of list()) {
      /* A row may carry its own reach (a whole build's world); then any
       * point inside it counts, nearest centre first. */
      const d = Math.hypot(pos[0] - (p.cx ?? p.x), pos[2] - (p.cz ?? p.z))
      const reach = Math.max(r, p.radius ?? 0)
      if (d < reach && d < bestD) { bestD = d; best = p }
    }
    return best
  }

  return {
    list, get, poiAt,
    /** Can the player be teleported by an API (hub landed), or only walked? */
    get canTeleport() { return !!provider?.teleportPlayer },
    /** Start building a place's world ahead of a trip there (travel.js prewarm). */
    prewarm(id) { provider?.prewarm?.(id) },
    async teleportPlayer(id) {
      if (!provider?.teleportPlayer) return false
      await provider.teleportPlayer(id)
      return true
    },
  }
}
