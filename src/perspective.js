import { advanceStride, createPlayerModel, poseModel, poseSwimTilt } from './playerModel.js'
import { createNametag } from './nametag.js'
import {
  applyItemGeometry, blockTextureUrl, createHeldBlockMesh, createItemMesh, poseItemMesh,
} from './heldItem.js'
import { displayFor, itemTexture, itemTextureUrl } from './itemModel.js'
import { item } from './items.js'
import {
  MC, isCrouching, getSwimAmount, playerPose, isPlayerInWater, isSwimming, isCrawling, currentEyeHeight,
} from './physics.js'
import { bobViewAt, tickViewBob } from './viewBob.js'
import { BLOCK_BY_ID } from './blocks.js'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector'

// F5 perspectives. noa derives movement from camera.heading, so the front view flips heading only between
// beforeRender and afterRender: the camera mirrors for one render and movement never sees it.

const AXIS_X = new Vector3(1, 0, 0)
const AXIS_Y = new Vector3(0, 1, 0)

const MODES = ['first', 'third-back', 'third-front']
const THIRD_PERSON_DISTANCE = 4

// LivingEntity.tickHeadTurn: past 50 degrees the body follows the head.
const MAX_HEAD_TURN = (50 * Math.PI) / 180
// tickHeadTurn's hard clamp.
const MAX_HEAD_CLAMP = (75 * Math.PI) / 180
// LivingEntity.tick: moving above 0.05 blocks/tick.
const BODY_FOLLOW_SPEED = 0.05 * 20
// More than 95 degrees off the look is walking backwards.
const BACKWARDS = (95 * Math.PI) / 180

function angleDelta(a, b) {
  let d = (b - a) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  if (d < -Math.PI) d += Math.PI * 2
  return d
}

