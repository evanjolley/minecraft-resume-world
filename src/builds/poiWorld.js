/*
 * ONE POI'S WORLD: vanilla-looking terrain from terrain.js, then the POI's
 * own build stamped onto the flattened plot in the middle.
 *
 * The build gets an ordinary stamper bound to its plot, with plot-local
 * 0,0,0 at the plot's north-west corner on the ground -- the same contract
 * the chapter builds were written against in the old overworld, so every
 * existing build drops in unchanged.
 */
import { generateSpace } from './terrain.js'
import { stamper } from './stamp.js'
import { poiGeometry, POI_GROUND_Y } from '../poi.js'

/**
 * @param poi  a row of POIS in src/poi.js
 * @param mod  the build module the row's load() resolved to
 */
export function poiPatch(poi, mod) {
  const g = poiGeometry(poi)
  const t0 = performance.now()
  const seed = [...poi.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7)
  const spawnPatch = { x0: g.spawnX + g.originX - 3, x1: g.spawnX + g.originX + 3,
    z0: g.spawnZ + g.originZ - 3, z1: g.spawnZ + g.originZ + 3 }
  const { world } = generateSpace({
    W: g.sizeX, D: g.sizeZ, surfaceY: POI_GROUND_Y, ceilingY: POI_GROUND_Y + 96,
    biome: poi.biome, flat: { ...g.plot, x0: g.plot.x0 - 2, z0: Math.min(g.plot.z0, spawnPatch.z0) - 2,
      x1: g.plot.x1 + 2, z1: g.plot.z1 + 2 },
    seed, keepClear: [spawnPatch],
  })
  const tTerrain = performance.now() - t0
  const worldOf = (px, py, pz) => [px - g.originX, py, pz - g.originZ]
  const build = mod.build ?? mod.default
  if (mod.SIZE && (mod.SIZE.w > poi.size.w || mod.SIZE.d > poi.size.d)) {
    throw new Error(`[${poi.id}] the build says SIZE ${mod.SIZE.w} x ${mod.SIZE.d} and `
      + `src/poi.js gives it ${poi.size.w} x ${poi.size.d}. Grow the row's size.`)
  }
  build(stamper(world, g.plot, { label: `${poi.id}/build`, worldOf }))
  world.stats = { ...world.stats, terrainMs: Math.round(tTerrain),
    totalMs: Math.round(performance.now() - t0) }
  return world
}
