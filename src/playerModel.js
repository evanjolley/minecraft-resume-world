import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Vector4 } from '@babylonjs/core/Maths/math.vector'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { trackEntityLight } from './entityLight.js'
import { MC } from './physics.js'

// Minecraft player model on a wide 64x64 skin, model units (16 per block), origin at the feet, a TransformNode per pivot.
// PlayerRenderer scale 0.9375. Minecraft model files are Y-down and right-handed; Babylon is left-handed, so
// x_here = -x_mc, y_here = 24 - y_mc, z_here = -z_mc
// and rotation angles carry over unchanged.

const MODEL_SCALE = 0.9375 / 16

// Babylon faceUV order is [+Z, -Z, +X, -X, +Y, -Y]. The model faces +Z, so its right hand is +X (index 2). UV rects are not mirrored.
const SKIN = 64
// Sheet height varies: a cape sheet is 64x32, a skin 64x64.
const uvOn = (sheetH) => (x, y, w, h) =>
  new Vector4(x / SKIN, 1 - (y + h) / sheetH, (x + w) / SKIN, 1 - y / sheetH)
const uv = uvOn(SKIN)

const faces = ({ front, back, left, right, top, bottom }, u = uv) => [
  u(...front), u(...back), u(...right), u(...left), u(...top), u(...bottom),
]

const PARTS = {
  head: {
    size: [8, 8, 8], pivot: [0, 24, 0], offset: [0, 4, 0],
    uv: { top: [8, 0, 8, 8], bottom: [16, 0, 8, 8], right: [0, 8, 8, 8],
          front: [8, 8, 8, 8], left: [16, 8, 8, 8], back: [24, 8, 8, 8] },
  },
  body: {
    size: [8, 12, 4], pivot: [0, 24, 0], offset: [0, -6, 0],
    uv: { top: [20, 16, 8, 4], bottom: [28, 16, 8, 4], right: [16, 20, 4, 12],
          front: [20, 20, 8, 12], left: [28, 20, 4, 12], back: [32, 20, 8, 12] },
  },
  // MC: setPos(-5, 2, 0), addBox(-3, -2, -2, 4, 12, 4): x 4..8 mirrored, y 12..24
  armRight: {
    size: [4, 12, 4], pivot: [5, 22, 0], offset: [1, -4, 0],
    uv: { top: [44, 16, 4, 4], bottom: [48, 16, 4, 4], right: [40, 20, 4, 12],
          front: [44, 20, 4, 12], left: [48, 20, 4, 12], back: [52, 20, 4, 12] },
  },
  // MC: setPos(5, 2, 0), addBox(-1, -2, -2, 4, 12, 4)
  armLeft: {
    size: [4, 12, 4], pivot: [-5, 22, 0], offset: [-1, -4, 0],
    uv: { top: [36, 48, 4, 4], bottom: [40, 48, 4, 4], right: [32, 52, 4, 12],
          front: [36, 52, 4, 12], left: [40, 52, 4, 12], back: [44, 52, 4, 12] },
  },
  legRight: {
    size: [4, 12, 4], pivot: [1.9, 12, 0], offset: [0, -6, 0],
    uv: { top: [4, 16, 4, 4], bottom: [8, 16, 4, 4], right: [0, 20, 4, 12],
          front: [4, 20, 4, 12], left: [8, 20, 4, 12], back: [12, 20, 4, 12] },
  },
  legLeft: {
    size: [4, 12, 4], pivot: [-1.9, 12, 0], offset: [0, -6, 0],
    uv: { top: [20, 48, 4, 4], bottom: [24, 48, 4, 4], right: [16, 52, 4, 12],
          front: [20, 52, 4, 12], left: [24, 52, 4, 12], back: [28, 52, 4, 12] },
  },
}

// Cape, PlayerModel cloak addBox(-5, 0, -1, 10, 16, 1) with CapeLayer translate(0, 0, 0.125), rotate X 6 + ..., rotate Y 180.
// The Y 180 is baked into the UVs (outer face on the back) instead of a transform node.
const CAPE = {
  size: [10, 16, 1], pivot: [0, 24, -2], offset: [0, -8, -0.5],
  uv: { top: [1, 0, 10, 1], bottom: [11, 0, 10, 1], right: [11, 1, 1, 16],
        front: [12, 1, 10, 16], left: [0, 1, 1, 16], back: [1, 1, 10, 16] },
}
const capeUv = uvOn(32)

const CAPE_REST = (6 * Math.PI) / 180
const CAPE_CROUCH = (25 * Math.PI) / 180

