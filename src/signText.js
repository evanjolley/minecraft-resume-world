import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { Color3 } from '@babylonjs/core/Maths/math.color.js'
import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import { SIGN_GEOMETRY } from './blockMeshes.js'
import { isSignId, isWallSign, isHangingSign, signNormal } from './blocks.js'

// Sign text. noa thin instances share vertices and materials, so the board is a block and the text is a
// separate mesh per sign. Glyphs live in one shared 128x66 atlas (a canvas per sign would be about 1 MB
// each) and every sign shares one material. Alpha tested, not blended: a texel is ink or nothing.

/** Blocks per font pixel. Vanilla: 0.015625 * RENDER_SCALE, = (1/64) * (2/3). */
const FONT_PX = 1 / 96

const LINE_HEIGHT = 10
export const SIGN_LINES = 4

// Monocraft: 6 font px advance, 9 px line box.
const GLYPH_W = 6
const GLYPH_H = 9

// SignBlockEntity.getMaxTextLineWidth() = 90, enforced in pixels (15 Monocraft characters).
const MAX_LINE_WIDTH = 90
const MAX_CHARS = Math.floor(MAX_LINE_WIDTH / GLYPH_W)

// SignRenderer.TEXT_OFFSET, in blocks before the 2/3 scale. The z puts the text 0.005 blocks proud of
// the board, vanilla's z-fighting fix.
const TEXT_OFFSET_Y = 0.33333334
const TEXT_INSET = 0.046666667 - (SIGN_GEOMETRY.BOARD_THICKNESS / 2) / 16

const WALL_PIVOT_DROP = 0.3125

// Canvas pixels per font pixel while rasterising, before the reduction to one texel per font pixel.
const SUPERSAMPLE = 8


// One transparent texel of gutter per atlas cell, so an off-by-one samples blank instead of a neighbour.
const PAD = 1
const CELL_W = GLYPH_W + 2 * PAD
const CELL_H = GLYPH_H + 2 * PAD

const FIRST_CHAR = 32
const LAST_CHAR = 126
const COLUMNS = 16
const ROWS = Math.ceil((LAST_CHAR - FIRST_CHAR + 1) / COLUMNS)

const ATLAS_W = COLUMNS * CELL_W
const ATLAS_H = ROWS * CELL_H

/** Vanilla's default sign text is DyeColor.BLACK, whose textColor is 0. */
const DEFAULT_COLOUR = '#000000'

const fontSpec = () => `${GLYPH_H * SUPERSAMPLE}px Monocraft, monospace`

// The atlas is one texel per font pixel. An 8x NEAREST atlas minified at about 3 texels per screen pixel
// sampled partial-coverage fringes by phase and made strokes uneven (test/90-sign-crispness.spec.js).
// Rasterise at 8x, then reduce each 8x8 block with a 50% coverage rule. No mipmaps: they average alpha
// and alpha-tested text would erode. nametag.js keeps 8x because it blends.

// Font pixel grid phase in the rasterisation, measured not assumed: Chromium and WebKit land Monocraft
// half a font pixel apart. Boundaries are where the row/column alpha sum jumps; the most common offset
// mod 8 wins.
const phaseOf = (profile, from = 0, to = profile.length) => {
  const jump = new Float64Array(SUPERSAMPLE)
  let any = false
  for (let i = from + 1; i < to; i++) {
    const d = Math.abs(profile[i] - profile[i - 1])
    if (d) any = true
    jump[i % SUPERSAMPLE] += d
  }
  if (!any) return -1
  let best = 0
  for (let i = 1; i < SUPERSAMPLE; i++) if (jump[i] > jump[best]) best = i
  return best
}

function gridPhase(src, hiW, hiH) {
  const rows = new Float64Array(hiH), cols = new Float64Array(hiW)
  for (let y = 0; y < hiH; y++) {
    for (let x = 0; x < hiW; x++) {
      const a = src[(y * hiW + x) * 4 + 3]
      rows[y] += a
      cols[x] += a
    }
  }
  return [phaseOf(cols), phaseOf(rows)]
}

