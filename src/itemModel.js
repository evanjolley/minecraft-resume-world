import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { item } from './items.js'

// Extruded item model, after ItemModelGenerator: front and back quads 1/16 block apart (MIN_Z 7.5, MAX_Z 8.5)
// plus merged rim quads where opaque meets transparent. Texture row 0 is model y = 16; the back face is not
// mirrored. Divergences from vanilla: rim normals point outward (vanilla's LEFT/RIGHT are swapped) and rim
// UVs sample the pixel centre instead of a texel edge.

/** Solid alpha for both the rim scan and the material's alpha test, so geometry and cutout agree. */
const SOLID_ALPHA = 128

/** ItemModelGenerator's MIN_Z/MAX_Z, in blocks, either side of the centre. */
const HALF_DEPTH = 0.5 / 16

// Winding: Babylon's front face has (p1-p0) x (p2-p0) opposite to the normal (see CreatePlane), so each
// face lists (a, b) with a x b = -n and emits p0, p0+a, p0+a+b, p0+b.

/**
 * Extrude an RGBA sprite into vertex arrays. Pure and engine-free.
 *
 * @param {Uint8ClampedArray|Uint8Array} rgba tightly packed, 4 bytes per pixel
 * @returns {{positions:number[], normals:number[], uvs:number[], indices:number[], quads:number}}
 */
function extrudeSprite(rgba, width, height) {
  const positions = []
  const normals = []
  const uvs = []
  const indices = []
  let quads = 0

  const solid = (x, y) => {
    // Out of bounds is transparent, like vanilla, so full-bleed sprites get an outer rim.
    if (x < 0 || y < 0 || x >= width || y >= height) return false
    return rgba[(y * width + x) * 4 + 3] >= SOLID_ALPHA
  }

  // Model space in blocks, centred on the origin (ItemTransform's -0.5 shift baked in).
  const px = (x) => x / width - 0.5
  const py = (y) => 0.5 - y / height
  // v from the bottom because the texture is uploaded with invertY.
  const pu = (x) => x / width
  const pv = (y) => 1 - y / height

  const quad = (p, u) => {
    const base = positions.length / 3
    const ax = p[3] - p[0], ay = p[4] - p[1], az = p[5] - p[2]
    const bx = p[6] - p[0], by = p[7] - p[1], bz = p[8] - p[2]
    let nx = -(ay * bz - az * by)
    let ny = -(az * bx - ax * bz)
    let nz = -(ax * by - ay * bx)
    const len = Math.hypot(nx, ny, nz) || 1
    nx /= len; ny /= len; nz /= len

    for (let i = 0; i < 4; i++) {
      positions.push(p[i * 3], p[i * 3 + 1], p[i * 3 + 2])
      normals.push(nx, ny, nz)
      uvs.push(u[i * 2], u[i * 2 + 1])
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3)
    quads++
  }

  const zF = -HALF_DEPTH   // Minecraft's SOUTH face, the one facing the viewer
  const zB = HALF_DEPTH    // NORTH

  const x0 = px(0), x1 = px(width), yB = py(height), yT = py(0)
  const u0 = 0, u1 = 1, v0 = 0, v1 = 1

  // Front: one full quad, silhouette cut by the alpha test. a=+x, b=+y.
  quad(
    [x0, yB, zF, x1, yB, zF, x1, yT, zF, x0, yT, zF],
    [u0, v0, u1, v0, u1, v1, u0, v1],
  )
  // Back: U not mirrored, so a texel sits at the same model x on both faces.
  quad(
    [x0, yB, zB, x0, yT, zB, x1, yT, zB, x1, yB, zB],
    [u0, v0, u0, v1, u1, v1, u1, v0],
  )

  // Rim: four passes, each merging maximal runs of exposed edges (vanilla's Span).
  const run = (outer, inner, exposed, emit) => {
    for (let o = 0; o < outer; o++) {
      let start = -1
      for (let i = 0; i <= inner; i++) {
        const on = i < inner && exposed(o, i)
        if (on && start < 0) start = i
        if (!on && start >= 0) { emit(o, start, i - 1); start = -1 }
      }
    }
  }

  // UP: an opaque pixel with nothing above it. Quad at the pixel's top edge.
  run(height, width,
    (y, x) => solid(x, y) && !solid(x, y - 1),
    (y, a, b) => {
      const yy = py(y), xa = px(a), xb = px(b + 1)
      const ua = pu(a), ub = pu(b + 1), v = pv(y + 0.5)
      // a=+x, b=+z
      quad([xa, yy, zF, xb, yy, zF, xb, yy, zB, xa, yy, zB],
        [ua, v, ub, v, ub, v, ua, v])
    })

  // DOWN: nothing below. Quad at the pixel's bottom edge. a=+z, b=+x.
  run(height, width,
    (y, x) => solid(x, y) && !solid(x, y + 1),
    (y, a, b) => {
      const yy = py(y + 1), xa = px(a), xb = px(b + 1)
      const ua = pu(a), ub = pu(b + 1), v = pv(y + 0.5)
      quad([xa, yy, zF, xa, yy, zB, xb, yy, zB, xb, yy, zF],
        [ua, v, ua, v, ub, v, ub, v])
    })

  // LEFT: nothing to the -x side. Quad at the pixel's left edge. a=+y, b=+z.
  run(width, height,
    (x, y) => solid(x, y) && !solid(x - 1, y),
    (x, a, b) => {
      const xx = px(x), yb = py(b + 1), yt = py(a)
      const vb = pv(b + 1), vt = pv(a), u = pu(x + 0.5)
      quad([xx, yb, zF, xx, yt, zF, xx, yt, zB, xx, yb, zB],
        [u, vb, u, vt, u, vt, u, vb])
    })

  // RIGHT: nothing to the +x side. Quad at the pixel's right edge. a=+z, b=+y.
  run(width, height,
    (x, y) => solid(x, y) && !solid(x + 1, y),
    (x, a, b) => {
      const xx = px(x + 1), yb = py(b + 1), yt = py(a)
      const vb = pv(b + 1), vt = pv(a), u = pu(x + 0.5)
      quad([xx, yb, zF, xx, yb, zB, xx, yt, zB, xx, yt, zF],
        [u, vb, u, vb, u, vt, u, vt])
    })

  return { positions, normals, uvs, indices, quads }
}

