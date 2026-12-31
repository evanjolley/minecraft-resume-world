/*
 * BEACON BEAMS: the coloured columns of light over the hub's gates.
 *
 * Two draw calls for every beam there is, as vanilla's BeaconRenderer draws
 * two layers: an opaque core and a wider additive glow round it. Each is one
 * thin-instanced box, unlit and emissive, tinted per instance with its gate's
 * colour. Opaque because a translucent core washed out to nothing against
 * the noon sky; the glow is additive so it brightens what is behind it, which
 * at night is the halo. The beams are not light sources. Light here is block
 * light (blockLight.js), and a column of emitters 200 blocks tall would be
 * hundreds of floods; a beam that only draws costs a few dozen triangles and
 * reads at noon and at midnight, as in vanilla.
 *
 * WHERE BEAMS COME FROM: src/builds/hub.js records every beacon it stamps
 * (HUB_BEACONS). A beam shows while you are in the hub (the overworld) and
 * that cell still holds a beacon, so mining the beacon puts its beam out.
 * Checked a few times a second, not every frame.
 *
 * REJECTED -- a texture scrolling up the beam, vanilla's beacon_beam.png.
 * No beacon texture ships in public/textures, and a flat colour stays crisp
 * at any distance where a 16 px stripe smears.
 *
 * SUBTLE, the same trap itemEntity.js names: noa rebases the world origin as
 * you travel, so the instance matrices hold WORLD coordinates and the mesh
 * itself is moved to where world (0, 0, 0) sits in Babylon's frame, once a
 * frame. And a mesh noa was never handed (addMeshToScene) is never drawn.
 */
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Matrix } from '@babylonjs/core/Maths/math.vector'
import { Constants } from '@babylonjs/core/Engines/constants'
import '@babylonjs/core/Meshes/thinInstanceMesh.js'
import { HUB_BEACONS, HUB_PORTALS } from './builds/hub.js'
import { BEACON_ID } from './blocks.js'

/** How tall a beam is, in blocks above its beacon. */
const HEIGHT = 256
/** Half widths of the core and the glow, and how strongly the glow adds. */
const CORE = 0.25, GLOW = 0.45, GLOW_GAIN = 0.35
/** How far the core's colour is pushed toward white, so it reads as light. */
const CORE_LIFT = 0.3
/** Frames between checks that each beacon is still there. */
const CHECK_EVERY = 10

/** Four side faces of a square column, no caps: a beam is never seen end on. */
function column(h) {
  const positions = [], indices = []
  const corners = [[-h, -h], [h, -h], [h, h], [-h, h]]
  for (let i = 0; i < 4; i++) {
    const [x0, z0] = corners[i], [x1, z1] = corners[(i + 1) % 4]
    const b = positions.length / 3
    positions.push(x0, 0, z0, x1, 0, z1, x1, HEIGHT, z1, x0, HEIGHT, z0)
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  return { positions, indices }
}

function layer(noa, name, half, additive) {
  const scene = noa.rendering.getScene()
  const mesh = new Mesh(name, scene)
  const g = column(half)
  const vd = new VertexData()
  vd.positions = new Float32Array(g.positions)
  vd.indices = new Uint32Array(g.indices)
  vd.applyToMesh(mesh, false)
  const mat = noa.rendering.makeStandardMaterial(`${name}-mat`)
  mat.disableLighting = true
  mat.emissiveColor = new Color3(1, 1, 1)
  mat.diffuseColor = new Color3(0, 0, 0)
  mat.specularColor = new Color3(0, 0, 0)
  mat.ambientColor = new Color3(0, 0, 0)
  mat.backFaceCulling = false     // seen from inside when you stand on a beacon
  mat.fogEnabled = false
  if (additive) {
    mat.alpha = GLOW_GAIN
    mat.alphaMode = Constants.ALPHA_ADD
    mat.disableDepthWrite = true  // never hides what is behind it
  }
  mesh.material = mat
  mesh.isPickable = false
  mesh.applyFog = false
  mesh.alwaysSelectAsActiveMesh = true
  /*
   * COMPILE THE SHADER NOW, at boot. Its variant (thin instances with a
   * per-instance colour) is used by nothing else, and a beam first draws when
   * its beacon's chunk arrives, after the world is up: under software GL that
   * compile was a 300 to 500 ms frame, which landed on a new visitor's first
   * jump and threw the camera a block (test/177). One placeholder instance
   * so the mesh has the defines it will draw with; refresh() replaces it.
   */
  mesh.thinInstanceSetBuffer('matrix', Matrix.Identity().toArray(), 16, false)
  mesh.thinInstanceSetBuffer('color', new Float32Array([1, 1, 1, 1]), 4, false)
  mat.forceCompilation(mesh, undefined, { useInstances: true })
  noa.rendering.addMeshToScene(mesh)
  return mesh
}

/*
 * THE PORTAL SHIMMER round each gate's window (HUB_PORTALS): a band just in
 * front of the picture's edge, purple at the edge and black half a block in,
 * drawn additively so black adds nothing and the purple fades into the
 * picture. One thin-instanced mesh for all six, one draw; the shimmer is the
 * material's alpha breathing, set once a frame, no texture and no light.
 */
const PORTAL_W = 5, PORTAL_H = 3, PORTAL_FADE = 0.55, PORTAL_LIP = 0.12
const PORTAL_RGB = [0.62, 0.3, 1]

function portalBand() {
  const positions = [], colors = [], indices = []
  const ox = PORTAL_W / 2 + PORTAL_LIP, oy = PORTAL_H / 2 + PORTAL_LIP
  const ix = PORTAL_W / 2 - PORTAL_FADE, iy = PORTAL_H / 2 - PORTAL_FADE
  const outer = [[-ox, -oy], [ox, -oy], [ox, oy], [-ox, oy]]
  const inner = [[-ix, -iy], [ix, -iy], [ix, iy], [-ix, iy]]
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4, b = positions.length / 3
    for (const [x, y] of [outer[i], outer[j], inner[j], inner[i]]) positions.push(x, y, 0)
    colors.push(...PORTAL_RGB, 1, ...PORTAL_RGB, 1, 0, 0, 0, 1, 0, 0, 0, 1)
    indices.push(b, b + 1, b + 2, b, b + 2, b + 3)
  }
  return { positions, colors, indices }
}