/*
 * Per-glyph horizontal phase: f, i, k, l and t sit half a font pixel off Monocraft's grid, so the font-wide
 * vote made their stems two texels wide. Vertical stays on the global vote.
 */
function glyphPhaseX(src, hiW, col, row, globalX) {
  const x0 = col * GLYPH_W * SUPERSAMPLE
  const y0 = row * GLYPH_H * SUPERSAMPLE
  const w = GLYPH_W * SUPERSAMPLE
  const profile = new Float64Array(hiW)
  for (let y = y0; y < y0 + GLYPH_H * SUPERSAMPLE; y++) {
    for (let x = x0; x < x0 + w; x++) profile[x] += src[(y * hiW + x) * 4 + 3]
  }
  const own = phaseOf(profile, Math.max(0, x0 - 1), Math.min(hiW, x0 + w + 1))
  if (own < 0) return globalX
  // Shift the shorter way; an exact half moves the glyph left.
  let d = (own - globalX + SUPERSAMPLE) % SUPERSAMPLE
  if (d > SUPERSAMPLE / 2) d -= SUPERSAMPLE
  return globalX + d
}

// Drawn white so the material tints it.
function drawGlyphAtlas(texture) {
  const hiW = COLUMNS * GLYPH_W * SUPERSAMPLE
  const hiH = ROWS * GLYPH_H * SUPERSAMPLE

  const hi = document.createElement('canvas')
  hi.width = hiW
  hi.height = hiH
  const hiCtx = hi.getContext('2d', { willReadFrequently: true })
  hiCtx.clearRect(0, 0, hiW, hiH)
  hiCtx.font = fontSpec()
  hiCtx.textAlign = 'center'
  hiCtx.textBaseline = 'middle'
  hiCtx.fillStyle = 'rgb(255, 255, 255)'
  for (let code = FIRST_CHAR; code <= LAST_CHAR; code++) {
    const i = code - FIRST_CHAR
    const cx = (i % COLUMNS) * GLYPH_W * SUPERSAMPLE
    const cy = Math.floor(i / COLUMNS) * GLYPH_H * SUPERSAMPLE
    // Glyph middle 4.5 font px down its line box, the same anchor as nametag.js.
    hiCtx.fillText(String.fromCharCode(code),
      cx + (GLYPH_W * SUPERSAMPLE) / 2, cy + 4.5 * SUPERSAMPLE)
  }

  const src = hiCtx.getImageData(0, 0, hiW, hiH).data
  const [phaseX, phaseY] = gridPhase(src, hiW, hiH)
  const ctx = texture.getContext()
  const out = ctx.createImageData(ATLAS_W, ATLAS_H)
  const dst = out.data
  const half = (SUPERSAMPLE * SUPERSAMPLE) / 2

  for (let i = 0; i <= LAST_CHAR - FIRST_CHAR; i++) {
    const col = i % COLUMNS, row = Math.floor(i / COLUMNS)
    const glyphX = glyphPhaseX(src, hiW, col, row, phaseX)
    // Only this glyph's strip counts, or a shifted grid inks the next glyph's first pixel at a 50% tie.
    const lo = col * GLYPH_W * SUPERSAMPLE + phaseX - SUPERSAMPLE / 2
    const hi = lo + GLYPH_W * SUPERSAMPLE
    for (let py = 0; py < GLYPH_H; py++) {
      for (let px = 0; px < GLYPH_W; px++) {
        let covered = 0
        const sx = (col * GLYPH_W + px) * SUPERSAMPLE + glyphX
        const sy = (row * GLYPH_H + py) * SUPERSAMPLE + phaseY
        for (let y = 0; y < SUPERSAMPLE; y++) {
          const gy = Math.min(hiH - 1, sy + y)
          for (let x = 0; x < SUPERSAMPLE; x++) {
            const gx = sx + x
            if (gx < lo || gx >= hi || gx < 0 || gx >= hiW) continue
            covered += src[(gy * hiW + gx) * 4 + 3] / 255
          }
        }
        if (covered < half) continue
        const dx = col * CELL_W + PAD + px
        const dy = row * CELL_H + PAD + py
        const d = (dy * ATLAS_W + dx) * 4
        dst[d] = dst[d + 1] = dst[d + 2] = dst[d + 3] = 255
      }
    }
  }
  ctx.putImageData(out, 0, 0)
  texture.update(false)
}

