import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Color3 } from '@babylonjs/core/Maths/math.color'

// Block-breaking crack: one box a hair larger than the block (cracks every face), with the 16x160
// destroy_stage strip's V window scrolled per stage. Positions go through noa.globalToLocal (origin rebasing).

const FRAMES = 10

export function installCrackOverlay(noa) {
  const scene = noa.rendering.getScene()

  const tex = new Texture('/textures/crack.png', scene, true, false, Texture.NEAREST_SAMPLINGMODE)
  tex.hasAlpha = true
  tex.vScale = 1 / FRAMES

  const mat = noa.rendering.makeStandardMaterial('crack-mat')
  // crack.png is pre-baked to black RGB with its alpha, so emissive renders black.
  mat.emissiveTexture = tex
  mat.opacityTexture = tex
  mat.diffuseColor = new Color3(0, 0, 0)
  mat.emissiveColor = new Color3(0, 0, 0)
  mat.specularColor = new Color3(0, 0, 0)
  // noa leaves ambientColor white, and Babylon adds ambient even with lighting off, washing the crack grey.
  mat.ambientColor = new Color3(0, 0, 0)
  mat.disableLighting = true
  mat.backFaceCulling = true
  mat.zOffset = -6

  const mesh = CreateBox('crack', { size: 1.002 }, scene)
  mesh.material = mat
  mesh.isPickable = false
  mesh.setEnabled(false)

  // Required: noa renders from its own octree, so an unregistered mesh is silently never drawn.
  noa.rendering.addMeshToScene(mesh)

  const local = [0, 0, 0]

  return {
    /** @param frac 0..1 break progress; 0 hides the overlay */
    update(frac, blockPos) {
      if (frac <= 0 || !blockPos) { mesh.setEnabled(false); return }

      const stage = Math.min(FRAMES - 1, Math.floor(frac * FRAMES))
      // invertY = false, so image row 0 (smallest crack) is v = 0.
      tex.vOffset = stage / FRAMES

      noa.globalToLocal(blockPos, null, local)
      mesh.position.set(local[0] + 0.5, local[1] + 0.5, local[2] + 0.5)
      mesh.setEnabled(true)
    },
  }
}
