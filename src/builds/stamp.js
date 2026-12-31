// The stamper writes blocks into the flatPatch columns once, between generation and install (src/builds/index.js), so there is no runtime cost and a coordinate's answer never changes.
// Unknown block keys and writes outside the plot throw, because both would otherwise fail silently.
// Copy on write: flatPatch shares one Uint16Array across all columns, so a column is cloned on its first write.
import { BLOCK_TYPES } from '../blocks.js'
import {
  plot as findPlot, toPatch, toWorld, toLandWorld, LAND_ALL, width, depth,
} from './plots.js'

// 'air' is id 0 and not in BLOCK_TYPES; island.js special-cases it.
const KEYS = new Set(['air', ...BLOCK_TYPES.map(b => b.key)])

/** ' ' and '.' leave the existing block alone unless the legend overrides them. */
const BLANK = { ' ': null, '.': null }

function nearest(key) {
  const hits = [...KEYS].filter(k => k.includes(key) || key.includes(k)).slice(0, 4)
  return hits.length ? ` -- did you mean ${hits.map(k => `\`${k}\``).join(', ')}?` : ''
}

/** Mutates `world` in place (called before install). All coordinates are plot-local. */
export function stamper(world, plotId, opts = {}) {
  const p = typeof plotId === 'string' ? findPlot(plotId) : plotId
  const { x: ox = 0, y: oy = 0, z: oz = 0, label = p.id, forbid = [] } = opts

  const w = width(p)
  const d = depth(p)

  // Overworld chapters and the archive have different origins; pick by table identity. A space from src/poi.js passes its own worldOf.
  const worldOf = opts.worldOf ?? (LAND_ALL[p.id] === p ? toLandWorld : toWorld)

  // Shared with child stampers from at(), so the palette cache, cloned columns and counter stay single.
  const shared = opts.shared ?? { index: new Map(), touched: new Set(), placed: 0 }
  const { index: indexOf, touched } = shared

  const paletteIndex = (key) => {
    let at = indexOf.get(key)
    if (at !== undefined) return at
    if (!KEYS.has(key)) {
      throw new Error(`[${label}] no such block: ${JSON.stringify(key)}${nearest(key)}`)
    }
    at = world.palette.indexOf(key)
    if (at === -1) at = world.palette.push(key) - 1
    indexOf.set(key, at)
    return at
  }

  // Patch-space rectangles this stamper must not write (the landscape is handed the chapter plots).
  const forbidden = (px, pz) => forbid.find(
    r => px >= r.x0 && px <= r.x1 && pz >= r.z0 && pz <= r.z1)

  function put(x, y, z, key) {
    if (key === null || key === undefined) return
    if (x < 0 || x >= w || z < 0 || z >= d) {
      throw new Error(
        `[${label}] out of plot: local (${x}, ${y}, ${z}) is outside `
        + `0..${w - 1} x 0..${d - 1}. Plot ${p.id} is patch x ${p.x0}..${p.x1}, `
        + `z ${p.z0}..${p.z1} -- see src/builds/plots.js.`)
    }
    const [px, py, pz] = toPatch(p, x, y, z)
    const no = forbid.length ? forbidden(px, pz) : null
    if (no) {
      throw new Error(
        `[${label}] reserved ground: local (${x}, ${y}, ${z}) is patch `
        + `(${px}, ${pz}), inside ${no.id} -- x ${no.x0}..${no.x1}, `
        + `z ${no.z0}..${no.z1}. That plot belongs to somebody else; `
        + `see src/builds/plots.js.`)
    }
    if (py < world.yMin || py > world.yTop) {
      throw new Error(
        `[${label}] out of the world: local y ${y} is absolute y ${py}, `
        + `outside the encoded range ${world.yMin}..${world.yTop}. `
        + `The floor is y = -4 and the build ceiling is y = +64.`)
    }
    const at = pz * world.width + px
    let col = world.cols[at]
    if (!touched.has(at)) { col = Uint16Array.from(col); world.cols[at] = col; touched.add(at) }
    col[py - world.yMin] = paletteIndex(key)
    shared.placed++
  }

  const span = (a, b) => [Math.min(a, b), Math.max(a, b)]

  const api = {
    plot: p,
    get size() { return { width: w, depth: d } },
    /** The spec asserts this is non-zero. */
    get placed() { return shared.placed },

    set(x, y, z, key) { put(x + ox, y + oy, z + oz, key); return api },

    /** Inclusive, corners in any order. */
    box([x1, y1, z1], [x2, y2, z2], key) {
      const [xa, xb] = span(x1, x2), [ya, yb] = span(y1, y2), [za, zb] = span(z1, z2)
      for (let y = ya; y <= yb; y++)
        for (let z = za; z <= zb; z++)
          for (let x = xa; x <= xb; x++) put(x + ox, y + oy, z + oz, key)
      return api
    },

    clear(a, b) { return api.box(a, b, 'air') },

    /** Walls, then floor, then ceiling: the floor wins at the corners on purpose. */
    hollow([x1, y1, z1], [x2, y2, z2], { walls, floor, ceiling, inside } = {}) {
      const [xa, xb] = span(x1, x2), [ya, yb] = span(y1, y2), [za, zb] = span(z1, z2)
      if (inside !== undefined) api.box([xa + 1, ya + 1, za + 1], [xb - 1, yb - 1, zb - 1], inside)
      if (walls) {
        api.box([xa, ya, za], [xa, yb, zb], walls)
        api.box([xb, ya, za], [xb, yb, zb], walls)
        api.box([xa, ya, za], [xb, yb, za], walls)
        api.box([xa, ya, zb], [xb, yb, zb], walls)
      }
      if (floor) api.box([xa, ya, za], [xb, ya, zb], floor)
      if (ceiling) api.box([xa, yb, za], [xb, yb, zb], ceiling)
      return api
    },

    /** Axis-aligned only; throws on a diagonal. */
    line([x1, y1, z1], [x2, y2, z2], key) {
      const moving = (x1 !== x2) + (y1 !== y2) + (z1 !== z2)
      if (moving > 1) {
        throw new Error(
          `[${label}] line is not axis-aligned: (${x1}, ${y1}, ${z1}) -> (${x2}, ${y2}, ${z2}). `
          + `Use two lines, or box() if you meant a rectangle.`)
      }
      return api.box([x1, y1, z1], [x2, y2, z2], key)
    },

    pillar(x, z, yFrom, yTo, key) { return api.box([x, yFrom, z], [x, yTo, z], key) },

    rect([x1, z1], [x2, z2], y, key) { return api.box([x1, y, z1], [x2, y, z2], key) },

    /**
     * A 2-D drawing stamped into a plane. 'xz' is a plan (chars run +x, rows run +z, north at top).
     * 'xy' and 'zy' are walls (chars run +x or +z, last row at `at`'s y). Unlisted characters throw.
     */
    pattern({ at: [ax, ay, az], plane = 'xy', legend, rows }) {
      const table = { ...BLANK, ...legend }
      const up = plane !== 'xz'
      rows.forEach((row, r) => {
        const step = up ? rows.length - 1 - r : r
        ;[...row].forEach((ch, c) => {
          if (!(ch in table)) {
            throw new Error(
              `[${label}] pattern row ${r} column ${c}: character ${JSON.stringify(ch)} `
              + `is not in the legend (${Object.keys(legend).join('')})`)
          }
          const key = table[ch]
          if (key === null) return
          if (plane === 'xz') put(ax + c + ox, ay + oy, az + step + oz, key)
          else if (plane === 'xy') put(ax + c + ox, ay + step + oy, az + oz, key)
          else if (plane === 'zy') put(ax + ox, ay + step + oy, az + c + oz, key)
          else throw new Error(`[${label}] unknown plane ${JSON.stringify(plane)} -- xz, xy or zy`)
        })
      })
      return api
    },

    /** Same plot with a moved origin; shares state with the parent. */
    at(dx, dy, dz, name = label) {
      return stamper(world, p, { x: ox + dx, y: oy + dy, z: oz + dz, label: name, shared, worldOf })
    },

    toPatch: (x, y, z) => toPatch(p, x + ox, y + oy, z + oz),
    toWorld: (x, y, z) => worldOf(...toPatch(p, x + ox, y + oy, z + oz)),
  }

  return api
}
