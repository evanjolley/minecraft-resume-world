/*
 * Page-side half of the POI preview: each POI build (src/builds/poi/*.js)
 * stamped ALONE into a bare superflat sized to its meta.size plus a margin,
 * so it can be walked and photographed in isolation before the hub-and-spoke
 * registry wires it in. Imported through vite only (the builds reach
 * src/signText.js, which node cannot load); see test/helpers/previewWorld.js.
 */
import { flatPatch, FLAT_PRESETS } from '../../src/flatworld.js'
import { stamper } from '../../src/builds/stamp.js'
import * as omaha from '../../src/builds/poi/omaha.js'
import * as harvard from '../../src/builds/poi/harvard.js'
import { POI_MARGIN, POI_ORIGIN_X, POI_ORIGIN_Z, POI_GROUND_Y } from './poiLayout.js'

export * as island from '../../src/island.js'
export * as dimensions from '../../src/dimensions.js'

export const POIS = { omaha, harvard }

export function poiPlot(id) {
  const { x, z } = POIS[id].meta.size
  return { id: `poi-${id}`, label: `poi/${id}`, side: 'RIGHT',
    x0: POI_MARGIN, x1: POI_MARGIN + x - 1, z0: POI_MARGIN, z1: POI_MARGIN + z - 1 }
}

export function poiPatch(id) {
  const { x, z } = POIS[id].meta.size
  return flatPatch({
    preset: FLAT_PRESETS.classic,
    width: x + 2 * POI_MARGIN, depth: z + 2 * POI_MARGIN,
    surfaceY: POI_GROUND_Y, ceilingY: POI_GROUND_Y + 64,
    builds: (w) => {
      const s = stamper(w, poiPlot(id))
      POIS[id].build(s)
      w.placed = s.placed
    },
  })
}

export { POI_ORIGIN_X, POI_ORIGIN_Z }
