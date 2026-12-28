/*
 * A recording stamper for POI builds in LOCAL coordinates: the same method
 * surface as src/builds/stamp.js (set, box, clear, hollow, line, pillar,
 * rect, pattern), bounds-checked against meta.size, writing into a Map so a
 * node test can read the result back with get(x, y, z). Below y = 0 an
 * unwritten cell reads as ground, as it would in a flat world.
 */
export function fakeStamper(size) {
  const m = new Map()
  const k = (x, y, z) => `${x},${y},${z}`
  const put = (x, y, z, b) => {
    if (b == null) return
    if (x < 0 || z < 0 || x >= size.x || z >= size.z || y < -4 || y > 63) throw new Error(`out of bounds ${x},${y},${z}`)
    m.set(k(x, y, z), b)
  }
  const api = {
    set(x, y, z, b) { put(x, y, z, b); return api },
    box([a, b, c], [d, e, f], key) { for (let x = Math.min(a, d); x <= Math.max(a, d); x++) for (let y = Math.min(b, e); y <= Math.max(b, e); y++) for (let z = Math.min(c, f); z <= Math.max(c, f); z++) put(x, y, z, key); return api },
    clear(a, b) { return api.box(a, b, 'air') },
    hollow([x1, y1, z1], [x2, y2, z2], { walls, floor, ceiling, inside } = {}) {
      if (inside !== undefined) api.box([x1 + 1, y1 + 1, z1 + 1], [x2 - 1, y2 - 1, z2 - 1], inside)
      if (walls) { api.box([x1, y1, z1], [x1, y2, z2], walls); api.box([x2, y1, z1], [x2, y2, z2], walls); api.box([x1, y1, z1], [x2, y2, z1], walls); api.box([x1, y1, z2], [x2, y2, z2], walls) }
      if (floor) api.box([x1, y1, z1], [x2, y1, z2], floor)
      if (ceiling) api.box([x1, y2, z1], [x2, y2, z2], ceiling)
      return api
    },
    line(a, b, key) { return api.box(a, b, key) },
    pillar(x, z, y0, y1, key) { return api.box([x, y0, z], [x, y1, z], key) },
    rect([x1, z1], [x2, z2], y, key) { return api.box([x1, y, z1], [x2, y, z2], key) },
    pattern({ at: [ax, ay, az], plane = 'xy', legend, rows }) {
      const t = { ' ': null, '.': null, ...legend }
      rows.forEach((row, r) => { const st = plane === 'xz' ? r : rows.length - 1 - r;[...row].forEach((ch, c) => {
        if (!(ch in t)) throw new Error('legend ' + ch); const key = t[ch]; if (key == null) return
        if (plane === 'xz') put(ax + c, ay, az + st, key); else if (plane === 'xy') put(ax + c, ay + st, az, key); else put(ax, ay + st, az + c, key)
      }) }); return api
    },
    toWorld: (x, y, z) => [x, y, z],
    get: (x, y, z) => m.get(k(x, y, z)) ?? (y < 0 ? 'ground' : 'air'),
    map: m,
  }
  return api
}
