import { Texture } from '@babylonjs/core/Materials/Textures/texture.js'
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture.js'
import { Color3 } from '@babylonjs/core/Maths/math.color.js'
import { Mesh } from '@babylonjs/core/Meshes/mesh.js'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData.js'
import { PAINTINGS, artUrl, CUSTOM_PX_PER_BLOCK } from './paintings.js'
import {
  isPaintingId, paintingNormal, PAINTING_WALL, PAINTING_KEYS, PAINTING_DEPTH,
} from './blocks.js'

// A painting is a block here (an entity in vanilla) so targeting, outline, loot, attachment and origin rebasing come free.
// Every cell is a painting_wall_<facing> frame block 1/16 deep (vanilla Painting.DEPTH); the picture is one quad mesh per painting.
// Textures are cached per name and loaded lazily, not packed in a global atlas: paintings do not share pictures.

// Picture plane, on the frame's front face as in 1.21.8. ART_DEPTH_UNITS keeps it clear.
const ART_PROUD = 0

// gl.polygonOffset units toward the camera. A fixed geometric offset loses to depth precision at range, and highlight.js's outline margin is 41/z steps,
// so 2 steps beats the frame and still loses to the outline (test/89-painting-depth). Frozen materials still honour zOffset.
const ART_DEPTH_UNITS = -2

// Slope term: units alone lose at grazing angles (89 measured it); the slope term is zero head-on.
const ART_DEPTH_FACTOR = -1

// Viewer's right is derived, never assumed: viewer looks along -normal, so right = (-n.z, 0, n.x). Babylon is left-handed (docs/builds/README.md); test/87-paintings checks it.
export const viewerRight = (normal) => [-normal[2], 0, normal[0]]

// Module-level so builds can register before the renderer exists, like signText.js.

const hung = new Map()
const cellOwner = new Map()
const live = new Map()
const pending = new Set()

let ctx = null

const keyOf = (x, y, z) => `${x},${y},${z}`

/**
 * Hang a painting from a build: hangPainting(s, [12, 4, 0], 'south', 'millard_north').
 * Writes both the frame blocks and the art from one set of numbers.
 *
 * @param {*} s        the stamper, plot-local; blocks go through `s.set`.
 * @param {number[]} at PLOT-LOCAL [x, y, z] of the bottom-left cell as a viewer sees it.
 * @param {string} facing which way the picture looks: 'north' | 'south' | 'east' | 'west'.
 * @param {string} name a key in src/paintings.js.
 */
export function hangPainting(s, at, facing, name) {
  const v = PAINTINGS.get(name)
  if (!v) {
    throw new Error(`no painting called "${name}". `
      + `Add a row to CUSTOM_PAINTINGS in src/paintings.js and run \`npm run paintings\`.`)
  }
  // North's block key is the bare `painting`, so a template string is wrong for one facing.
  const blockKey = PAINTING_KEYS.get(facing)
  if (!blockKey) {
    throw new Error(`painting "${name}" wants to face "${facing}"; `
      + 'a painting hangs on a wall, so it must face north, south, east or west.')
  }
  const [lx, ly, lz] = at
  const normal = paintingNormal(PAINTING_WALL.get(facing))
  const right = viewerRight(normal)

  for (let u = 0; u < v.w; u++) {
    for (let vy = 0; vy < v.h; vy++) {
      s.set(lx + right[0] * u, ly + vy, lz + right[2] * u, blockKey)
    }
  }

  const [wx, wy, wz] = s.toWorld(lx, ly, lz)
  registerPainting(wx, wy, wz, facing, name)
  return s
}

export function registerPainting(x, y, z, facing, name) {
  const v = PAINTINGS.get(name)
  if (!v) throw new Error(`no painting called "${name}"`)
  const key = keyOf(x, y, z)
  clearPainting(x, y, z)
  const entry = { name, facing, w: v.w, h: v.h, custom: v.custom }
  hung.set(key, entry)

  const normal = paintingNormal(PAINTING_WALL.get(facing))
  const right = viewerRight(normal)
  for (let u = 0; u < v.w; u++) {
    for (let vy = 0; vy < v.h; vy++) {
      cellOwner.set(keyOf(x + right[0] * u, y + vy, z + right[2] * u), key)
    }
  }
  if (ctx) render(x, y, z, entry)
  return entry
}

