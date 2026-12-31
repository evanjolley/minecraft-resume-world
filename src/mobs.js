import { TransformNode } from '@babylonjs/core/Meshes/transformNode'
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder'
import { Vector4 } from '@babylonjs/core/Maths/math.vector'
import { Texture } from '@babylonjs/core/Materials/Textures/texture'
import { Color3 } from '@babylonjs/core/Maths/math.color'
import { trackEntityLight } from './entityLight.js'
import { itemId } from './items.js'
import { MC, landSpeed } from './physics.js'

/*
 * PASSIVE MOBS: cows, pigs, sheep and chickens, as Java Edition 1.21 has them.
 *
 * What is vanilla here, and where it comes from:
 *
 *   models    CowModel, PigModel, SheepModel + SheepFurModel, ChickenModel,
 *             part for part, in model units, on the classic 64x32 skins. The
 *             skins are Pixel Perfection CE's (CC-BY-SA-4.0), built into
 *             public/textures/entity/ by scripts/build-textures.mjs.
 *   sizes     EntityType dimensions (cow 0.9 x 1.4, pig 0.9 x 0.9, sheep
 *             0.9 x 1.3, chicken 0.4 x 0.7).
 *   AI        the goals that make an animal look alive: RandomStrollGoal (a
 *             1-in-120 chance a tick to wander up to 10 blocks, preferring
 *             grass), TemptGoal (cows and sheep follow wheat),
 *             LookAtPlayerGoal (6 blocks) and RandomLookAroundGoal.
 *   speeds    MoveControl sets zza = speedModifier * movement_speed, and
 *             travel() applies it through the same friction as the player's
 *             input, so ground speed in blocks/s is 43.17 * (mod * speed)^2.
 *             A cow ambles at 1.7 b/s.
 *   sounds    Mob.ambientSoundTime (a sound every ~6 s on average), and the
 *             chicken's egg plop. A chicken lays an egg every 6000 to 12000
 *             ticks.
 *   spawning  in herds of four on grass with sky light 9 or more, as the
 *             world's chunks first load, and topped up every 400 ticks.
 *
 * NOT here: combat and loot (cut, docs/CUT-FEATURES.md), breeding and babies,
 * shearing, sheep eating grass, saddles, leads, milk, mob-to-mob collision. Named so nobody mistakes a gap for a
 * decision.
 *
 * Natural spawning is OFF under automation (navigator.webdriver), for the
 * reason main.js gives for DEV_SPAWN_AS_OPERATOR: a cow wandering into a
 * physics spec changes the thing that spec measures. Specs summon the mobs
 * they test.
 */

const TPS = MC.TICKS_PER_SECOND
const SCALE = 1 / 16
const SHEET_W = 64
const SHEET_H = 32

/* ---------------- models ---------------- */

/*
 * One cube of a vanilla model: texOffs(u, v).addBox(x, y, z, w, h, d) on a
 * part posed at `pivot` with x rotation `rx`, in Minecraft's model space
 * (y down, the animal facing -z). `inflate` is CubeDeformation.
 */
const cube = (u, v, x, y, z, w, h, d, inflate = 0) => ({ u, v, x, y, z, w, h, d, inflate })

/* QuadrupedModel's legs, shared by three of the four. */
const legs = (u, v, h, x, y, zBack, zFront, inflate = 0) => ({
  rightHindLeg: { pivot: [-x, y, zBack], cubes: [cube(u, v, -2, 0, -2, 4, h, 4, inflate)] },
  leftHindLeg: { pivot: [x, y, zBack], cubes: [cube(u, v, -2, 0, -2, 4, h, 4, inflate)] },
  rightFrontLeg: { pivot: [-x, y, zFront], cubes: [cube(u, v, -2, 0, -2, 4, h, 4, inflate)] },
  leftFrontLeg: { pivot: [x, y, zFront], cubes: [cube(u, v, -2, 0, -2, 4, h, 4, inflate)] },
})

const HALF_PI = Math.PI / 2

