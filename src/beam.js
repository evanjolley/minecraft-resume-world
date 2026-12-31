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
import { Constants } from '@babylonjs/core/Engines/constants'
import '@babylonjs/core/Meshes/thinInstanceMesh.js'
import { HUB_BEACONS } from './builds/hub.js'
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
  noa.rendering.addMeshToScene(mesh)
  return mesh
}

export function installBeams(noa, { dimensions }) {
  const core = layer(noa, 'beacon-beams', CORE, false)
  const glow = layer(noa, 'beacon-glow', GLOW, true)
  const meshes = [core, glow]

  let live = []          // the beacons drawn now
  let frame = 0
  const ORIGIN = [0, 0, 0], originLocal = [0, 0, 0]

  function refresh() {
    const inHub = dimensions.active === 'overworld'
    const next = inHub ? HUB_BEACONS.filter(b => noa.getBlock(...b.at) === BEACON_ID) : []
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
    if (on) noa.globalToLocal(ORIGIN, null, originLocal)
    for (const m of meshes) {
      if (on) m.position.set(originLocal[0], originLocal[1], originLocal[2])
      m.setEnabled(on)
    }
  })

  return {
    /** The beams drawn now: [{ id, at, colour }]. */
    list: () => live.map(b => ({ id: b.id, at: [...b.at], colour: [...b.colour] })),
    meshes,
  }
}
