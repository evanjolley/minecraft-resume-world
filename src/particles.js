import { Mesh } from '@babylonjs/core/Meshes/mesh'
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { RawTexture } from '@babylonjs/core/Materials/Textures/rawTexture'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { Vector3 } from '@babylonjs/core/Maths/math.vector'
import { BLOCK_BY_ID, BLOCK_TYPES } from './blocks.js'
import { FACINGS } from './blockMeshes.js'
import { MC } from './physics.js'

/*
 * Block particles (break, land, sprint, mining crumbs), torch flames and rain. One pooled mesh per texture
 * whose vertex buffer is rewritten each frame, billboarded on the CPU. Thin instances were rejected because
 * every chip needs its own UV crop. Positions stay in world space and the mesh is offset by globalToLocal,
 * since noa rebases the origin.
 */

const rand = (a, b) => a + Math.random() * (b - a)

// Strip cells are stored top-down but textures are invertY, so frame 0 is the top band. Do not also reverse the builder.
const frameV = (spec, frame) => (spec.frames - 1 - frame) / spec.frames

// Vanilla terrain particles: gravity 0.04 blocks/tick^2, drag 0.98/tick.
const BLOCK_SPEC = {
  pool: 160,
  gravity: 16,
  dragTick: 0.98,
  collide: true,
  crops: 4,
  spin: 6,
  shrink: false,
  dimmed: true,
  alphaTest: false,
}

// Vanilla uses the model's `particle` texture, dirt for grass, which `all ?? bottom` gives.
// Bounding box is refit each upload because Babylon sorts the transparent pass by bounding-sphere centre.
const _bbMin = new Vector3(), _bbMax = new Vector3()
function fitBounds(mesh, positions, quads) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
  const n = quads * 12
  for (let i = 0; i < n; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2]
    if (x < x0) x0 = x; if (x > x1) x1 = x
    if (y < y0) y0 = y; if (y > y1) y1 = y
    if (z < z0) z0 = z; if (z > z1) z1 = z
  }
  if (!(x0 <= x1)) return
  _bbMin.set(x0, y0, z0); _bbMax.set(x1, y1, z1)
  mesh.getBoundingInfo().reConstruct(_bbMin, _bbMax, mesh.computeWorldMatrix(true))
}

function textureFor(id) {
  const def = BLOCK_BY_ID.get(id)
  if (!def) return null
  return def.all ?? def.bottom ?? def.side ?? null
}

