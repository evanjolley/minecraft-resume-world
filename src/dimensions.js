// The hub (named overworld, the engine default) plus one world per POI, built on first visit.
// The Nether, mountains and road world were cut; docs/CUT-FEATURES.md restores them.
import {
  generateTerrain, setDimension as setIslandDimension, isLoaded,
  currentDimension, spawnFor,
} from './island.js'
import { hubPatch } from './builds/hub.js'
import { POIS, dimensionOf } from './poi.js'
import { crumb } from './freezeLog.js'

export const DIMENSIONS = {
  overworld: {
    name: 'overworld',
    id: 'minecraft:overworld',
    generate: () => hubPatch(),
  },
}

for (const poi of POIS) {
  DIMENSIONS[dimensionOf(poi.id)] = {
    name: dimensionOf(poi.id),
    id: 'minecraft:overworld',
    poi: poi.id,
    load: async () => {
      const [mod, { poiPatch }] = await Promise.all([poi.load(), import('./builds/poiWorld.js')])
      return () => poiPatch(poi, mod)
    },
  }
}

export function prepare(name) {
  const dim = DIMENSIONS[name]
  if (!dim) return Promise.reject(new Error(`unknown dimension ${JSON.stringify(name)}`))
  if (dim.load) return dim.load().then(gen => generateTerrain(gen, name))
  try { return Promise.resolve(generateTerrain(dim.generate, name)) }
  catch (e) { return Promise.reject(e) }
}

/**
 * Switching worlds. `enter` builds the world if needed, points island.js and
 * noa.worldName at it, and moves the player to its spawn through `teleport`
 * (main.js's movePlayer, which also clears fall tracking).
 */
export function installDimensions(noa, { teleport, authority = null }) {
  let active = 'overworld'
  let pending = null

  async function enter(name) {
    const dim = DIMENSIONS[name]
    if (!dim) return { ok: false, error: `Unknown dimension '${name}'` }
    if (name === active) return { ok: false, error: `Already in the ${name}` }
    if (pending) return { ok: false, error: 'Still loading the last one' }

    crumb(`world enter ${name}`)
    if (!isLoaded(name)) {
      pending = prepare(name)
      try { await pending } catch (e) {
        pending = null
        return { ok: false, error: `Could not load the ${name}: ${e.message}` }
      }
      pending = null
    }

    crumb(`world switch ${name}`)
    setIslandDimension(name)
    noa.worldName = name
    active = name
    teleport(...spawnFor(name))
    return { ok: true, dimension: name, id: dim.id }
  }

  if (authority) {
    authority.requestDimension = (name) =>
      authority.isOperator()
        ? enter(name)
        : Promise.resolve({ ok: false, error: 'You do not have permission to use this command' })
    authority.dimensionNames = Object.keys(DIMENSIONS)
  }

  return {
    enter,
    get active() { return active },
    get activeId() { return DIMENSIONS[active].id },
    get islandDimension() { return currentDimension() },
    get worldName() { return noa.worldName },
    names: Object.keys(DIMENSIONS),
    get loaded() { return Object.keys(DIMENSIONS).filter(isLoaded) },
  }
}
