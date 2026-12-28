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

/*
 * F5 camera perspectives, and the player model that two of them show.
 *
 * Minecraft cycles three: first person, third person behind, third person in
 * front looking back at you.
 *
 * The front view is the awkward one. noa derives BOTH the view direction and
 * the movement direction from camera.heading, so simply spinning the camera
 * 180 degrees would invert the controls too.
 *
 * The seam is that tick and render are separate phases. receivesInputs reads
 * camera.heading during tick; noa's updateCameraForRender reads it during
 * render, and it runs AFTER the 'beforeRender' event. So heading and pitch
 * are flipped in beforeRender and restored in afterRender: the camera rig
 * mirrors for exactly one frame's render, and movement never sees it.
 */

const AXIS_X = new Vector3(1, 0, 0)
const AXIS_Y = new Vector3(0, 1, 0)

const MODES = ['first', 'third-back', 'third-front']
const THIRD_PERSON_DISTANCE = 4

// LivingEntity.tickHeadTurn: past 50 degrees (f1 * f1 > 2500) the body
// starts turning to follow the head.
const MAX_HEAD_TURN = (50 * Math.PI) / 180
// ...and never more than 75, tickHeadTurn's hard clamp.
const MAX_HEAD_CLAMP = (75 * Math.PI) / 180
// LivingEntity.tick: travel counts as "moving" above 0.05 blocks/tick.
const BODY_FOLLOW_SPEED = 0.05 * 20
// ...and travel more than 95 degrees off the look is walking backwards.
const BACKWARDS = (95 * Math.PI) / 180