export function installParticles(noa, deps = {}) {
  const { interaction, movement } = deps
  const scene = noa.rendering.getScene()

  const systems = new Map()

  function systemFor(texName, spec) {
    let sys = systems.get(texName)
    if (sys) return sys

    // invertY true: the UV writer puts V=0 at the quad bottom; false rendered flames upside down.
    const tex = new Texture(`/textures/${texName}.png`, scene, true, true, Texture.NEAREST_SAMPLINGMODE)
    const mat = noa.rendering.makeStandardMaterial(`particle-${texName}`)
    // Unlit. With lighting off, emissiveColor multiplies the diffuse texture (StandardMaterial), so it carries brightness.
    mat.diffuseTexture = tex
    mat.emissiveColor = new Color3(1, 1, 1)
    mat.specularColor = new Color3(0, 0, 0)
    // Babylon adds noa's white ambientColor even with lighting disabled.
    mat.ambientColor = new Color3(0, 0, 0)
    mat.disableLighting = true
    mat.backFaceCulling = false
    // Alpha test, not blend, as vanilla's PARTICLE_SHEET_OPAQUE. Overlapping flames would need sorting otherwise.
    if (spec.alphaTest) {
      tex.hasAlpha = true
      mat.useAlphaFromDiffuseTexture = true
      mat.transparencyMode = 1 // Material.MATERIAL_ALPHATEST, without the import
      mat.alphaCutOff = 0.5
    }
    // Soft sprites blend. useAlphaFromDiffuseTexture is required or the ring draws as a square.
    if (spec.blend) {
      tex.hasAlpha = true
      mat.useAlphaFromDiffuseTexture = true
      mat.disableDepthWrite = true
    }

    const positions = new Float32Array(spec.pool * 4 * 3)
    const uvs = new Float32Array(spec.pool * 4 * 2)
    const colors = spec.vertexColor ? new Float32Array(spec.pool * 4 * 4) : null
    const indices = new Uint32Array(spec.pool * 6)
    for (let i = 0; i < spec.pool; i++) {
      const v = i * 4, o = i * 6
      indices[o] = v; indices[o + 1] = v + 1; indices[o + 2] = v + 2
      indices[o + 3] = v; indices[o + 4] = v + 2; indices[o + 5] = v + 3
    }

    const mesh = new Mesh(`particles-${texName}`, scene)
    const vd = new VertexData()
    vd.positions = positions
    vd.uvs = uvs
    if (colors) vd.colors = colors
    vd.indices = indices
    // `true` = updatable, or updateVerticesData silently does nothing.
    vd.applyToMesh(mesh, true)
    mesh.material = mat
    if (colors) mesh.hasVertexAlpha = true
    mesh.isPickable = false
    // Required: noa's selection octree never draws meshes it was not given.
    noa.rendering.addMeshToScene(mesh)
    mesh.alwaysSelectAsActiveMesh = true
    mesh.setEnabled(false)

    const pool = []
    for (let i = 0; i < spec.pool; i++) {
      pool.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, size: 0.1,
        spin: 0, spinRate: 0, u: 0, v: 0, frame: 0, r: 1, g: 1, b: 1, a: 1 })
    }

    sys = { mesh, mat, positions, uvs, colors, pool, spec, live: 0, drawn: 0 }
    systems.set(texName, sys)
    return sys
  }

  function emitTex(texName, spec, x, y, z, vx, vy, vz, life, size) {
    const sys = systemFor(texName, spec)
    // A full pool drops the new particle rather than stealing the oldest.
    if (sys.live >= spec.pool) return null

    const p = sys.pool[sys.live++]
    p.x = x; p.y = y; p.z = z
    p.vx = vx; p.vy = vy; p.vz = vz
    p.age = 0; p.life = life; p.size = size
    p.spin = spec.spin ? rand(0, Math.PI * 2) : 0
    p.spinRate = spec.spin ? rand(-spec.spin, spec.spin) : 0
    // Pooled records keep the last colour, so reset to white.
    p.r = p.g = p.b = p.a = 1
    // Seeded with frame 0's V so a same-frame read is valid.
    if (spec.frames) { p.u = 0; p.frame = 0; p.v = frameV(spec, 0) } else {
      const crop = 1 / spec.crops
      p.u = Math.floor(Math.random() * spec.crops) * crop
      p.v = Math.floor(Math.random() * spec.crops) * crop
    }
    return p
  }

  function emit(blockId, x, y, z, vx, vy, vz, life, size) {
    const texName = textureFor(blockId)
    if (!texName) return null
    return emitTex(texName, BLOCK_SPEC, x, y, z, vx, vy, vz, life, size)
  }

  // Vanilla throws one particle per cell of a 4x4x4 grid; 24 looks the same.
  const BURST_COUNT = 24

  function burst(blockId, [bx, by, bz]) {
    for (let i = 0; i < BURST_COUNT; i++) {
      const ox = rand(0.1, 0.9), oy = rand(0.1, 0.9), oz = rand(0.1, 0.9)
      emit(blockId, bx + ox, by + oy, bz + oz,
        (ox - 0.5) * 5 + rand(-0.6, 0.6),
        (oy - 0.5) * 5 + rand(0.5, 2.2),
        (oz - 0.5) * 5 + rand(-0.6, 0.6),
        rand(0.5, 1.0), rand(0.07, 0.13))
    }
  }

  const LAND_MIN_SPEED = 7 // roughly a one-block drop; a jump lands at ~8.9

  function landingPuff(blockId, [px, py, pz], speed) {
    if (speed < LAND_MIN_SPEED) return
    const count = Math.min(20, Math.round((speed - LAND_MIN_SPEED) * 1.2) + 4)
    for (let i = 0; i < count; i++) {
      const a = rand(0, Math.PI * 2)
      const out = rand(1.0, 2.6)
      emit(blockId, px + Math.cos(a) * 0.25, py + 0.06, pz + Math.sin(a) * 0.25,
        Math.cos(a) * out, rand(0.4, 1.6), Math.sin(a) * out,
        rand(0.35, 0.7), rand(0.06, 0.1))
    }
  }

  function sprintDust(blockId, [px, py, pz], hx, hz) {
    emit(blockId, px + rand(-0.15, 0.15), py + 0.05, pz + rand(-0.15, 0.15),
      -hx * rand(0.6, 1.6) + rand(-0.4, 0.4), rand(0.6, 1.6), -hz * rand(0.6, 1.6) + rand(-0.4, 0.4),
      rand(0.3, 0.6), rand(0.05, 0.09))
  }

  // Crumbs spawn on faces that touch air, as vanilla does.
  const CRUMB_INTERVAL = 0.12
  const FACES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]

  function crumb(blockId, [bx, by, bz]) {
    const open = FACES.filter(([dx, dy, dz]) => !noa.getBlock(bx + dx, by + dy, bz + dz))
    if (!open.length) return
    const [dx, dy, dz] = open[Math.floor(Math.random() * open.length)]
    const at = (d) => (d === 0 ? rand(0.15, 0.85) : d > 0 ? 1.06 : -0.06)
    emit(blockId, bx + at(dx), by + at(dy), bz + at(dz),
      dx * rand(0.2, 0.8) + rand(-0.3, 0.3),
      dy * rand(0.2, 0.8) + rand(-0.2, 0.1),
      dz * rand(0.2, 0.8) + rand(-0.3, 0.3),
      rand(0.35, 0.8), rand(0.05, 0.09))
  }

  const originGlobal = [0, 0, 0]
  const originLocal = [0, 0, 0]

  noa.on('beforeRender', (dtMs) => {
    const dt = Math.min(0.05, dtMs / 1000) // a tab-switch stall must not teleport everything
    if (!systems.size) return

    // Rows 0 and 1 of the camera world matrix are the right and up axes.
    const m = noa.rendering.camera.getWorldMatrix().m
    const rx = m[0], ry = m[1], rz = m[2]
    const ux = m[4], uy = m[5], uz = m[6]

    noa.globalToLocal(originGlobal, null, originLocal)

    const level = noa.rendering.light ? noa.rendering.light.intensity : 1
    const lit = Math.min(1, 0.22 + level * 0.78) * 0.9

    const ticks = dt * MC.TICKS_PER_SECOND

    for (const sys of systems.values()) {
      const { pool, positions, uvs, colors, spec } = sys
      const drag = Math.pow(spec.dragTick, ticks)
      const crop = 1 / (spec.frames ?? spec.crops)

      for (let i = 0; i < sys.live; i++) {
        const p = pool[i]
        p.age += dt
        if (p.age >= p.life) {
          // Swap-remove keeps [0, live) contiguous.
          sys.pool[i] = pool[--sys.live]
          sys.pool[sys.live] = p
          i--
          continue
        }

        p.vy -= spec.gravity * dt
        p.vx *= drag; p.vy *= drag; p.vz *= drag
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt

        // Only when falling, or chips drifting into walls get lifted onto them.
        if (spec.collide && p.vy < 0) {
          const by = Math.floor(p.y)
          if (noa.getBlock(Math.floor(p.x), by, Math.floor(p.z))) {
            p.y = by + 1.002
            p.vy = 0
            p.vx *= 0.6; p.vz *= 0.6
          }
        }

        p.spin += p.spinRate * dt

        // `shrink` is FlameParticle.getQuadSize: quadratic taper to half size.
        const t = p.age / p.life
        const h = (spec.shrink ? p.size * (1 - t * t * 0.5) : p.size) * 0.5
        const c = Math.cos(p.spin), s = Math.sin(p.spin)
        const ax = (rx * c + ux * s) * h, ay = (ry * c + uy * s) * h, az = (rz * c + uz * s) * h
        const bx2 = (-rx * s + ux * c) * h, by2 = (-ry * s + uy * c) * h, bz2 = (-rz * s + uz * c) * h

        const o = i * 12
        positions[o] = p.x - ax - bx2; positions[o + 1] = p.y - ay - by2; positions[o + 2] = p.z - az - bz2
        positions[o + 3] = p.x + ax - bx2; positions[o + 4] = p.y + ay - by2; positions[o + 5] = p.z + az - bz2
        positions[o + 6] = p.x + ax + bx2; positions[o + 7] = p.y + ay + by2; positions[o + 8] = p.z + az + bz2
        positions[o + 9] = p.x - ax + bx2; positions[o + 10] = p.y - ay + by2; positions[o + 11] = p.z - az + bz2

        // setSpriteFromAge. Clamp to frames - 1 because t reaches exactly 1.0.
        if (spec.frames) {
          p.frame = Math.min(spec.frames - 1, (t * spec.frames) | 0)
          p.v = frameV(spec, p.frame)
        }

        const q = i * 8
        uvs[q] = p.u; uvs[q + 1] = p.v
        uvs[q + 2] = p.u + (spec.frames ? 1 : crop); uvs[q + 3] = p.v
        uvs[q + 4] = p.u + (spec.frames ? 1 : crop); uvs[q + 5] = p.v + crop
        uvs[q + 6] = p.u; uvs[q + 7] = p.v + crop

        if (colors) {
          const c = i * 16
          for (let k = 0; k < 4; k++) {
            colors[c + k * 4] = p.r
            colors[c + k * 4 + 1] = p.g
            colors[c + k * 4 + 2] = p.b
            colors[c + k * 4 + 3] = p.a
          }
        }
      }

      // The index buffer covers the whole pool, so dead slots must be collapsed or they keep drawing.
      for (let i = sys.live; i < sys.drawn; i++) {
        const o = i * 12
        for (let k = 0; k < 12; k++) positions[o + k] = 0
        if (colors) { const c = i * 16; for (let k = 0; k < 4; k++) colors[c + k * 4 + 3] = 0 }
      }
      const wasDrawn = sys.drawn
      sys.drawn = sys.live
      if (!sys.live) {
        if (wasDrawn) {
          sys.mesh.updateVerticesData('position', positions, false, false)
          if (colors) sys.mesh.updateVerticesData('color', colors, false, false)
        }
        sys.mesh.setEnabled(false)
        continue
      }

      // Flames are their own light, so they do not dim with the sun.
      const b = spec.dimmed ? lit : 1
      sys.mat.emissiveColor.set(b, b, b)
      sys.mesh.position.set(originLocal[0], originLocal[1], originLocal[2])
      sys.mesh.updateVerticesData('position', positions, false, false)
      fitBounds(sys.mesh, positions, sys.live)
      sys.mesh.updateVerticesData('uv', uvs, false, false)
      if (colors) sys.mesh.updateVerticesData('color', colors, false, false)
      sys.mesh.setEnabled(true)
    }
  })

  const unsubscribe = []

  if (interaction) {
    unsubscribe.push(interaction.onBlockBreak(({ id, position }) => burst(id, position)))

    let sinceCrumb = 0
    unsubscribe.push(interaction.onBreakProgress(({ id, position, dt }) => {
      if (!position) { sinceCrumb = 0; return }
      sinceCrumb += dt
      if (sinceCrumb < CRUMB_INTERVAL) return
      sinceCrumb = 0
      crumb(id, position)
    }))
  }

  if (movement) {
    unsubscribe.push(movement.onLand(({ position, blockId, speed }) => {
      landingPuff(blockId, position, speed)
    }))
  }

  // Polled because vanilla spawns sprint dust every tick, not per footstep.
  const SPRINT_INTERVAL = 0.05
  let sinceDust = 0

  if (movement?.isSprinting) {
    noa.on('tick', (dtMs) => {
      if (!movement.isSprinting()) { sinceDust = 0; return }
      const body = noa.ents.getPhysics(noa.playerEntity).body
      if (body.atRestY() >= 0) return
      sinceDust += dtMs / 1000
      if (sinceDust < SPRINT_INTERVAL) return
      sinceDust = 0
      const pos = noa.ents.getPositionData(noa.playerEntity).position
      const blockId = noa.getBlock(Math.floor(pos[0]), Math.floor(pos[1] - 0.1), Math.floor(pos[2]))
      if (!blockId) return
      const h = noa.ents.getMovement(noa.playerEntity).heading
      sprintDust(blockId, pos, Math.sin(h), Math.cos(h))
    })
  }

  /*
   * Torch flames. block/torch.png is not animated; vanilla's motion is TorchBlock.animateTick particles at
   * +0.5, +0.7, +0.5. WallTorchBlock adds 0.22 up and 0.27 toward the wall. Derived from FACINGS (east is -X).
   */

  // Vanilla FlameParticle: no gravity, friction 0.96/tick, life 12 to 44 ticks, quadSize 0.1 to 0.2.
  const FLAME_TEXTURE = 'particle/flame'
  const FLAME_SPEC = {
    pool: 400,
    gravity: 0,
    dragTick: 0.96,
    collide: false,
    crops: 1,
    spin: 0,
    shrink: true,
    dimmed: false,
    alphaTest: true,
  }

  const TORCH_FLAMES = new Map()
  for (const def of BLOCK_TYPES) {
    if (def.key === 'torch') { TORCH_FLAMES.set(def.id, [0.5, 0.7, 0.5]); continue }
    const wall = /^wall_torch_(.+)$/.exec(def.key)
    if (!wall || !FACINGS[wall[1]]) continue
    const d = FACINGS[wall[1]]
    TORCH_FLAMES.set(def.id, [0.5 - 0.27 * d[0], 0.7 + 0.22, 0.5 - 0.27 * d[2]])
  }

  function flame(x, y, z) {
    // Vanilla jitter is nextFloat() - nextFloat(), triangular, +/-0.05.
    const j = () => (Math.random() - Math.random()) * 0.05

    // Vanilla launch velocity: (rand + rand + 1) * 0.15 * 0.4, +0.1 y, then * 0.01 (RisingParticle).
    let vx = rand(-1, 1), vy = rand(-1, 1), vz = rand(-1, 1)
    const speed = (Math.random() + Math.random() + 1) * 0.15 * 0.4
    const len = Math.hypot(vx, vy, vz) || 1
    const k = (speed / len) * 0.01 * MC.TICKS_PER_SECOND
    vx *= k; vz *= k
    vy = (vy * (speed / len) + 0.1) * 0.01 * MC.TICKS_PER_SECOND

    const life = (Math.floor(8 / (Math.random() * 0.8 + 0.2)) + 4) / MC.TICKS_PER_SECOND
    emitTex(FLAME_TEXTURE, FLAME_SPEC, x + j(), y + j(), z + j(), vx, vy, vz, life, rand(0.2, 0.4))
  }

  /*
   * ClientLevel.animateTick samples 667 random blocks per tick within 16 and within 32 (triangular offsets).
   * Copied verbatim: vanilla rate, irregular gaps, cost independent of torch count.
   * Driven by accumulated time because noa ticks at 30Hz and Minecraft at 20.
   */
  const ANIMATE_PICKS = 667
  const ANIMATE_RANGES = [16, 32]
  const ANIMATE_STEP = 1 / MC.TICKS_PER_SECOND

  const randInt = (n) => (Math.random() * n) | 0

  function animateTick() {
    const pos = noa.ents.getPositionData(noa.playerEntity).position
    const px = Math.floor(pos[0]), py = Math.floor(pos[1]), pz = Math.floor(pos[2])
    for (let i = 0; i < ANIMATE_PICKS; i++) {
      for (let r = 0; r < ANIMATE_RANGES.length; r++) {
        const l = ANIMATE_RANGES[r]
        const bx = px + randInt(l) - randInt(l)
        const by = py + randInt(l) - randInt(l)
        const bz = pz + randInt(l) - randInt(l)
        const id = noa.getBlock(bx, by, bz)
        if (!id) continue
        const at = TORCH_FLAMES.get(id)
        if (at) flame(bx + at[0], by + at[1], bz + at[2])
      }
    }
  }

  // Leftover time past one step is discarded so a stall does not fire a burst of ticks.
  let sinceAnimate = 0
  noa.on('tick', (dtMs) => {
    if (!TORCH_FLAMES.size) return
    sinceAnimate += dtMs / 1000
    if (sinceAnimate < ANIMATE_STEP) return
    sinceAnimate = sinceAnimate > ANIMATE_STEP * 4 ? 0 : sinceAnimate - ANIMATE_STEP
    animateTick()
  })

  return {
    burst,
    landingPuff,
    crumb,
    // Returns the particle record so callers can set per-particle colour.
    emitTex,
    liveIn: (texName) => systems.get(texName)?.live ?? 0,
    stateIn(texName) {
      const sys = systems.get(texName)
      if (!sys) return []
      const out = []
      for (let i = 0; i < sys.live; i++) {
        const p = sys.pool[i]
        // `row` is derived from p.v (what reaches the GPU), separately from `frame`, so specs can catch a flipped strip.
        out.push({ x: p.x, y: p.y, z: p.z, color: [p.r, p.g, p.b], alpha: p.a,
          frame: sys.spec.frames ? p.frame : null,
          row: sys.spec.frames ? sys.spec.frames - 1 - Math.round(p.v * sys.spec.frames) : null,
          v: p.v,
          age: p.age, life: p.life, size: p.size })
      }
      return out
    },
    get live() { let n = 0; for (const s of systems.values()) n += s.live; return n },
    get meshes() { return systems.size },
    get flames() { const s = systems.get(FLAME_TEXTURE); return s ? s.live : 0 },
    flamePositions() {
      const s = systems.get(FLAME_TEXTURE)
      if (!s) return []
      const out = []
      for (let i = 0; i < s.live; i++) out.push([s.pool[i].x, s.pool[i].y, s.pool[i].z])
      return out
    },
    get capacity() { let n = 0; for (const s of systems.values()) n += s.spec.pool; return n },
    dispose() { unsubscribe.forEach(fn => fn()) },
  }
}