// Reading direction is derived, never assumed, because Babylon is left-handed. A reader looks along -n,
// so right = (-n.z, 0, n.x). Works for all sixteen rotations. Checked in test/76-signs and 82-sign-rotation.
const readingDirection = (normal) => [-normal[2], 0, normal[0]]

function textAnchor(id, x, y, z, side = 'front') {
  const normal = signNormal(id)
  const G = SIGN_GEOMETRY
  const origin = [x + 0.5, 0, z + 0.5]

  if (isHangingSign(id)) {
    // Hanging sign: 14x10 board, y 0..10 px, 2 px thick.
    const out = 1 / 16 + TEXT_INSET
    origin[0] = x + 0.5 + normal[0] * out
    origin[2] = z + 0.5 + normal[2] * out
    origin[1] = y + 5 / 16
  } else if (isWallSign(id)) {
    // Wall sign: one of four facings, so axis arithmetic is fine. Derive from the vector, never the name.
    const a = normal[0] ? 0 : 2
    const s = normal[a]
    const wall = (1 - s) / 2
    origin[a] = [x, y, z][a] + wall + s * (G.WALL_FRONT / 16 + TEXT_INSET)
    origin[1] = y + 0.5 - WALL_PIVOT_DROP + TEXT_OFFSET_Y
  } else {
    // Standing sign: step out along the normal, since 12 of 16 rotations are off-axis.
    const out = (G.BOARD_THICKNESS / 2) / 16 + TEXT_INSET
    origin[0] = x + 0.5 + normal[0] * out
    origin[2] = z + 0.5 + normal[2] * out
    origin[1] = y + 0.5 + TEXT_OFFSET_Y
  }
  if (side === 'back') {
    // Back face (backText, 1.20+): through the board, normal reversed.
    const through = isHangingSign(id) ? 2 / 16 : G.BOARD_THICKNESS / 16
    const step = through + 2 * TEXT_INSET
    origin[0] -= normal[0] * step
    origin[2] -= normal[2] * step
    const back = [-normal[0], 0, -normal[2]]
    return { origin, right: readingDirection(back), normal: back }
  }
  return { origin, right: readingDirection(normal), normal }
}

