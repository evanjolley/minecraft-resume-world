import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { CreatePlane } from '@babylonjs/core/Meshes/Builders/planeBuilder'
// Side-effect import: thinInstanceSetBuffer is a Mesh prototype extension noa never loads.
import '@babylonjs/core/Meshes/thinInstanceMesh.js'

import { BLOCK_BY_ID } from './blocks.js'
import { MC } from './physics.js'
import { shapeBoxesFor } from './blockMeshes.js'
import { createHeldBlockMesh, blockTextureUrl } from './heldItem.js'
import { trackEntityLight } from './entityLight.js'
import { keepMaterialLive } from './playerModel.js'
import { item, isBlockItem, stackMax, dropFor, rollDrops } from './items.js'
import { itemTexture, itemTextureUrl } from './itemModel.js'

/*
 * Dropped item entities. Spawned from authority.requestBlockChange so every break source drops.
 * Not noa entities: vanilla ItemEntity physics is a few lines, and one thin-instanced mesh per item type
 * keeps it one draw call. Matrices hold world coordinates; the mesh is offset by globalToLocal each frame.
 */

// Vanilla ItemEntity numbers. Vanilla ticks at 20 Hz and noa at 30, so constants are converted to per-second here.

const TPS = MC.TICKS_PER_SECOND

const GRAVITY = 0.04 * TPS * TPS

const DRAG_PER_TICK = 0.98

// Vanilla multiplies drag by the friction of the block below (0.6 for ordinary ground).
const GROUND_FRICTION = 0.6

const SIZE = 0.25

const PICKUP_DELAY = 10 / TPS

const THROW_DELAY = 40 / TPS

const DESPAWN_SECONDS = 6000 / TPS

const SPAWN_SPREAD = 0.1 * TPS
const SPAWN_LIFT = 0.2 * TPS

const THROW_SPEED = 0.3 * TPS
const THROW_LIFT = 0.1 * TPS
const THROW_SPREAD = 0.02 * TPS

// Vanilla inflates the player's box by (1, 0.5, 1).
const REACH = [1, 0.5, 1]

const MERGE_RADIUS = 0.5

// The stack enters the inventory at once; the record lingers only to be drawn sliding into the player.
const COLLECT_TIME = 0.2

// Not a Minecraft rule. Past the cap the oldest drop is evicted.
const MAX_DROPS = 256

const rand = (a, b) => a + Math.random() * (b - a)

