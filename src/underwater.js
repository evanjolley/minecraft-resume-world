import { Scene } from '@babylonjs/core/scene'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder'
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { WATER_TINT } from './blocks.js'
import { GROUP } from './renderOrder.js'

// Underwater fog and overlay. noa culls water-against-water faces, so without fog you see the sky from
// inside a lake (vanilla hides this with fog too).
// Terrain materials are frozen, so the FOG shader define is only decided once: fogMode must be set at
// install, before the first chunk meshes, and never changed. Fog is switched by fogDensity (a uniform);
// density 0 is exactly no fog. Setting fogMode back to NONE would leave stale fog uniforms bound.
// noa's own _camScreen overlay is not used: it needs a block color, blinks on unloaded chunks and is private.

// Vanilla reuses the biome water tint (#3F76E4) as the fog colour.
const FOG_COLOR = new Color3(WATER_TINT[0] / 255, WATER_TINT[1] / 255, WATER_TINT[2] / 255)

// EXP2: density = sqrt(ln(20)) / visibility = 1.73 / visibility. Tuned by eye per docs/water.md:
// about 29 blocks steady, 9 on entry.
const STEADY_DENSITY = 0.06
const ENTRY_DENSITY = 0.20

// Vanilla's two-fog blend (minecraft.wiki/w/Fog): weight of the normal fog over time since entry.
const ADAPT = [
  [0, 0.25],
  [5, 0.60],
  [30, 1.0],
]

function adaptWeight(t) {
  if (t <= ADAPT[0][0]) return ADAPT[0][1]
  for (let i = 1; i < ADAPT.length; i++) {
    const [t1, w1] = ADAPT[i]
    if (t > t1) continue
    const [t0, w0] = ADAPT[i - 1]
    return w0 + (w1 - w0) * ((t - t0) / (t1 - t0))
  }
  return ADAPT[ADAPT.length - 1][1]
}

// Generated murk tile, since misc/underwater.png is not in the deployed (CE) texture set.
// Deterministic value noise so screenshot tests are stable.
function murkTexture(scene) {
  const N = 16
  const data = new Uint8Array(N * N * 4)
  // Numerical Recipes LCG, deterministic for screenshots.
  let seed = 0x9e3779b9
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 0x100000000

  const C = 4
  const cells = Array.from({ length: (C + 1) * (C + 1) }, rnd)
  const at = (i, j) => cells[(j % C) * (C + 1) + (i % C)]
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const fx = (x / N) * C, fy = (y / N) * C
      const i = Math.floor(fx), j = Math.floor(fy)
      const tx = fx - i, ty = fy - j
      // Smoothstep, or the cell edges show as a grid.
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty)
      const top = at(i, j) + (at(i + 1, j) - at(i, j)) * sx
      const bot = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * sx
      const n = top + (bot - top) * sy
      const o = (y * N + x) * 4
      data[o] = 20 + n * 30
      data[o + 1] = 55 + n * 45
      data[o + 2] = 130 + n * 60
      data[o + 3] = 255
    }
  }
  const tex = RawTexture.CreateRGBATexture(
    data, N, N, scene, false, false, Texture.NEAREST_SAMPLINGMODE)
  tex.wrapU = tex.wrapV = Texture.WRAP_ADDRESSMODE
  tex.uScale = tex.vScale = 4
  return tex
}

const OVERLAY_ALPHA_ENTRY = 0.35
const OVERLAY_ALPHA_STEADY = 0.18

/**
 * @param noa the engine
 * @param fluids the sensor from fluids.js. eyes, not feet: chest-deep you can still see.
 */