// Built in local space around the anchor so noa's origin rebasing moves it.
function textVertexData(lines, right) {
  const positions = [], uvs = [], indices = [], normals = []
  for (let i = 0; i < SIGN_LINES; i++) {
    const text = String(lines[i] ?? '').slice(0, MAX_CHARS)
    if (!text) continue
    // Vanilla centres each line on -width/2 and stacks at i * 10 - 20 in y-down font space.
    const startU = -(text.length * GLYPH_W) / 2
    const top = -(i * LINE_HEIGHT - 20)

    for (let j = 0; j < text.length; j++) {
      const code = text.charCodeAt(j)
      if (code <= FIRST_CHAR || code > LAST_CHAR) continue
      const g = code - FIRST_CHAR
      const col = g % COLUMNS, row = Math.floor(g / COLUMNS)
      const u0 = startU + j * GLYPH_W, u1 = u0 + GLYPH_W
      const v0 = top, v1 = top - GLYPH_H

      const base = positions.length / 3
      for (const [u, v] of [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) {
        positions.push(right[0] * u * FONT_PX, v * FONT_PX, right[2] * u * FONT_PX)
      }
      // v runs down the canvas: v = canvasY / H, so the top of a cell has the smaller v. Flipping the whole
      // texture (as nametag.js does) would also swap atlas rows.
      const uMin = (col * CELL_W + PAD) / ATLAS_W
      const uMax = (col * CELL_W + PAD + GLYPH_W) / ATLAS_W
      const vTop = (row * CELL_H + PAD) / ATLAS_H
      const vBottom = (row * CELL_H + PAD + GLYPH_H) / ATLAS_H
      uvs.push(uMin, vTop, uMax, vTop, uMax, vBottom, uMin, vBottom)
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
      // Unlit, but Babylon computes bogus normals when missing and culling reads them.
      for (let k = 0; k < 4; k++) normals.push(0, 0, 1)
    }
  }
  const data = new VertexData()
  data.positions = positions
  data.uvs = uvs
  data.indices = indices
  data.normals = normals
  return data
}

// Registry. Module-level and writable before noa exists, because builds set text while stamping.

const texts = new Map()
const live = new Map()
const pending = new Set()

let ctx = null

const keyOf = (x, y, z) => `${x},${y},${z}`

/**
 * Put words on a sign.
 *
 * THIS IS THE CALL A BUILD MAKES. World coordinates, up to four lines, each
 * truncated at vanilla's 90-pixel line width (15 Monocraft characters):
 *
 *     import { setSignText } from '../signText.js'
 *     setSignText(-63, 137, 120, ['Stage 7', 'Patronus AI', '2026'])
 *
 * The sign block itself is placed the ordinary way -- `oak_sign` for a
 * standing one, which resolves to a facing on placement, or one of the eight
 * ids directly. Text set for a coordinate with no sign on it is kept and
 * drawn; text on a coordinate that stops being a sign is dropped.
 *
 * @param {number} x @param {number} y @param {number} z world coordinates
 * @param {string[]} lines up to four
 * @param {{colour?: string, side?: 'front'|'back'}} [opts] CSS colour (vanilla's
 *   default is black), and which face: every sign has a back since 1.20
 */
export function setSignText(x, y, z, lines, opts = {}) {
  const face = {
    lines: (Array.isArray(lines) ? lines : [lines]).slice(0, SIGN_LINES),
    colour: opts.colour ?? DEFAULT_COLOUR,
  }
  const key = keyOf(x, y, z)
  const was = texts.get(key)
  // Front and back are stored separately, as vanilla's two SignText objects.
  const entry = opts.side === 'back'
    ? { lines: was?.lines ?? [], colour: was?.colour ?? DEFAULT_COLOUR, back: face }
    : (was?.back ? { ...face, back: was.back } : face)
  texts.set(key, entry)
  if (ctx) renderSign(x, y, z, entry)
}

// For signScreen.js prefill. Returns the stored entry, not a copy.
export function signTextAt(x, y, z, side = 'front') {
  const entry = texts.get(keyOf(x, y, z))
  return side === 'back' ? entry?.back : entry
}

export function clearSignText(x, y, z) {
  const key = keyOf(x, y, z)
  texts.delete(key)
  pending.delete(key)
  disposeSign(key)
}

export const signTextEntries = () => [...texts.entries()]

export function signTextStats() {
  return {
    signs: live.size,
    textures: ctx ? 1 : 0,
    atlasBytes: ctx ? ATLAS_W * ATLAS_H * 4 : 0,
    vertices: [...live.values()].reduce((n, s) =>
      n + (s.mesh?.getTotalVertices() ?? 0) + (s.back?.getTotalVertices() ?? 0), 0),
    backs: [...live.values()].filter(s => s.back).length,
  }
}

function disposeSign(key) {
  const entry = live.get(key)
  if (!entry) return
  entry.mesh?.dispose()
  entry.back?.dispose()
  live.delete(key)
}

function materialFor(colour) {
  let mat = ctx.materials.get(colour)
  if (mat) return mat
  mat = ctx.noa.rendering.makeStandardMaterial(`sign-text-${colour}`)
  mat.diffuseTexture = ctx.atlas
  // Babylon adds emissive and ambient, so defaults would pin the quad white before the texture is sampled.
  mat.diffuseColor = Color3.FromHexString(colour)
  mat.emissiveColor = new Color3(0, 0, 0)
  mat.ambientColor = new Color3(0, 0, 0)
  mat.specularColor = new Color3(0, 0, 0)
  mat.disableLighting = true
  mat.backFaceCulling = false
  mat.freeze()
  ctx.materials.set(colour, mat)
  return mat
}

function renderSign(x, y, z, entry) {
  const key = keyOf(x, y, z)
  disposeSign(key)
  const signId = ctx.noa.getBlock(x, y, z)
  // Text cannot draw without the sign block (it decides the reading direction). Kept pending and retried
  // via the setBlock hook and a tick retry, since builds stamp through the chunk generator.
  if (!isSignId(signId)) { pending.add(key); return }
  pending.delete(key)

  const meshFor = (side, face) => {
    if (!face) return null
    const { origin, right } = textAnchor(signId, x, y, z, side)
    const data = textVertexData(face.lines, right)
    if (data.indices.length === 0) return null
    const mesh = new Mesh(`sign-text-${key}${side === 'back' ? '-back' : ''}`, ctx.scene)
    data.applyToMesh(mesh)
    mesh.material = materialFor(face.colour)
    mesh.isPickable = false
    // Static: noa's octree owns frustum culling and origin rebasing.
    ctx.noa.rendering.addMeshToScene(mesh, true, origin)
    return mesh
  }
  const mesh = meshFor('front', entry)
  const back = meshFor('back', entry.back)
  if (mesh || back) live.set(key, { mesh, back })
}

// The setBlock wrap is installed after installAttachment and installPlacementOrientation so it reads
// the resolved facing id.
export function installSignText(noa) {
  const scene = noa.rendering.getScene()
  // No mipmaps (alpha tested), NEAREST.
  const atlas = new DynamicTexture('sign-glyph-atlas', {
    width: ATLAS_W, height: ATLAS_H,
  }, scene, false, Texture.NEAREST_SAMPLINGMODE)
  atlas.hasAlpha = true
  atlas.wrapU = atlas.wrapV = Texture.CLAMP_ADDRESSMODE
  ctx = { noa, scene, atlas, materials: new Map() }
  drawGlyphAtlas(atlas)

  // Redraw once fonts load: the atlas is drawn once and would otherwise keep the fallback font forever.
  document.fonts?.ready?.then(() => { if (ctx) drawGlyphAtlas(atlas) })

  const originalSetBlock = noa.setBlock.bind(noa)
  noa.setBlock = (id, x, y, z) => {
    const result = originalSetBlock(id, x, y, z)
    const key = keyOf(x, y, z)
    const entry = texts.get(key)
    if (!entry) return result
    if (isSignId(noa.getBlock(x, y, z))) renderSign(x, y, z, entry)
    else clearSignText(x, y, z)
    return result
  }

  for (const [key, entry] of texts) {
    const [x, y, z] = key.split(',').map(Number)
    renderSign(x, y, z, entry)
  }

  // Text meshes live as long as their chunk; on unload the words go back to pending and are redrawn when
  // the chunk returns. Disposed rather than disabled to free GPU buffers.
  const inChunk = (key, i, j, k) => {
    const s = noa.world._chunkSize
    const [x, y, z] = key.split(',').map(Number)
    return Math.floor(x / s) === i && Math.floor(y / s) === j && Math.floor(z / s) === k
  }
  noa.world.on('chunkBeingRemoved', (requestID) => {
    if (live.size === 0) return
    const [i, j, k] = requestID.split('|').map(Number)
    for (const key of [...live.keys()]) {
      if (!inChunk(key, i, j, k)) continue
      disposeSign(key)
      if (texts.has(key)) pending.add(key)
    }
  })
  noa.world.on('chunkAdded', (chunk) => {
    if (pending.size === 0) return
    for (const key of [...pending]) {
      if (!inChunk(key, chunk.i, chunk.j, chunk.k)) continue
      const entry = texts.get(key)
      if (entry) renderSign(...key.split(',').map(Number), entry)
      else pending.delete(key)
    }
  })

  // Retry every 20 ticks; free once pending is empty.
  let tick = 0
  noa.on('tick', () => {
    if (pending.size === 0 || ++tick % 20) return
    for (const key of [...pending]) {
      const [x, y, z] = key.split(',').map(Number)
      const entry = texts.get(key)
      if (entry) renderSign(x, y, z, entry)
      else pending.delete(key)
    }
  })
}