// Optional; removes itself if the image fails to load (a --no-cape build).
// @returns the part, or null once it has removed itself.
export function attachCape(noa, model, url, name = 'cape') {
  const scene = noa.rendering.getScene()
  let part = null

  const material = createSkinMaterial(noa, url, name, () => {
    if (!part) return
    part.box.dispose()
    part.pivot.dispose()
    material.dispose(true, true)
    delete model.parts.cape
    part = null
  })

  const pivot = new TransformNode(`${name}-pivot`, scene)
  pivot.position.set(CAPE.pivot[0], CAPE.pivot[1], CAPE.pivot[2])
  pivot.rotation.x = CAPE_REST
  const box = CreateBox(name, {
    width: CAPE.size[0], height: CAPE.size[1], depth: CAPE.size[2],
    faceUV: faces(CAPE.uv, capeUv), wrap: true,
  }, scene)
  box.position.set(CAPE.offset[0], CAPE.offset[1], CAPE.offset[2])
  box.material = material
  box.parent = pivot
  box.isPickable = false
  pivot.parent = model.root
  noa.rendering.addMeshToScene(box)

  part = { pivot, box }
  model.parts.cape = part
  return part
}

// Re-exported for heldItem.js and itemEntity.js.
export { keepMaterialLive } from './entityLight.js'

/**
 * @param {function} [onError] called if the image never loads. A 404 here is
 *   NOT exceptional -- it is how a capeless build, and later a multiplayer
 *   player with no cape, announces itself -- so the caller gets to decide
 *   (attachCape deletes itself) rather than the model rendering untextured.
 */
export function createSkinMaterial(noa, url, name = 'skin', onError = null) {
  const scene = noa.rendering.getScene()
  // invertY must be true: uv() computes V as 1 - y/64.
  const tex = new Texture(
    url, scene, true, true, Texture.NEAREST_SAMPLINGMODE, null, onError)
  tex.hasAlpha = true
  const mat = noa.rendering.makeStandardMaterial(name)
  mat.diffuseTexture = tex
  mat.specularColor = new Color3(0, 0, 0)
  // entityLight.js owns day/night and the shading floor. The probe is the player's feet; npc.js rebinds it per NPC.
  trackEntityLight(mat, () => noa.ents.getPosition(noa.playerEntity))
  return mat
}

function buildPart(scene, name, def, material) {
  const pivot = new TransformNode(`${name}-pivot`, scene)
  pivot.position.set(def.pivot[0], def.pivot[1], def.pivot[2])

  const box = CreateBox(name, {
    width: def.size[0], height: def.size[1], depth: def.size[2],
    faceUV: faces(def.uv), wrap: true,
  }, scene)
  box.position.set(def.offset[0], def.offset[1], def.offset[2])
  box.material = material
  box.parent = pivot
  box.isPickable = false
  return { pivot, box }
}

/**
 * @param {number} [scale]  a multiplier on the whole model, 1 for a player.
 *   UNIFORM on all three axes on purpose: the skin is a fixed 64x64 image
 *   stretched over boxes whose proportions are Minecraft's, so scaling Y
 *   alone would give a taller character an elongated head and a smeared face
 *   texture. A uniform scale is just a bigger person and the skin is
 *   untouched. Applied on top of MODEL_SCALE rather than instead of it --
 *   0.9375/16 is vanilla's renderer scale and belongs to every model.
 */
export function createPlayerModel(noa, material, scale = 1) {
  const scene = noa.rendering.getScene()
  const root = new TransformNode('player-model', scene)
  root.scaling.setAll(MODEL_SCALE * scale)
  const tilt = new TransformNode('player-model-tilt', scene)
  tilt.parent = root

  const parts = {}
  for (const [name, def] of Object.entries(PARTS)) {
    const part = buildPart(scene, name, def, material)
    part.pivot.parent = tilt
    parts[name] = part
    noa.rendering.addMeshToScene(part.box)
  }
  return { root, tilt, parts }
}

// PlayerRenderer.setupRotations for a swimmer: rotateX(lerp(f, 0, inWater ? -90 - xRot : -90)), then translate(0, -1, 0.3) if visually swimming.
// This model's x rotation sign is opposite vanilla's.
export function poseSwimTilt(model, { swimAmount = 0, inWater = false, pitch = 0, visuallySwimming = false }) {
  const { tilt } = model
  if (!tilt) return
  const target = inWater ? Math.PI / 2 + pitch : Math.PI / 2
  const a = swimAmount * target
  tilt.rotation.x = a
  if (visuallySwimming && swimAmount > 0) {
    const units = 1 / MODEL_SCALE
    const y = -1, z = -0.3
    tilt.position.set(0,
      (y * Math.cos(a) - z * Math.sin(a)) * units,
      (y * Math.sin(a) + z * Math.cos(a)) * units)
  } else {
    tilt.position.set(0, 0, 0)
  }
}

