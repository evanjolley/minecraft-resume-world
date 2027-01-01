import { MC } from './physics.js'

/*
 * Punching AI Evan, and him punching back. Vanilla's numbers where they exist:
 * entity reach 3 blocks (5 in creative), a fist's attack speed of 4 (a 5 tick
 * cooldown), 10 ticks of hurt time (the red flash and hurt resistance) and a
 * 0.4 knockback. He never dies and never kills: his hits stop at one heart.
 */

const TPS = 20
const REACH = 3
const REACH_CREATIVE = 5
const FIST_COOLDOWN_S = 5 / TPS
const HURT_S = 10 / TPS
const KNOCKBACK = 0.4 * TPS
const BEAT_S = 0.6
const GIVE_UP_S = 2
const SWING_RANGE = 2.5
const STEP_IN_RANGE = 8
const PUNCH_EVERY_S = 4
const FLOOR_HEALTH = 2
const LINE_GAP_S = 45
const LINE_CHANCE = 0.35

export const PUNCH_LINES = {
  first: 'Ow! Okay, you asked for it.',
  again: [
    'Alright, now we are even.',
    'I can keep this up all day, you know.',
    'Truce? I still have places to show you.',
    'Ha, did not see that one coming.',
  ],
}

// Slab-method ray/box intersection: the entry distance along a unit ray, or null.
export function rayBox(o, d, min, max) {
  let t0 = 0, t1 = Infinity
  for (let a = 0; a < 3; a++) {
    if (Math.abs(d[a]) < 1e-9) {
      if (o[a] < min[a] || o[a] > max[a]) return null
      continue
    }
    let ta = (min[a] - o[a]) / d[a]
    let tb = (max[a] - o[a]) / d[a]
    if (ta > tb) [ta, tb] = [tb, ta]
    t0 = Math.max(t0, ta)
    t1 = Math.min(t1, tb)
    if (t0 > t1) return null
  }
  return t0
}

// LivingEntity.knockback(0.4): halve the velocity, push away from `from`, hop about 0.9 blocks.
function knock(body, from, to, hop) {
  const dx = to[0] - from[0], dz = to[2] - from[2]
  const len = Math.hypot(dx, dz) || 1
  const v = body.velocity
  v[0] = v[0] / 2 + (dx / len) * KNOCKBACK
  v[2] = v[2] / 2 + (dz / len) * KNOCKBACK
  v[1] = Math.min(hop, v[1] / 2 + hop)
  // Off the ground and awake now, or noa applies standing friction or ignores a sleeping body.
  body.resting[1] = 0
  body.applyImpulse([0, 0, 0])
}

const hopOf = (noa, entity, body) => (noa.ents.getMovement(entity).jumpImpulse / body.mass) * 0.85

// Red overlay on the skin, after sky.js has set the entity light this tick.
function tint(mat) {
  if (!mat) return
  mat.diffuseColor.g *= 0.6
  mat.diffuseColor.b *= 0.6
  mat.emissiveColor.r = Math.min(1, mat.emissiveColor.r + 0.3)
}

function createLines(npc, random) {
  let lastAt = -Infinity
  let first = true
  return () => {
    const now = performance.now() / 1000
    let text = null
    if (first) text = PUNCH_LINES.first
    else if (now - lastAt > LINE_GAP_S && random() < LINE_CHANCE) {
      text = PUNCH_LINES.again[Math.floor(random() * PUNCH_LINES.again.length)]
    }
    first = false
    if (!text) return
    lastAt = now
    npc._speak({ type: 'say', text })
  }
}

/** A test for the crosshair being on him, within reach and nearer than any block. */
function createAim(noa, npc, authority) {
  return () => {
    if (npc.gone) return false
    const p = noa.ents.getPosition(noa.playerEntity)
    const follow = noa.ents.getState(noa.camera.cameraTarget, 'followsEntity')
    const eye = [p[0], p[1] + (follow?.offset?.[1] ?? MC.EYE_HEIGHT), p[2]]
    // getDirection, not heading and pitch: on a phone src/touch aims it along the finger.
    const dir = noa.camera.getDirection()
    let reach = authority.caps().instantBreak ? REACH_CREATIVE : REACH
    const blk = noa.targetedBlock
    if (blk) {
      const [bx, by, bz] = blk.position
      reach = Math.min(reach, rayBox(eye, dir, [bx, by, bz], [bx + 1, by + 1, bz + 1]) ?? reach)
    }
    const e = npc.position
    const w = MC.PLAYER_WIDTH / 2
    const t = rayBox(eye, dir, [e[0] - w, e[1], e[2] - w], [e[0] + w, e[1] + npc.height, e[2] + w])
    return t !== null && t < reach
  }
}

