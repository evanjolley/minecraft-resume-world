// Lit windows are a light block one step inside the glass, chosen by position hash. Keep `share` 0.15 to 0.3 on big facades (docs/EFFICIENCY.md).

export function cellHash(x, y, z, salt = 0) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + salt * 1442695041) | 0
  h = (h ^ (h >>> 13)) * 1274126177 | 0
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** axis 'x': wall runs along x at z = at, inward steps in z. axis 'z': the reverse. */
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

export function entranceLight(s, x, y, z, key = 'sea_lantern') {
  s.set(x, y, z, key)
}
