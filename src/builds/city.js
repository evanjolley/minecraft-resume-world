/*
 * CITY MASSING: neighbours and skyline towers as CLOSED VOLUMES.
 *
 * `volume(s, spec)` fills a shape solid. Cells on a side face get the
 * building's skin (windows, piers, spandrels, storefronts), cells on top get
 * the roof, and everything else is a dark core. So a building is never a
 * facade with air behind it: walk round it and it has four sides and a roof,
 * look through a window and you see the dark room, never the sky.
 *
 * Why solid and not hollow: block light. A lit window is an emitter right
 * behind the glass. In a hollow box that light floods the whole empty inside
 * (thousands of air cells per building, every visit); in a solid one it only
 * lights the street side. Solid also costs no memory (columns are full height
 * arrays either way) and no mesh faces (buried faces are culled).
 *
 * Every volume registers itself in `registry` so a spec can check that what
 * was built is closed and lit (test/185-city-volumes.spec.js).
 */

export const hash = (x, y, z) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0
  h = (h ^ (h >>> 13)) * 1274126177
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Warm room light behind glass; mostly shroomlight and ochre, some cool. */
export const WARM = ['shroomlight', 'ochre_froglight', 'shroomlight', 'pearlescent_froglight', 'sea_lantern']
export const COOL = ['sea_lantern', 'pearlescent_froglight', 'sea_lantern', 'ochre_froglight']
/** Office towers at night: warm, never the blue-white of a sea lantern. */
export const WARM_ONLY = ['ochre_froglight', 'shroomlight', 'ochre_froglight']

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const isWindow = (k) => typeof k === 'string' && k.endsWith('glass')

/**
 * Fill a building.
 *
 * spec.name     shown in the registry and in test failures
 * spec.box      [x0, z0, x1, z1] inclusive bounds of the shape
 * spec.y0, y1   vertical bounds (y1 is the roof)
 * spec.inside   (x, y, z) => bool, the shape within the box (default: all)
 * spec.skin     (c) => block key for a side cell. c = { x, y, z, u, n, h }:
 *               u runs along the face, n = [dx, dz] points outward, h = y - y0
 * spec.roof     key, or (x, z, y) => key
 * spec.core     the dark room behind the glass
 * spec.lit      share of windows lit, or (h) => share (storefronts brighter)
 * spec.litKeys  emitters to pick from
 */
export function volume(s, spec, registry) {
  const { box: [x0, z0, x1, z1], y0 = 0, y1, core = 'black_concrete',
    roof = 'gray_concrete', lit = 0.12, litKeys = WARM } = spec
  const shape = spec.inside ?? (() => true)
  const inn = (x, y, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1 && y >= y0 && y <= y1 && shape(x, y, z)
  const outward = (x, y, z) => {
    for (const d of DIRS) if (!inn(x + d[0], y, z + d[1])) return d
    return null
  }
  const wins = []
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if (!inn(x, y, z)) continue
        const n = outward(x, y, z)
        if (n) {
          const k = spec.skin({ x, y, z, u: n[0] ? z : x, n, h: y - y0 })
          s.set(x, y, z, k)
          if (isWindow(k)) wins.push(x, y, z, n[0], n[1])
        } else if (!inn(x, y + 1, z)) {
          s.set(x, y, z, typeof roof === 'function' ? roof(x, z, y) : roof)
        } else s.set(x, y, z, core)
      }
    }
  }
  // Lights: the core cell straight behind a window, on a scattered hash.
  let emitters = 0
  for (let i = 0; i < wins.length; i += 5) {
    const x = wins[i], y = wins[i + 1], z = wins[i + 2]
    const bx = x - wins[i + 3], bz = z - wins[i + 4]
    if (!inn(bx, y, bz) || outward(bx, y, bz) || !inn(bx, y + 1, bz)) continue
    const p = (typeof lit === 'function' ? lit(y - y0) : lit) * (globalThis.__cityLitScale ?? 1)
    /*
     * Lit in runs of three along the floor, the way an office floor's lights
     * come on in groups, rather than single cells sprinkled evenly. Each lit
     * window floods light 15 onto the facade round it (vanilla block light),
     * so an even sprinkle washes the whole wall grey at night; fewer, grouped
     * runs leave dark wall between the pools. See docs/lighting.md section 4
     * for the real fix (fullbright faces on a light that does not spill).
     */
    const r = hash(Math.floor(bx / 3), y, Math.floor(bz / 3))
    if (r < p) {
      s.set(bx, y, bz, litKeys[Math.floor(hash(bz, y, bx) * litKeys.length)])
      // Tinted glass swallows the glow at night; a lit room gets clear glass.
      s.set(x, y, z, 'glass')
      emitters++
    }
  }
  registry?.push({ name: spec.name, box: [x0, z0, x1, z1], y0, y1, emitters, inside: inn })
  return emitters
}

/* ---------------------------------------------------------------- shapes */

/** A rectangle with its corners cut by c (a chamfer of c cells). */
export const chamfered = (x0, z0, x1, z1, c) => (x, _y, z) =>
  Math.min(x - x0, x1 - x) + Math.min(z - z0, z1 - z) >= c

/** A circle (a disc in plan) centred on cx, cz. */
export const disc = (cx, cz, r) => (x, _y, z) => Math.hypot(x - cx, z - cz) <= r + 0.35

/* ----------------------------------------------------------------- skins */

/**
 * The usual office/loft skin: piers every `bay`, a spandrel every `floor`,
 * glass between. A ground floor of `base` rows is a storefront (taller glass,
 * a sign band on top), and an optional cornice row at the top.
 */
export function gridSkin({
  bay = 3, floor = 3, pier, spandrel = pier, glass = 'gray_stained_glass',
  base = 0, baseGlass = 'glass', basePier = pier, band = spandrel, top = 0, crown = pier,
  y1, offset = 0, winRows = 2,
} = {}) {
  return (c) => {
    if (top && c.h > y1 - top) return crown
    if (base && c.h < base) {
      if ((c.u + offset) % (bay * 2) === 0) return basePier
      return c.h === base - 1 ? band : baseGlass
    }
    if ((c.u + offset) % bay === 0) return pier
    const r = (c.h - base) % floor
    return r < floor - winRows ? spandrel : glass
  }
}