function portalLayer(noa) {
  const mesh = new Mesh('portal-shimmer', noa.rendering.getScene())
  const g = portalBand()
  const vd = new VertexData()
  vd.positions = new Float32Array(g.positions)
  vd.colors = new Float32Array(g.colors)
  vd.indices = new Uint32Array(g.indices)
  vd.applyToMesh(mesh, false)
  const mat = noa.rendering.makeStandardMaterial('portal-shimmer-mat')
  mat.disableLighting = true
  mat.emissiveColor = new Color3(1, 1, 1)
  mat.diffuseColor = new Color3(0, 0, 0)
  mat.specularColor = new Color3(0, 0, 0)
  mat.ambientColor = new Color3(0, 0, 0)
  mat.backFaceCulling = false
  mat.alphaMode = Constants.ALPHA_ADD
  mat.disableDepthWrite = true
  mesh.useVertexColors = true
  mesh.material = mat
  mesh.isPickable = false
  mesh.alwaysSelectAsActiveMesh = true
  noa.rendering.addMeshToScene(mesh)
  return mesh
}

/* Instances: columns right, up, normal; nudged 0.1 off the wall, in front of the picture (which stands 1/16 proud of it). Built
 * when the hub is stamped, which may be after install. */
function placePortals(mesh) {
  const m = new Float32Array(Math.max(1, HUB_PORTALS.length) * 16)
  HUB_PORTALS.forEach((p, i) => {
    const [rx, , rz] = p.right, [nx, , nz] = p.normal
    const [cx, cy, cz] = p.centre
    m.set([rx, 0, rz, 0, 0, 1, 0, 0, nx, 0, nz, 0, cx + nx * 0.1, cy, cz + nz * 0.1, 1], i * 16)
  })
  mesh.thinInstanceSetBuffer('matrix', m, 16, true)
  mesh.thinInstanceCount = HUB_PORTALS.length
}

export function installBeams(noa, { dimensions }) {
  const core = layer(noa, 'beacon-beams', CORE, false)
  const glow = layer(noa, 'beacon-glow', GLOW, true)
  const portals = portalLayer(noa)
  const meshes = [core, glow]

  let live = []          // the beacons drawn now
  let frame = 0
  const ORIGIN = [0, 0, 0], originLocal = [0, 0, 0]

  function refresh() {
    const inHub = dimensions.active === 'overworld'
    const next = inHub ? HUB_BEACONS.filter(b => noa.getBlock(...b.at) === BEACON_ID) : []
    if (portals.thinInstanceCount !== HUB_PORTALS.length) placePortals(portals)
    if (frame > 1 && next.length === live.length && next.every((b, i) => b === live[i])) return
    live = next
    const n = Math.max(1, live.length)
    const matrices = new Float32Array(n * 16)
    const coreTint = new Float32Array(n * 4), glowTint = new Float32Array(n * 4)
    live.forEach((b, i) => {
      matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, b.at[0] + 0.5, b.at[1] + 1, b.at[2] + 0.5, 1], i * 16)
      coreTint.set([...b.colour.map(c => c + (1 - c) * CORE_LIFT), 1], i * 4)
      glowTint.set([...b.colour, 1], i * 4)
    })
    for (const [m, tint] of [[core, coreTint], [glow, glowTint]]) {
      m.thinInstanceSetBuffer('matrix', matrices.slice(), 16, false)
      m.thinInstanceSetBuffer('color', tint, 4, false)
      m.thinInstanceCount = live.length
    }
  }

  noa.on('beforeRender', () => {
    if (frame++ % CHECK_EVERY === 0) refresh()
    const on = live.length > 0
    const inHub = dimensions.active === 'overworld' && HUB_PORTALS.length > 0
    if (on || inHub) noa.globalToLocal(ORIGIN, null, originLocal)
    for (const m of meshes) {
      if (on) m.position.set(originLocal[0], originLocal[1], originLocal[2])
      m.setEnabled(on)
    }
    portals.setEnabled(inHub)
    if (inHub) {
      portals.position.set(originLocal[0], originLocal[1], originLocal[2])
      const t = performance.now() / 1000
      portals.material.alpha = 0.55 + 0.3 * Math.sin(t * 2.1) * Math.sin(t * 0.73 + 1)
    }
  })

  return {
    /** The beams drawn now: [{ id, at, colour }]. */
    list: () => live.map(b => ({ id: b.id, at: [...b.at], colour: [...b.colour] })),
    meshes,
    portals,
  }
}
