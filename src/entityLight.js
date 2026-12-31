import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { DirectionalLight } from '@babylonjs/core/Lights/directionalLight'

import { MAX_LIGHT, LIGHT_FLOOR } from './blockLight.js'

// Entity brightness has one source (sky.js `level`). Babylon ADDS emissive, so never set a constant emissiveColor.
// Vanilla light.glsl: min(1, (light0 + light1) * 0.6 + 0.4), the 0.4 floor scaled by the light level.

// Vanilla light.glsl's `* 0.6 + 0.4`.
const ENTITY_FLOOR = 0.4
const ENTITY_DIFFUSE = 1 - ENTITY_FLOOR

// Lighting.java's two fixed world-space lights. One straight-down light leaves vertical faces with no diffuse.
const normalize3 = (v) => {
  const n = Math.hypot(v[0], v[1], v[2])
  return [v[0] / n, v[1] / n, v[2] / n]
}

// Pointing toward the light, as Minecraft stores it.
const ENTITY_LIGHT_VECTORS = [
  normalize3([0.2, 1.0, -0.7]),
  normalize3([-0.2, 1.0, 0.7]),
]

// Two new lights restricted to entity meshes (includedOnlyMeshes); noa's light stays for blockMeshes.js.
// Babylon sums ndl * diffuse * intensity per light, which reproduces light.glsl.
let rig = null
let sun = null

const litMeshes = new Set()

export function setSunLight(light) {
  sun = light
}

// No test seam here. If a spec needs one, add it to window.game rather than a new global window name.

function ensureRig(scene) {
  if (rig) return rig
  rig = ENTITY_LIGHT_VECTORS.map((v, i) => {
    // Babylon's direction is where light travels; Minecraft's points at the source.
    const l = new DirectionalLight(
      `entity-rig-${i}`, new Vector3(-v[0], -v[1], -v[2]), scene)
    l.intensity = level
    l.specular = new Color3(0, 0, 0)
    return l
  })
  return rig
}

// Built lazily with its first mesh: an empty includedOnlyMeshes lights everything.
// Assigned, not pushed: only the setter marks light lists dirty.
function adopt() {
  for (const mat of tracked.keys()) {
    const meshes = mat.getBindedMeshes ? mat.getBindedMeshes() : []
    for (const mesh of meshes) {
      if (litMeshes.has(mesh)) continue
      litMeshes.add(mesh)
      const [a, b] = ensureRig(mat.getScene())
      a.includedOnlyMeshes = [...a.includedOnlyMeshes, mesh]
      b.includedOnlyMeshes = [...b.includedOnlyMeshes, mesh]
      if (sun) sun.excludedMeshes = [...sun.excludedMeshes, mesh]
      mesh.onDisposeObservable?.addOnce(() => {
        litMeshes.delete(mesh)
        const drop = (arr) => arr.filter((m) => m !== mesh)
        a.includedOnlyMeshes = drop(a.includedOnlyMeshes)
        b.includedOnlyMeshes = drop(b.includedOnlyMeshes)
        if (sun) sun.excludedMeshes = drop(sun.excludedMeshes)
      })
    }
  }
}

// noa's performancePriority freezes materials, and a frozen StandardMaterial stops uploading colours.
// unfreeze() does not stick, so shadow the isFrozen getter with an own property.
export function keepMaterialLive(mat) {
  Object.defineProperty(mat, 'isFrozen', { get: () => false, configurable: true })
  return mat
}

// Vanilla lights entities by max(skyLight * daylight, blockLight) at the feet. No probe means sky-only.

const tracked = new Map()

let level = 1

export function trackEntityLight(mat, probe = null) {
  keepMaterialLive(mat)
  mat.ambientColor = new Color3(0, 0, 0)
  mat.diffuseColor = new Color3(ENTITY_DIFFUSE, ENTITY_DIFFUSE, ENTITY_DIFFUSE)
  mat.emissiveColor = new Color3(0, 0, 0)
  tracked.set(mat, probe)
  // Avoids leaking and writing to disposed materials.
  mat.onDisposeObservable?.addOnce(() => tracked.delete(mat))
  apply(mat, probe)
  return mat
}

// For materials built before their entity exists (npc.js).
export function bindEntityLight(mat, probe) {
  if (!tracked.has(mat)) return mat
  tracked.set(mat, probe)
  apply(mat, probe)
  return mat
}

export function setEntityLight(value) {
  level = value
  // Both lights carry the full level; Babylon sums them.
  if (rig) for (const l of rig) l.intensity = value
  adopt()
  for (const [mat, probe] of tracked) apply(mat, probe)
}

function skyTerm(probe) {
  if (!probe) return level
  const light = typeof window !== 'undefined' ? (window.blockLight?.live ?? window.blockLight) : null
  if (!light || !light.getSkyLight) return level
  const p = probe()
  if (!p) return level
  return light.getSkyLight(p[0], p[1], p[2]) / MAX_LIGHT * level
}

// window.blockLight looked up per call: this module loads before the light engine installs.
function blockTerm(probe) {
  if (!probe) return 0
  const light = typeof window !== 'undefined' ? (window.blockLight?.live ?? window.blockLight) : null
  if (!light) return 0
  const p = probe()
  if (!p) return 0
  return light.getBlockLight(p[0], p[1], p[2]) / MAX_LIGHT
}

// Gain = effective / level goes into diffuseColor so block light replaces the sun in level * (0.6 * face + 0.4).

const MIN_SKY = 1e-3

function apply(mat, probe) {
  // Same floor as terrain, so a sealed cave is dim, not black.
  const effective = Math.max(skyTerm(probe), blockTerm(probe), LIGHT_FLOOR)
  // Divide by `level`, the scene light's intensity, not the sky term.
  const gain = effective / Math.max(level, MIN_SKY)
  const floor = effective * ENTITY_FLOOR
  const diffuse = ENTITY_DIFFUSE * gain
  mat.emissiveColor.set(floor, floor, floor)
  mat.diffuseColor.set(diffuse, diffuse, diffuse)
}