// Display transforms, verbatim from assets/minecraft/models/item/{generated,handheld,handheld_rod}.json
// (unchanged 1.16.5 to 26.1). Translations are in model units (1/16 block). No `gui` entry: vanilla uses
// NO_TRANSFORM there.

const DISPLAY = {
  generated: {
    firstperson_righthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: 0.68 },
    thirdperson_righthand: { rotation: [0, 0, 0], translation: [0, 3, 1], scale: 0.55 },
  },
  handheld: {
    firstperson_righthand: { rotation: [0, -90, 25], translation: [1.13, 3.2, 1.13], scale: 0.68 },
    thirdperson_righthand: { rotation: [0, -90, 55], translation: [0, 4, 0.5], scale: 0.85 },
  },
  handheld_rod: {
    firstperson_righthand: { rotation: [0, 90, 25], translation: [0, 1.6, 0.8], scale: 0.68 },
    thirdperson_righthand: { rotation: [0, 90, 55], translation: [0, 4, 2.5], scale: 0.85 },
  },
}

/** Vanilla model parent for an item; items.js lists exceptions, default `item/generated`. */
export const displayFor = (itemId, context) =>
  DISPLAY[item(itemId)?.model ?? 'generated'][context]

/** url -> in-flight decode. Each sprite is extruded once per page; keyed by URL since items can share one. */
const pending = new Map()

/** url -> VertexData once decoded, for a synchronous check (a resolved promise still costs a frame). */
const ready = new Map()

export const itemModelStats = { builds: 0, hits: 0, quads: 0, buildMs: 0 }

function decode(url) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = img.width
      c.height = img.height
      // willReadFrequently: these canvases exist only to be read back.
      const ctx = c.getContext('2d', { willReadFrequently: true })
      ctx.drawImage(img, 0, 0)
      resolve(ctx.getImageData(0, 0, img.width, img.height))
    }
    img.onerror = () => reject(new Error(`item sprite failed to load: ${url}`))
    img.src = url
  })
}

/** Built geometry for this sprite, or null. Synchronous. */
export function cachedItemGeometry(url) {
  const data = ready.get(url)
  if (data) itemModelStats.hits++
  return data ?? null
}

/** Extruded mesh data for one sprite, built once on first use and cached forever. */
export function loadItemGeometry(url) {
  const done = ready.get(url)
  if (done) { itemModelStats.hits++; return Promise.resolve(done) }

  const inflight = pending.get(url)
  if (inflight) { itemModelStats.hits++; return inflight }

  const built = decode(url).then((image) => {
    const t0 = performance.now()
    const { positions, normals, uvs, indices, quads } =
      extrudeSprite(image.data, image.width, image.height)
    const data = new VertexData()
    data.positions = positions
    data.normals = normals
    data.uvs = uvs
    data.indices = indices
    itemModelStats.builds++
    itemModelStats.quads += quads
    itemModelStats.buildMs += performance.now() - t0
    ready.set(url, data)
    return data
  })

  pending.set(url, built)
  return built
}

export const itemTextureUrl = (def) => `/textures/item/${def.texture}.png`

// Item sprites as Babylon textures, one per URL per scene. invertY must be true (unlike heldItem.js's atlas),
// matching extrudeSprite's v = 1 - row/height.
const textures = new Map()
export function itemTexture(scene, url) {
  let t = textures.get(url)
  if (!t) {
    // NEAREST: a 16x16 sprite filtered bilinearly is a smudge.
    t = new Texture(url, scene, true, true, Texture.NEAREST_SAMPLINGMODE)
    t.hasAlpha = true
    textures.set(url, t)
  }
  return t
}
