/* Plain data for the POI preview world, importable by node (no build imports). */
export const POI_MARGIN = 8
/* The stamper's toWorld uses the archive origin for plots outside the land
 * table, so the preview world uses the same origin and signs land on their
 * own blocks. */
export const POI_ORIGIN_X = 87
export const POI_ORIGIN_Z = 56
export const POI_GROUND_Y = 136

/** POI-local (x, y, z) -> world coordinates in its preview world. */
export const poiWorldXYZ = (x, y, z) =>
  [POI_MARGIN + x - POI_ORIGIN_X, POI_GROUND_Y + y, POI_MARGIN + z - POI_ORIGIN_Z]
