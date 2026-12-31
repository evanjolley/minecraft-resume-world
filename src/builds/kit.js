/*
 * SMALL PIECES SHARED BY CHAPTERS 4 AND 5: a labelled wall sign and a street
 * tree.
 *
 * Kept tiny and data-free on purpose. Each is the same few lines both
 * buildings would otherwise carry a copy of.
 */
import { setSignText } from '../signText.js'
import { PAINTINGS } from '../paintings.js'
import { hangPainting } from '../paintingArt.js'

/**
 * A wall sign, placed and labelled from one set of numbers.
 *
 * `facing` is the way the TEXT faces -- a sign on the north side of a wall
 * faces 'north' -- and in this engine 'west' is +x and 'east' is -x
 * (blockMeshes.js FACINGS). The block it hangs on is on the opposite side
 * and must be solid; setSignText derives its own handedness, so the words
 * are never mirrored.
 */
export function wallSign(s, x, y, z, facing, lines) {
  s.set(x, y, z, `oak_wall_sign_${facing}`)
  setSignText(...s.toWorld(x, y, z), lines)
}

/*
 * A SLOT FOR ONE OF EVAN'S PICTURES. The build stamps the framed wall and
 * its lamps either way; this hangs the picture and its caption only when a
 * row called `name` is in CUSTOM_PAINTINGS (src/paintings.js). With no row,
 * nothing hangs, the caption stays off and the frame is a plain lit panel,
 * so there is never placeholder art. docs/paintings.md "Slots waiting for
 * art" lists every slot's name and size.
 *
 * `at` and `facing` are hangPainting's (bottom-left as the viewer sees it,
 * the way the picture looks). `sign` is the caption cell, a wall sign facing
 * the same way; its text is the row's `title`, wrapped to sign lines.
 */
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

/** A caption split into four sign lines of at most 15 characters. */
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
  // centre short captions vertically, the way the hand-written signs do
  const pad = out.length <= 2 ? 1 : 0
  return [...Array(pad).fill(''), ...out, '', '', '', ''].slice(0, 4)
}

/** A small street tree: a four-high trunk and a rounded crown. Needs two
 *  blocks of room on every side at y = 4. */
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

/*
 * LIT WINDOWS, for high rises and background buildings at night.
 *
 * The convention: a lit window is the window block itself swapped for a light
 * block, chosen per window by a hash of its plot-local position, so the same
 * windows are lit on every visit and no two floors share a pattern. About a
 * third lit reads as a city at night; all lit reads as a light box and none
 * reads as a ruin.
 *
 *   WINDOW_LIGHT.warm  'ochre_froglight' homes, dorms, campus, old brick
 *   WINDOW_LIGHT.cool  'sea_lantern'     offices and glass towers
 *   WINDOW_LIGHT.white 'pearlescent_froglight' a second office tone to mix in
 *
 * Every one of these really emits (blockLight.js EMISSION). Never use
 * 'redstone_lamp': it is the UNLIT lamp, has no emission and reads as a dark
 * square at night.
 *
 * Use whichever form fits how the wall is drawn:
 *
 *   // the build already loops over its windows
 *   s.set(x, y, z, windowLit(x, y, z) ? WINDOW_LIGHT.cool : 'glass')
 *
 *   // or after the wall is up, light a grid of windows in a flat rectangle
 *   // (one axis of a and b equal): every 3rd block across, every 4th up
 *   litWindows(s, [10, 3, 0], [40, 60, 0], { step: [3, 4], light: WINDOW_LIGHT.cool })
 *
 * Cost: each lit window is a level 15 emitter whose light floods up to 14
 * blocks, seeded when its chunk arrives. Chunks beyond the view distance are
 * never loaded, so a far skyline costs nothing until it is near. Keep the share
 * at or under 0.35 and put lit blocks only in the facade (one block thick),
 * so the flood stays outside or in one room. Check test/99-perf-budget.spec.js
 * and blockLight.sliceStats().totalMs on arrival after adding a tower.
 */
export const WINDOW_LIGHT = Object.freeze({
  warm: 'ochre_froglight',
  cool: 'sea_lantern',
  white: 'pearlescent_froglight',
})

/** Whether the window at plot-local (x, y, z) is lit. Deterministic. */
export function windowLit(x, y, z, share = 0.3, seed = 0) {
  let h = (Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791) ^ Math.imul(seed | 0, 2654435761)) >>> 0
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0
  return ((h ^ (h >>> 16)) & 0xffff) / 0x10000 < share
}

/**
 * Light a scattered share of windows on a flat wall rectangle. Cells are on a
 * `step` grid [along, up] starting at corner `a`; only chosen cells are
 * written, so the wall around them is left as built.
 */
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

/**
 * A street or path lamp: a post `h` blocks tall with a light on top, the way
 * a Minecraft city map does it. `head` is 'lantern' (warm, campus and homes)
 * or 'sea_lantern' (cool, offices and plazas). Space them about 10 to 12
 * apart along a walk so the ground between them never drops to light 0.
 * Writes y = 0..h; the ground under it is left as built.
 */
export function streetLamp(s, x, z, { post = 'dark_oak_fence', head = 'lantern', h = 3 } = {}) {
  s.pillar(x, z, 0, h - 1, post)
  s.set(x, h, z, head)
  return s
}
