import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder'
import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Material } from '@babylonjs/core/Materials/material'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Vector3, Vector4, Quaternion } from '@babylonjs/core/Maths/math.vector'
import { BLOCK_BY_ID } from './blocks.js'
import { item } from './items.js'
import { MC } from './physics.js'
import { cachedItemGeometry, displayFor, itemTexture, itemTextureUrl, loadItemGeometry } from './itemModel.js'
import { createFirstPersonArm, keepMaterialLive } from './playerModel.js'
import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { trackEntityLight } from './entityLight.js'
import { GROUP, applyDepthPolicy } from './renderOrder.js'
import { bobViewAt } from './viewBob.js'

// First-person hand and held item. Parented to noa's camera, drawn in GROUP.hand after a depth clear so walls never clip it.
// The hand stays above the nametag group, whose see-through pass would otherwise draw through it (renderOrder.js).

// ItemInHandRenderer.applyItemArmTransform translate(0.56, -0.52, -0.72), then block.json firstperson_righthand (scale 0.40, rotate Y 45).
// The cube centre lands on the translation, just below the screen edge, as in Minecraft. z is flipped: Minecraft's forward is -Z.
const REST = { x: 0.56, y: -0.52, z: 0.72 }
const SCALE = 0.40

const deg = (d) => (d * Math.PI) / 180
const AXIS_X = new Vector3(1, 0, 0)
const AXIS_Y = new Vector3(0, 1, 0)
const AXIS_Z = new Vector3(0, 0, 1)
const qA = new Quaternion()
const qB = new Quaternion()
const qC = new Quaternion()

// Held things are lit at the player's position, like vanilla's setLightMapFromPlayer, so the item and the arm always agree.
// Feet, not eye: the same voxel every other entity material is probed at (entityLight.js).
const atPlayer = (noa) => () => noa.ents.getPosition(noa.playerEntity)

// Block cube from the 3-tile atlas [side | top | bottom], shared by the viewmodel, third-person hand and drops, so all are lit the same.
// Babylon's face order is [+Z, -Z, +X, -X, +Y, -Y].
export function createHeldBlockMesh(noa, name) {
  const scene = noa.rendering.getScene()
  const third = 1 / 3
  const faceUV = [
    new Vector4(0, 0, third, 1),
    new Vector4(0, 0, third, 1),
    new Vector4(0, 0, third, 1),
    new Vector4(0, 0, third, 1),
    new Vector4(third, 0, third * 2, 1),
    new Vector4(third * 2, 0, 1, 1),
  ]
  const mesh = CreateBox(name, { size: 1, faceUV, wrap: true }, scene)
  mesh.material = noa.rendering.makeStandardMaterial(`${name}-mat`)
  trackEntityLight(mesh.material, atPlayer(noa))
  keepMaterialLive(mesh.material)
  mesh.isPickable = false
  noa.rendering.addMeshToScene(mesh)
  return mesh
}

export function blockTextureUrl(def) {
  return `/textures/held/${def.key}.png`
}

// Alpha-tested cut-out, not blended: the extruded mesh overlaps itself. Needs both transparencyMode ALPHATEST and useAlphaFromDiffuseTexture,
// or the test reads alpha 1 and discards nothing.
export function createItemMesh(noa, name) {
  const scene = noa.rendering.getScene()
  const mesh = new Mesh(name, scene)
  const mat = noa.rendering.makeStandardMaterial(`${name}-mat`)
  mat.transparencyMode = Material.MATERIAL_ALPHATEST
  mat.useAlphaFromDiffuseTexture = true
  // Same threshold extrudeSprite uses, so the silhouettes agree.
  mat.alphaCutOff = 0.5
  mat.specularColor = new Color3(0, 0, 0)
  trackEntityLight(mat, atPlayer(noa))
  keepMaterialLive(mat)
  mesh.material = mat
  mesh.isPickable = false
  mesh.rotationQuaternion = new Quaternion()
  // noa draws from its own octree; an unregistered mesh never renders.
  noa.rendering.addMeshToScene(mesh)
  return mesh
}

// Pose an item mesh with its display transform. 'camera' is Minecraft's frame reflected in Z (flip tz and X/Y rotations);
// 'model' is reflected through the origin (playerModel.js), so every translation flips and rotations carry over.
// `units` is the parent's scale (1 first person, 16 under an arm pivot). `spin` adds a Z rotation.
export function poseItemMesh(mesh, texture, display, { frame, units = 1, spin = 0 }) {
  texture.hasAlpha = true
  mesh.material.diffuseTexture = texture

  const t = frame === 'model' ? -1 : 1
  const r = -t

  const [tx, ty, tz] = display.translation
  const [rx, ry, rz] = display.rotation

  // Display translations are in 1/16 block.
  mesh.position.set(t * tx * units / 16, t * ty * units / 16, -tz * units / 16)

  // JOML rotationXYZ = Rx * Ry * Rz, not a Babylon Euler triple.
  Quaternion.RotationAxisToRef(AXIS_X, deg(r * rx), qA)
  Quaternion.RotationAxisToRef(AXIS_Y, deg(r * ry), qB)
  qA.multiplyToRef(qB, qC)
  Quaternion.RotationAxisToRef(AXIS_Z, deg(rz + spin), qB)
  qC.multiplyToRef(qB, mesh.rotationQuaternion)

  mesh.scaling.setAll(display.scale * units)
}

