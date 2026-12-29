import { POIS, HUB, POI_GROUND_Y, POI_MARGIN, poiGeometry, dimensionOf } from '../poi.js'

/*
 * THE HUB'S POIS, AS AI EVAN SEES THEM: the provider poi.js's
 * registerPoiProvider takes, built from src/poi.js (the rows) and
 * src/travel.js (the trip).
 *
 *   list()            every place, in world coordinates, with `features`:
 *                     the spots inside a build worth walking up to and
 *                     looking at (behaviours.js inspect)
 *   teleportPlayer()  the same trip /tp <id> and /hub take
 *
 * WORLD COORDINATES ARE ENOUGH, without a dimension on each row, because
 * every POI's world is centred at its own x = slot * 2048 (poi.js DISJOINT
 * COORDINATES). "Which place is this point at" is a distance check, the same
 * one the mind already makes.
 *
 * FEATURES. A build module may name its places (`meta.places` in
 * nologo-ny.js and patronus-sf.js); those win. Every other build gets
 * features from its plot bounds: the middle of the plot and the middle of
 * each side, at ground level, which for a plot-sized build is the front
 * door, the back and the flanks. Build modules are code-split and loaded
 * only when somebody travels there (poi.js), so named places are read from
 * the module once it is loaded for the place the visitor is in, and bounds
 * stand in until then. Rejected: importing every build at boot to read its
 * meta, which is the cost the hub-and-spoke split exists to avoid.
 *
 * ONLY GROUND-LEVEL PLACES. A named place more than a couple of blocks off
 * the ground (an upstairs office, a roof, a station below the street) is
 * left out: he cannot walk there, and a feature's height is not something
 * to hand a model that might print it.
 */

const GROUND_BAND = 2

/** Plot-local [x, y, z] of a POI's build to world coordinates. */
function toWorld(poi, lx, ly, lz) {
  const g = poiGeometry(poi)
  return { x: POI_MARGIN + lx - g.originX + 0.5, y: POI_GROUND_Y + ly, z: POI_MARGIN + lz - g.originZ + 0.5 }
}

function boundsFeatures(poi) {
  const { w, d } = poi.size
  const pts = [
    ['middle', 'the middle of it', w / 2, d / 2],
    ['north_side', 'the north side', w / 2, 1],
    ['south_side', 'the south side', w / 2, d - 2],
    ['west_side', 'the west side', 1, d / 2],
    ['east_side', 'the east side', w - 2, d / 2],
  ]
  return pts.map(([id, label, x, z]) => ({ id, label, ...toWorld(poi, Math.floor(x), 0, Math.floor(z)) }))
}

function metaFeatures(poi, meta) {
  const places = meta?.places
  if (!places || typeof places !== 'object') return null
  const out = []
  for (const [id, p] of Object.entries(places)) {
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.z)) continue
    if (Math.abs(p.y ?? 0) > GROUND_BAND) continue
    out.push({ id, label: id.replace(/[-_]/g, ' '), ...toWorld(poi, p.x, p.y ?? 0, p.z) })
  }
  return out.length ? out : null
}

/**
 * @param {object} a
 * @param {object} a.travel        installTravel() handle (teleportToPoi, teleportToHub, currentPlace, signs)
 * @param {(name: string) => number[]} a.spawnFor   island.js spawnFor
 */
export function hubPoiProvider({ travel, spawnFor }) {
  const metaCache = new Map() // poi id -> features from meta, or null while loading/none
  const loading = new Set()

  function featuresOf(poi) {
    if (metaCache.has(poi.id)) return metaCache.get(poi.id) ?? boundsFeatures(poi)
    /* Read the build's named places once the visitor is there: the module is
     * being loaded for the trip anyway, so this import costs nothing new. */
    if (travel.currentPlace?.() === poi.id && !loading.has(poi.id)) {
      loading.add(poi.id)
      Promise.resolve(poi.load()).then((m) => { metaCache.set(poi.id, metaFeatures(poi, m?.meta)) },
        () => { metaCache.set(poi.id, null) })
    }
    return boundsFeatures(poi)
  }

  function hubRow() {
    const [x, y, z] = spawnFor('overworld')
    const features = (travel.signs?.() ?? []).map((s) => ({
      id: `sign_${s.id}`, label: `the sign to ${POIS.find((p) => p.id === s.id)?.name ?? s.id}`,
      x: s.at[0] + 0.5, y: s.at[1], z: s.at[2] + 0.5,
    }))
    /* poiAt: the whole hub patch is the hub, not just the spawn point. Its
     * world is centred on 0, 0 and every POI's is 2048+ blocks away. */
    return {
      id: 'hub', label: 'the hub', aliases: ['spawn', 'start', 'home'], x, y, z, features, facing: HUB.facing,
      cx: 0, cz: 0, radius: Math.hypot(HUB.sizeX, HUB.sizeZ) / 2,
    }
  }

  return {
    list() {
      const out = [hubRow()]
      for (const poi of POIS) {
        const [x, y, z] = spawnFor(dimensionOf(poi.id))
        const c = toWorld(poi, Math.floor(poi.size.w / 2), 0, Math.floor(poi.size.d / 2))
        out.push({
          id: poi.id, label: poi.name, aliases: [poi.label, poi.id.replace(/-/g, ' ')],
          x, y, z, features: featuresOf(poi),
          /* poiAt: the whole plot and its margin is this place. */
          cx: c.x, cz: c.z, radius: Math.hypot(poi.size.w, poi.size.d) / 2 + POI_MARGIN,
        })
      }
      return out
    },
    prewarm(id) { if (id !== 'hub') travel.prewarm?.(id) },
    async teleportPlayer(id) {
      const res = id === 'hub' ? await travel.teleportToHub() : await travel.teleportToPoi(id)
      if (!res?.ok) throw new Error(res?.error ?? `could not travel to ${id}`)
      return res
    },
  }
}
