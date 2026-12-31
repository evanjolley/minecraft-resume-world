import { setSignText } from '../signText.js'
import { PAINTINGS } from '../paintings.js'
import { hangPainting } from '../paintingArt.js'

/** `facing` is the text direction; 'west' is +x. The block behind must be solid. */
export function wallSign(s, x, y, z, facing, lines) {
  s.set(x, y, z, `oak_wall_sign_${facing}`)
  setSignText(...s.toWorld(x, y, z), lines)
}

// Picture and caption hang only when `name` is a row in CUSTOM_PAINTINGS (src/paintings.js), so there is never placeholder art. Slots listed in docs/paintings.md.
export function paintingSlot(s, { name, w, h, at, facing, sign }) {
  const row = PAINTINGS.get(name)
  if (!row || !row.custom) return false
  if (row.w !== w || row.h !== h) {
    throw new Error(`painting "${name}" is ${row.w}x${row.h} but its slot is ${w}x${h}; `
      + 'change the row in src/paintings.js to the slot size (docs/paintings.md "Slots waiting for art")')
  }
  hangPainting(s, at, facing, name)
  if (sign) wallSign(s, ...sign, facing, signLines(row.title ?? ''))
  return true
}

export function signLines(text) {
  const lines = []
  let cur = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = cur ? `${cur} ${word}` : word
    if (next.length <= 15) cur = next
    else { if (cur) lines.push(cur); cur = word.slice(0, 15) }
  }
  if (cur) lines.push(cur)
  const out = lines.slice(0, 4)
  const pad = out.length <= 2 ? 1 : 0
  return [...Array(pad).fill(''), ...out, '', '', '', ''].slice(0, 4)
}

export function tree(s, x, z, { log = 'oak_log', leaves = 'oak_leaves' } = {}) {
  s.pillar(x, z, 0, 3, log)
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      s.set(x + dx, 4, z + dz, leaves)
      if (Math.abs(dx) + Math.abs(dz) < 2) s.set(x + dx, 5, z + dz, leaves)
    }
  }
  for (const [dx, dz] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) s.set(x + dx, 4, z + dz, leaves)
}

// Lit windows: a hash of position picks the lit share, about a third. All three lights really emit (blockLight.js EMISSION); 'redstone_lamp' does not.
// Each is a level 15 emitter. Keep share <= 0.35 and lit blocks in the facade only; check test/99-perf-budget.spec.js after adding a tower.
export const WINDOW_LIGHT = Object.freeze({
  warm: 'ochre_froglight',
  cool: 'sea_lantern',
  white: 'pearlescent_froglight',
})

export function windowLit(x, y, z, share = 0.3, seed = 0) {
  let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791) ^ Math.imul(seed | 0, 2654435761)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return ((h ^ (h >>> 16)) & 0xffff) / 0x10000 < share
}

export function litWindows(s, a, b, { step = [2, 3], light = WINDOW_LIGHT.cool, share = 0.3, seed = 0 } = {}) {
  const [x1, y1, z1] = a, [x2, y2, z2] = b
  if (x1 !== x2 && z1 !== z2) throw new Error(`litWindows: ${a} to ${b} is not a flat wall (x or z must match)`)
  const alongX = x1 !== x2
  const [u1, u2] = alongX ? [x1, x2] : [z1, z2]
  const du = Math.sign(u2 - u1) || 1, dy = Math.sign(y2 - y1) || 1
  for (let y = y1; dy > 0 ? y <= y2 : y >= y2; y += dy * step[1]) {
    for (let u = u1; du > 0 ? u <= u2 : u >= u2; u += du * step[0]) {
      const x = alongX ? u : x1, z = alongX ? z1 : u
      if (windowLit(x, y, z, share, seed)) s.set(x, y, z, light)
    }
  }
  return s
}

/** Space about 10 to 12 apart so the ground between never drops to light 0. */
export function streetLamp(s, x, z, { post = 'dark_oak_fence', head = 'lantern', h = 3 } = {}) {
  s.pillar(x, z, 0, h - 1, post)
  s.set(x, h, z, head)
  return s
}