export function paintingAt(x, y, z) {
  const anchor = cellOwner.get(keyOf(x, y, z))
  return anchor ? { anchor, ...hung.get(anchor) } : null
}

export const paintingEntries = () => [...hung.entries()]

export const paintingStats = () => ({
  hung: hung.size,
  drawn: live.size,
  pending: pending.size,
  textures: ctx ? ctx.textures.size : 0,
})

export function clearPainting(x, y, z) {
  const key = keyOf(x, y, z)
  const entry = hung.get(key)
  if (!entry) return
  disposeMesh(key)
  hung.delete(key)
  pending.delete(key)
  for (const [cell, anchor] of cellOwner) {
    if (anchor === key) cellOwner.delete(cell)
  }
}

function disposeMesh(key) {
  const e = live.get(key)
  if (!e) return
  e.mesh.dispose()
  live.delete(key)
  releaseArt(e.name)
}

// Free the material and texture when the last painting showing it goes.
function releaseArt(name) {
  if (name == null || !ctx) return
  for (const e of live.values()) if (e.name === name) return
  ctx.materials.get(name)?.dispose()
  ctx.materials.delete(name)
  ctx.textures.get(name)?.dispose()
  ctx.textures.delete(name)
}

// One texture per painting name. Custom photographs are trilinear with mipmaps to avoid moire; vanilla pixel art stays NEAREST.
function textureFor(name, custom) {
  let tex = ctx.textures.get(name)
  if (tex) return tex
  const url = artUrl(name)
  tex = new Texture(
    url, ctx.scene,
    /* noMipmap  */ !custom,
    /* invertY   */ false,
    custom ? Texture.TRILINEAR_SAMPLINGMODE : Texture.NEAREST_SAMPLINGMODE,
  )
  // CLAMP: bilinear filtering would wrap half a texel from the opposite edge.
  tex.wrapU = tex.wrapV = Texture.CLAMP_ADDRESSMODE
  // Deploys build CE textures with no vanilla painting art, so a failed load shows a flat placeholder rather than a hole.
  tex.onLoadErrorObservable?.addOnce?.(() => {
    console.warn(`painting art missing: ${url} -- drawing a blank canvas.`
      + ' Run `npm run paintings` (vanilla art needs a local Minecraft install).')
  })
  ctx.textures.set(name, tex)
  return tex
}

function materialFor(name, custom) {
  let mat = ctx.materials.get(name)
  if (mat) return mat
  mat = ctx.noa.rendering.makeStandardMaterial(`painting-${name}`)
  styleArt(mat, textureFor(name, custom))
  mat.freeze()
  ctx.materials.set(name, mat)
  return mat
}

function styleArt(mat, tex) {
  mat.diffuseTexture = tex
  // Unlit on purpose: a photograph must read in a dark room. Babylon adds emissive and ambient, so both are zeroed.
  mat.diffuseColor = new Color3(0, 0, 0)
  mat.emissiveTexture = mat.diffuseTexture
  mat.emissiveColor = new Color3(1, 1, 1)
  mat.ambientColor = new Color3(0, 0, 0)
  mat.specularColor = new Color3(0, 0, 0)
  mat.disableLighting = true
  mat.backFaceCulling = true
  // Depth bias on the shared material; see ART_DEPTH_UNITS.
  mat.zOffsetUnits = ART_DEPTH_UNITS
  mat.zOffset = ART_DEPTH_FACTOR
}

// Compile the painting shader at boot with a 1x1 stand-in; a late compile was a 300 ms frame (test/177).
function warmArtShader() {
  const tex = RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, ctx.scene, false, false)
  const mat = ctx.noa.rendering.makeStandardMaterial('painting-warmup')
  styleArt(mat, tex)
  const mesh = new Mesh('painting-warmup', ctx.scene)
  artVertexData({ w: 1, h: 1 }, [1, 0, 0]).applyToMesh(mesh)
  mesh.setEnabled(false)
  mat.forceCompilation(mesh, () => { mesh.dispose(); mat.dispose(); tex.dispose() })
}