const MODELS = {
  cow: {
    head: { pivot: [0, 4, -8], cubes: [
      cube(0, 0, -4, -4, -6, 8, 8, 6),
      cube(22, 0, -5, -5, -4, 1, 3, 1), // right horn
      cube(22, 0, 4, -5, -4, 1, 3, 1), // left horn
    ] },
    body: { pivot: [0, 5, 2], rx: HALF_PI, cubes: [
      cube(18, 4, -6, -10, -7, 12, 18, 10),
      cube(52, 0, -2, 2, -8, 4, 6, 1), // udder
    ] },
    ...legs(0, 16, 12, 4, 12, 7, -6),
  },
  pig: {
    head: { pivot: [0, 12, -6], cubes: [
      cube(0, 0, -4, -4, -8, 8, 8, 8),
      cube(16, 16, -2, 0, -9, 4, 3, 1), // snout
    ] },
    body: { pivot: [0, 11, 2], rx: HALF_PI, cubes: [cube(28, 8, -5, -10, -7, 10, 16, 8)] },
    ...legs(0, 16, 6, 3, 18, 7, -5),
  },
  sheep: {
    head: { pivot: [0, 6, -8], cubes: [cube(0, 0, -3, -4, -6, 6, 6, 8)] },
    body: { pivot: [0, 5, 2], rx: HALF_PI, cubes: [cube(28, 8, -4, -10, -7, 8, 16, 6)] },
    ...legs(0, 16, 12, 3, 12, 7, -5),
  },
  // SheepFurModel: the same parts, inflated, on sheep_fur.png and tinted.
  sheepFur: {
    head: { pivot: [0, 6, -8], cubes: [cube(0, 0, -3, -4, -4, 6, 6, 6, 0.6)] },
    body: { pivot: [0, 5, 2], rx: HALF_PI, cubes: [cube(28, 8, -4, -10, -7, 8, 16, 6, 1.75)] },
    ...legs(0, 16, 6, 3, 12, 7, -5, 0.5),
  },
  chicken: {
    head: { pivot: [0, 15, -4], cubes: [
      cube(0, 0, -2, -6, -2, 4, 6, 3),
      cube(14, 0, -2, -4, -4, 4, 2, 2), // beak
      cube(14, 4, -1, -2, -3, 2, 2, 2), // wattle
    ] },
    body: { pivot: [0, 16, 0], rx: HALF_PI, cubes: [cube(0, 9, -3, -4, -3, 6, 8, 6)] },
    rightLeg: { pivot: [-2, 19, 1], cubes: [cube(26, 0, -1, 0, -3, 3, 5, 3)] },
    leftLeg: { pivot: [1, 19, 1], cubes: [cube(26, 0, -1, 0, -3, 3, 5, 3)] },
    rightWing: { pivot: [-4, 13, 0], cubes: [cube(24, 13, 0, 0, -3, 1, 4, 6)] },
    leftWing: { pivot: [4, 13, 0], cubes: [cube(24, 13, -1, 0, -3, 1, 4, 6)] },
  },
}

/*
 * Minecraft's box unwrap for a cube at texOffs(u, v), as UV rects, mapped onto
 * Babylon's face order [+Z, -Z, +X, -X, +Y, -Y] the way playerModel.js does:
 * the model faces +Z here, its right side is +X. See the note there.
 */
function faceUVs({ u, v, w, h, d }) {
  const r = (x, y, ww, hh) => new Vector4(x / SHEET_W, 1 - (y + hh) / SHEET_H,
    (x + ww) / SHEET_W, 1 - y / SHEET_H)
  const top = r(u + d, v, w, d)
  const bottom = r(u + d + w, v, w, d)
  const right = r(u, v + d, d, h)
  const front = r(u + d, v + d, w, h)
  const left = r(u + d + w, v + d, d, h)
  const back = r(u + 2 * d + w, v + d, w, h)
  return [front, back, right, left, top, bottom]
}

/*
 * Model space to this world's: x -> -x, y -> 24 - y, z -> -z. That is a point
 * inversion plus the 1.5-block offset vanilla's renderer applies, and it is
 * why a part's x rotation carries over unchanged: Babylon's RotationX in a
 * left-handed frame is the same matrix as JOML's in a right-handed one, and
 * the inversion commutes with every rotation.
 */