/*
 * Rain: discrete drops in one pooled mesh, on vanilla's Fancy radius and shelter rule (rain starts above each
 * column's heightmap; closed columns get none). Billboarded around Y only.
 */

const RAIN_RADIUS = 10

// About four drops per column at full intensity. Slots are recycled, never allocated.
const RAIN_POOL = 2000

// Vanilla scrolls rain at 0.375-0.5 blocks/tick per column; 9 blocks/s splits the difference.
const RAIN_SPEED = 9
const RAIN_LENGTH = 1.6
const RAIN_WIDTH = 0.05
const SPLASH_LIFE = 0.18
const SPLASH_SIZE = 0.09
const SPLASH_ALPHA = 0.55

function rainTexture(scene) {
  const W = 8, H = 32
  const data = new Uint8Array(W * H * 4)
  for (let y = 0; y < H; y++) {
    const along = Math.sin((y / (H - 1)) * Math.PI)
    for (let x = 0; x < W; x++) {
      const across = 1 - Math.abs((x + 0.5) / W - 0.5) * 2
      const core = across * across * across * across
      const i = (y * W + x) * 4
      data[i] = 200; data[i + 1] = 215; data[i + 2] = 255
      data[i + 3] = Math.round(210 * along * core)
    }
  }
  return RawTexture.CreateRGBATexture(data, W, H, scene, false, false,
    Texture.NEAREST_SAMPLINGMODE)
}

