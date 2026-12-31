/*
 * THE POI REGISTRY: every place in Evan's life you can travel to from the hub.
 *
 * ONE ROW PER PLACE, and adding a place is adding a row. Everything else --
 * the world it lives in, its hub sign, /tp autocomplete, /pois, the visited
 * list, AI Evan's travel tool -- reads this table.
 *
 * WHY EACH POI IS ITS OWN GENERATED WORLD (a dimension in dimensions.js),
 * and not a region far away in one big world:
 *
 *   - Boot only pays for the hub. A POI's terrain AND its build module are
 *     generated the first time somebody goes there (`load` is a dynamic
 *     import, so the build's code is a separate chunk too). One big world
 *     would generate all six at boot, which is what made the old overworld
 *     slow to start.
 *   - noa already knows how to swap worlds: changing `noa.worldName` drops
 *     every chunk and re-asks the generator, which is how /dimension nether
 *     has always worked. Far-apart regions in one world would need the same
 *     unload anyway, because noa only keeps chunks near the player.
 *   - Each space is small (the plot plus a margin of terrain), so it meshes
 *     in well under a second after the swap.
 *
 * REJECTED -- regions of one world. Cheaper to reason about coordinates, but
 * it costs boot time for every visitor to pay for places most never visit.
 *
 * DISJOINT COORDINATES. Each POI's world is centred at x = slot * 2048, so no
 * two spaces share a world coordinate. That matters because sign text,
 * paintings and block light are keyed by world coordinate, not by world
 * name: two spaces with a sign at (3, 136, 4) would fight over its text.
 *
 * This file must stay importable in node (src/island.js reads it to build
 * its WORLDS table), so builds are reached only through `load()`.
 */

/** Ground level in every space: stamper y = 0 is the first air above it. */
export const POI_GROUND_Y = 136

/** Blocks of generated terrain around a POI's build plot, on every side. */
export const POI_MARGIN = 44

/** World-x spacing between spaces; see DISJOINT COORDINATES above. */
const POI_SPACING = 2048

/*
 * The rows.
 *
 *   id        what /tp takes, lower-case, no spaces
 *   name      the place, as the hub sign and /pois print it
 *   label     a short line for the sign's last line (the chapter of life)
 *   size      { w, d } of the build plot; the build's own SIZE export wins
 *   frame     optional { w, d, x, z }: the plot size (and the plot-local x, z
 *             of its old corner) the world origin is computed from, so a
 *             plot that grows or moves its old build keeps saved positions
 *   biome     src/builds/terrain.js BIOMES key for the surroundings
 *   load      () => import of the build module; it exports build(s)
 *   vista     optional () => import of a far-landmark definition (src/vista.ts)
 *   spawn     where you land, plot-local [x, z] (may be outside the plot,
 *             negative = north of it), and `facing` in degrees
 *             (0 = looking south, +z, toward the build)
 */
export const POIS = [
  {
    id: 'omaha', name: 'Omaha', label: 'Nebraska',
    size: { w: 540, d: 288 }, biome: 'plains',
    // was Millard North alone (200 x 268); the school now starts at x 700
    frame: { w: 200, d: 268, x: 340, z: 0 },
    // Millard North with the dome, the Mutual tower, the Old Market, the
    // expressway and the river around it (src/builds/poi/omaha.js).
    load: () => import('./builds/poi/omaha.js'),
    // at Millard North's front door, looking east at the water tower with
    // the Mutual tower and the Desert Dome either side of it
    spawn: { x: 330, z: 127, facing: 270 },
  },
  {
    id: 'harvard', name: 'Science Center', label: 'Harvard',
    size: { w: 331, d: 326 }, biome: 'forest',
    // grew south and west on 2026-12-31; world coordinates stay on the old frame
    frame: { w: 306, d: 195 },
    load: () => import('./builds/poi/harvard.js'),
    // at the Harvard Yard gate, looking north across Tanner Fountain
    spawn: { x: 199, z: 152, facing: 180 },
  },
  {
    id: 'bilibili', name: 'Bilibili', label: 'Shanghai',
    size: { w: 192, d: 116 }, biome: 'dark_forest',
    load: () => import('./builds/poi/bilibili.js'),
    // Back down the arrival walk and a little east of it, turned toward the
    // TV and tilted up: the whole screen and the BILIBILI plaque read at
    // once (from the old spot on the walk the plaque hid half of both).
    spawn: { x: 101, z: 84, facing: 197, pitch: -12 },   // the old (50, 66) + PAD
  },
  {
    id: 'nologo-ny', name: 'No Logo', label: '611 Broadway',
    size: { w: 170, d: 252 }, biome: 'plains',
    load: () => import('./builds/poi/nologo-ny.js'),
    // On the Broadway sidewalk across from the portico, looking at it.
    // (The plot grew 20 each side and 70 north and south; PAD in the build.)
    spawn: { x: 30, z: 101, facing: 90 },
  },
  {
    id: 'patronus-sf', name: 'Patronus AI', label: 'One Post St',
    size: { w: 170, d: 168 }, biome: 'meadow',
    load: () => import('./builds/poi/patronus-sf.js'),
    vista: () => import('./vistas/patronus-sf.ts'),
    // On Montgomery by the flatiron tip, looking across the plaza at the
    // tower, tilted up so the shaft reads on arrival, not just its base.
    spawn: { x: 50, z: 70, facing: 64, pitch: -20 },
  },
  {
    id: 'the-climb', name: 'The Climb', label: 'Parkour',
    size: { w: 74, d: 76 }, biome: 'taiga',
    load: () => import('./builds/poi/the-climb.js'),
    spawn: { x: 6, z: 2, facing: 0 },
  },
]