function buildTemplates(scene, defs, name) {
  const out = {}
  for (const [part, def] of Object.entries(defs)) {
    out[part] = def.cubes.map((c, i) => {
      const box = CreateBox(`${name}-${part}-${i}`, {
        width: c.w + c.inflate * 2, height: c.h + c.inflate * 2, depth: c.d + c.inflate * 2,
        faceUV: faceUVs(c), wrap: true,
      }, scene)
      box.position.set(-(c.x + c.w / 2), -(c.y + c.h / 2), -(c.z + c.d / 2))
      box.isPickable = false
      box.setEnabled(false)
      return box
    })
  }
  return out
}

/* ---------------- species ---------------- */

const WHEAT = () => itemId('wheat')

const SPECIES = {
  cow: {
    width: 0.9, height: 1.4, speed: 0.2, tempt: 1.25,
    temptItems: () => [WHEAT()], weight: 8, skin: 'cow',
    sounds: { say: 'cowSay' }, volume: 0.4,
  },
  pig: {
    width: 0.9, height: 0.9, speed: 0.25, tempt: 1.2,
    // Vanilla tempts pigs with carrots, potatoes and beetroot, none of which
    // exist here yet, so a pig follows nothing.
    temptItems: () => [], weight: 10, skin: 'pig',
    sounds: { say: 'pigSay' }, volume: 1,
  },
  sheep: {
    width: 0.9, height: 1.3, speed: 0.23, tempt: 1.1,
    temptItems: () => [WHEAT()], weight: 12, skin: 'sheep',
    sounds: { say: 'sheepSay' }, volume: 1,
  },
  chicken: {
    width: 0.4, height: 0.7, speed: 0.25, tempt: 1.0,
    // Seeds, in vanilla. There are none here.
    temptItems: () => [], weight: 10, skin: 'chicken',
    sounds: { say: 'chickenSay' }, volume: 1,
  },
}

/** Ground speed in blocks per second for a MoveControl speed modifier. */
export const groundSpeed = (attr, mod = 1) => 43.17 * (mod * attr) ** 2

/*
 * Sheep.getRandomSheepColor: 81.836% white, 5% each of black, gray and light
 * gray, 3% brown, 0.164% pink. DyeColor texture diffuse colors for the tint.
 */
const WOOL_ODDS = [['black', 5], ['gray', 5], ['light_gray', 5], ['brown', 3], ['pink', 0.164]]
const WOOL_COLOR = {
  white: [0xf9, 0xff, 0xfe], black: [0x1d, 0x1d, 0x21], gray: [0x47, 0x4f, 0x52],
  light_gray: [0x9d, 0x9d, 0x97], brown: [0x83, 0x54, 0x32], pink: [0xf3, 0x8b, 0xaa],
}
export function randomWool(random = Math.random) {
  let r = random() * 100
  for (const [c, p] of WOOL_ODDS) { if (r < p) return c; r -= p }
  return 'white'
}

/* ---------------- spawning ---------------- */

const HERD = 4
const CAP = 12
const SPAWN_INTERVAL_TICKS = 400
const MIN_SPAWN_DIST = 12
const MAX_SPAWN_DIST = 56
const FREEZE_DIST = 100