export function installPerspective(noa, {
  skinMaterial, inputLock, inventory, swing, roster = null, flight = null,
}) {
  const model = createPlayerModel(noa, skinMaterial)
  const player = noa.playerEntity

  const localId = roster?.local?.id ?? null
  const nametag = roster
    ? createNametag(noa, {
      text: roster.displayNameOf(localId), height: MC.PLAYER_HEIGHT, name: 'nametag-local',
    })
    : null
  roster?.onChange((changed) => {
    if (changed.id === localId) nametag?.setText(roster.displayName(changed))
  })

  let mode = 0
  const stride = { swing: 0, amount: 0 }
  let ageInTicks = 0
  let bodyYaw = 0
  let lastPose = null
  let lastTilt = null

  // ItemInHandLayer.renderArmWithItem from the shoulder plus block.json thirdperson_righthand, mirrored (playerModel.js).
  const handBlock = createHeldBlockMesh(noa, 'hand-block')
  handBlock.parent = model.parts.armRight.pivot
  handBlock.scaling.setAll(6)
  handBlock.position.set(1, -10, 4.5)
  // X-then-Y cannot be expressed by Babylon's Euler order.
  handBlock.rotationQuaternion = Quaternion.RotationAxis(AXIS_X, (15 * Math.PI) / 180)
    .multiply(Quaternion.RotationAxis(AXIS_Y, (135 * Math.PI) / 180))

  // Vanilla's chain from the shoulder, converted by negating x, y, z (playerModel.js).
  const handAxis = new TransformNode('hand-item-axis', noa.rendering.getScene())
  handAxis.parent = model.parts.armRight.pivot
  handAxis.rotation.x = (-90 * Math.PI) / 180

  const handTurn = new TransformNode('hand-item-turn', noa.rendering.getScene())
  handTurn.parent = handAxis
  handTurn.rotation.y = Math.PI

  const handOffset = new TransformNode('hand-item-offset', noa.rendering.getScene())
  handOffset.parent = handTurn
  handOffset.position.set(-1, -2, 10)

  const handItem = createItemMesh(noa, 'hand-item')
  handItem.parent = handOffset

  // Not a fudge: the first-person mesh frame and this model frame compose to a 180 degree turn about Z.
  const MODEL_FRAME_SPIN = 180

  const handTextures = new Map()
  const handTexture = (url) => {
    if (!handTextures.has(url)) {
      const t = new Texture(url, noa.rendering.getScene(), true, false,
        Texture.NEAREST_SAMPLINGMODE)
      t.hasAlpha = true
      handTextures.set(url, t)
    }
    return handTextures.get(url)
  }

  // A never-held item's geometry arrives a frame later, so track the mode separately.
  let handMode = 'empty'
  let handUrl = null
  let handItemReady = false

  inventory.onChange((inv) => {
    const stack = inv.slots[inv.selected]
    const def = stack ? item(stack.id) : null
    // A torch places a block but is held as a sprite (items.js).
    const block = def?.places && !def.flat ? BLOCK_BY_ID.get(def.places) : null

    handMode = block ? 'block' : def ? 'item' : 'empty'
    handBlock.setEnabled(handMode === 'block')
    if (handMode !== 'item') { handItem.setEnabled(false) }
    if (handMode === 'block') {
      handBlock.material.diffuseTexture = handTexture(blockTextureUrl(block))
      return
    }
    if (handMode === 'empty') return

    const url = itemTextureUrl(def)
    poseItemMesh(handItem, itemTexture(noa.rendering.getScene(), url), displayFor(def.id, 'thirdperson_righthand'),
      { frame: 'model', units: 16, spin: MODEL_FRAME_SPIN })
    if (url !== handUrl || !handItemReady) {
      handUrl = url
      handItemReady = applyItemGeometry(handItem, url, () => {
        if (handUrl !== url) return
        handItemReady = true
        handItem.setEnabled(handMode === 'item')
      })
    }
    handItem.setEnabled(handItemReady)
  })

  // Vanilla never draws your own shadow in first person. Remove the component: noa re-enables the mesh every tick.
  const shadowComponent = noa.ents.names.shadow
  const setShadow = (on) => {
    if (on === noa.ents.hasComponent(player, shadowComponent)) return
    if (on) noa.ents.addComponent(player, shadowComponent, { size: MC.PLAYER_WIDTH })
    else noa.ents.removeComponent(player, shadowComponent)
  }

  const apply = () => {
    const third = mode !== 0
    noa.camera.zoomDistance = third ? THIRD_PERSON_DISTANCE : 0
    // Hidden in first person, nametag too.
    model.root.setEnabled(third)
    nametag?.setEnabled(third)
    setShadow(third)
  }

  document.addEventListener('keydown', (e) => {
    if (e.code !== 'F5' || inputLock.locked) return
    // F5 is refresh to the browser.
    e.preventDefault()
    mode = (mode + 1) % MODES.length
    apply()
  })
  apply()

  // noa's obstruction sweep uses the unflipped direction, so the front camera can clip terrain.
  let flipped = null
  noa.on('beforeRender', () => {
    if (mode !== 2) return
    flipped = { heading: noa.camera.heading, pitch: noa.camera.pitch }
    noa.camera.heading += Math.PI
    noa.camera.pitch = -noa.camera.pitch
  })
  noa.on('afterRender', () => {
    if (!flipped) return
    noa.camera.heading = flipped.heading
    noa.camera.pitch = flipped.pitch
    flipped = null
  })

  noa.on('tick', (dt) => {
    const secs = dt / 1000
    const body = noa.ents.getPhysics(player).body

    // Stride advances with distance, not time.
    const speed = Math.hypot(body.velocity[0], body.velocity[2])
    advanceStride(stride, speed, secs)
    ageInTicks += secs * MC.TICKS_PER_SECOND

    // Player.updatePlayerPose: a creative flier holding Shift is descending, not crouching.
    const sneaking = isCrouching() && !flight?.flying

    // Body yaw per LivingEntity.tick + tickHeadTurn: follows travel (reversed past 95 degrees), lerp 0.3, head clamp 75.
    const look = noa.camera.heading
    const ticks = secs * MC.TICKS_PER_SECOND
    let target = bodyYaw
    if (speed > BODY_FOLLOW_SPEED) {
      target = Math.atan2(body.velocity[0], body.velocity[2])
      if (Math.abs(angleDelta(look, target)) > BACKWARDS) target += Math.PI
    }
    if (swing.active) target = look
    bodyYaw += angleDelta(bodyYaw, target) * (1 - 0.7 ** ticks)
    let head = angleDelta(bodyYaw, look)
    if (head > MAX_HEAD_CLAMP) { bodyYaw = look - MAX_HEAD_CLAMP; head = MAX_HEAD_CLAMP }
    if (head < -MAX_HEAD_CLAMP) { bodyYaw = look + MAX_HEAD_CLAMP; head = -MAX_HEAD_CLAMP }
    if (Math.abs(head) > MAX_HEAD_TURN) bodyYaw += head * (1 - 0.8 ** ticks)

    lastPose = {
      limbSwing: stride.swing,
      limbSwingAmount: stride.amount,
      crouching: sneaking,
      holding: handMode !== 'empty',
      ageInTicks,
      // swing.value counts 1 to 0; Minecraft's attackTime counts up.
      attack: 1 - swing.value,
      // Camera pitch and head pitch both positive down.
      headPitch: noa.camera.pitch,
      headYaw: angleDelta(bodyYaw, look),
      swimAmount: getSwimAmount(),
      visuallySwimming: playerPose() === 'swimming',
    }
    poseModel(model.parts, lastPose)
    lastTilt = {
      swimAmount: lastPose.swimAmount,
      visuallySwimming: lastPose.visuallySwimming,
      inWater: isPlayerInWater(),
      pitch: noa.camera.pitch,
    }
    poseSwimTilt(model, lastTilt)

    model.root.rotation.y = bodyYaw

  })

  // Placed on render from _renderPosition (interpolated, local coordinates) to avoid tick judder.
  // View bob (GameRenderer.bobView) is applied inverted to the camera; Minecraft's view space is Babylon's mirrored in Z.
  let lastFeet = null
  noa.on('tick', (dt) => {
    const p = noa.ents.getPositionData(player).position
    const moved = lastFeet ? Math.hypot(p[0] - lastFeet[0], p[2] - lastFeet[2]) : 0
    lastFeet = [p[0], p[1], p[2]]
    const body = noa.ents.getPhysics(player).body
    const grounded = body.atRestY() < 0 && !isSwimming() && !flight?.flying
    // A teleport is not a step.
    tickViewBob(moved > 2 ? 0 : moved, dt / 1000, grounded)
  })
  const camera = noa.rendering.camera
  camera.rotationQuaternion = new Quaternion()
  const qRoll = new Quaternion(), qPitch = new Quaternion(), qBob = new Quaternion()
  const tBob = new Vector3()
  const AXIS_Z = new Vector3(0, 0, 1)
  let lastBob = null
  // GameRenderer.bobHurt: a roll of -sin(k^4 pi) * 14 degrees as the 10 hurt ticks run out.
  let hurtAt = -Infinity
  const hurtRoll = () => {
    const k = 1 - (performance.now() - hurtAt) / 500
    return k > 0 ? -Math.sin(k ** 4 * Math.PI) * (14 * Math.PI / 180) : 0
  }
  noa.rendering.getScene().onBeforeRenderObservable.add(() => {
    const b = bobViewAt(noa.positionInCurrentTick ?? 0)
    lastBob = b
    // T = translate(x, y) . rotZ(roll) . rotX(pitch), mirrored to Babylon.
    Quaternion.RotationAxisToRef(AXIS_Z, b.roll + hurtRoll(), qRoll)
    Quaternion.RotationAxisToRef(AXIS_X, -b.pitch, qPitch)
    qRoll.multiplyToRef(qPitch, qBob)
    // Camera = T^-1: rotation conj(q), position -conj(q) t, plus noa's zoom.
    Quaternion.InverseToRef(qBob, camera.rotationQuaternion)
    tBob.set(-b.x, -b.y, 0).rotateByQuaternionToRef(camera.rotationQuaternion, tBob)
    camera.position.x = tBob.x
    camera.position.y = tBob.y
    camera.position.z = -noa.camera.currentZoom + tBob.z
  })

  noa.on('beforeRender', () => {
    const rpos = noa.ents.getPositionData(player)._renderPosition
    model.root.position.set(rpos[0], rpos[1], rpos[2])
    if (mode !== 0) nametag?.update(rpos)
  })

  return {
    get mode() { return MODES[mode] },
    get isFirstPerson() { return mode === 0 },
    model,
    nametag,
    get pose() { return lastPose && { ...lastPose } },
    get tilt() { return lastTilt && { ...lastTilt } },
    get posture() {
      return {
        pose: playerPose(), swimming: isSwimming(), crawling: isCrawling(),
        swimAmount: getSwimAmount(), eye: currentEyeHeight(), inWater: isPlayerInWater(),
      }
    },
    get bob() { return lastBob && { ...lastBob } },
    hurtTilt() { hurtAt = performance.now() },
    get hurtRoll() { return hurtRoll() },
    get stride() { return { ...stride } },
    hand: { block: handBlock, item: handItem, get mode() { return handMode } },
  }
}