// Local space around the bottom-left corner so origin rebasing moves it.
function artVertexData(entry, right) {
  const [rx, , rz] = right
  const w = entry.w, h = entry.h
  const corners = [
    [0, 0], [w, 0], [w, h], [0, h],
  ]
  const positions = []
  for (const [u, vy] of corners) positions.push(rx * u, vy, rz * u)
  // V is flipped here (texture uses invertY false) so all orientation lives in one function.
  const uvs = [0, 1, 1, 1, 1, 0, 0, 0]
  const indices = [0, 1, 2, 0, 2, 3]
  const normals = []
  for (let i = 0; i < 4; i++) normals.push(0, 0, 1)

  const data = new VertexData()
  data.positions = positions
  data.uvs = uvs
  data.indices = indices
  data.normals = normals
  return data
}

function artOrigin(x, y, z, normal, right) {
  const a = normal[0] ? 0 : 2
  const s = normal[a]
  const wall = (1 - s) / 2
  const origin = [x + 0.5, y, z + 0.5]
  origin[a] = [x, y, z][a] + wall + s * (PAINTING_DEPTH + ART_PROUD)
  const p = a === 0 ? 2 : 0
  origin[p] = [x, y, z][p] + (right[p] > 0 ? 0 : 1)
  return origin
}

function render(x, y, z, entry) {
  const key = keyOf(x, y, z)
  disposeMesh(key)
  const id = ctx.noa.getBlock(x, y, z)
  // Build stamps bypass setBlock, so a painting waits pending until its cells exist.
  if (!isPaintingId(id)) { pending.add(key); return }
  pending.delete(key)

  const normal = paintingNormal(id)
  const right = viewerRight(normal)
  const mesh = new Mesh(`painting-${key}`, ctx.scene)
  artVertexData(entry, right).applyToMesh(mesh)
  mesh.material = materialFor(entry.name, entry.custom)
  mesh.isPickable = false
  ctx.noa.rendering.addMeshToScene(mesh, true, artOrigin(x, y, z, normal, right))
  live.set(key, { mesh, name: entry.name })
}

// Install after installAttachment and installPlacementOrientation, as installSignText requires.
export function installPaintingArt(noa) {
  ctx = {
    noa,
    scene: noa.rendering.getScene(),
    textures: new Map(),
    materials: new Map(),
  }
  warmArtShader()

  const originalSetBlock = noa.setBlock.bind(noa)
  // Breaking any cell removes the whole painting. Other cells go through originalSetBlock so only one item drops, like vanilla's single painting entity.
  noa.setBlock = (id, x, y, z) => {
    const result = originalSetBlock(id, x, y, z)
    const cell = keyOf(x, y, z)
    const anchor = cellOwner.get(cell)
    if (anchor) {
      if (!isPaintingId(noa.getBlock(x, y, z))) {
        const [ax, ay, az] = anchor.split(',').map(Number)
        const cells = [...cellOwner].filter(([, a]) => a === anchor).map(([c]) => c)
        clearPainting(ax, ay, az)
        for (const c of cells) {
          if (c === cell) continue
          const [cx, cy, cz] = c.split(',').map(Number)
          if (isPaintingId(noa.getBlock(cx, cy, cz))) originalSetBlock(0, cx, cy, cz)
        }
      }
      return result
    }
    const entry = hung.get(cell)
    if (entry) render(x, y, z, entry)
    return result
  }

  for (const [key, entry] of hung) {
    const [x, y, z] = key.split(',').map(Number)
    render(x, y, z, entry)
  }

  let tick = 0
  // A world change disposes every drawn painting and returns it to pending.
  let world = noa.worldName
  noa.on('tick', () => {
    if (noa.worldName !== world) {
      world = noa.worldName
      for (const key of [...live.keys()]) { disposeMesh(key); pending.add(key) }
    }
    if (pending.size === 0 || ++tick % 20) return
    for (const key of [...pending]) {
      const [x, y, z] = key.split(',').map(Number)
      const entry = hung.get(key)
      if (entry) render(x, y, z, entry)
      else pending.delete(key)
    }
  })
}

export function resetPaintings() {
  for (const key of [...live.keys()]) disposeMesh(key)
  hung.clear()
  cellOwner.clear()
  pending.clear()
}

export function paintingTextureBytes() {
  if (!ctx) return 0
  let bytes = 0
  for (const name of ctx.textures.keys()) {
    const v = PAINTINGS.get(name)
    if (!v) continue
    const px = v.custom ? (v.px ?? CUSTOM_PX_PER_BLOCK) : 16
    bytes += v.w * px * v.h * px * 4
  }
  return bytes
}
