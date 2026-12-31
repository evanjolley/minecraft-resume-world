// Beacon beams, as vanilla's BeaconRenderer: opaque core plus additive glow, thin-instanced. They do not emit light.
// noa rebases the origin, so instances hold world coordinates and the mesh follows world (0,0,0) each frame.
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Matrix } from '@babylonjs/core/Maths/math.vector'
import { Constants } from '@babylonjs/core/Engines/constants'
import '@babylonjs/core/Meshes/thinInstanceMesh.js'
import { HUB_BEACONS, HUB_PORTALS } from './builds/hub.js'
import { BEACON_ID } from './blocks.js'

const HEIGHT = 256
const CORE = 0.25, GLOW = 0.45, GLOW_GAIN = 0.35
const CORE_LIFT = 0.3
const CHECK_EVERY = 10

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
  mat.backFaceCulling = false
  mat.fogEnabled = false
  if (additive) {
    mat.alpha = GLOW_GAIN
    mat.alphaMode = Constants.ALPHA_ADD
    mat.disableDepthWrite = true
  }
  mesh.material = mat
  mesh.isPickable = false
  mesh.applyFog = false
  mesh.alwaysSelectAsActiveMesh = true
  // Compile now: a first-draw compile under software GL took 300 to 500 ms mid-play (test/177).
  mesh.thinInstanceSetBuffer('matrix', Matrix.Identity().toArray(), 16, false)
  mesh.thinInstanceSetBuffer('color', new Float32Array([1, 1, 1, 1]), 4, false)
  mat.forceCompilation(mesh, undefined, { useInstances: true })
  noa.rendering.addMeshToScene(mesh)
  return mesh
}

// Portal shimmer: additive, so black adds nothing. One mesh for all gates.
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

// Nudged 0.1 off the wall, in front of the picture. Built when the hub is stamped.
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

  let live = []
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
    list: () => live.map(b => ({ id: b.id, at: [...b.at], colour: [...b.colour] })),
    meshes,
    portals,
  }
}
