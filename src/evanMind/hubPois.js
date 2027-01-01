import { POIS, HUB, POI_GROUND_Y, POI_MARGIN, poiGeometry, dimensionOf } from '../poi.js'

/*
 * Hub POI provider for AI Evan, from src/poi.js and src/travel.js. Every POI world is centred at
 * x = slot * 2048, so world coordinates identify the place. Features come from a build's `meta.places`
 * once loaded, else plot bounds. Only ground-level places, since he cannot walk elsewhere.
 */

const GROUND_BAND = 2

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
  const metaCache = new Map() // poi id -> features from meta, or null when it has none
  const loading = new Map() // poi id -> the import in flight

  function loadMeta(poi) {
    if (metaCache.has(poi.id)) return Promise.resolve()
    if (!loading.has(poi.id)) {
      loading.set(poi.id, Promise.resolve(poi.load()).then((m) => { metaCache.set(poi.id, metaFeatures(poi, m?.meta)) },
        () => { metaCache.set(poi.id, null) }))
    }
    return loading.get(poi.id)
  }

  function featuresOf(poi) {
    if (metaCache.has(poi.id)) return metaCache.get(poi.id) ?? boundsFeatures(poi)
    // The module is already loading for the trip, so this import is free.
    if (travel.currentPlace?.() === poi.id) loadMeta(poi)
    return boundsFeatures(poi)
  }

  function hubRow() {
    const [x, y, z] = spawnFor('overworld')
    const features = (travel.signs?.() ?? []).map((s) => ({
      id: `sign_${s.id}`, label: `the sign to ${POIS.find((p) => p.id === s.id)?.name ?? s.id}`,
      x: s.at[0] + 0.5, y: s.at[1], z: s.at[2] + 0.5,
    }))
    // The whole hub patch is the hub.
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
          cx: c.x, cz: c.z, radius: Math.hypot(poi.size.w, poi.size.d) / 2 + POI_MARGIN,
        })
      }
      return out
    },
    prewarm(id) { if (id !== 'hub') travel.prewarm?.(id) },
    /** Resolves once the place's named features are in (or it has none), so list() no longer gives placeholders. */
    ready(id) {
      const poi = POIS.find((p) => p.id === id)
      return poi ? loadMeta(poi) : Promise.resolve()
    },
    async teleportPlayer(id) {
      const res = id === 'hub' ? await travel.teleportToHub() : await travel.teleportToPoi(id)
      if (!res?.ok) throw new Error(res?.error ?? `could not travel to ${id}`)
      return res
    },
  }
}
