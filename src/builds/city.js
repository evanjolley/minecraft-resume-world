// Buildings as solid volumes, not hollow shells: a lit window in a hollow box floods thousands of air cells with block light.
// Every volume registers in `registry` for test/185-city-volumes.spec.js.

export const hash = (x, y, z) => {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0
  h = (h ^ (h >>> 13)) * 1274126177
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

export const WARM = ['shroomlight', 'ochre_froglight', 'shroomlight', 'pearlescent_froglight', 'sea_lantern']
export const COOL = ['sea_lantern', 'pearlescent_froglight', 'sea_lantern', 'ochre_froglight']
/** Office towers at night: warm, never sea lantern blue-white. */
export const WARM_ONLY = ['ochre_froglight', 'shroomlight', 'ochre_froglight']

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]]
const isWindow = (k) => typeof k === 'string' && k.endsWith('glass')

/**
 * spec.box [x0, z0, x1, z1] inclusive; spec.skin (c) gets c = { x, y, z, u, n, h }:
 * u runs along the face, n = [dx, dz] points outward, h = y - y0.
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
  let emitters = 0
  for (let i = 0; i < wins.length; i += 5) {
    const x = wins[i], y = wins[i + 1], z = wins[i + 2]
    const bx = x - wins[i + 3], bz = z - wins[i + 4]
    if (!inn(bx, y, bz) || outward(bx, y, bz) || !inn(bx, y + 1, bz)) continue
    const p = (typeof lit === 'function' ? lit(y - y0) : lit) * (globalThis.__cityLitScale ?? 1)
    // Lit in runs of three: an even sprinkle washes the facade grey with light 15. See docs/lighting.md section 4.
    const r = hash(Math.floor(bx / 3), y, Math.floor(bz / 3))
    if (r < p) {
      s.set(bx, y, bz, litKeys[Math.floor(hash(bz, y, bx) * litKeys.length)])
      // Tinted glass swallows the glow at night.
      s.set(x, y, z, 'glass')
      emitters++
    }
  }
  registry?.push({ name: spec.name, box: [x0, z0, x1, z1], y0, y1, emitters, inside: inn })
  return emitters
}

export const chamfered = (x0, z0, x1, z1, c) => (x, _y, z) =>
  Math.min(x - x0, x1 - x) + Math.min(z - z0, z1 - z) >= c

export const disc = (cx, cz, r) => (x, _y, z) => Math.hypot(x - cx, z - cz) <= r + 0.35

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