/** Shortest signed angle from a to b, so turning never takes the long way. */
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

  /*
   * YOUR OWN NAMETAG.
   *
   * It lives here rather than in nametag.js's caller because this file is
   * already the one thing that knows both where the model is THIS FRAME
   * (interpolated -- see the beforeRender at the bottom) and whether the
   * model is drawn at all. Both matter: a tag placed on tick judders against
   * a smoothly-moving body, and a tag left enabled in first person hangs in
   * front of your face, which is exactly the bug the `model.root.setEnabled`
   * line below exists to avoid for the body.
   *
   * Vanilla does not draw your own name in any perspective. See the
   * divergence note at the bottom of nametag.js for why this one does.
   */
  const localId = roster?.local?.id ?? null
  const nametag = roster
    ? createNametag(noa, {
      // The name, undecorated. A rank is a chat format, not a nameplate.
      text: roster.displayNameOf(localId), height: MC.PLAYER_HEIGHT, name: 'nametag-local',
    })
    : null
  roster?.onChange((changed) => {
    if (changed.id === localId) nametag?.setText(roster.displayName(changed))
  })

  let mode = 0
  const stride = { swing: 0, amount: 0 }
  // Minecraft's ageInTicks, the clock the idle arm sway runs on.
  let ageInTicks = 0
  let bodyYaw = 0
  let lastPose = null
  let lastTilt = null

  /*
   * The block in the model's hand. Parented to the right arm's pivot so it
   * inherits the swing and walk animation for free.
   *
   * Placement is the whole of Minecraft's chain, not just block.json, which
   * is why it used to float beside the fist. ItemInHandLayer.renderArmWithItem
   * starts at the SHOULDER (translateToHand gives the arm's pivot, not its
   * hand) and works down from there:
   *
   *   rotateX(-90)  rotateY(180)  translate(1, 2, -10)   [model units]
   *   block.json thirdperson_righthand: translate(0, 2.5, 0),
   *     rotate [75, 45, 0], scale 0.375
   *
   * Multiplied out and mirrored into this model's frame (x, y, z all negate,
   * see playerModel.js) that is a 6-unit cube centred 1 out, 10 down and 4.5
   * forward of the shoulder -- in the fist, poking out in front of it -- and
   * the four rotations collapse to X 15 then Y 135.
   */
  const handBlock = createHeldBlockMesh(noa, 'hand-block')
  handBlock.parent = model.parts.armRight.pivot
  handBlock.scaling.setAll(6)
  handBlock.position.set(1, -10, 4.5)
  // Composed as quaternions: X-then-Y is not an order Babylon's Euler
  // triple can express, since it applies Y first.
  handBlock.rotationQuaternion = Quaternion.RotationAxis(AXIS_X, (15 * Math.PI) / 180)
    .multiply(Quaternion.RotationAxis(AXIS_Y, (135 * Math.PI) / 180))

  /*
   * The non-block item in the same fist, and the half of this that decides
   * whether a sword reads as a sword.
   *
   * Built as a chain of nodes rather than one collapsed pose, because the chain
   * is what the numbers came from. ItemInHandLayer.renderArmWithItem, starting
   * at the arm's pivot (translateToHand gives the SHOULDER, not the hand):
   *
   *   rotateX(-90)  rotateY(180)  translate(1/16, 0.125, -0.625)
   *
   * which is (1, 2, -10) in model units, then the item's own display transform.
   * Converted into this model's frame by playerModel.js's rule -- x, y and z
   * all negate, rotation angles carry over unchanged -- so the two rotations
   * stand as written and the offset becomes (-1, -2, 10).
   *
   * The same conversion applied to the BLOCK's chain reproduces the (1, -10,
   * 4.5) that handBlock above was hand-derived to, which is the check that this
   * is the right conversion rather than a plausible one.
   */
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

  /*
   * THE half turn, and it is not a fudge.
   *
   * One extruded mesh serves both views, and it is built in the first-person
   * frame -- Minecraft's camera space reflected in Z. This frame is Minecraft's
   * model space reflected through the origin. Compose the two reflections and
   * you get diag(-1, -1, 1): a rotation of 180 degrees about Z, not a
   * reflection, so the sprite stays the right way round and only its footing
   * changes. Folded into the display rotation because both are about Z.
   *
   * Drop it and every item is held upside down and end-for-end.
   *
   * Which is exactly the trap the block cube next door walked into and got away
   * with. Run this derivation on block.json's thirdperson_righthand and the
   * result differs from handBlock's hand-derived pose by precisely a half turn
   * about Y -- and a cube whose four sides all sample the same atlas tile is
   * symmetric under a 180 degree yaw, so both look perfect. handBlock is left
   * alone because it IS perfect; the moral is only that a pose checked by eye
   * on a cube proves nothing about a sword.
   */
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

  /*
   * Same three states heldItem.js tracks, for the same reason: "not a block" is
   * not "empty hand", and conflating them is what made tools invisible. Held as
   * a variable rather than read off the meshes because the geometry for a
   * never-before-held item arrives a frame later, and the callback that
   * finishes it has to know whether the hand has moved on since.
   */
  let handMode = 'empty'
  let handUrl = null
  let handItemReady = false

  inventory.onChange((inv) => {
    const stack = inv.slots[inv.selected]
    const def = stack ? item(stack.id) : null
    // `!def.flat` -- a torch places a block and is held as a sprite anyway,
    // which is vanilla's rule about item models. See items.js.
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

  /*
   * YOUR OWN SHADOW, which you should never see.
   *
   * Minecraft does draw a shadow under every entity, including you -- but you
   * never see your own in first person, and not because of a shadow rule. The
   * renderer simply skips the camera's own entity, and the shadow is drawn
   * inside that same per-entity call, so skipping the body skips the shadow
   * with it. Third person renders you like any other entity, shadow included.
   *
   * noa has no such rule: its shadow component is attached to the player at
   * construction and drawn unconditionally, so a dark disc has been sitting
   * under the camera in first person, visible whenever you looked down.
   *
   * This is add/remove of the component, NOT `setEnabled(false)` on its mesh.
   * The component's own system calls `mesh.setEnabled(true)` on every tick
   * that finds ground below the entity (see noa's components/shadow.js), so
   * anything that only disables the mesh is undone within one tick. Removing
   * the component stops the system from seeing the entity at all, and its
   * onRemove disposes the instance.
   *
   * Cheap because it runs on F5 presses, not per frame.
   */
  const shadowComponent = noa.ents.names.shadow
  const setShadow = (on) => {
    if (on === noa.ents.hasComponent(player, shadowComponent)) return
    // `size` is the entity width, which is what noa passes when it creates
    // the component itself -- the disc scales off it.
    if (on) noa.ents.addComponent(player, shadowComponent, { size: MC.PLAYER_WIDTH })
    else noa.ents.removeComponent(player, shadowComponent)
  }

  const apply = () => {
    const third = mode !== 0
    noa.camera.zoomDistance = third ? THIRD_PERSON_DISTANCE : 0
    // The model is hidden in first person: from inside, you would be looking
    // at the interior faces of your own head. The nametag goes with it, for
    // the same reason and more so -- it sits 2.3 blocks up, which in first
    // person is a dark box directly above your eyeline.
    model.root.setEnabled(third)
    nametag?.setEnabled(third)
    // Same list, same reason: it belongs to the body, and in first person the
    // body is not drawn.
    setShadow(third)
  }

  document.addEventListener('keydown', (e) => {
    if (e.code !== 'F5' || inputLock.locked) return
    // F5 is "refresh" to the browser, so this has to be claimed explicitly.
    e.preventDefault()
    mode = (mode + 1) % MODES.length
    apply()
  })
  apply()

  /*
   * Front view. Flipping heading by 180 and negating pitch swings the whole
   * rig around the player, so the camera -- which noa parks at z = -zoom
   * behind the holder -- ends up in FRONT, looking back.
   *
   * Known limitation: noa's camera-obstruction sweep runs earlier in the
   * frame using the unflipped direction, so the front camera can clip into
   * terrain where the back camera would have been pushed clear.
   */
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

    /*
     * Stride advances with distance travelled, not time. On a timer the legs
     * keep walking while you stand still and fall out of step when you sprint.
     */
    const speed = Math.hypot(body.velocity[0], body.velocity[2])
    advanceStride(stride, speed, secs)
    ageInTicks += secs * MC.TICKS_PER_SECOND

    /*
     * The crouch POSE follows Player.updatePlayerPose, not the Shift key:
     * `isShiftKeyDown() && !abilities.flying`. A creative flier holding Shift
     * is DESCENDING, and vanilla draws them standing. Reading the raw key put
     * the model into a hunched crouch every time you flew down, which is most
     * of why flight looked wrong from F5.
     */
    const sneaking = isCrouching() && !flight?.flying

    /*
     * BODY YAW, LivingEntity.tick + tickHeadTurn, per 20 Hz tick:
     *
     *   moving (> 0.05 b/tick): target = direction of travel, flipped 180 if
     *     that is more than 95 degrees off where you look (walking backwards
     *     keeps the body facing forward, legs running in reverse)
     *   swinging: target = where you look
     *   yBodyRot += wrap(target - yBodyRot) * 0.3
     *   head = wrap(yRot - yBodyRot), clamped to +-75
     *   if head^2 > 2500 (50 degrees): yBodyRot += head * 0.2
     *
     * The old code turned the body toward the CAMERA whenever you moved, so
     * strafing kept the torso square to the screen while the legs walked
     * sideways through it. Vanilla turns the torso into the strafe and the
     * head stays on the crosshair.
     */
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
      // The same swing the first-person viewmodel uses, so punching looks
      // identical from inside and outside. swing.value counts 1 -> 0;
      // Minecraft's attackTime counts the other way.
      attack: 1 - swing.value,
      // Camera pitch is positive looking DOWN, and so is the model's head
      // rotation about X, so these share a sign. Negating it, as this did
      // before, made the model look up whenever the player looked down.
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

  /*
   * Positioning happens during RENDER, not tick, and reads noa's
   * _renderPosition rather than the raw position.
   *
   * That field is the entity's position interpolated for the current frame.
   * Ticks run at a fixed rate below the frame rate, so placing the model on
   * tick makes it step forward in discrete jumps while the camera moves
   * smoothly -- which is exactly the judder that showed up when running.
   * It's already in local coordinates, so no globalToLocal is needed.
   */
  /*
   * View bobbing on the CAMERA (GameRenderer.bobView). The bookkeeping is
   * per tick off the distance actually moved; the transform is per frame,
   * interpolated by noa's tick fraction as vanilla's is by partialTicks.
   *
   * Vanilla multiplies bobView into the view, so the camera itself takes
   * the inverse. Minecraft's view space is Babylon's mirrored in Z: x and y
   * translations and the roll carry over, the pitch flips. Applied from the
   * scene's own before-render, which runs AFTER noa has placed the camera
   * (noa writes only camera.position.z, the third-person zoom), so the
   * bob composes with every perspective the way vanilla's does.
   */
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
  noa.rendering.getScene().onBeforeRenderObservable.add(() => {
    const b = bobViewAt(noa.positionInCurrentTick ?? 0)
    lastBob = b
    // T = translate(x, y) . rotZ(roll) . rotX(pitch), mirrored to Babylon.
    Quaternion.RotationAxisToRef(AXIS_Z, b.roll, qRoll)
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
    // Off the same interpolated position as the body, in the same frame, so
    // the two cannot drift apart by a tick.
    if (mode !== 0) nametag?.update(rpos)
  })

  return {
    get mode() { return MODES[mode] },
    get isFirstPerson() { return mode === 0 },
    model,
    nametag,
    /** The inputs poseModel was last called with, for the test suite. */
    get pose() { return lastPose && { ...lastPose } },
    /** The swim tilt last applied: { swimAmount, inWater, pitch, visuallySwimming }. */
    get tilt() { return lastTilt && { ...lastTilt } },
    /** The physics pose, read through the page's own module instance (a spec's
     *  dynamic import can get a second copy after a hot reload). */
    get posture() {
      return {
        pose: playerPose(), swimming: isSwimming(), crawling: isCrawling(),
        swimAmount: getSwimAmount(), eye: currentEyeHeight(), inWater: isPlayerInWater(),
      }
    },
    /** The bobView transform applied on the last frame (Minecraft view space). */
    get bob() { return lastBob && { ...lastBob } },
    get stride() { return { ...stride } },
    // Exposed for the test suite, which has to be able to ask which of the two
    // hand meshes is drawn without screenshotting to find out.
    hand: { block: handBlock, item: handItem, get mode() { return handMode } },
  }
}
