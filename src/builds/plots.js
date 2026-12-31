// Plot survey for the claude-opus-5-1 archive world (128x128 patch).
// PATCH coords are patch.cols indices, y absolute. WORLD = patch - (87, 56).
// PLOT-LOCAL (0,0,0) is a plot's north-west corner at the first air block above the grass; +x east, +z south, y = -1 is the grass.

/** Copy of island.js SURFACE_Y, not an import: island.js imports builds/, so an import would be a cycle. Asserted equal in test/70-builds.spec.js. */
export const GROUND_Y = 136

/** Copy of WORLDS.overworld.originX/originZ, checked by the spec. */
export const ORIGIN_X = 87
export const ORIGIN_Z = 56

// Paving is x = 62..65; the plot takes in a two-block verge each side for lamps and markers.
export const ROAD = {
  id: 'road', label: 'The road',
  x0: 60, x1: 67, z0: 4, z1: 124,
  paving: { x0: 62, x1: 65 },
}

// Eight stages, north (-z) to south. `owner` is the only build file allowed to write the plot.
export const PLOTS = [
  { n: 1, id: 'omaha',      label: 'Omaha, Nebraska',        side: 'LEFT',  x0: 4,  x1: 59,  z0: 6,  z1: 33,  owner: '01-omaha.js' },
  { n: 2, id: 'harvard',    label: 'Harvard',                side: 'RIGHT', x0: 68, x1: 123, z0: 6,  z1: 33,  owner: '02-harvard.js' },
  { n: 3, id: 'perplexity', label: 'Perplexity',             side: 'LEFT',  x0: 4,  x1: 59,  z0: 34, z1: 61,  owner: '03-perplexity.js' },
  { n: 4, id: 'arize',      label: 'Arize',                  side: 'RIGHT', x0: 68, x1: 123, z0: 34, z1: 61,  owner: '04-arize.js' },
  { n: 5, id: 'bilibili',   label: 'Bilibili',               side: 'LEFT',  x0: 4,  x1: 59,  z0: 62, z1: 89,  owner: '05-bilibili.js' },
  { n: 6, id: 'nologo',     label: 'No Logo',                side: 'RIGHT', x0: 68, x1: 123, z0: 62, z1: 89,  owner: '06-nologo.js' },
  { n: 7, id: 'patronus',   label: 'Patronus AI',            side: 'LEFT',  x0: 4,  x1: 59,  z0: 90, z1: 117, owner: '07-patronus.js' },
  { n: 8, id: 'parkour',    label: 'Parkour + San Francisco', side: 'RIGHT', x0: 68, x1: 123, z0: 90, z1: 117, owner: '08-parkour-sf.js' },
]

const ALL = Object.fromEntries([ROAD, ...PLOTS].map(p => [p.id, p]))

export function plot(id) {
  const found = ALL[id]
  if (!found) {
    throw new Error(`no plot ${JSON.stringify(id)} -- known plots: ${Object.keys(ALL).join(', ')}`)
  }
  return found
}

/** Inclusive bounds, so +1. */
export const width = (p) => p.x1 - p.x0 + 1
export const depth = (p) => p.z1 - p.z0 + 1

/** Plot-local to patch. No range check here; the stamper checks at the write. */
export function toPatch(p, x, y, z) {
  return [p.x0 + x, GROUND_Y + y, p.z0 + z]
}

export function toWorld(px, py, pz) {
  return [px - ORIGIN_X, py, pz - ORIGIN_Z]
}

// Spawn on the middle of the paving near the south end, world (-24, 64). This is claude-opus-5-1's spawn, not the overworld's.
export const SPAWN_PATCH_X = 63
export const SPAWN_PATCH_Z = 120

// Overworld survey, 288 x 400 patch. World x = patch x - 144, world z = patch z - 16. The visitor walks south.

// Two 74-wide plot columns, a 96-wide path corridor and 22-column margins make 288. z holds the staggered plots, river and mountain foot.
const LAND_W = 288
const LAND_D = 400
/** Copied from WORLDS.overworld, same reason as GROUND_Y. */
export const LAND_ORIGIN_X = 144
export const LAND_ORIGIN_Z = 16

// The landscape owns the whole patch; chapters are passed to it as no-go rectangles (see `forbid` in stamp.js).
const LAND = {
  id: 'land', label: 'The path and the landscape',
  x0: 0, x1: LAND_W - 1, z0: 0, z1: LAND_D - 1,
}

// Builds export SIZE = { w, d }; src/builds/chapters.js throws if one exceeds its row. Chapter 1 (Millard North) is frozen at 66 x 63.
const CHAPTER_SIZE = {
  ch1: { w: 66, d: 63 },
  ch2: { w: 74, d: 76 },
  ch3: { w: 70, d: 64 },   // Bilibili's build says SIZE 70 x 64
  ch4: { w: 74, d: 76 },
  ch5: { w: 74, d: 76 },
  ch6: { w: 74, d: 76 },
}

/** +x is west in this engine, so LEFT plots end at x = 95 on their path side; RIGHT plots start at 192. */
const LEFT_EDGE_X = 95
const RIGHT_EDGE_X = 192

// Six chapters alternating sides walking south; +x is west (Babylon is left-handed). test/75-land.spec.js asserts the resulting bounds.
// The river crosses between chapters 3 and 4; chapter 4 is a moated island (src/builds/river.js). Chapter 6 also claims local y 0..63 above it.
const ROWS = [
  { n: 1, id: 'ch1', label: 'Omaha, Nebraska',         marker: 'OMAHA',         side: 'LEFT',  z0: 32 },
  { n: 2, id: 'ch2', label: 'Harvard, school work',    marker: 'HARVARD',       side: 'RIGHT', z0: 64 },
  { n: 3, id: 'ch3', label: 'Bilibili',                marker: 'BILIBILI',      side: 'LEFT',  z0: 122 },
  { n: 4, id: 'ch4', label: 'New York, No Logo',       marker: 'NEW YORK',      side: 'RIGHT', z0: 192 },
  { n: 5, id: 'ch5', label: 'San Francisco, Patronus', marker: 'SAN FRANCISCO', side: 'LEFT',  z0: 238 },
  { n: 6, id: 'ch6', label: 'The climb',               marker: 'THE CLIMB',     side: 'RIGHT', z0: 304 },
]

export const CHAPTERS = ROWS.map((r) => {
  const { w, d } = CHAPTER_SIZE[r.id]
  const x0 = r.side === 'LEFT' ? LEFT_EDGE_X - w + 1 : RIGHT_EDGE_X
  return { ...r, x0, x1: x0 + w - 1, z1: r.z0 + d - 1 }
})


/** Kept apart from ALL so a typo in one world cannot resolve to a plot in the other. */
export const LAND_ALL = Object.fromEntries([LAND, ...CHAPTERS].map(p => [p.id, p]))

/** The archive's toWorld uses a different origin and would be wrong here. */
export function toLandWorld(px, py, pz) {
  return [px - LAND_ORIGIN_X, py, pz - LAND_ORIGIN_Z]
}