export function installMobs(noa, { ids, inventory, sounds = null, drops = null }) {
  const scene = noa.rendering.getScene()
  const mobs = []
  let nextId = 1
  let natural = !navigator.webdriver
  // Vanilla's NoAI tag, world-wide: a spec that aims at a cow needs it to stay.
  let ai = true
  let worldName = noa.worldName
  let spawnClock = 0
  let initialPending = natural ? 60 : -1
  const stats = { spawned: 0 }

  /* ---- skins and templates, built once per species ---- */
  const skins = {}
  const skin = (file) => {
    if (!skins[file]) {
      const tex = new Texture(`/textures/entity/${file}.png`, scene, true, true, Texture.NEAREST_SAMPLINGMODE)
      tex.hasAlpha = true
      skins[file] = tex
    }
    return skins[file]
  }
  /*
   * Wool tints. The fur sheet is drawn in greys and multiplied by the dye
   * color, which is what SheepFurLayer does. Material diffuse is owned by
   * entityLight.js, so the tint is baked into a texture per color instead.
   */
  const woolTex = {}
  let furImage = null
  const furLoad = new Promise((resolve) => {
    const img = new Image()
    img.onload = () => { furImage = img; resolve() }
    img.onerror = () => resolve()
    img.src = '/textures/entity/sheep_fur.png'
  })
  const woolTexture = (color) => {
    if (woolTex[color]) return woolTex[color]
    if (color === 'white' || !furImage) return skin('sheep_fur')
    const c = document.createElement('canvas')
    c.width = furImage.width; c.height = furImage.height
    const g = c.getContext('2d')
    g.drawImage(furImage, 0, 0)
    const data = g.getImageData(0, 0, c.width, c.height)
    const [r, gg, b] = WOOL_COLOR[color]
    for (let i = 0; i < data.data.length; i += 4) {
      data.data[i] = data.data[i] * r / 255
      data.data[i + 1] = data.data[i + 1] * gg / 255
      data.data[i + 2] = data.data[i + 2] * b / 255
    }
    g.putImageData(data, 0, 0)
    const tex = new Texture(c.toDataURL(), scene, true, true, Texture.NEAREST_SAMPLINGMODE)
    tex.hasAlpha = true
    woolTex[color] = tex
    return tex
  }

  const templates = {}
  const templateFor = (name) => {
    if (!templates[name]) templates[name] = buildTemplates(scene, MODELS[name], name)
    return templates[name]
  }

  function buildModel(kind, mob) {
    const root = new TransformNode(`mob-${kind}-${mob.id}`, scene)
    const scaled = new TransformNode(`mob-${kind}-${mob.id}-scale`, scene)
    scaled.parent = root
    scaled.scaling.setAll(SCALE)
    const mats = []
    const layer = (modelName, texture) => {
      const mat = noa.rendering.makeStandardMaterial(`mob-${kind}-${mob.id}-${modelName}`)
      mat.diffuseTexture = texture
      mat.specularColor = new Color3(0, 0, 0)
      mat.backFaceCulling = true
      trackEntityLight(mat, () => noa.ents.getPosition(mob.entity))
      mats.push(mat)
      const parts = {}
      const defs = MODELS[modelName]
      const tpl = templateFor(modelName)
      for (const [part, def] of Object.entries(defs)) {
        const pivot = new TransformNode(`${root.name}-${modelName}-${part}`, scene)
        pivot.parent = scaled
        pivot.position.set(-def.pivot[0], 24 - def.pivot[1], -def.pivot[2])
        pivot.rotation.x = def.rx ?? 0
        for (const t of tpl[part]) {
          const m = t.clone(`${pivot.name}-box`)
          m.parent = pivot
          m.material = mat
          m.setEnabled(true)
          noa.rendering.addMeshToScene(m)
        }
        parts[part] = pivot
      }
      return parts
    }
    const parts = layer(kind, skin(SPECIES[kind].skin))
    let fur = null
    if (kind === 'sheep') fur = layer('sheepFur', woolTexture(mob.wool))
    return { root, parts, fur, mats }
  }

  /* ---- spawning ---- */

  const grassId = ids.grass
  const solid = (x, y, z) => noa.registry.getBlockSolidity(noa.getBlock(x, y, z))
  const isFluid = (x, y, z) => noa.registry.getBlockFluidity?.(noa.getBlock(x, y, z)) ?? false
  const skyLight = (x, y, z) => window.blockLight?.getSkyLight?.(x, y, z) ?? 15

  /** The y to stand at on column (x, z) near `yHint`, or null. */
  function standAt(x, z, yHint, range = 8) {
    for (let y = Math.floor(yHint) + range; y >= Math.floor(yHint) - range; y--) {
      if (solid(x, y - 1, z) && !solid(x, y, z) && !solid(x, y + 1, z)
        && !isFluid(x, y, z) && !isFluid(x, y - 1, z)) return y
    }
    return null
  }

  /* Animal.checkAnimalSpawnRules: grass underneath and raw brightness > 8. */
  const canSpawnAt = (x, y, z) => noa.getBlock(x, y - 1, z) === grassId && skyLight(x, y, z) > 8

  function spawn(kind, x, y, z, opts = {}) {
    const sp = SPECIES[kind]
    if (!sp) return null
    const mob = {
      id: nextId++, kind,
      bodyYaw: opts.yaw ?? Math.random() * Math.PI * 2, headYaw: 0, headPitch: 0,
      limbPos: 0, limbSpeed: 0, last: [x, y, z],
      ambient: -Math.floor(Math.random() * 80), goal: null, look: null,
      wool: kind === 'sheep' ? (opts.wool ?? randomWool()) : null,
      eggTime: kind === 'chicken' ? 6000 + Math.floor(Math.random() * 6000) : 0,
      flap: 0, flapSpeed: 0, frozen: false,
    }
    mob.entity = noa.entities.add([x, y, z], sp.width, sp.height, null, null, true, true)
    const body = noa.ents.getPhysics(mob.entity).body
    mob.body = body
    const playerMove = noa.ents.getMovement(noa.playerEntity)
    noa.ents.addComponent(mob.entity, noa.ents.names.movement, {
      maxSpeed: landSpeed(noa, body, playerMove, groundSpeed(sp.speed)),
      moveForce: playerMove.moveForce,
      responsiveness: playerMove.responsiveness,
      standingFriction: playerMove.standingFriction,
      runningFriction: playerMove.runningFriction,
      airMoveMult: playerMove.airMoveMult,
      jumpImpulse: playerMove.jumpImpulse,
      jumpForce: 0, jumpTime: 0, airJumps: 0,
    })
    mob.move = noa.ents.getMovement(mob.entity)
    mob.model = buildModel(kind, mob)
    mobs.push(mob)
    stats.spawned++
    return mob
  }

  function remove(mob) {
    const i = mobs.indexOf(mob)
    if (i >= 0) mobs.splice(i, 1)
    noa.entities.deleteEntity(mob.entity)
    for (const m of mob.model.mats) m.dispose()
    mob.model.root.dispose(false, false)
  }

  function clear() { for (const m of [...mobs]) remove(m) }

  const playerPos = () => noa.ents.getPositionData(noa.playerEntity).position

  /** One herd, around the player, if a spot passes the spawn rules. */
  function trySpawnHerd(random = Math.random) {
    const total = Object.values(SPECIES).reduce((n, s) => n + s.weight, 0)
    let pick = random() * total
    let kind = 'cow'
    for (const [k, s] of Object.entries(SPECIES)) { if (pick < s.weight) { kind = k; break } pick -= s.weight }
    const p = playerPos()
    const a = random() * Math.PI * 2
    const d = MIN_SPAWN_DIST + random() * (MAX_SPAWN_DIST - MIN_SPAWN_DIST)
    const cx = Math.floor(p[0] + Math.sin(a) * d)
    const cz = Math.floor(p[2] + Math.cos(a) * d)
    const cy = standAt(cx, cz, p[1], 24)
    if (cy === null || !canSpawnAt(cx, cy, cz)) return 0
    // SheepColor is chosen once per herd group in vanilla's group data, so a
    // herd of sheep matches. That is the 1.21 SheepGroupData behavior.
    const wool = kind === 'sheep' ? randomWool(random) : null
    let n = 0
    for (let tries = 0; tries < HERD * 3 && n < HERD && mobs.length < CAP; tries++) {
      const x = cx + Math.floor(random() * 7) - 3
      const z = cz + Math.floor(random() * 7) - 3
      const y = standAt(x, z, cy, 3)
      if (y === null || !canSpawnAt(x, y, z)) continue
      spawn(kind, x + 0.5, y, z + 0.5, { wool })
      n++
    }
    return n
  }

  /* ---- AI ---- */

  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))
  const approach = (from, to, max) => {
    const d = wrap(to - from)
    return from + Math.max(-max, Math.min(max, d))
  }
  const holdingTempt = (sp) => {
    const s = inventory.selectedStack?.()
    return !!s && sp.temptItems().includes(s.id)
  }

  /** RandomStrollGoal's target: the best of 10 random spots, grass preferred. */
  function strollTarget(mob, here, range = 10, vertical = 7) {
    let best = null, bestScore = -Infinity
    for (let i = 0; i < 10; i++) {
      const x = Math.floor(here[0] + (Math.random() * 2 - 1) * range)
      const z = Math.floor(here[2] + (Math.random() * 2 - 1) * range)
      const y = standAt(x, z, here[1], vertical)
      if (y === null) continue
      // Animal.getWalkTargetValue: 10 on grass, else brightness - 0.5.
      const score = noa.getBlock(x, y - 1, z) === grassId ? 10 : skyLight(x, y, z) / 15 - 0.5
      if (score > bestScore) { bestScore = score; best = [x + 0.5, y, z + 0.5] }
    }
    return best
  }

  /* Would one more step toward `heading` walk off a drop deeper than 3, or into fluid? */
  function unsafeAhead(here, heading) {
    const ax = Math.floor(here[0] + Math.sin(heading) * 0.8)
    const az = Math.floor(here[2] + Math.cos(heading) * 0.8)
    const fy = Math.floor(here[1] + 0.1)
    if (isFluid(ax, fy, az) || isFluid(ax, fy - 1, az)) return true
    for (let k = 1; k <= 4; k++) if (solid(ax, fy - k, az)) return false
    return true
  }
  function hopAhead(here, heading) {
    const ax = Math.floor(here[0] + Math.sin(heading) * 0.8)
    const az = Math.floor(here[2] + Math.cos(heading) * 0.8)
    const fy = Math.floor(here[1] + 0.1)
    return solid(ax, fy, az) && !solid(ax, fy + 1, az) && !solid(ax, fy + 2, az)
  }

  function think(mob, sp, here, secs) {
    const ticks = secs * TPS
    const p = playerPos()
    const dPlayer = Math.hypot(p[0] - here[0], p[2] - here[2])
    const grounded = mob.body.atRestY() < 0

    let speedMod = 1
    if (holdingTempt(sp) && dPlayer < 10) {
      // TemptGoal: follow the player, stop 2.5 blocks short.
      speedMod = sp.tempt
      mob.goal = dPlayer > 2.5 ? { kind: 'tempt', at: [p[0], p[1], p[2]], stalled: 0, best: Infinity } : null
      mob.look = { at: () => [p[0], p[1] + 1.62, p[2]], ticks: 2 }
    } else if (mob.goal?.kind === 'tempt') {
      mob.goal = null
    } else if (!mob.goal && Math.random() < ticks / 120) {
      const t = strollTarget(mob, here)
      if (t) mob.goal = { kind: 'stroll', at: t, stalled: 0, best: Infinity }
    }

    // Looking: at the player within 6 blocks, or around at random.
    if (mob.look) {
      mob.look.ticks -= ticks
      if (mob.look.ticks <= 0) mob.look = null
    } else if (dPlayer < 6 && Math.random() < 0.02 * ticks) {
      mob.look = { at: () => { const q = playerPos(); return [q[0], q[1] + 1.62, q[2]] }, ticks: 40 + Math.random() * 40 }
    } else if (Math.random() < 0.02 * ticks) {
      const a = Math.random() * Math.PI * 2
      mob.look = { at: () => [here[0] + Math.sin(a) * 4, here[1] + sp.height * 0.85, here[2] + Math.cos(a) * 4], ticks: 20 + Math.random() * 20 }
    }

    const move = mob.move
    if (!mob.goal) { move.running = false; move.jumping = false; return }
    const dx = mob.goal.at[0] - here[0]
    const dz = mob.goal.at[2] - here[2]
    const dist = Math.hypot(dx, dz)
    if (dist < 0.6) {
      // Arrived.
      mob.goal = null
      move.running = false
      return
    }
    const heading = Math.atan2(dx, dz)
    if (grounded && unsafeAhead(here, heading)) {
      mob.goal = null
      move.running = false
      return
    }
    move.heading = heading
    move.maxSpeed = landSpeed(noa, mob.body, move, groundSpeed(sp.speed, speedMod))
    move.running = true
    move.jumping = grounded && hopAhead(here, heading)
    if (dist < mob.goal.best - 0.05) { mob.goal.best = dist; mob.goal.stalled = 0 } else mob.goal.stalled += secs
    if (mob.goal.stalled > 3) { mob.goal = null; move.running = false }
  }

  function play(event, sp, at) {
    if (!sounds?.play) return
    sounds.play(event, null, [at[0], at[1] + sp.height * 0.8, at[2]])
  }

  /* ---- tick ---- */

  noa.on('tick', (dtMs) => {
    const secs = dtMs / 1000
    const ticks = secs * TPS

    if (noa.worldName !== worldName) {
      worldName = noa.worldName
      clear()
      initialPending = natural ? 60 : -1
    }
    if (initialPending > 0) {
      initialPending -= ticks
      if (initialPending <= 0) for (let i = 0; i < 8 && mobs.length < CAP; i++) trySpawnHerd()
    } else if (natural) {
      spawnClock += ticks
      if (spawnClock >= SPAWN_INTERVAL_TICKS) {
        spawnClock = 0
        if (mobs.length < CAP) trySpawnHerd()
      }
    }

    const p = playerPos()
    for (const mob of [...mobs]) {
      const sp = SPECIES[mob.kind]
      const here = noa.ents.getPosition(mob.entity)

      // Out of the loaded area: hold still rather than fall through the
      // unloaded chunk underneath.
      const far = Math.hypot(here[0] - p[0], here[2] - p[2]) > FREEZE_DIST
      if (far !== mob.frozen) {
        mob.frozen = far
        mob.body.gravityMultiplier = far ? 0 : 1
        mob.body.velocity[0] = mob.body.velocity[1] = mob.body.velocity[2] = 0
      }
      if (far) { mob.move.running = false; continue }

      if (here[1] < -70) { remove(mob); continue }

      if (ai) think(mob, sp, here, secs)
      else { mob.move.running = false; mob.move.jumping = false }

      const grounded = mob.body.atRestY() < 0
      // Chicken.aiStep: a falling chicken's descent is slowed to a flutter.
      if (mob.kind === 'chicken') {
        if (!grounded && mob.body.velocity[1] < -2.3) mob.body.velocity[1] = -2.3
        mob.flapSpeed = Math.max(0, Math.min(1, mob.flapSpeed + (grounded ? -1 : 4) * 0.3 * ticks / 4))
        mob.flap += mob.flapSpeed * ticks
        mob.eggTime -= ticks
        if (mob.eggTime <= 0) {
          mob.eggTime = 6000 + Math.floor(Math.random() * 6000)
          if (drops) drops.spawn(itemId('egg'), 1, [here[0], here[1] + 0.3, here[2]], [0, 0, 0])
          play('chickenPlop', sp, here)
        }
      }

      // Mob.baseTick's ambient sound clock.
      mob.ambient += ticks
      if (Math.random() * 1000 < mob.ambient * ticks) {
        mob.ambient = -80
        play(sp.sounds.say, sp, here)
      }

      // Bodies push apart (Entity.push), the player and the mob both.
      const w = (sp.width + MC.PLAYER_WIDTH) / 2
      const ox = here[0] - p[0], oz = here[2] - p[2]
      if (Math.abs(ox) < w && Math.abs(oz) < w && Math.abs(here[1] - p[1]) < 1.8) {
        const d = Math.hypot(ox, oz) || 0.01
        const push = 0.05 * TPS * secs * 4
        mob.body.applyImpulse([(ox / d) * push * mob.body.mass, 0, (oz / d) * push * mob.body.mass])
      }

      // Walk animation: LivingEntity.calculateEntityAnimation.
      const moved = Math.hypot(here[0] - mob.last[0], here[2] - mob.last[2]) / Math.max(ticks, 1e-3)
      mob.last[0] = here[0]; mob.last[1] = here[1]; mob.last[2] = here[2]
      const target = Math.min(1, moved * 4)
      mob.limbSpeed += (target - mob.limbSpeed) * Math.min(1, 0.4 * ticks)
      mob.limbPos += mob.limbSpeed * ticks

      // Body turns toward where it is going, at MoveControl's pace.
      if (mob.move.running) mob.bodyYaw = approach(mob.bodyYaw, mob.move.heading, (30 * Math.PI / 180) * ticks)
    }
  })

  /* ---- render ---- */

  noa.on('beforeRender', () => {
    for (const mob of mobs) {
      const rpos = noa.ents.getPositionData(mob.entity)._renderPosition
      const { root, parts, fur } = mob.model
      root.position.set(rpos[0], rpos[1], rpos[2])
      // Head: look at whatever it is looking at, within vanilla's limits.
      if (mob.look) {
        const at = noa.ents.getPosition(mob.entity)
        const [tx, ty, tz] = mob.look.at()
        const sp = SPECIES[mob.kind]
        const yaw = Math.atan2(tx - at[0], tz - at[2])
        const pitch = -Math.atan2(ty - (at[1] + sp.height * 0.85), Math.hypot(tx - at[0], tz - at[2]))
        mob.headYaw = Math.max(-1.3, Math.min(1.3, wrap(yaw - mob.bodyYaw)))
        mob.headPitch = Math.max(-0.7, Math.min(0.7, pitch))
      } else {
        mob.headYaw *= 0.8
        mob.headPitch *= 0.8
      }
      root.rotation.y = mob.bodyYaw
      const swing = (phase) => Math.cos(mob.limbPos * 0.6662 + phase) * 1.4 * mob.limbSpeed
      for (const layer of fur ? [parts, fur] : [parts]) {
        // In this frame a positive x rotation pitches the head DOWN, as in
        // vanilla's model space, and yaw turns it with the body.
        layer.head.rotation.x = -mob.headPitch
        layer.head.rotation.y = mob.headYaw
        if (mob.kind === 'chicken') {
          layer.rightLeg.rotation.x = swing(0)
          layer.leftLeg.rotation.x = swing(Math.PI)
          const f = (Math.sin(mob.flap) + 1) * mob.flapSpeed
          layer.rightWing.rotation.z = f
          layer.leftWing.rotation.z = -f
        } else {
          layer.rightHindLeg.rotation.x = swing(0)
          layer.leftHindLeg.rotation.x = swing(Math.PI)
          layer.rightFrontLeg.rotation.x = swing(Math.PI)
          layer.leftFrontLeg.rotation.x = swing(0)
        }
      }
    }
  })

  return {
    get list() { return mobs },
    get count() { return mobs.length },
    stats,
    SPECIES,
    /** /summon's backend, and the specs'. */
    summon: (kind, x, y, z, opts) => spawn(kind, x, y, z, opts),
    remove,
    clear,
    trySpawnHerd,
    canSpawnAt,
    /** Set a mob walking to `at`, as RandomStrollGoal would. For specs. */
    walkTo(mob, at) { mob.goal = { kind: 'stroll', at: [...at], stalled: 0, best: Infinity } },
    /** Pick a stroll target the way the goal does, and start walking. */
    stroll(mob) {
      const t = strollTarget(mob, noa.ents.getPosition(mob.entity))
      if (t) mob.goal = { kind: 'stroll', at: t, stalled: 0, best: Infinity }
      return t
    },
    get natural() { return natural },
    /** NoAI for every mob, for specs that need a mob to stay where it is. */
    setAI(on) { ai = !!on },
    /** Natural spawning on or off. Off under automation by default. */
    setNatural(on) { natural = !!on; if (natural && initialPending < 0) initialPending = 1 },
    ready: () => furLoad,
  }
}
