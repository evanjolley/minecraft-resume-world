import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder'
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Quaternion } from '@babylonjs/core/Maths/math.vector'
import { Constants } from '@babylonjs/core/Engines/constants'
import { GROUP, applyDepthPolicy } from './renderOrder.js'

// Nametags transcribed from vanilla EntityRenderer.renderNameTag: world-space 0.025 block/px (shrinks with distance),
// two passes (see-through dim with background, then depth-tested opaque), full camera orientation, no drop shadow.

// Blocks per font pixel, vanilla scale(0.025).
const PX = 0.025

const LINE_H = 9
const BG_TOP = -1, BG_BOTTOM = 9

// (int)(0.25 * 255) = 63, pure black.
const BG_ALPHA = 63 / 255
// 553648127 = 0x20FFFFFF.
const SEE_THROUGH_ALPHA = 32 / 255

// getNameTagOffsetY() is bbHeight + 0.5.
const NAMETAG_OFFSET = (height) => height + 0.5

// 64 blocks, camera to feet. The 32 for sneaking is not needed here.
const MAX_DISTANCE = 64

// Drawn at 8x and sampled NEAREST, no mipmaps, like Minecraft's bitmap font.
const SUPERSAMPLE = 8

const fontSpec = () => `${LINE_H * SUPERSAMPLE}px Monocraft, monospace`

export function createNametag(noa, { text = '', height = 1.8, name = 'nametag' } = {}) {
  const scene = noa.rendering.getScene()

  // GROUP.nametag draws after the whole world; without it clouds painted over the tag (renderOrder.js).
  applyDepthPolicy(scene)

  // Two canvases: the depth-tested pass has no background.
  const layers = [
    // alphaIndex, not distance: the two planes are nearly coplanar.
    { seeThrough: true, alphaIndex: 0 },
    { seeThrough: false, alphaIndex: 1 },
  ].map((layer, i) => {
    const texture = new DynamicTexture(`${name}-tex-${i}`,
      { width: 8, height: 8 }, scene, false, Texture.NEAREST_SAMPLINGMODE)
    texture.hasAlpha = true
    // A DynamicTexture canvas is Y-down, Babylon UVs are Y-up.
    texture.vScale = -1
    texture.vOffset = 1

    const material = noa.rendering.makeStandardMaterial(`${name}-mat-${i}`)
    // No diffuseTexture: its alpha would trigger alpha testing (0.4 cutoff) and discard the 63/255 background.
    material.opacityTexture = texture
    material.emissiveTexture = texture
    // Babylon ADDS emissive and ambient, so both must be zero for the texture colour to show.
    material.emissiveColor = new Color3(0, 0, 0)
    material.ambientColor = new Color3(0, 0, 0)
    material.diffuseColor = new Color3(0, 0, 0)
    material.specularColor = new Color3(0, 0, 0)
    material.disableLighting = true
    material.backFaceCulling = false

    if (layer.seeThrough) {
      // vanilla textSeeThrough: no depth test, no depth write.
      material.depthFunction = Constants.ALWAYS
      material.disableDepthWrite = true
    }

    const mesh = CreatePlane(`${name}-${i}`, { width: 1, height: 1 }, scene)
    mesh.material = material
    mesh.isPickable = false
    mesh.renderingGroupId = GROUP.nametag
    mesh.alphaIndex = layer.alphaIndex
    noa.rendering.addMeshToScene(mesh)
    return { texture, material, mesh, ...layer }
  })

  let current = null
  let enabled = true
  let width = 0

  const render = (value) => {
    if (value === current) return
    current = value

    const probe = document.createElement('canvas').getContext('2d')
    probe.font = fontSpec()
    // font.width(): ceil of advances, glyph width plus one pixel each.
    width = Math.ceil(probe.measureText(value).width / SUPERSAMPLE)

    const wPx = width - BG_TOP + 1 // width + 2 font px
    const hPx = BG_BOTTOM - BG_TOP // 10 font px

    for (const layer of layers) {
      layer.texture.scaleTo(wPx * SUPERSAMPLE, hPx * SUPERSAMPLE)
      const ctx = layer.texture.getContext()
      ctx.clearRect(0, 0, wPx * SUPERSAMPLE, hPx * SUPERSAMPLE)

      if (layer.seeThrough) {
        ctx.fillStyle = `rgba(0, 0, 0, ${BG_ALPHA})`
        ctx.fillRect(0, 0, wPx * SUPERSAMPLE, hPx * SUPERSAMPLE)
      }

      ctx.font = fontSpec()
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillStyle = layer.seeThrough
        ? `rgba(255, 255, 255, ${SEE_THROUGH_ALPHA})`
        : 'rgb(255, 255, 255)'
      ctx.fillText(value, SUPERSAMPLE, (1 + LINE_H / 2) * SUPERSAMPLE)
      layer.texture.update(false)

      layer.mesh.scaling.set(wPx * PX, hPx * PX, 1)
    }
  }

  render(text)

  const api = {
    get text() { return current },
    setText(value) { render(String(value ?? '')) },
    setEnabled(value) {
      enabled = !!value
      for (const layer of layers) layer.mesh.setEnabled(enabled)
    },
    get enabled() { return enabled },
    get width() { return width },
    meshes: layers.map((l) => l.mesh),

    update([x, y, z]) {
      if (!enabled) return
      const camera = scene.activeCamera
      // Camera to feet, like distanceToSqr(entity).
      const cam = camera?.globalPosition
      const far = !!cam && (cam.x - x) ** 2 + (cam.y - y) ** 2 + (cam.z - z) ** 2
        > MAX_DISTANCE * MAX_DISTANCE

      for (const layer of layers) {
        layer.mesh.position.set(
          x, y + NAMETAG_OFFSET(height) + (LINE_H - 1) / 2 * PX, z)
        // Copy the camera rotation; BILLBOARDMODE_ALL faces the camera position instead, unlike vanilla.
        if (camera) {
          layer.mesh.rotationQuaternion = (layer.mesh.rotationQuaternion ?? new Quaternion())
            .copyFrom(camera.absoluteRotation)
        }
        layer.mesh.setEnabled(!far)
      }
    },

    dispose() {
      for (const layer of layers) { layer.mesh.dispose(); layer.material.dispose(); layer.texture.dispose() }
    },
  }
  return api
}

// Deliberate divergences: own name visible in F5, no lightmap, 1.21.1's 32/255 see-through alpha (1.21.8 uses 128/255).
