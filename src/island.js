// The world: a patch per dimension (hub and one per POI) behind `getVoxelID(x, y, z, ids)`.
// Pure per dimension, so noa may ask for chunks in any order, twice, or on a worker.
import { HUB, POIS, poiGeometry, dimensionOf } from './poi.js'

// Where every world sits. Kept here, not in dimensions.js, so node scripts can import it without Babylon.
// size / sizeX, sizeZ  side in blocks
// originX/originZ      asset column at world 0 (world x = assetX - originX)
// surfaceY             feet height on arrival; `drop` is how far above that they are released
// spawnX/spawnZ        arrival block in world coords, default the origin
// Spawn is horizontal (0, 0) in every world; many specs depend on it.
export const WORLDS = {
  overworld: {
    // The hub (docs/GOAL.md section 4). Keeps the name `overworld` because engine defaults start there.
    sizeX: HUB.sizeX, sizeZ: HUB.sizeZ, originX: HUB.originX, originZ: HUB.originZ,
    surfaceY: HUB.surfaceY, drop: HUB.drop, spawnX: HUB.spawnX, spawnZ: HUB.spawnZ,
  },
  ...Object.fromEntries(POIS.map(p => [dimensionOf(p.id), poiGeometry(p)])),
}

/** The overworld's width. Never assume it describes the current world. */
const PATCH_SIZE = WORLDS.overworld.sizeX

/** [x width, z depth] of a WORLDS row; `size` means square. */
function extent(g) {
  return [g.sizeX ?? g.size, g.sizeZ ?? g.size]
}

/**
 * The y a player stands on: top block at SURFACE_Y - 1. Kept at 136 because test/helpers/world.js
 * and some fixtures hardcode it.
 */
export const SURFACE_Y = WORLDS.overworld.surfaceY

/** Derived from the same row as spawnFor so they cannot disagree. */
export const SPAWN = spawnFor('overworld')

// One constant for all dimensions; tying it to the overworld floor would put it inside the Nether's 0..127.
export const VOID_Y = -70

// Module state so getVoxelID's signature stays as noa and the specs expect.
let patch = null

// `patch` caches patches.get(current) for the hot path. Pure per dimension only: whoever moves the slot
// must set noa.worldName too (noa keys its chunk cache on it). Only src/dimensions.js does.
const patches = new Map()
let current = 'overworld'

// Keyed on the `ids` table so a second Engine (tests) cannot read the first one's ids.
let idTable = null
let idTableFor = null

/** Palette keys with no block in blocks.js. Should stay empty. */
const missing = new Set()

// Loading is not entering: only setDimension moves the slot, except for the dimension already current.
function install(name, world, source) {
  // Geometry is stamped onto the world object for the hot path. An unknown world is a hard error, not a default.
  const g = WORLDS[name]
  if (!g) throw new Error(`no geometry for world ${JSON.stringify(name)} -- add a row to WORLDS`)
  const [gw, gd] = extent(g)
  if (world.width !== gw || world.depth !== gd) {
    throw new Error(`world ${name} is ${world.width}x${world.depth}, `
      + `but WORLDS says ${gw}x${gd}`)
  }
  world.source = source
  world.minX = -g.originX
  world.minZ = -g.originZ
  patches.set(name, world)
  if (name === current) { patch = world; idTable = null; idTableFor = null }
  return world
}

/**
 * Build a generated dimension synchronously and make it available.
 *
 * @param build a thunk returning a world in decode()'s shape, from a row in src/dimensions.js.
 */
export function generateTerrain(build, name) {
  return install(name, build(), 'generated')
}

export const isLoaded = (name) => patches.has(name)

export const currentDimension = () => current

/** Point the world at a loaded dimension. Callers must set noa.worldName to the same string. */
/* Keep only the current and previous POI worlds; each holds megabytes and rebuilds in 80 to 230 ms. */
const KEEP_POIS = 2
const recentPois = []

function evictOldPois(name) {
  if (!name.startsWith('poi:')) return
  const i = recentPois.indexOf(name)
  if (i >= 0) recentPois.splice(i, 1)
  recentPois.push(name)
  while (recentPois.length > KEEP_POIS) patches.delete(recentPois.shift())
}