// Draws nothing until setLevel is above zero.
export function createRainVolume(noa, { radius = RAIN_RADIUS, capacity = RAIN_POOL } = {}) {
  const scene = noa.rendering.getScene()

  const mat = noa.rendering.makeStandardMaterial('rain-mat')
  mat.diffuseTexture = rainTexture(scene)
  mat.diffuseTexture.hasAlpha = true
  mat.emissiveColor = new Color3(1, 1, 1)
  mat.specularColor = new Color3(0, 0, 0)
  mat.ambientColor = new Color3(0, 0, 0)
  mat.disableLighting = true
  mat.backFaceCulling = false
  // Blended without depth write, or overlapping drops punch holes in each other.
  mat.disableDepthWrite = true

  const positions = new Float32Array(capacity * 4 * 3)
  const uvs = new Float32Array(capacity * 4 * 2)
  const colors = new Float32Array(capacity * 4 * 4)
  const indices = new Uint32Array(capacity * 6)
  for (let i = 0; i < capacity; i++) {
    const v = i * 4, o = i * 6
    indices[o] = v; indices[o + 1] = v + 1; indices[o + 2] = v + 2
    indices[o + 3] = v; indices[o + 4] = v + 2; indices[o + 5] = v + 3
    const t = i * 8
    uvs[t] = 0; uvs[t + 1] = 0
    uvs[t + 2] = 1; uvs[t + 3] = 0
    uvs[t + 4] = 1; uvs[t + 5] = 1
    uvs[t + 6] = 0; uvs[t + 7] = 1
    const c = i * 16
    for (let k = 0; k < 4; k++) {
      colors[c + k * 4] = 1; colors[c + k * 4 + 1] = 1; colors[c + k * 4 + 2] = 1
      colors[c + k * 4 + 3] = 0
    }
  }

  const mesh = new Mesh('rain', scene)
  const vd = new VertexData()
  vd.positions = positions
  vd.uvs = uvs
  vd.colors = colors
  vd.indices = indices
  vd.applyToMesh(mesh, true) // updatable, or updateVerticesData is a silent no-op
  mesh.material = mat
  mesh.isPickable = false
  mesh.hasVertexAlpha = true
  noa.rendering.addMeshToScene(mesh)
  mesh.alwaysSelectAsActiveMesh = true
  mesh.setEnabled(false)

  const span = radius * 2 + 1
  const CELLS = span * span
  // Per column: highest solid block in reach (-Infinity for open sky), and whether it is closed at the top.
  const tops = new Float64Array(CELLS)
  const closed = new Uint8Array(CELLS)
  const open = new Int32Array(CELLS)
  let openCount = 0
  let originX = NaN, originZ = NaN
  let sweep = 0

  function scanColumn(k, camY) {
    const x = originX + ((k / span) | 0)
    const z = originZ + (k % span)
    const hi = Math.floor(camY + radius)
    const lo = Math.floor(camY - radius)
    for (let y = hi; y >= lo; y--) {
      if (noa.getBlock(x, y, z)) {
        tops[k] = y
        closed[k] = y >= hi ? 1 : 0
        return
      }
    }
    tops[k] = -Infinity
    closed[k] = 0
  }

  function rebuildOpenList() {
    openCount = 0
    for (let k = 0; k < CELLS; k++) if (!closed[k]) open[openCount++] = k
  }

  const drops = []
  for (let i = 0; i < capacity; i++) drops.push({ x: 0, y: 0, z: 0, splash: 0 })
  let live = 0
  let drawn = 0
  let recycled = 0
  let level = 0
  let lastCamY = 0

  const floorOf = (k, camY) => (tops[k] === -Infinity ? camY - radius : tops[k] + 1)

  // `fill` scatters drops down the column so rain starts already falling.
  function place(d, camY, fill) {
    if (!openCount) return false
    const k = open[(Math.random() * openCount) | 0]
    d.x = originX + ((k / span) | 0) + Math.random()
    d.z = originZ + (k % span) + Math.random()
    const ceiling = camY + radius
    const floor = floorOf(k, camY)
    d.y = fill ? floor + Math.random() * Math.max(0.1, ceiling - floor) : ceiling
    d.splash = 0
    return true
  }

  const originGlobal = [0, 0, 0]
  const originLocal = [0, 0, 0]

  const onFrame = (dtMs) => {
    if (level <= 0 && live === 0) return
    const dt = Math.min(0.05, dtMs / 1000)

    const p = noa.ents.getPositionData(noa.playerEntity).position
    const camY = p[1]
    lastCamY = camY

    // Rebuilt when the player crosses a block boundary, otherwise swept an eighth per frame to notice new roofs.
    const ox = Math.floor(p[0]) - radius, oz = Math.floor(p[2]) - radius
    if (ox !== originX || oz !== originZ) {
      originX = ox; originZ = oz
      for (let k = 0; k < CELLS; k++) scanColumn(k, camY)
    } else {
      const slice = Math.ceil(CELLS / 8)
      for (let n = 0; n < slice; n++) scanColumn((sweep + n) % CELLS, camY)
      sweep = (sweep + slice) % CELLS
    }
    rebuildOpenList()

    // Intensity scales drop count with level squared, as vanilla does.
    const want = Math.round(capacity * level * level)
    while (live < want) {
      if (!place(drops[live], camY, true)) break
      live++
    }

    const m = noa.rendering.camera.getWorldMatrix().m
    let rx = m[0], rz = m[2]
    const rl = Math.hypot(rx, rz) || 1
    rx /= rl; rz /= rl

    noa.globalToLocal(originGlobal, null, originLocal)

    const lit = noa.rendering.light ? noa.rendering.light.intensity : 1
    const bright = Math.min(1, 0.3 + lit * 0.7)
    mat.emissiveColor.set(bright, bright, bright)

    const fall = RAIN_SPEED * dt
    const invR = 1 / radius

    for (let i = 0; i < live; i++) {
      const d = drops[i]

      const kx = Math.floor(d.x) - originX
      const kz = Math.floor(d.z) - originZ
      const inside = kx >= 0 && kz >= 0 && kx < span && kz < span
      const k = inside ? kx * span + kz : -1

      // Retire drops that are surplus, out of the footprint, or now under cover.
      if (!inside || closed[k] || i >= want || d.y < floorOf(k, camY)) {
        live--
        const last = drops[live]
        drops[live] = d
        drops[i] = last
        recycled++
        i--
        continue
      }

      if (d.splash > 0) {
        d.splash -= dt
        if (d.splash <= 0) { place(d, camY, false); recycled++ }
      } else {
        d.y -= fall
        const floor = floorOf(k, camY)
        if (d.y <= floor) {
          d.y = floor
          if (tops[k] === -Infinity) { place(d, camY, false); recycled++ }
          else d.splash = SPLASH_LIFE
        }
      }

      // Vanilla's distance fade, ((1 - r^2) * 0.5 + 0.5) * level.
      const dx = d.x - p[0], dz = d.z - p[2]
      // Not Math.hypot, which is much slower at 2000 calls a frame.
      const r = Math.min(1, Math.sqrt(dx * dx + dz * dz) * invR)
      const a = ((1 - r * r) * 0.5 + 0.5) * level

      const splashing = d.splash > 0
      const half = (splashing ? SPLASH_SIZE : RAIN_WIDTH) * 0.5
      const len = splashing ? SPLASH_SIZE : RAIN_LENGTH
      const alpha = splashing ? a * SPLASH_ALPHA * (d.splash / SPLASH_LIFE) : a
      const ax = rx * half, az = rz * half

      const o = i * 12
      positions[o] = d.x - ax; positions[o + 1] = d.y; positions[o + 2] = d.z - az
      positions[o + 3] = d.x + ax; positions[o + 4] = d.y; positions[o + 5] = d.z + az
      positions[o + 6] = d.x + ax; positions[o + 7] = d.y + len; positions[o + 8] = d.z + az
      positions[o + 9] = d.x - ax; positions[o + 10] = d.y + len; positions[o + 11] = d.z - az

      const c = i * 16
      colors[c + 3] = alpha; colors[c + 7] = alpha
      colors[c + 11] = alpha; colors[c + 15] = alpha
    }

    // Clear the tail; the static index buffer still draws stale slots.
    for (let i = live; i < drawn; i++) {
      const c = i * 16
      colors[c + 3] = 0; colors[c + 7] = 0; colors[c + 11] = 0; colors[c + 15] = 0
    }
    const wasDrawn = drawn
    drawn = live

    if (!live) {
      if (wasDrawn) mesh.updateVerticesData('color', colors, false, false)
      mesh.setEnabled(false)
      return
    }

    mesh.position.set(originLocal[0], originLocal[1], originLocal[2])
    mesh.updateVerticesData('position', positions, false, false)
    mesh.updateVerticesData('color', colors, false, false)
    fitBounds(mesh, positions, live)
    mesh.setEnabled(true)
  }

  noa.on('beforeRender', onFrame)

  return {
    setLevel(v) { level = v < 0 ? 0 : v > 1 ? 1 : v },
    get level() { return level },
    get live() { return live },
    get capacity() { return capacity },
    get recycled() { return recycled },
    get openColumns() { return openCount },
    get columns() { return CELLS },
    // Vanilla muffles rain audio when the heightmap is above the player, not only in closed columns.
    get sheltered() {
      const t = tops[radius * span + radius]
      return t !== -Infinity && t > lastCamY
    },
    mesh,
    dispose() { noa.off('beforeRender', onFrame); mesh.dispose() },
  }
}