const wrapRad = (r) => {
  let d = r % (Math.PI * 2)
  if (d >= Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}
const rotlerpRad = (f, a, b) => a + f * wrapRad(b - a)
const lerp = (f, a, b) => a + f * (b - a)
const quadraticArmUpdate = (x) => -65 * x + x * x

export function createFirstPersonArm(noa, material) {
  const scene = noa.rendering.getScene()
  const box = CreateBox('fp-arm', {
    width: 4, height: 12, depth: 4,
    faceUV: faces(PARTS.armRight.uv), wrap: true,
  }, scene)
  box.material = material
  box.isPickable = false
  noa.rendering.addMeshToScene(box)
  return box
}

/*
 * Stride clock, from 1.21 WalkAnimationState and LivingEntity.calculateEntityAnimation, per 20 Hz tick:
 *   target = min(distance * 4, 1); speed += (target - speed) * 0.4; position += speed
 * noa ticks at 30 Hz, so retention 0.6 per 1/20 s becomes 0.6^(secs * 20).
 *
 * @param {{ swing: number, amount: number }} stride  mutated in place
 * @param {number} speed  horizontal speed, blocks/sec
 * @param {number} secs   tick length
 */
const STRIDE = {
  DISTANCE_GAIN: 4,
  LERP: 0.4,
}
export function advanceStride(stride, speed, secs) {
  const ticks = secs * MC.TICKS_PER_SECOND
  const perTick = speed / MC.TICKS_PER_SECOND
  const target = Math.min(perTick * STRIDE.DISTANCE_GAIN, 1)
  stride.amount += (target - stride.amount) * (1 - (1 - STRIDE.LERP) ** ticks)
  if (stride.amount < 1e-4 && target === 0) stride.amount = 0
  stride.swing += stride.amount * ticks
  return stride
}

// Pose from HumanoidModel.setupAnim.
export function poseModel(parts, {
  limbSwing, limbSwingAmount, crouching, headPitch, headYaw, attack = 1,
  holding = false, ageInTicks = null, swimAmount = 0, visuallySwimming = false,
}) {
  const { head, body, armRight, armLeft, legRight, legLeft, cape } = parts

  // Cape rests at vanilla's 6 degrees plus 25 crouching. The motion-driven swing is not implemented; nothing caped moves yet.
  if (cape) cape.pivot.rotation.x = CAPE_REST + (crouching ? CAPE_CROUCH : 0)

  // Set first: the punch reads head pitch.
  head.pivot.rotation.x = headPitch
  head.pivot.rotation.y = headYaw

  const swing = Math.cos(limbSwing * 0.6662)
  const swingOpp = Math.cos(limbSwing * 0.6662 + Math.PI)

  armRight.pivot.rotation.x = swingOpp * 2.0 * limbSwingAmount * 0.5
  armLeft.pivot.rotation.x = swing * 2.0 * limbSwingAmount * 0.5
  legRight.pivot.rotation.x = swing * 1.4 * limbSwingAmount
  legLeft.pivot.rotation.x = swingOpp * 1.4 * limbSwingAmount
  armRight.pivot.rotation.y = armRight.pivot.rotation.z = 0
  armLeft.pivot.rotation.y = armLeft.pivot.rotation.z = 0

  // HumanoidModel.poseRightArm ArmPose.ITEM: xRot = xRot * 0.5 - PI/10, before the attack animation.
  if (holding) armRight.pivot.rotation.x = armRight.pivot.rotation.x * 0.5 - Math.PI / 10

  // HumanoidModel.setupAttackAnimation. attack runs 0 to 1, and 1 is the rest pose.
  const twist = Math.sin(Math.sqrt(attack) * Math.PI * 2) * 0.2
  body.pivot.rotation.y = twist

  // Arms hang off the root, so the twist orbits the shoulders by hand.
  armRight.pivot.position.x = Math.cos(twist) * 5
  armRight.pivot.position.z = -Math.sin(twist) * 5
  armLeft.pivot.position.x = -Math.cos(twist) * 5
  armLeft.pivot.position.z = Math.sin(twist) * 5
  armRight.pivot.rotation.y += twist
  armLeft.pivot.rotation.y += twist
  armLeft.pivot.rotation.x += twist

  const ease = 1 - (1 - attack) ** 4
  const reach = Math.sin(ease * Math.PI) * 1.2
  const aim = Math.sin(attack * Math.PI) * -(headPitch - 0.7) * 0.75
  armRight.pivot.rotation.x -= reach + aim
  armRight.pivot.rotation.y += twist * 2
  armRight.pivot.rotation.z += Math.sin(attack * Math.PI) * -0.4

  // Minecraft's crouch numbers. Its rightLeg z = 4, y = 12.2 are Y-down, Z-back: -4 and 24 - 12.2 here.
  if (crouching) {
    body.pivot.rotation.x = 0.5
    armRight.pivot.rotation.x += 0.4
    armLeft.pivot.rotation.x += 0.4
    legRight.pivot.position.z = -4
    legLeft.pivot.position.z = -4
    legRight.pivot.position.y = 11.8
    legLeft.pivot.position.y = 11.8
    head.pivot.position.y = 24 - 4.2
    body.pivot.position.y = 24 - 3.2
    armRight.pivot.position.y = 22 - 3.2
    armLeft.pivot.position.y = 22 - 3.2
  } else {
    body.pivot.rotation.x = 0
    legRight.pivot.position.z = 0
    legLeft.pivot.position.z = 0
    legRight.pivot.position.y = 12
    legLeft.pivot.position.y = 12
    head.pivot.position.y = 24
    body.pivot.position.y = 24
    armRight.pivot.position.y = 22
    armLeft.pivot.position.y = 22
  }

  // AnimationUtils.bobModelPart idle sway: zRot += m * (cos(age * 0.09) * 0.05 + 0.05), xRot += m * sin(age * 0.067) * 0.05, m = +1 right, -1 left.
  if (ageInTicks !== null) {
    const z = Math.cos(ageInTicks * 0.09) * 0.05 + 0.05
    const x = Math.sin(ageInTicks * 0.067) * 0.05
    armRight.pivot.rotation.z += z
    armRight.pivot.rotation.x += x
    armLeft.pivot.rotation.z -= z
    armLeft.pivot.rotation.x -= x
  }

  if (swimAmount > 0) poseSwim(parts, { limbSwing, headPitch, attack, swimAmount, visuallySwimming })
}

// HumanoidModel.setupAnim's swim block, lerped by swimAmount. The attacking arm skips the stroke.
function poseSwim(parts, { limbSwing, headPitch, attack, swimAmount, visuallySwimming }) {
  const { head, armRight, armLeft, legRight, legLeft } = parts
  head.pivot.rotation.x = rotlerpRad(swimAmount, head.pivot.rotation.x,
    visuallySwimming ? -Math.PI / 4 : headPitch)

  const f5 = ((limbSwing % 26) + 26) % 26
  const swinging = attack > 0 && attack < 1
  const f1 = swinging ? 0 : swimAmount
  const f2 = swimAmount
  const R = armRight.pivot.rotation, L = armLeft.pivot.rotation
  if (f5 < 14) {
    const q = quadraticArmUpdate(f5) / quadraticArmUpdate(14)
    L.x = rotlerpRad(f2, L.x, 0)
    R.x = lerp(f1, R.x, 0)
    L.y = rotlerpRad(f2, L.y, Math.PI)
    R.y = lerp(f1, R.y, Math.PI)
    L.z = rotlerpRad(f2, L.z, Math.PI + 1.8707964 * q)
    R.z = lerp(f1, R.z, Math.PI - 1.8707964 * q)
  } else if (f5 < 22) {
    const t = (f5 - 14) / 8
    L.x = rotlerpRad(f2, L.x, (Math.PI / 2) * t)
    R.x = lerp(f1, R.x, (Math.PI / 2) * t)
    L.y = rotlerpRad(f2, L.y, Math.PI)
    R.y = lerp(f1, R.y, Math.PI)
    L.z = rotlerpRad(f2, L.z, 5.012389 - 1.8707964 * t)
    R.z = lerp(f1, R.z, 1.2707963 + 1.8707964 * t)
  } else {
    const t = (f5 - 22) / 4
    L.x = rotlerpRad(f2, L.x, Math.PI / 2 - (Math.PI / 2) * t)
    R.x = lerp(f1, R.x, Math.PI / 2 - (Math.PI / 2) * t)
    L.y = rotlerpRad(f2, L.y, Math.PI)
    R.y = lerp(f1, R.y, Math.PI)
    L.z = rotlerpRad(f2, L.z, Math.PI)
    R.z = lerp(f1, R.z, Math.PI)
  }
  legLeft.pivot.rotation.x = lerp(swimAmount, legLeft.pivot.rotation.x,
    0.3 * Math.cos(limbSwing * 0.33333334 + Math.PI))
  legRight.pivot.rotation.x = lerp(swimAmount, legRight.pivot.rotation.x,
    0.3 * Math.cos(limbSwing * 0.33333334))
}
