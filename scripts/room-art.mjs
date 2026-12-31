#!/usr/bin/env node
/*
 * Our own wall art for the room passes: the Annenberg portraits (fictional
 * sitters, no likeness of anyone) and the school and dorm posters. Drawn
 * here from a palette and a few shapes, deterministic, and written to
 * paintings-src/ already scaled up (nearest) to the row's `px`, because
 * custom paintings are sampled trilinear and a 24 px portrait would blur.
 *
 *   node scripts/room-art.mjs && npm run paintings -- --custom
 */
import sharp from 'sharp'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'paintings-src')
const hex = (/** @type {string} */ h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16))
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t))

function canvas(w, h, bg) {
  const px = new Uint8Array(w * h * 3)
  const c = {
    w, h, px,
    set(x, y, col) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < w && y < h) px.set(typeof col === 'string' ? hex(col) : col, (y * w + x) * 3) },
    get(x, y) { const i = (y * w + x) * 3; return [px[i], px[i + 1], px[i + 2]] },
    rect(x, y, rw, rh, col) { for (let j = 0; j < rh; j++) for (let i = 0; i < rw; i++) c.set(x + i, y + j, col) },
    oval(cx, cy, rx, ry, col, keep = () => true) {
      for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++)
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1 && keep(x, y)) c.set(x, y, col)
    },
    line(x0, y0, x1, y1, col) {
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1)
      for (let i = 0; i <= n; i++) c.set(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, col)
    },
    /** 3x5 capitals, `s` pixels a stroke. */
    text(str, x, y, col, s = 1) {
      for (const ch of str) {
        const g = FONT[ch] ?? FONT[' ']
        g.forEach((row, j) => [...row].forEach((b, i) => { if (b === '1') c.rect(x + i * s, y + j * s, s, s, col) }))
        x += (g[0].length + 1) * s
      }
    },
  }
  if (bg) c.rect(0, 0, w, h, bg)
  return c
}

const FONT = {
  ' ': ['000', '000', '000', '000', '000'],
  R: ['110', '101', '110', '101', '101'], E: ['111', '100', '110', '100', '111'],
  A: ['010', '101', '111', '101', '101'], D: ['110', '101', '101', '101', '110'],
  M: ['10001', '11011', '10101', '10001', '10001'], N: ['1001', '1101', '1011', '1001', '1001'],
  B: ['110', '101', '110', '101', '110'], C: ['011', '100', '100', '100', '011'],
  X: ['101', '101', '010', '101', '101'], Y: ['101', '101', '010', '010', '010'],
  2: ['110', '001', '010', '100', '111'], '+': ['000', '010', '111', '010', '000'],
  '=': ['000', '111', '000', '111', '000'], '-': ['000', '000', '111', '000', '000'],
}

/** A gilt frame `t` thick round the edge, bevelled light top-left. */
function gilt(c, t = 2) {
  const [lo, mid, hi] = ['#5e4012', '#b8892d', '#e6c66b'].map(hex)
  for (let i = 0; i < t; i++) {
    const tone = i === 0 ? lo : i === t - 1 ? mid : hi
    for (let x = i; x < c.w - i; x++) { c.set(x, i, i ? hi : lo); c.set(x, c.h - 1 - i, tone) }
    for (let y = i; y < c.h - i; y++) { c.set(i, y, i ? hi : lo); c.set(c.w - 1 - i, y, tone) }
  }
  for (let x = t; x < c.w - t; x++) { c.set(x, t, lo); c.set(x, c.h - 1 - t, lo) }
  for (let y = t; y < c.h - t; y++) { c.set(t, y, lo); c.set(c.w - 1 - t, y, lo) }
}

/* ---- Annenberg portraits, 24 x 48, one block wide and two high ---- */