export function installUnderwater(noa, { fluids }) {
  const scene = noa.rendering.getScene()
  const camera = noa.rendering.camera

  // Must happen before the first chunk meshes and never go back to NONE (see the freeze note).
  scene.fogMode = Scene.FOGMODE_EXP2
  scene.fogColor = FOG_COLOR
  scene.fogDensity = 0

  // Dimension base fog (the Nether). Water wins while your eyes are in it; dry returns to the base.
  // Not max(): Nether fog is denser, so you would see further underwater.
  let baseDensity = 0
  const baseColor = FOG_COLOR.clone()

  // Camera-parented overlay in GROUP.screen (renderOrder.js), drawn after the world, names and hand,
  // because equal-distance transparent sorting against clouds is a coin flip.
  const plane = CreatePlane('underwater-overlay', { size: 1 }, scene)
  plane.parent = camera
  plane.position.z = 0.05
  plane.renderingGroupId = GROUP.screen
  plane.isPickable = false
  plane.applyFog = false
  // Babylon can cull it on the first frame after a resize.
  plane.alwaysSelectAsActiveMesh = true
  plane.setEnabled(false)

  const mat = noa.rendering.makeStandardMaterial('underwater-overlay-mat')
  mat.diffuseTexture = murkTexture(scene)
  mat.diffuseTexture.hasAlpha = true
  // Unlit, or it would darken at night.
  mat.disableLighting = true
  mat.emissiveTexture = mat.diffuseTexture
  mat.diffuseColor = new Color3(0, 0, 0)
  mat.backFaceCulling = false
  mat.alpha = OVERLAY_ALPHA_STEADY
  plane.material = mat

  // Fit to the frustum; recomputed on resize.
  function fit() {
    const h = 2 * plane.position.z * Math.tan(camera.fov / 2)
    const aspect = scene.getEngine().getAspectRatio(camera)
    // 1.05 slop avoids an untinted hairline at the edge.
    plane.scaling.y = h * 1.05
    plane.scaling.x = h * aspect * 1.05
  }
  fit()

  let submerged = false
  let sinceEntry = 0

  // On noa's tick, the rate fluids.eyes changes at.
  function update(dtSeconds) {
    const wet = fluids.eyes === 'water'

    if (!wet) {
      if (!submerged) return
      // Surfacing is a cut, as in vanilla.
      submerged = false
      sinceEntry = 0
      scene.fogColor = baseColor
      scene.fogDensity = baseDensity
      plane.setEnabled(false)
      return
    }

    if (!submerged) {
      submerged = true
      sinceEntry = 0
      fit()
      // Set the colour too, or Nether water fog fades to red.
      scene.fogColor = FOG_COLOR
      plane.setEnabled(true)
    } else {
      sinceEntry += dtSeconds
    }

    const w = adaptWeight(sinceEntry)
    scene.fogDensity = ENTRY_DENSITY + (STEADY_DENSITY - ENTRY_DENSITY) * w
    mat.alpha = OVERLAY_ALPHA_ENTRY + (OVERLAY_ALPHA_STEADY - OVERLAY_ALPHA_ENTRY) * w

    // Vanilla scrolls the overlay with yaw and pitch. Divided by TAU so a full turn is whole tile repeats.
    const tex = mat.diffuseTexture
    tex.uOffset = -noa.camera.heading / (Math.PI * 2)
    tex.vOffset = noa.camera.pitch / (Math.PI * 2)
  }

  // noa's tick dt is in milliseconds.
  const onTick = (dt) => update(dt / 1000)
  noa.on('tick', onTick)

  const onResize = () => fit()
  window.addEventListener('resize', onResize)

  return {
    get submerged() { return submerged },
    get sinceEntry() { return sinceEntry },
    // Live scene values for test/28-underwater.spec.js.
    get fogDensity() { return scene.fogDensity },
    get fogMode() { return scene.fogMode },

    get overlayEnabled() { return plane.isEnabled() },
    get overlayAlpha() { return mat.alpha },
    dispose() {
      noa.off('tick', onTick)
      window.removeEventListener('resize', onResize)
      plane.dispose()
      mat.dispose()
      scene.fogDensity = 0
    },

  }
}