export function installItemEntities(noa, deps = {}) {
  const { inventory, authority, sounds, inputLock } = deps
  const scene = noa.rendering.getScene()

  // Kept in spawn order (splice, not swap-remove) because the cap evicts the oldest.
  const drops = []

  const systems = new Map()

  function systemFor(id) {
    let sys = systems.get(id)
    if (sys) return sys

    const def = item(id)
    if (!def) return null

    let mesh
    // A torch is a block item drawn as a sprite (`item/generated`).
    const cube = isBlockItem(id) && !def.flat
    if (cube) {
      const block = BLOCK_BY_ID.get(def.places)
      if (!block) return null
      mesh = createHeldBlockMesh(noa, `drop-${def.key}`)
      mesh.material.diffuseTexture = textureFor(blockTextureUrl(block))
    } else {
      // Sprites are a double-sided plane; the one-pixel extrusion is invisible at this scale.
      mesh = CreatePlane(`drop-${def.key}`, { size: 1, sideOrientation: 2 }, scene)
      mesh.material = noa.rendering.makeStandardMaterial(`drop-${def.key}-mat`)
      // itemModel.js's texture: sprites need invertY true, unlike the block atlas cache below.
      const tex = itemTexture(scene, itemTextureUrl(def))
      mesh.material.diffuseTexture = tex
      mesh.material.useAlphaFromDiffuseTexture = true
      mesh.material.backFaceCulling = false
      mesh.isPickable = false
      // noa only draws meshes registered with its octree.
      noa.rendering.addMeshToScene(mesh)
    }

    mesh.material.specularColor = new Color3(0, 0, 0)
    // Lit by the player's light probe, not per drop: thin instances share one material brightness.
    // `!cube` because a torch builds its own sprite material too.
    if (!cube) {
      trackEntityLight(mesh.material, () => noa.ents.getPosition(noa.playerEntity))
      // Without this the two lines above are dead. playerModel.js says why.
      keepMaterialLive(mesh.material)
    }
    mesh.alwaysSelectAsActiveMesh = true
    mesh.setEnabled(false)

    sys = { mesh, matrices: new Float32Array(0), capacity: 0, n: 0, drawn: 0 }
    systems.set(id, sys)
    return sys
  }

  // Block atlas only, invertY false. Item sprites use itemModel.js.
  const textures = new Map()
  function textureFor(path) {
    if (!textures.has(path)) {
      textures.set(path, new Texture(path, scene, true, false, Texture.NEAREST_SAMPLINGMODE))
    }
    return textures.get(path)
  }

  function reserve(sys, need) {
    if (need <= sys.capacity) return
    let cap = Math.max(8, sys.capacity)
    while (cap < need) cap *= 2
    sys.matrices = new Float32Array(cap * 16)
    sys.capacity = cap
    // A new array needs a set, not an update. `false` marks the buffer dynamic.
    sys.mesh.thinInstanceSetBuffer('matrix', sys.matrices, 16, false)
  }

  const ORIGIN = [0, 0, 0]
  const originLocal = [0, 0, 0]

  noa.on('beforeRender', () => {
    for (const sys of systems.values()) sys.n = 0
    if (!drops.length && !systems.size) return

    noa.globalToLocal(ORIGIN, null, originLocal)

    for (const d of drops) {
      const sys = systemFor(d.id)
      if (!sys) continue
      reserve(sys, sys.n + 1)

      // ItemEntityRenderer: bob = sin(age/10 + bobOffs) * 0.1 + 0.1, spin = age/20 + bobOffs radians, age in ticks.
      const ticks = d.age * TPS
      const bob = Math.sin(ticks / 10 + d.bobOffs) * 0.1 + 0.1
      const spin = ticks / 20 + d.bobOffs

      let s = SIZE
      let x = d.x, y = d.y + bob, z = d.z
      if (d.collecting > 0) {
        const t = Math.min(1, d.collecting / COLLECT_TIME)
        const p = noa.ents.getPositionData(noa.playerEntity).position
        x += (p[0] - x) * t
        y += (p[1] + 0.6 - y) * t
        z += (p[2] - z) * t
        s *= 1 - t
      }

      const c = Math.cos(spin) * s, sn = Math.sin(spin) * s
      const o = sys.n++ * 16
      const m = sys.matrices
      m[o] = c; m[o + 1] = 0; m[o + 2] = -sn; m[o + 3] = 0
      m[o + 4] = 0; m[o + 5] = s; m[o + 6] = 0; m[o + 7] = 0
      m[o + 8] = sn; m[o + 9] = 0; m[o + 10] = c; m[o + 11] = 0
      m[o + 12] = x; m[o + 13] = y; m[o + 14] = z; m[o + 15] = 1
    }

    for (const sys of systems.values()) {
      if (!sys.n) {
        sys.mesh.setEnabled(false)
        sys.drawn = 0
        continue
      }
      sys.mesh.position.set(originLocal[0], originLocal[1], originLocal[2])
      sys.mesh.thinInstanceCount = sys.n
      sys.mesh.thinInstanceBufferUpdated('matrix')
      sys.mesh.setEnabled(true)
      sys.drawn = sys.n
    }
  })

  /**
   * Put an item in the world.
   * @param {number} id item id
   * @param {number} count
   * @param {number[]} at world position of the drop's CENTRE
   * @param {number[]} vel blocks/second
   * @param {number} delay seconds before it can be picked up
   */
  function spawn(id, count, at, vel = [0, 0, 0], delay = PICKUP_DELAY) {
    if (!count || !item(id)) return null
    if (drops.length >= MAX_DROPS) drops.shift()
    const d = {
      id, count,
      x: at[0], y: at[1], z: at[2],
      vx: vel[0], vy: vel[1], vz: vel[2],
      age: 0,
      delay,
      onGround: false,
      collecting: 0,
      bobOffs: rand(0, Math.PI * 2),
    }
    drops.push(d)
    return d
  }

  // Block.popResource: a random point inside the block with a small upward kick.
  function popResource(id, count, [bx, by, bz]) {
    return spawn(id, count,
      [bx + rand(0.25, 0.75), by + rand(0.25, 0.75), bz + rand(0.25, 0.75)],
      [rand(-SPAWN_SPREAD, SPAWN_SPREAD), SPAWN_LIFT, rand(-SPAWN_SPREAD, SPAWN_SPREAD)])
  }

  // The tool is read from the hotbar here; the break resolves within a microtask of the swing.
  const inner = authority.requestBlockChange.bind(authority)
  authority.requestBlockChange = async (req) => {
    // Read the block before the change; the request only carries the new id.
    const [x, y, z] = req.position
    const was = req.cause === 'break' ? noa.getBlock(x, y, z) : 0

    const res = await inner(req)
    if (!res.ok || req.cause !== 'break' || !was) return res

    // Creative instabuild: nothing drops.
    if (authority.caps().infiniteResources) return res

    const held = inventory.selectedStack()
    // dropFor returns a loot table; rolling it happens here so items.js stays pure.
    for (const { id, count } of rollDrops(dropFor(was, held ? held.id : 0))) {
      popResource(id, count, [x, y, z])
    }
    return res
  }

  /**
   * Throw the held item. Vanilla's Player.drop: forward at 0.3/tick with a
   * slight lift and a random scatter, from just below eye level.
   * @param {boolean} all Ctrl+Q's whole stack rather than Q's single item
   */
  function dropHeld(all = false) {
    // Spectator (not `visible`) cannot drop. Adventure mode can, as in vanilla.
    if (!authority.caps().visible) return null
    const stack = inventory.takeSelected(all)
    if (!stack) return null

    const p = noa.ents.getPositionData(noa.playerEntity)
    const [px, py, pz] = p.position
    const heading = noa.camera.heading
    const pitch = noa.camera.pitch

    // noa's pitch is positive looking down, so y is negated relative to vanilla.
    const cp = Math.cos(pitch)
    const fx = Math.sin(heading) * cp
    const fz = Math.cos(heading) * cp

    return spawn(stack.id, stack.count,
      [px, py + MC.EYE_HEIGHT - 0.3, pz],
      [
        fx * THROW_SPEED + rand(-THROW_SPREAD, THROW_SPREAD),
        -Math.sin(pitch) * THROW_SPEED + THROW_LIFT + rand(-THROW_SPREAD, THROW_SPREAD),
        fz * THROW_SPEED + rand(-THROW_SPREAD, THROW_SPREAD),
      ],
      THROW_DELAY)
  }

  // A document listener because Ctrl+Q needs modifiers, which noa bindings do not report.
  const onKey = (e) => {
    if (e.code !== 'KeyQ' || e.repeat) return
    if (inputLock?.locked || inventory.open) return
    dropHeld(e.ctrlKey || e.metaKey)
  }
  document.addEventListener('keydown', onKey)

  // Closing a crafting screen throws leftover grid items, as vanilla does.
  inventory.dropper = (id, count) => {
    const p = noa.ents.getPositionData(noa.playerEntity).position
    spawn(id, count, [p[0], p[1] + 1.0, p[2]],
      [rand(-2, 2), 2, rand(-2, 2)], THROW_DELAY)
  }

  // Simulated on tick, not render, so fall speed and despawn do not depend on frame rate.

  const solid = (x, y, z) => {
    const id = noa.getBlock(x, y, z)
    return id !== 0 && noa.registry.getBlockSolidity(id)
  }

  // Slabs and stairs are non-solid to noa, so drops must test their sub-boxes.
  const overlapsShape = (x, y, z, minX, minY, minZ, maxX, maxY, maxZ) => {
    const boxes = shapeBoxesFor(noa.getBlock(x, y, z))
    if (!boxes) return false
    for (const [bx0, by0, bz0, bx1, by1, bz1] of boxes) {
      if (maxX > x + bx0 && minX < x + bx1 &&
          maxY > y + by0 && minY < y + by1 &&
          maxZ > z + bz0 && minZ < z + bz1) return true
    }
    return false
  }

  function blocked(cx, cy, cz) {
    const h = SIZE / 2 - 1e-4
    for (let x = Math.floor(cx - h); x <= Math.floor(cx + h); x++) {
      for (let y = Math.floor(cy - h); y <= Math.floor(cy + h); y++) {
        for (let z = Math.floor(cz - h); z <= Math.floor(cz + h); z++) {
          if (solid(x, y, z)) return true
          if (overlapsShape(x, y, z, cx - h, cy - h, cz - h, cx + h, cy + h, cz + h)) return true
        }
      }
    }
    return false
  }

  // Axis-separated sweep, substepped below the box width to prevent tunnelling.
  const MAX_STEP = SIZE * 0.8

  function move(d, dt) {
    const dist = Math.max(Math.abs(d.vx), Math.abs(d.vy), Math.abs(d.vz)) * dt
    const steps = Math.max(1, Math.ceil(dist / MAX_STEP))
    const h = dt / steps

    d.onGround = false
    for (let i = 0; i < steps; i++) {
      if (d.vx) {
        const nx = d.x + d.vx * h
        if (blocked(nx, d.y, d.z)) d.vx = 0
        else d.x = nx
      }
      if (d.vz) {
        const nz = d.z + d.vz * h
        if (blocked(d.x, d.y, nz)) d.vz = 0
        else d.z = nz
      }
      if (d.vy) {
        const ny = d.y + d.vy * h
        if (blocked(d.x, ny, d.z)) {
          if (d.vy < 0) d.y = Math.floor(ny - SIZE / 2) + 1 + SIZE / 2
          else d.y = Math.ceil(ny + SIZE / 2) - 1 - SIZE / 2
          d.onGround = d.vy < 0
          // No bounce: vanilla's bounce line is dead code (delta.y is already 0), and at 30 Hz it would vibrate.
          d.vy = 0
        } else {
          d.y = ny
        }
      }
    }
    if (!d.onGround && Math.abs(d.vy) < 0.05) d.onGround = blocked(d.x, d.y - 0.02, d.z)
  }

  const pickupBox = () => {
    const p = noa.ents.getPositionData(noa.playerEntity)
    const w = p.width / 2 + REACH[0]
    const [px, py, pz] = p.position
    return [px - w, py - REACH[1], pz - w, px + w, py + p.height + REACH[1], pz + w]
  }

  const overlaps = (d, [x0, y0, z0, x1, y1, z1]) => {
    const h = SIZE / 2
    return d.x + h > x0 && d.x - h < x1 &&
      d.y + h > y0 && d.y - h < y1 &&
      d.z + h > z0 && d.z - h < z1
  }

  // ItemEntity.mergeWithNeighbours, O(n^2) over live drops; fine at the 256 cap.
  function merge() {
    for (let i = 0; i < drops.length; i++) {
      const a = drops[i]
      if (a.collecting > 0) continue
      const max = stackMax(a.id)
      if (a.count >= max) continue
      for (let j = i + 1; j < drops.length; j++) {
        const b = drops[j]
        if (b.id !== a.id || b.collecting > 0) continue
        if (Math.abs(a.x - b.x) > MERGE_RADIUS ||
            Math.abs(a.y - b.y) > MERGE_RADIUS ||
            Math.abs(a.z - b.z) > MERGE_RADIUS) continue
        const take = Math.min(max - a.count, b.count)
        if (!take) continue
        a.count += take
        b.count -= take
        // Merged stack keeps the longer pickup delay and the younger age.
        a.delay = Math.max(a.delay, b.delay)
        a.age = Math.min(a.age, b.age)
        if (b.count <= 0) { drops.splice(j, 1); j-- }
        if (a.count >= max) break
      }
    }
  }

  noa.on('tick', (dtMs) => {
    if (!drops.length) return
    const dt = Math.min(0.1, dtMs / 1000)
    const drag = Math.pow(DRAG_PER_TICK, dt * TPS)
    const box = pickupBox()

    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]
      d.age += dt

      if (d.collecting > 0) {
        d.collecting += dt
        if (d.collecting > COLLECT_TIME) { drops.splice(i, 1); i-- }
        continue
      }

      if (d.delay > 0) d.delay = Math.max(0, d.delay - dt)

      if (d.age >= DESPAWN_SECONDS) { drops.splice(i, 1); i--; continue }

      d.vy -= GRAVITY * dt
      move(d, dt)

      const h = d.onGround ? Math.pow(DRAG_PER_TICK * GROUND_FRICTION, dt * TPS) : drag
      d.vx *= h; d.vz *= h; d.vy *= drag
      if (Math.abs(d.vx) < 0.001) d.vx = 0
      if (Math.abs(d.vz) < 0.001) d.vz = 0
      if (d.onGround && Math.abs(d.vy) < 0.05) d.vy = 0

      if (d.delay > 0) continue
      if (!overlaps(d, box)) continue

      // Picks up only what fits, leaving the rest.
      const left = inventory.add(d.id, d.count)
      if (left === d.count) {
        d.delay = 0.5
        continue
      }
      d.count = left
      sounds?.play('pickup')
      if (left > 0) continue
      d.collecting = 1e-6 // non-zero: "being drawn on its way to the player"
    }

    merge()
  })

  return {
    spawn,
    popResource,
    dropHeld,
    get list() { return drops },
    get count() { return drops.length },
    get meshes() { return systems.size },
    dispose() {
      document.removeEventListener('keydown', onKey)
      authority.requestBlockChange = inner
      inventory.dropper = null
    },
  }
}