const SITTERS = [
  { skin: '#e0b48f', hair: '#d8d4cc', coat: '#141414', bg: '#2b2116', beard: true },
  { skin: '#c99272', hair: '#3a2a1e', coat: '#7a1420', bg: '#1f1a14', robe: true },
  { skin: '#e8c3a2', hair: '#8a8a86', coat: '#1d2433', bg: '#2a2418', glasses: true, bald: true },
  { skin: '#8d5a3c', hair: '#1a1410', coat: '#141414', bg: '#241c12', beard: true },
  { skin: '#dcae8a', hair: '#6b4a2a', coat: '#23331f', bg: '#2d2215', long: true },
  { skin: '#b87d5a', hair: '#e8e6e0', coat: '#5c1018', bg: '#1d1811', robe: true, glasses: true },
  { skin: '#e4bc98', hair: '#4a3626', coat: '#1a1a1e', bg: '#2a1f14', bald: true },
  { skin: '#a8714f', hair: '#2a2420', coat: '#2c2a40', bg: '#231b13', long: true, glasses: true },
]

function portrait(p) {
  const c = canvas(24, 48, p.bg)
  const bg = hex(p.bg)
  for (let y = 3; y < 45; y++) for (let x = 3; x < 21; x++) {          // warm glow behind the head, dark at the foot
    const d = Math.hypot((x - 11) / 9, (y - 18) / 14)
    c.set(x, y, mix(mix(bg, hex('#5a4128'), Math.max(0, 0.7 - d)), [8, 6, 4], Math.max(0, (y - 30) / 40)))
  }
  const coat = hex(p.coat), skin = hex(p.skin), hair = hex(p.hair), dark = mix(skin, [40, 20, 10], 0.35)
  for (let y = 29; y < 45; y++) {                                       // shoulders, widening to the frame
    const half = Math.min(9, 4 + (y - 29) * 0.9)
    for (let x = Math.round(12 - half); x < 12 + half; x++) c.set(x, y, mix(coat, [255, 255, 255], x > 13 ? 0 : 0.08))
  }
  if (p.robe) for (const x of [8, 15]) c.line(x, 31, x - (x < 12 ? 2 : -2), 44, '#d9c48a')   // academic bands
  c.rect(11, 27, 3, 3, dark)                                            // neck
  for (let y = 29; y < 36; y++) for (let x = 12 - (35 - y) / 3; x < 12 + (35 - y) / 3; x++) c.set(x, y, '#ece6d6')  // white stock
  if (!p.robe) c.rect(11, 30, 2, 2, '#3a3a3a')                          // knot
  c.oval(11.5, 21, 4, 5.5, skin)
  for (let y = 16; y < 27; y++) c.set(15, y, dark)                      // shadow side
  c.set(10, 20, '#2a1a12'); c.set(13, 20, '#2a1a12')                    // eyes
  c.set(12, 22, dark); c.rect(11, 24, 2, 1, mix(skin, [120, 40, 40], 0.4))
  if (p.glasses) { c.rect(9, 20, 2, 1, '#c8a24a'); c.rect(13, 20, 2, 1, '#c8a24a'); c.set(12, 20, '#c8a24a') }
  if (p.bald) { c.rect(7, 18, 2, 5, hair); c.rect(15, 18, 2, 5, hair) }
  else c.oval(11.5, 17, 5, 3.5, hair, (x, y) => y <= 17 || x < 8 || x > 15)
  if (p.long) { c.rect(6, 17, 2, 10, hair); c.rect(16, 17, 2, 10, hair) }
  if (p.beard) c.oval(11.5, 25, 4, 3, hair, (x, y) => y >= 24)
  gilt(c, 3)
  return c
}

/* ---- posters, 48 x 48, one block ---- */