export function setDimension(name) {
  const next = patches.get(name)
  if (!next) throw new Error(`setDimension(${JSON.stringify(name)}): not loaded`)
  current = name
  patch = next
  evictOldPois(name)
  // The palette is per dimension, so the id table is too.
  idTable = null
  idTableFor = null
  return next
}

export function terrainInfo() {
  if (!patch) return null
  return {
    dimension: current,
    source: patch.source,
    width: patch.width, depth: patch.depth,
    yMin: patch.yMin, yTop: patch.yTop,
    palette: patch.palette.length,
    originX: -patch.minX, originZ: -patch.minZ,
    missing: [...missing],
  }
}

/**
 * World bounds for any world, loaded or not (scripts/terrain/verify.mjs runs it in node).
 *
 * @param name a key of WORLDS; defaults to the world getVoxelID answers for.
 */
export function bounds(name = current) {
  const g = WORLDS[name]
  if (!g) throw new Error(`unknown world ${JSON.stringify(name)}`)
  return {
    minX: -g.originX, maxX: extent(g)[0] - g.originX - 1,
    minZ: -g.originZ, maxZ: extent(g)[1] - g.originZ - 1,
  }
}

/** Arrival point: centre of the spawn column, feet on its floor. A declaration so SPAWN above can hoist it. */
export function spawnFor(name) {
  const g = WORLDS[name]
  if (!g) throw new Error(`unknown world ${JSON.stringify(name)}`)
  return [(g.spawnX ?? 0) + 0.5, g.surfaceY + g.drop, (g.spawnZ ?? 0) + 0.5]
}

// Barrier wall outside the patch (invisible, like a world border), from the patch's floor to the top of its
// encoded range. Both come from the patch, since dimensions differ.
const barrierBottom = () => patch.yMin
const barrierTop = () => patch.yTop

function buildIdTable(ids) {
  missing.clear()
  idTable = new Uint16Array(patch.palette.length)
  patch.palette.forEach((key, i) => {
    if (key === 'air') { idTable[i] = 0; return }
    const id = ids[key]
    if (id === undefined) { missing.add(key); idTable[i] = 0; return }
    idTable[i] = id
  })
  idTableFor = ids
}

/**
 * @returns the block id at a world coordinate, or 0 for air.
 */
export function getVoxelID(x, y, z, ids) {
  // Throw rather than let noa cache an all-air world built too early.
  if (!patch) throw new Error('getVoxelID before the world was built -- see main.js')
  if (ids !== idTableFor) buildIdTable(ids)

  const px = x - patch.minX
  const pz = z - patch.minZ
  if (px < 0 || px >= patch.width || pz < 0 || pz >= patch.depth) {
    return (y >= barrierBottom() && y <= barrierTop()) ? ids.barrier : 0
  }
  if (y < patch.yMin || y > patch.yTop) return 0

  return idTable[patch.cols[pz * patch.width + px][y - patch.yMin]]
}

/**
 * Fill one noa chunk in place, same answers as getVoxelID per voxel but with checks hoisted per column
 * (about 10x faster). A chunk wholly outside the range returns at once; noa's array starts zeroed.
 *
 * @param data the ndarray noa passes to `worldDataNeeded`
 * @param x, y, z the chunk's world-space corner
 */
export function fillChunk(data, x, y, z, ids) {
  if (!patch) throw new Error('fillChunk before the world was built -- see main.js')
  if (ids !== idTableFor) buildIdTable(ids)
  const [sx, sy, sz] = data.shape
  const lo = Math.max(y, patch.yMin)
  const hi = Math.min(y + sy - 1, patch.yTop)
  if (lo > hi) return data
  const [tx, ty, tz] = data.stride
  const arr = data.data
  const base = data.offset
  const barrier = ids.barrier
  const { minX, minZ, width, depth, cols, yMin } = patch
  for (let i = 0; i < sx; i++) {
    const px = x + i - minX
    for (let k = 0; k < sz; k++) {
      const pz = z + k - minZ
      let at = base + i * tx + k * tz + (lo - y) * ty
      if (px < 0 || px >= width || pz < 0 || pz >= depth) {
        if (barrier) for (let yy = lo; yy <= hi; yy++, at += ty) arr[at] = barrier
        continue
      }
      const col = cols[pz * width + px]
      for (let yy = lo; yy <= hi; yy++, at += ty) arr[at] = idTable[col[yy - yMin]]
    }
  }
  return data
}
