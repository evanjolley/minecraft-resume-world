// Wordmark drawn from our own stone texture, so no logo art is copied. 5x7 cells per glyph.

const G = {
  A: '.###.|#...#|#...#|#####|#...#|#...#|#...#',
  B: '####.|#...#|#...#|####.|#...#|#...#|####.',
  C: '.####|#....|#....|#....|#....|#....|.####',
  D: '####.|#...#|#...#|#...#|#...#|#...#|####.',
  E: '#####|#....|#....|####.|#....|#....|#####',
  F: '#####|#....|#....|####.|#....|#....|#....',
  G: '.####|#....|#....|#.###|#...#|#...#|.###.',
  H: '#...#|#...#|#...#|#####|#...#|#...#|#...#',
  I: '#####|..#..|..#..|..#..|..#..|..#..|#####',
  J: '....#|....#|....#|....#|#...#|#...#|.###.',
  K: '#...#|#..#.|#.#..|##...|#.#..|#..#.|#...#',
  L: '#....|#....|#....|#....|#....|#....|#####',
  M: '#...#|##.##|#.#.#|#.#.#|#...#|#...#|#...#',
  N: '#...#|##..#|#.#.#|#.#.#|#..##|#...#|#...#',
  O: '.###.|#...#|#...#|#...#|#...#|#...#|.###.',
  P: '####.|#...#|#...#|####.|#....|#....|#....',
  Q: '.###.|#...#|#...#|#...#|#.#.#|#..#.|.##.#',
  R: '####.|#...#|#...#|####.|#.#..|#..#.|#...#',
  S: '.####|#....|#....|.###.|....#|....#|####.',
  T: '#####|..#..|..#..|..#..|..#..|..#..|..#..',
  U: '#...#|#...#|#...#|#...#|#...#|#...#|.###.',
  V: '#...#|#...#|#...#|#...#|.#.#.|.#.#.|..#..',
  W: '#...#|#...#|#...#|#.#.#|#.#.#|##.##|#...#',
  X: '#...#|#...#|.#.#.|..#..|.#.#.|#...#|#...#',
  Y: '#...#|#...#|.#.#.|..#..|..#..|..#..|..#..',
  Z: '#####|....#|...#.|..#..|.#...|#....|#####',
}

const CELL = 4    // GUI px per block cell
const DEPTH = 4   // GUI px of extrusion below the face
const R = 4              // canvas px per GUI px

function layout(text) {
  const cells = []
  let x = 0
  for (const ch of text.toUpperCase()) {
    if (ch === ' ') { x += 3; continue }
    const rows = G[ch]?.split('|')
    if (!rows) continue
    rows.forEach((row, y) => [...row].forEach((c, i) => { if (c === '#') cells.push([x + i, y]) }))
    x += 6
  }
  return { cells, w: Math.max(0, x - 1), h: 7 }
}

const loadImage = (src) => new Promise((resolve, reject) => {
  const img = new Image()
  img.onload = () => resolve(img)
  img.onerror = reject
  img.src = src
})

export async function drawWordmark(canvas, text, edition, { stone = '/textures/stone.png' } = {}) {
  const { cells, w } = layout(text)
  const pad = 2
  const guiW = w * CELL + pad * 2
  const guiH = 44
  canvas.width = guiW * R
  canvas.height = guiH * R
  const ctx = canvas.getContext('2d')
  ctx.imageSmoothingEnabled = false

  let pattern = '#7d7d7d'
  try {
    const img = await loadImage(stone)
    const tile = document.createElement('canvas')
    tile.width = img.width * R
    tile.height = img.height * R
    const t = tile.getContext('2d')
    t.imageSmoothingEnabled = false
    t.drawImage(img, 0, 0, tile.width, tile.height)
    pattern = ctx.createPattern(tile, 'repeat')
  } catch { /* flat grey is still a wordmark */ }

  const set = new Set(cells.map(([x, y]) => `${x},${y}`))
  const has = (x, y) => set.has(`${x},${y}`)
  const ox = pad * R, oy = 3 * R
  const C = CELL * R
  const px = (x) => ox + x * C, py = (y) => oy + y * C

  // 1. Black outline around face and extrusion together.
  ctx.fillStyle = '#000'
  for (const [x, y] of cells) ctx.fillRect(px(x) - R, py(y) - R, C + 2 * R, C + DEPTH * R + 2 * R)

  // 2. The extrusion: stone, darkened, stepping down one GUI px at a time.
  for (let d = DEPTH; d >= 1; d--) {
    for (const [x, y] of cells) {
      ctx.fillStyle = pattern
      ctx.fillRect(px(x), py(y) + d * R, C, C)
    }
  }
  ctx.fillStyle = 'rgba(0,0,0,0.62)'
  for (const [x, y] of cells) ctx.fillRect(px(x), py(y) + R, C, C + (DEPTH - 1) * R)

  // 3. The face, then a one-pixel bevel on every outer edge of each letter.
  for (const [x, y] of cells) {
    ctx.fillStyle = pattern
    ctx.fillRect(px(x), py(y), C, C)
  }
  for (const [x, y] of cells) {
    const X = px(x), Y = py(y)
    ctx.fillStyle = 'rgba(255,255,255,0.38)'
    if (!has(x, y - 1)) ctx.fillRect(X, Y, C, R)
    if (!has(x - 1, y)) ctx.fillRect(X, Y, R, C)
    ctx.fillStyle = 'rgba(0,0,0,0.32)'
    if (!has(x, y + 1)) ctx.fillRect(X, Y + C - R, C, R)
    if (!has(x + 1, y)) ctx.fillRect(X + C - R, Y, R, C)
  }

  // 4. The edition ribbon, centred and overlapping the bottom edge the way
  //    Java's badge sits at y + 37 of the logo.
  if (edition) {
    try { await document.fonts?.load?.(`${8 * R}px Monocraft`) } catch { /* fallback font */ }
    const fs = 7 * R
    ctx.font = `${fs}px Monocraft, ui-monospace, monospace`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const label = edition.toUpperCase()
    const tw = ctx.measureText(label).width
    const cx = canvas.width / 2, cy = (guiH - 5.5) * R
    const bw = tw + 10 * R, bh = 10 * R
    ctx.fillStyle = '#000'
    ctx.fillRect(cx - bw / 2 - R, cy - bh / 2 - R, bw + 2 * R, bh + 2 * R)
    ctx.fillStyle = '#5a3f24'
    ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh)
    ctx.fillStyle = '#7a5631'
    ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, R)
    ctx.fillStyle = '#3b2814'
    ctx.fillRect(cx - bw / 2, cy + bh / 2 - R, bw, R)
    ctx.fillStyle = '#2a1a0a'
    ctx.fillText(label, cx + R, cy + R)
    ctx.fillStyle = '#f0e6c8'
    ctx.fillText(label, cx, cy)
  }
  return { w: guiW, h: guiH }
}