const POSTERS = {
  world(c) {
    c.rect(0, 0, 48, 48, '#2f6597')
    for (let i = 4; i < 48; i += 8) { c.line(i, 0, i, 47, '#3c76a8'); c.line(0, i, 47, i, '#3c76a8') }
    const land = '#6c9a48', sand = '#c9b27a'
    c.oval(10, 14, 7, 6, land); c.oval(13, 21, 3, 4, land); c.oval(16, 30, 4, 8, land)          // the Americas
    c.oval(25, 14, 4, 4, land); c.oval(27, 27, 5, 8, sand); c.oval(28, 24, 4, 4, land)         // Europe, Africa
    c.oval(36, 14, 9, 6, land); c.oval(34, 21, 3, 3, sand); c.oval(39, 33, 5, 3, sand)          // Asia, Australia
    c.oval(24, 4, 20, 2, '#e8eef2'); c.oval(24, 46, 22, 2, '#e8eef2')
    gilt(c, 2)
  },
  elements(c) {
    c.rect(0, 0, 48, 48, '#efe8d6')
    c.rect(3, 3, 42, 6, '#24324a')
    const fam = ['#d9534f', '#f0ad4e', '#e6d36a', '#7fbf6a', '#5bc0de', '#6c8ed8', '#a77bd1', '#c7c7c7']
    const at = (col, row, k) => c.rect(6 + col * 2, 13 + row * 3, 2, 2, mix(hex(fam[k]), [255, 255, 255], (col + row) % 2 ? 0.15 : 0))
    at(0, 0, 0); at(17, 0, 6)
    for (let row = 1; row < 7; row++) for (let col = 0; col < 18; col++) {
      if (row < 3 && col > 1 && col < 12) continue
      at(col, row, col < 2 ? col : col < 12 ? 2 + (col % 2) : col < 16 ? 4 + (col % 2) : 6 + (col % 2))
    }
    for (let row = 0; row < 2; row++) for (let col = 3; col < 17; col++) at(col, 7.5 + row, 7 - row * 3)
    gilt(c, 2)
  },
  read(c) {
    c.rect(0, 0, 48, 48, '#f2c230')
    c.text('READ', 9, 6, '#1d2a44', 2)
    const books = ['#b33a3a', '#2e5c8a', '#3f7a4a', '#7a3f7a', '#d9762b', '#24324a']
    let x = 8
    for (let i = 0; i < 9; i++) { const h = 12 + (i * 5) % 7; c.rect(x, 40 - h, 3, h, books[i % 6]); c.rect(x, 36 - h + 6, 3, 1, '#f2e6c0'); x += i === 5 ? 5 : 3 }
    c.line(36, 39, 41, 28, '#8a5a2b'); c.rect(6, 40, 36, 2, '#5e3b1a')
    c.rect(2, 2, 44, 1, '#fff2b0'); c.rect(2, 45, 44, 1, '#c99a1a')
  },
  pennant(c) {
    c.rect(0, 0, 48, 48, '#c4c8cc')                                    // Mustang blue, silver and green
    c.rect(6, 8, 3, 34, '#6b4a2a')
    for (let x = 9; x < 44; x++) { const half = 14 * (1 - (x - 9) / 36); c.rect(x, 22 - half, 1, half * 2 + 1, '#1f4f9a') }
    c.rect(9, 9, 4, 27, '#2f8a3e')
    c.text('MN', 16, 20, '#ffffff')
    gilt(c, 2)
  },
  chalk(c) {
    c.rect(0, 0, 48, 48, '#2e4a3a')
    for (let i = 0; i < 60; i++) c.set((i * 37) % 44 + 2, (i * 23) % 44 + 2, '#3d5a48')         // old smudges
    const w = '#e8ece4'
    c.text('A2+B2', 5, 6, w); c.text('=C2', 25, 6, w)
    c.line(6, 40, 26, 40, w); c.line(26, 40, 26, 22, w); c.line(6, 40, 26, 22, w)              // right triangle
    c.rect(23, 37, 3, 1, w); c.rect(23, 37, 1, 3, w)
    c.text('C', 12, 26, '#f3d36b'); c.text('B', 28, 29, '#f3d36b'); c.text('A', 15, 42, '#f3d36b')
    for (let x = 30; x < 45; x++) c.set(x, 40 - ((x - 37.5) ** 2) / 3.2, '#9fd3e6')          // a parabola
    c.line(30, 40, 44, 40, w); c.line(37, 22, 37, 42, w)
    c.rect(0, 0, 48, 2, '#7a5530'); c.rect(0, 46, 48, 2, '#7a5530'); c.rect(0, 0, 2, 48, '#7a5530'); c.rect(46, 0, 2, 48, '#7a5530')
  },
  solar(c) {
    c.rect(0, 0, 48, 48, '#0c0f24')
    for (let i = 0; i < 40; i++) c.set((i * 29 + 7) % 48, (i * 17 + 3) % 48, i % 3 ? '#5a6080' : '#e8e8ff')
    c.oval(-6, 24, 14, 16, '#f6a21a'); c.oval(-7, 24, 11, 13, '#ffd35a')
    const planets = [[11, 2, '#9a8f86'], [15, 2.5, '#e3b55a'], [20, 2.5, '#4a8ad8'], [25, 2, '#c4502e'], [32, 4.5, '#d9a66b'], [41, 3.5, '#e6cf8a'], [41, 0, '']]
    for (const [x, r, col] of planets) if (r) c.oval(x, 24, r, r, col)
    c.line(35, 26, 47, 22, '#c9b27a')                                    // a ring
    c.set(20, 21, '#e8e8ff')
  },
  landscape(c) {
    for (let y = 0; y < 48; y++) c.rect(0, y, 48, 1, mix(hex('#f0a868'), hex('#6a7fb8'), 1 - y / 26))
    c.oval(34, 20, 4, 4, '#ffe8a0')
    for (let x = 0; x < 48; x++) {
      const far = 18 + Math.abs(((x * 7) % 26) - 13) / 2, near = 24 + Math.abs(((x * 5 + 9) % 30) - 15) / 2.5
      c.rect(x, far, 1, 48, '#6a6d8e'); c.rect(x, near, 1, 48, '#41536a')
    }
    c.rect(0, 33, 48, 15, '#3a6a8a'); for (let x = 30; x < 38; x += 2) c.rect(x, 35 + (x % 4), 2, 1, '#f0c890')
    for (const [x, h] of [[4, 12], [9, 9], [42, 11], [14, 7]]) for (let j = 0; j < h; j++) c.rect(x - Math.floor(j / 3), 40 - h + j, 1 + 2 * Math.floor(j / 3), 1, '#1f3524')
    c.rect(0, 40, 48, 8, '#24402a')
    gilt(c, 2)
  },
  abstract(c) {
    c.rect(0, 0, 48, 48, '#ede4d0')
    c.oval(17, 17, 11, 11, '#d0533a')
    c.rect(24, 6, 6, 36, '#24324a')
    for (let j = 0; j < 18; j++) c.rect(28 + (18 - j) / 2, 26 + j, j, 1, '#e3b23c')
    c.oval(34, 14, 5, 5, '#3f7a6a')
    c.rect(6, 36, 18, 3, '#1a1a1a')
    c.rect(0, 0, 48, 1, '#1a1a1a'); c.rect(0, 47, 48, 1, '#1a1a1a'); c.rect(0, 0, 1, 48, '#1a1a1a'); c.rect(47, 0, 1, 48, '#1a1a1a')
  },
  seascape(c) {
    for (let y = 0; y < 30; y++) c.rect(0, y, 48, 1, mix(hex('#9cc8e8'), hex('#e8f0f4'), y / 30))
    c.oval(12, 8, 6, 2, '#ffffff'); c.oval(34, 12, 8, 2, '#ffffff')
    for (let y = 30; y < 48; y++) c.rect(0, y, 48, 1, mix(hex('#3b7fa8'), hex('#1e4a6e'), (y - 30) / 18))
    for (let i = 0; i < 20; i++) c.rect((i * 13) % 44, 32 + (i * 7) % 15, 3, 1, '#8cc0dc')
    for (let j = 0; j < 16; j++) c.rect(22 - j * 0.6, 12 + j, j * 0.6 + 1, 1, '#f6f2e6')    // sail
    for (let j = 0; j < 12; j++) c.rect(24, 15 + j, 1 + j * 0.5, 1, '#e8e0cc')
    c.rect(23, 11, 1, 18, '#5e3b1a'); c.rect(15, 29, 16, 2, '#7a2a1f'); c.rect(17, 31, 12, 1, '#5e1d16')
    gilt(c, 2)
  },
}

/** Write a canvas `k` times bigger, nearest, so the trilinear sampler keeps the pixels. */
const write = (c, name, k) => sharp(Buffer.from(c.px), { raw: { width: c.w, height: c.h, channels: 3 } })
  .resize(c.w * k, c.h * k, { kernel: 'nearest' }).png({ compressionLevel: 9 }).toFile(join(OUT, `${name}.png`))

await Promise.all([
  ...SITTERS.map((p, i) => write(portrait(p), `portrait_${i + 1}`, 4)),
  ...Object.entries(POSTERS).map(([k, draw]) => { const c = canvas(48, 48); draw(c); return write(c, `poster_${k}`, 2) }),
])
console.log(`room art: ${SITTERS.length} portraits, ${Object.keys(POSTERS).length} posters -> paintings-src/`)