export const POI_BY_ID = Object.fromEntries(POIS.map(p => [p.id, p]))

/** The dimension name a POI's world is registered under. */
export const dimensionOf = (id) => `poi:${id}`
export const poiOfDimension = (name) =>
  typeof name === 'string' && name.startsWith('poi:') ? POI_BY_ID[name.slice(4)] ?? null : null

/**
 * The geometry of a POI's world, derived from its row: patch size, where the
 * plot sits in the patch, and the world origin. The same shape as a WORLDS
 * row in src/island.js, plus `plot` (patch coords of the build).
 */
export function poiGeometry(poi) {
  const slot = POIS.indexOf(poi) + 1
  const { w, d } = poi.size
  const M = POI_MARGIN
  const sizeX = w + 2 * M, sizeZ = d + 2 * M
  const plot = { id: poi.id, label: poi.name, x0: M, z0: M, x1: M + w - 1, z1: M + d - 1 }
  const cx = slot * POI_SPACING
  /*
   * With `frame`, the origin is the one the old plot had, shifted by where
   * the old plot's corner now sits, so every saved world position lands on
   * the same block (harvard grew south and west; omaha grew from the school
   * alone to a district).
   */
  const F = { x: 0, z: 0, ...(poi.frame ?? poi.size) }
  const originX = Math.floor((F.w + 2 * M) / 2) + F.x - cx       // world x = patch x - originX
  const originZ = Math.floor((F.d + 2 * M) / 2) + F.z
  const spawnPatchX = M + poi.spawn.x, spawnPatchZ = M + poi.spawn.z
  return {
    sizeX, sizeZ, originX, originZ, surfaceY: POI_GROUND_Y, drop: 1,
    spawnX: spawnPatchX - originX, spawnZ: spawnPatchZ - originZ,
    facing: poi.spawn.facing ?? 0,
    plot,
  }
}

/* ------------------------------------------------------------------ *
 * The hub's own geometry, here so island.js and the hub build agree.
 * ------------------------------------------------------------------ */
export const HUB = {
  sizeX: 128, sizeZ: 128, originX: 64, originZ: 64, surfaceY: POI_GROUND_Y, drop: 1,
  spawnX: 0, spawnZ: 11, facing: 180,
  /* Tilted up so the globe and the gates' beams are in the first frame
   * (docs/hub-redesign.md "The first frame, in numbers"). */
  pitch: -14,
}

/* ------------------------------------------------------------------ *
 * Visited POIs, remembered per browser. The accounts work may sync this
 * later; it is one small JSON array under one key so that is easy.
 * ------------------------------------------------------------------ */
const VISITED_KEY = 'world.visitedPois'

export function visitedPois() {
  try {
    const raw = globalThis.localStorage?.getItem(VISITED_KEY)
    const list = raw ? JSON.parse(raw) : []
    return Array.isArray(list) ? list.filter(id => POI_BY_ID[id]) : []
  } catch { return [] }
}

export function markVisited(id) {
  if (!POI_BY_ID[id]) return
  const list = visitedPois()
  if (list.includes(id)) return
  list.push(id)
  try { globalThis.localStorage?.setItem(VISITED_KEY, JSON.stringify(list)) } catch { /* private mode */ }
}