/** His answer: a beat, a turn, a step in if he is out of reach, one swing. */
function createPunchBack(noa, { npc, survival, authority, perspective, sounds, movement, stats }) {
  const playerPos = () => noa.ents.getPosition(noa.playerEntity)
  let punch = null
  let sincePunch = Infinity

  function hitPlayer() {
    stats.swings++
    npc.swing()
    // Creative players take no hits, as in vanilla.
    if (survival.dead || !authority.caps().damage) return
    stats.punches++
    const body = noa.ents.getPhysics(noa.playerEntity).body
    knock(body, npc.position, playerPos(), hopOf(noa, noa.playerEntity, body))
    movement?.knock?.(body.velocity[0], body.velocity[2])
    const amount = Math.min(1, survival.health - FLOOR_HEALTH)
    if (amount > 0) { survival.damage(amount, 'mob', { attacker: 'evan' }); return }
    sounds?.play?.('hurt')
    perspective?.hurtTilt?.()
  }

  // His legs for this tick: npc.js's tick has already set them, and noa's movement reads them next tick.
  function stepIn(e, p, d) {
    if (d > STEP_IN_RANGE) return
    const move = noa.ents.getMovement(npc.entity)
    move.heading = Math.atan2(p[0] - e[0], p[2] - e[2])
    move.running = true
    move.maxSpeed = MC.WALK_SPEED
  }

  function end() {
    punch = null
    sincePunch = 0
    npc.lookAt(null)
  }

  function step(secs) {
    punch.t += secs
    const p = playerPos(), e = npc.position
    npc.lookAt([p[0], p[1] + MC.EYE_HEIGHT, p[2]])
    if (punch.t < BEAT_S) return
    if (survival.dead || npc.gone || punch.t > BEAT_S + GIVE_UP_S) { end(); return }
    const d = Math.hypot(p[0] - e[0], p[2] - e[2]) || 1e-3
    if (d > SWING_RANGE) { stepIn(e, p, d); return }
    hitPlayer()
    end()
  }

  return {
    // One punch back every few seconds at most, however often he is hit.
    start() { if (!punch && sincePunch >= PUNCH_EVERY_S) punch = { t: 0 } },
    tick(secs) { sincePunch += secs; if (punch) step(secs) },
    get pending() { return !!punch },
  }
}

export function installEvanPunch(noa, { npc, survival, authority, inputLock, perspective = null, sounds = null, movement = null, random = Math.random }) {
  const stats = { hits: 0, punches: 0, swings: 0 }
  const evanBody = noa.ents.getPhysics(npc.entity).body
  const skin = npc.model.root.getChildMeshes(false)[0]?.material ?? null
  const targeted = createAim(noa, npc, authority)
  const back = createPunchBack(noa, { npc, survival, authority, perspective, sounds, movement, stats })
  const line = createLines(npc, random)
  let sinceSwing = Infinity
  let hurtLeft = 0

  survival.onHurt(() => perspective?.hurtTilt?.())

  function attack() {
    // A click before the fist recharges, or inside his hurt resistance, does not land.
    if (survival.dead || sinceSwing < FIST_COOLDOWN_S || hurtLeft > 0 || !targeted()) return false
    sinceSwing = 0
    stats.hits++
    hurtLeft = HURT_S
    knock(evanBody, noa.ents.getPosition(noa.playerEntity), npc.position, hopOf(noa, npc.entity, evanBody))
    sounds?.play?.('hurt', null, npc.position)
    line()
    back.start()
    return true
  }

  noa.inputs.down.on('fire', () => { if (!inputLock.locked) attack() })

  noa.on('tick', (dt) => {
    const secs = dt / 1000
    sinceSwing += secs
    if (hurtLeft > 0) {
      hurtLeft = Math.max(0, hurtLeft - secs)
      tint(skin)
      // Vanilla's air drag after a hit; noa bodies keep all their horizontal speed in the air.
      const k = evanBody.atRestY() < 0 ? 1 : 0.91 ** (secs * TPS)
      evanBody.velocity[0] *= k
      evanBody.velocity[2] *= k
    }
    back.tick(secs)
  })

  return {
    targeted, attack, stats,
    get hurt() { return hurtLeft > 0 },
    get pending() { return back.pending },
  }
}
