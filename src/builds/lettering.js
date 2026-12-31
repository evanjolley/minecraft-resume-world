// Digits and symbols on font.js's 3x5 grid. Which walls to mirror is decided per call (docs/builds/README.md); test/99-chapters-4-6.spec.js reads the blocks back.
import { GLYPHS } from './font.js'

const EXTRA = {
  0: ['###', '#.#', '#.#', '#.#', '###'],
  1: ['.#.', '##.', '.#.', '.#.', '###'],
  2: ['###', '..#', '###', '#..', '###'],
  3: ['###', '..#', '.##', '..#', '###'],
  4: ['#.#', '#.#', '###', '..#', '..#'],
  5: ['###', '#..', '###', '..#', '###'],
  6: ['###', '#..', '###', '#.#', '###'],
  7: ['###', '..#', '..#', '..#', '..#'],
  8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '###'],
  '#': ['#.#', '###', '#.#', '###', '#.#'],
  $: ['.##', '##.', '.#.', '.##', '##.'],
  '+': ['...', '.#.', '###', '.#.', '...'],
  '-': ['...', '...', '###', '...', '...'],
  '>': ['#..', '.#.', '..#', '.#.', '#..'],
  '.': ['...', '...', '...', '...', '.#.'],
  '/': ['..#', '..#', '.#.', '#..', '#..'],
}

const ALL_GLYPHS = { ...GLYPHS, ...EXTRA }

export const wordWidth = (text) => text.length * 4 - 1

/** Five strings, top row first, as `pattern` wants for a wall. */
export function wordRows(text, mirror = false) {
  const rows = ['', '', '', '', '']
  ;[...text].forEach((ch, i) => {
    const g = ALL_GLYPHS[ch]
    if (!g) throw new Error(`no glyph for ${JSON.stringify(ch)} in ${JSON.stringify(text)}`)
    for (let r = 0; r < 5; r++) rows[r] += (i ? '.' : '') + g[r]
  })
  return mirror ? rows.map(r => [...r].reverse().join('')) : rows
}

