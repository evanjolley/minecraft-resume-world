// POI registry, one row per place. Each POI is its own generated world (dimensions.js), loaded on first visit, so boot only pays for the hub.
// Worlds are centred at x = slot * 2048 so coordinates never collide: sign text, paintings and block light key on world coordinate.
// Must stay importable in node (island.js reads it); builds are reached only through load().

export const POI_GROUND_Y = 136

export const POI_MARGIN = 44

const POI_SPACING = 2048

// Rows: id (/tp name), name, label (sign's last line), size { w, d }, frame (old plot size and corner, keeps saved positions),
// biome (terrain.js BIOMES key), load (build module), vista (src/vista.ts), spawn plot-local [x, z] with facing in degrees (0 = south, +z).
export const POIS = [
  {
    id: 'omaha', name: 'Omaha', label: 'Nebraska',
    size: { w: 540, d: 288 }, biome: 'plains',
    frame: { w: 200, d: 268, x: 340, z: 0 },
    load: () => import('./builds/poi/omaha.js'),
    spawn: { x: 330, z: 127, facing: 270 },
  },
  {
    id: 'harvard', name: 'Science Center', label: 'Harvard',
    size: { w: 331, d: 326 }, biome: 'forest',
    // World coordinates stay on the old frame.
    frame: { w: 306, d: 195 },
    load: () => import('./builds/poi/harvard.js'),
    spawn: { x: 199, z: 152, facing: 180 },
  },
  {
    id: 'bilibili', name: 'Bilibili', label: 'Shanghai',
    size: { w: 192, d: 116 }, biome: 'dark_forest',
    load: () => import('./builds/poi/bilibili.js'),
    spawn: { x: 101, z: 84, facing: 197, pitch: -12 },
  },
  {
    id: 'nologo-ny', name: 'No Logo', label: '611 Broadway',
    size: { w: 170, d: 252 }, biome: 'plains',
    load: () => import('./builds/poi/nologo-ny.js'),
    spawn: { x: 30, z: 101, facing: 90 },
  },
  {
    id: 'patronus-sf', name: 'Patronus AI', label: 'One Post St',
    size: { w: 170, d: 168 }, biome: 'meadow',
    load: () => import('./builds/poi/patronus-sf.js'),
    vista: () => import('./vistas/patronus-sf.ts'),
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

export const dimensionOf = (id) => `poi:${id}`
export const poiOfDimension = (name) =>
  typeof name === 'string' && name.startsWith('poi:') ? POI_BY_ID[name.slice(4)] ?? null : null

export function poiGeometry(poi) {
  const slot = POIS.indexOf(poi) + 1
  const { w, d } = poi.size
  const M = POI_MARGIN
  const sizeX = w + 2 * M, sizeZ = d + 2 * M
  const plot = { id: poi.id, label: poi.name, x0: M, z0: M, x1: M + w - 1, z1: M + d - 1 }
  const cx = slot * POI_SPACING
  // With `frame`, keep the old plot's origin so saved world positions stay on the same block.
  const F = { x: 0, z: 0, ...(poi.frame ?? poi.size) }
  const originX = Math.floor((F.w + 2 * M) / 2) + F.x - cx
  const originZ = Math.floor((F.d + 2 * M) / 2) + F.z
  const spawnPatchX = M + poi.spawn.x, spawnPatchZ = M + poi.spawn.z
  return {
    sizeX, sizeZ, originX, originZ, surfaceY: POI_GROUND_Y, drop: 1,
    spawnX: spawnPatchX - originX, spawnZ: spawnPatchZ - originZ,
    facing: poi.spawn.facing ?? 0,
    plot,
  }
}

export const HUB = {
  sizeX: 128, sizeZ: 128, originX: 64, originZ: 64, surfaceY: POI_GROUND_Y, drop: 1,
  spawnX: 0, spawnZ: 11, facing: 180,
  pitch: -14,
}

// Visited POIs, per browser, under one key.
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