// Returns false while the sprite loads; keep the mesh hidden until `then` fires.
export function applyItemGeometry(mesh, url, then) {
  const cached = cachedItemGeometry(url)
  if (cached) { cached.applyToMesh(mesh); return true }
  loadItemGeometry(url).then((data) => { data.applyToMesh(mesh); then() })
  return false
}

export function installHeldItem(noa, inventory, skinMaterial, swing) {
  const scene = noa.rendering.getScene()
  const camera = noa.rendering.camera

  // renderOrder.js sets every group's depth clear, so install order with perspective.js no longer matters.
  applyDepthPolicy(scene)

  // Viewmodel root is applyItemArmTransform's translation, shared by the block and item children. gamemode.js snapshots held.mesh's children at install, so the item mesh lives here.
  // bobNode applies bobView to the hand, as GameRenderer.renderItemInHand does; the camera carries the inverse (perspective.js).
  const bobNode = new TransformNode('view-bob', scene)
  bobNode.parent = camera
  bobNode.rotationQuaternion = new Quaternion()
  scene.onBeforeRenderObservable.add(() => {
    const b = bobViewAt(noa.positionInCurrentTick ?? 0)
    bobNode.position.set(b.x, b.y, 0)
    Quaternion.RotationAxisToRef(AXIS_Z, b.roll, qA)
    Quaternion.RotationAxisToRef(AXIS_X, -b.pitch, qB)
    qA.multiplyToRef(qB, bobNode.rotationQuaternion)
  })

  const viewmodel = new TransformNode('viewmodel', scene)
  viewmodel.parent = bobNode

  const mesh = createHeldBlockMesh(noa, 'held')
  mesh.parent = viewmodel
  mesh.renderingGroupId = GROUP.hand
  mesh.scaling.setAll(SCALE)
  mesh.rotationQuaternion = new Quaternion()

  // Item swing and display transform are separate nodes: an item keeps the swing's trailing rotateY(-45) that a block model cancels.
  const itemSwing = new TransformNode('held-item-swing', scene)
  itemSwing.parent = viewmodel
  itemSwing.rotationQuaternion = new Quaternion()

  const itemMesh = createItemMesh(noa, 'held-item')
  itemMesh.parent = itemSwing
  itemMesh.renderingGroupId = GROUP.hand

  // Empty hand is the player model's arm with the skin material. Chain from ItemRenderer.renderPlayerArm (1.8.9, MCP-919):
  // translate(0.64, -0.6, -0.72) rotateY(45) translate(-1.0, 3.6, 3.5) rotateZ(120) rotateX(200) rotateY(-135) translate(5.6, 0, 0) render(0.0625)
  // All translations are in blocks; only the arm part is in model units. Viewmodel is Minecraft's frame reflected in Z: negate z and X/Y rotation angles.
  const armRoot = new TransformNode('fp-arm-root', scene)
  armRoot.parent = bobNode
  armRoot.position.set(0.64, -0.6, 0.72)
  armRoot.rotation.y = deg(-45)

  const armPose = new TransformNode('fp-arm-pose', scene)
  armPose.parent = armRoot
  armPose.position.set(-1, 3.6, -3.5)
  armPose.rotationQuaternion = Quaternion.RotationYawPitchRoll(0, 0, 0)

  // translate(5.6, 0, 0) in blocks, then ModelRenderer's /16.
  const armPart = new TransformNode('fp-arm-part', scene)
  armPart.parent = armPose
  armPart.position.set(5.6, 0, 0)
  armPart.scaling.setAll(1 / 16)

  const arm = createFirstPersonArm(noa, skinMaterial)
  arm.parent = armPart
  arm.renderingGroupId = GROUP.hand
  // ModelBiped right arm: rotationPoint (-5, 2, 0) plus box centre (-1, 4, 0), Y-down (renderRightArm skips the scale(-1, -1, 1)).
  // Rz(180) reconciles the mesh's X mirror with this chain's Z mirror.
  arm.position.set(-6, 6, 0)
  arm.rotation.z = Math.PI

  const setArmPose = (swingProgress, equip = 0) => {
    const g = Math.sqrt(swingProgress)
    const k = Math.sin(swingProgress * swingProgress * Math.PI)
    const l = Math.sin(g * Math.PI)

    armRoot.position.set(
      -0.3 * Math.sin(g * Math.PI) + 0.64,
      0.4 * Math.sin(g * Math.PI * 2) - 0.6 + equip * -0.6,
      0.72 - -0.4 * Math.sin(swingProgress * Math.PI),
    )
    armRoot.rotation.y = deg(-(45 + l * 70))
    armRoot.rotation.z = deg(k * -20)

    Quaternion.RotationAxisToRef(AXIS_Z, deg(120), qA)
    Quaternion.RotationAxisToRef(AXIS_X, deg(-200), qB)
    qA.multiplyToRef(qB, qC)
    Quaternion.RotationAxisToRef(AXIS_Y, deg(135), qB)
    qC.multiplyToRef(qB, armPose.rotationQuaternion)
  }
  setArmPose(0)

  const textures = new Map()
  const textureFor = (path) => {
    if (!textures.has(path)) {
      const t = new Texture(path, scene, true, false, Texture.NEAREST_SAMPLINGMODE)
      t.hasAlpha = true
      textures.set(path, t)
    }
    return textures.get(path)
  }

  // Three states, not a boolean, so a tool is not drawn as an empty hand.
  const EMPTY = 'empty', BLOCK = 'block', ITEM = 'item'
  let mode = EMPTY

  let itemUrl = null
  let itemReady = false

  const setHeld = (stack) => {
    const def = stack ? item(stack.id) : null
    if (!def) { mode = EMPTY; return }

    // A flat-held block like a torch is drawn as a sprite (items.js).
    const block = def.places && !def.flat ? BLOCK_BY_ID.get(def.places) : null
    if (block) {
      mode = BLOCK
      mesh.material.diffuseTexture = textureFor(blockTextureUrl(block))
      return
    }

    mode = ITEM
    const url = itemTextureUrl(def)
    poseItemMesh(itemMesh, itemTexture(scene, url), displayFor(def.id, 'firstperson_righthand'),
      { frame: 'camera' })
    if (url === itemUrl && itemReady) return
    itemUrl = url
    itemReady = applyItemGeometry(itemMesh, url, () => { if (itemUrl === url) itemReady = true })
    // Visibility is set only in the tick, which knows the camera mode.
  }

  // Equip dip, ItemInHandRenderer.tick: height steps toward 1 by at most 0.4 per tick, swapping below 0.1; the draw lowers by (1 - height) * 0.6.
  // Same item id does not dip.
  let held = null
  let shown = null
  let mainHandHeight = 1
  let oMainHandHeight = 1
  const sameItem = (a, b) => (a?.id ?? null) === (b?.id ?? null)
  inventory.onChange((inv) => {
    held = inv.slots[inv.selected] ?? null
    if (sameItem(held, shown)) { shown = held; setHeld(held) }
  })
  {
    const inv = inventory.slots ? inventory : null
    held = inv ? inv.slots[inv.selected] ?? null : null
    shown = held
    setHeld(held)
  }
  let equipAcc = 0
  const tickEquip = (secs) => {
    // Fixed 0.4 per 20 Hz tick, stepped in 50 ms increments.
    equipAcc += secs
    while (equipAcc >= MC.TICK_MS / 1000) {
      equipAcc -= MC.TICK_MS / 1000
      oMainHandHeight = mainHandHeight
      const target = sameItem(shown, held) ? 1 : 0
      mainHandHeight += Math.max(-0.4, Math.min(0.4, target - mainHandHeight))
      if (mainHandHeight < 0.1 && !sameItem(shown, held)) { shown = held; setHeld(held) }
    }
  }
  const equipProgress = () => {
    const part = equipAcc / (MC.TICK_MS / 1000)
    return 1 - (oMainHandHeight + (mainHandHeight - oMainHandHeight) * part)
  }

  noa.on('tick', (dt) => {
    const secs = dt / 1000
    tickEquip(secs)
    const equip = equipProgress()

    // Swing, applyItemArmAttackTransform: f = sin(p^2 PI), g = sin(sqrt(p) PI); rotateY(45 - 20f) rotateZ(-20g) rotateX(-80g) rotateY(-45).
    // The trailing -45 cancels block.json's +45. X and Y signs mirrored for the Z reflection.
    const p = 1 - swing.value // Minecraft counts a swing up, this counts down
    const f = Math.sin(p * p * Math.PI)
    const g = Math.sin(Math.sqrt(p) * Math.PI)

    viewmodel.position.set(REST.x, REST.y + equip * -0.6, REST.z)

    Quaternion.RotationAxisToRef(AXIS_Y, deg(-(45 - 20 * f)), qA)
    Quaternion.RotationAxisToRef(AXIS_Z, deg(-20 * g), qB)
    qA.multiplyToRef(qB, qC)
    Quaternion.RotationAxisToRef(AXIS_X, deg(80 * g), qB)
    qC.multiplyToRef(qB, mesh.rotationQuaternion)

    // An item keeps the trailing rotateY(-45), mirrored to +45 here.
    Quaternion.RotationAxisToRef(AXIS_Y, deg(45), qB)
    mesh.rotationQuaternion.multiplyToRef(qB, itemSwing.rotationQuaternion)

    const firstPerson = noa.camera.zoomDistance < 0.5
    mesh.setEnabled(firstPerson && mode === BLOCK)
    itemMesh.setEnabled(firstPerson && mode === ITEM && itemReady)
    armRoot.setEnabled(firstPerson && mode === EMPTY)
    if (mode === EMPTY) setArmPose(p, equip)
  })

  return {
    mesh: viewmodel, block: mesh, item: itemMesh, arm, bob: bobNode,
    get mode() { return mode },
    get equip() { return { height: mainHandHeight, progress: equipProgress(), shownId: shown?.id ?? null } },
  }
}
