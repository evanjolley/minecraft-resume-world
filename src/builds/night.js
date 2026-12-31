/*
 * NIGHT LIGHTING FOR BACKGROUND BUILDINGS: lit windows in a scattered
 * pattern, and a light over each entrance.
 *
 * A lit window is a light block one step INSIDE a window, so the glass shows
 * a glowing room at night and the facade round it picks up the spill. The
 * pattern comes from a hash of the window's position, so it is the same on
 * every visit and never a regular grid (a real building at night is a few
 * rooms on, most off).
 *
 * Cost: every emitter is a light flood. Keep `share` low on big facades
 * (0.15 to 0.3) and see docs/EFFICIENCY.md for the per-arrival light budget.
 */

/** A stable 0..1 hash of a cell. */
export function cellHash(x, y, z, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + salt * 1442695041) | 0
  h = (h ^ (h >>> 13)) * 1274126177 | 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/**
 * Light some of the windows along one wall.
 *
 *   s       stamper
 *   wall    { axis: 'x' | 'z', at, a0, a1, inward: +1 | -1 }
 *           axis 'x': the wall runs along x at z = at; inward steps in z.
 *           axis 'z': the wall runs along z at x = at; inward steps in x.
 *   ys      the window rows to consider (one y per storey)
 *   isWindow(x, y, z) -> true where the wall has glass
 *   share   the fraction of windows lit
 *   key     the light block (default 'shroomlight', a warm room light)
 */
export function litWindows(s, { axis, at, a0, a1, inward }, ys, isWindow, { share = 0.25, key = 'shroomlight', salt = 7 } = {}) {
  let n = 0
  for (let a = a0; a <= a1; a++) {
    for (const y of ys) {
      const [x, z] = axis === 'x' ? [a, at] : [at, a]
      if (!isWindow(x, y, z)) continue
      /* Light whole bays, not single panes: hash the bay (a >> 1). */
      if (cellHash(axis === 'x' ? a >> 1 : at, y, axis === 'z' ? a >> 1 : at, salt) >= share) continue
      const [ix, iz] = axis === 'x' ? [x, z + inward] : [x + inward, z]
      s.set(ix, y, iz, key)
      n++
    }
  }
  return n
}

/** A lamp over a doorway: a light block set into the wall over the lintel. */
export function entranceLight(s, x, y, z, key = 'sea_lantern') {
  s.set(x, y, z, key)
}
