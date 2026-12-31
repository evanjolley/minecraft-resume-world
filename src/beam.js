/*
 * BEACON BEAMS: the coloured columns of light over the hub's gates.
 *
 * One mesh, one draw call, for every beam: a thin-instanced pair of nested
 * boxes (a bright core and a faint outer glow, the two layers vanilla's
 * BeaconRenderer draws), unlit and emissive, tinted per instance with the
 * colour of its gate. The beams are not light sources. Light here is
 * block light (blockLight.js), and a column of emitters 200 blocks tall would
 * be hundreds of floods; a beam that only draws costs a few hundred
 * triangles and reads the same at noon and at midnight, as in vanilla.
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
import '@babylonjs/core/Meshes/thinInstanceMesh.js'
import { HUB_BEACONS } from './builds/hub.js'
import { BEACON_ID } from './blocks.js'

/** How tall a beam is, in blocks above its beacon. */
const HEIGHT = 256
/** [half width, alpha] of the core and the glow. */
const LAYERS = [[0.2, 1], [0.36, 0.3]]
/** Frames between checks that each beacon is still there. */
const CHECK_EVERY = 10

function beamGeometry() {
  const positions = [], colors = [], indices = []
  for (const [h, a] of LAYERS) {
    /* Four side faces, no caps: you never see a beam end-on except from
     * straight above, and the top is 256 blocks up. */
    const corners = [[-h, -h], [h, -h], [h, h], [-h, h]]
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = corners[i], [x1, z1] = corners[(i + 1) % 4]
      const b = positions.length / 3
      positions.push(x0, 0, z0, x1, 0, z1, x1, HEIGHT, z1, x0, HEIGHT, z0)
      for (let k = 0; k < 4; k++) colors.push(1, 1, 1, a)
      indices.push(b, b + 1, b + 2, b, b + 2, b + 3)
    }
  }
  return { positions, colors, indices }
}

export function installBeams(noa, { dimensions }) {
  const scene = noa.rendering.getScene()
  const mesh = new Mesh('beacon-beams', scene)
  const g = beamGeometry()
  const vd = new VertexData()
  vd.positions = new Float32Array(g.positions)
  vd.colors = new Float32Array(g.colors)
  vd.indices = new Uint32Array(g.indices)
  vd.applyToMesh(mesh, false)
  mesh.hasVertexAlpha = true

  const mat = noa.rendering.makeStandardMaterial('beacon-beam-mat')
  mat.disableLighting = true
  mat.emissiveColor = new Color3(1, 1, 1)
  mat.diffuseColor = new Color3(0, 0, 0)
  mat.specularColor = new Color3(0, 0, 0)
  mat.ambientColor = new Color3(0, 0, 0)
  mat.backFaceCulling = false     // seen from inside when you stand on a beacon
  mat.disableDepthWrite = true    // translucent: never hide what is behind it
  mat.fogEnabled = false
  mesh.material = mat
  mesh.isPickable = false
  mesh.applyFog = false
  mesh.alwaysSelectAsActiveMesh = true
  noa.rendering.addMeshToScene(mesh)

  let matrices = new Float32Array(16), tints = new Float32Array(4)
  let cap = 0
  let live = []          // the beacons drawn now
  let frame = 0
  const ORIGIN = [0, 0, 0], originLocal = [0, 0, 0]

  function refresh() {
    const inHub = dimensions.active === 'overworld'
    const next = inHub ? HUB_BEACONS.filter(b => noa.getBlock(...b.at) === BEACON_ID) : []
    const same = next.length === live.length && next.every((b, i) => b === live[i])
    if (same && cap) return
    live = next
    if (live.length > cap || !cap) {
      cap = Math.max(1, live.length)
      matrices = new Float32Array(cap * 16)
      tints = new Float32Array(cap * 4)
    }
    live.forEach((b, i) => {
      const o = i * 16
      matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, b.at[0] + 0.5, b.at[1] + 1, b.at[2] + 0.5, 1], o)
      tints.set([...b.colour, 1], i * 4)
    })
    mesh.thinInstanceSetBuffer('matrix', matrices, 16, false)
    mesh.thinInstanceSetBuffer('color', tints, 4, false)
    mesh.thinInstanceCount = live.length
  }

  noa.on('beforeRender', () => {
    if (frame++ % CHECK_EVERY === 0) refresh()
    if (!live.length) { mesh.setEnabled(false); return }
    noa.globalToLocal(ORIGIN, null, originLocal)
    mesh.position.set(originLocal[0], originLocal[1], originLocal[2])
    mesh.setEnabled(true)
  })

  return {
    /** The beams drawn now: [{ id, at, colour }]. */
    list: () => live.map(b => ({ id: b.id, at: [...b.at], colour: [...b.colour] })),
    mesh,
  }
}
