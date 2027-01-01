import { createEmitter } from './emitter.js'
import { SURFACE_PHYSICS } from './blocks.js'
import { blockMovement, blocksInside, blockUnder } from './blockMovement.js'
import { settings } from './settings.js'
import { bodyFitsHeight } from './blockMeshes.js'

// Minecraft Java movement mapped onto noa physics. Match what a player feels (jump apex 1.2522, walk 4.317 b/s,
// sprint 5.612, sneak 1.295); MC holds Minecraft's own numbers, converted per tick to per second (1 tick = 0.05 s).
export const MC = {
  TICKS_PER_SECOND: 20,
  TICK_MS: 50,

  GRAVITY: 32,
  JUMP_APEX: 1.2522,
  // travelInAir's per-tick vertical retention; terminal 0.08*0.98/0.02 = 3.92 b/tick.
  VERTICAL_AIR_RETENTION: 0.98,

  WALK_SPEED: 4.317,
  SPRINT_SPEED: 5.612,
  SNEAK_SPEED: 1.295,

  PLAYER_HEIGHT: 1.8,
  PLAYER_WIDTH: 0.6,
  EYE_HEIGHT: 1.62,
  // Minecraft's sneaking eye height. The 0.35 drop from 1.62 is what you see.
  SNEAK_EYE_HEIGHT: 1.27,
  SNEAK_HEIGHT: 1.5,
  // Pose.SWIMMING (sprint-swim and crawl): 0.6 x 0.6 box, eye 0.4. Sprint-swim keeps 0.9 a tick, so 3.92 b/s.
  SWIM_HEIGHT: 0.6,
  SWIM_EYE_HEIGHT: 0.4,
  SPRINT_SWIM_SPEED: 3.918,
  SWIM_AMOUNT_STEP: 0.09,

  FALL_SAFE_BLOCKS: 3,

  SPRINT_JUMP_BOOST: 4,

  // Abilities.flyingSpeed 0.05/tick against 0.91 retention settles at a measured 10.89 b/s; sprint doubles it.
  // Vertical is 0.15/tick against 0.6 retention, 7.5 b/s.
  FLY_SPEED: 10.89,
  FLY_SPRINT_SPEED: 21.78,
  FLY_VERTICAL_SPEED: 7.5,

  // Player.travel while flying keeps 0.91 horizontally and replaces vertical gravity and drag with a flat 0.6.
  FLY_RETENTION: 0.91,
  FLY_VERTICAL_RETENTION: 0.6,

  // Block.getFriction (higher means more slide). Horizontal retention is friction * 0.91 on ground and 0.91 in air.
  // GROUND_ACCEL_NUMERATOR is 0.21600002 / friction^3, so ordinary 0.6 ground comes out at 1x.
  DEFAULT_FRICTION: 0.6,
  AIR_FRICTION: 0.91,
  GROUND_ACCEL_NUMERATOR: 0.21600002,

  AIR_CONTROL: 0.2,

  // LivingEntity.travel fluid branches. Accelerations are b/tick^2 * 400; drags are derived in fluids.js.

  WATER_GRAVITY: 2,      // 0.005 b/tick^2, gravity 0.08 / 16
  LAVA_GRAVITY: 8,       // 0.02  b/tick^2, gravity 0.08 / 4
  SWIM_UP_ACCEL: 16,     // 0.04  b/tick^2, LivingEntity.jumpInLiquid, both fluids
  SINK_DOWN_ACCEL: 16, // 0.04  b/tick^2, Entity.goDownInWater, no ground check

  // Entity.getFluidJumpThreshold (0.4 for a player). In a fluid you get jumpFromGround only if grounded and
  // fluid height <= 0.4, else jumpInLiquid (LivingEntity.aiStep, 1.21.8).
  FLUID_JUMP_THRESHOLD: 0.4,

  // Per-tick vertical retention: water 0.8 (even sprint-swimming), lava 0.5. fluids.js explains the drag model.
  WATER_RETENTION: 0.8,
  LAVA_RETENTION: 0.5,

  WATER_SINK_SPEED: 0.5,
  LAVA_SINK_SPEED: 0.8,

  WATER_SNEAK_SINK_SPEED: 4.5,
  LAVA_SNEAK_SINK_SPEED: 2.4,

  SWIM_SPEED: 2.0,
  LAVA_SPEED: 0.8,

  // Air supply is 300 ticks. Damage starts at -20, so first hit at 16 s, then every second.
  AIR_TICKS: 300,
  AIR_BUBBLES: 10,
  DROWN_GRACE_TICKS: 20,
  DROWN_DAMAGE: 2,
  AIR_REFILL_PER_TICK: 4,

  // Lava hurts 4 every 10 ticks under the i-frame rule (8/s), plus 15 s of burning.
  LAVA_DAMAGE: 4,
  LAVA_DAMAGE_INTERVAL: 0.5,
  BURN_SECONDS: 15,
  FIRE_DAMAGE: 1,
  FIRE_INTERVAL: 1,
}

// Calibrated in the browser against MC.JUMP_APEX with the 0.98 vertical air drag on.
const JUMP_IMPULSE = 9.82

// Vanilla airborne horizontal terminal: 4.356 and 5.662 b/s.
const AIR_WALK_TERMINAL = (0.02 * 0.98 / (1 - MC.AIR_FRICTION)) * MC.TICKS_PER_SECOND
const AIR_SPRINT_TERMINAL = AIR_WALK_TERMINAL * 1.3
const GROUND_ACCEL_PER_SEC = 0.1 * 0.98 * MC.TICKS_PER_SECOND
const SPRINT_JUMP_LAUNCH = AIR_SPRINT_TERMINAL * MC.AIR_FRICTION
  + GROUND_ACCEL_PER_SEC * 1.3 + MC.SPRINT_JUMP_BOOST

/**
 * The maxSpeed that makes noa's movement component settle at `speed`, since its steady state
 * v = (1-k)(v(1-r) + rS) sits below S (0.66% on land, 20% in water).
 */
export function settlingSpeed(speed, responsiveness, drag, dtSec, mass = 1) {
  const k = (drag * dtSec) / mass
  const r = (responsiveness * dtSec) / mass
  return (speed * (1 - (1 - k) * (1 - r))) / ((1 - k) * r)
}

export function landSpeed(noa, body, move, speed) {
  const drag = body.airDrag >= 0 ? body.airDrag : noa.physics.airDrag
  return settlingSpeed(speed, move.responsiveness, drag, 1 / noa.tickRate, body.mass)
}

// `swimming` is Entity.isSwimming; `pose` is what the box and eye are (crawl shares Pose.SWIMMING).
const live = {
  crouching: false,
  swimming: false,
  /** @type {'standing' | 'crouching' | 'swimming'} */
  pose: 'standing',
  swimAmount: 0,
  eyeNow: 1.62,
  inWaterNow: false,
}
export const isCrouching = () => live.crouching
export const playerPose = () => live.pose
export const isSwimming = () => live.swimming
export const isCrawling = () => live.pose === 'swimming' && !live.inWaterNow
export const isPlayerInWater = () => live.inWaterNow
export const getSwimAmount = () => live.swimAmount
export const currentEyeHeight = () => live.eyeNow

/*
 * A short tap always jumps. receivesInputs copies the live key state into movement.jumping once a tick,
 * so a press and release that both land between two slow ticks (an 80 ms tap at 8 fps) was never seen.
 * Vanilla's KeyMapping counts clicks and consumes them, so a press between ticks is not lost. This is the
 * same: a keydown is remembered and consumed by the next tick. It runs as an entity-less component at
 * order 21, after receivesInputs (20) and before the fluid jump gate (25) and movement (30), so it only
 * adds a jump the key state dropped and the gate still has its say. Detaching receivesInputs
 * (inputLock.js) turns it off too.
 */
function installJumpTapLatch(noa) {
  let tapUnseen = false
  noa.inputs.down.on('jump', () => { tapUnseen = true })
  noa.ents.createComponent({
    name: 'jumpTapLatch',
    order: 21,
    state: {},
    system: () => {
      if (!tapUnseen) return
      tapUnseen = false
      const player = noa.playerEntity
      if (!noa.ents.hasComponent(player, noa.ents.names.receivesInputs)) return
      noa.ents.getMovement(player).jumping = true
    },
  })
}

export function installPhysics(noa) {
  // Set on noa directly so the number sits beside its source.
  noa.physics.gravity = [0, -MC.GRAVITY, 0]

  noa.ents.getPhysics(noa.playerEntity).body.gravityMultiplier = 1

  const move = noa.ents.getMovement(noa.playerEntity)

  move.airJumps = 0

  move.jumpForce = 0
  move.jumpTime = 0

  // Not sqrt(2gh): noa applies a gravity step with the impulse. Re-calibrate if gravity, tick rate or drag change.
  move.jumpImpulse = JUMP_IMPULSE

  installJumpTapLatch(noa)

  move.moveForce = 40
  move.responsiveness = 15

  move.maxSpeed = landSpeed(
    noa, noa.ents.getPhysics(noa.playerEntity).body, move, MC.WALK_SPEED)

  move.airMoveMult = MC.AIR_CONTROL

  move.standingFriction = 4
  move.runningFriction = 0

  return move
}

// Sprint starts on Ctrl+forward or a forward double-tap within 7 ticks (latches). Ends on releasing forward,
// sneaking, or food <= 6. Wall-collision cancel is skipped.

// AbstractClientPlayer.getFieldOfViewModifier: flying x1.1, sprinting x1.15, both x1.265.
// GameRenderer eases at 0.5 a tick, -ln(0.5) * 20 = 13.9/s.
const BASE_FOV_DEG = 70
const SPRINT_FOV_MULT = 1.15
const FLYING_FOV_MULT = 1.1
const FOV_EASE_PER_SEC = 13.9
const DOUBLE_TAP_MS = 350

// When the key went down, not when the handler ran: a long frame queues the second keydown, and
// timing the handler would read a quick double tap as two slow taps. Touch presses are synthetic
// KeyboardEvents built in the touchstart handler, so theirs is the touch time too.
const pressTime = (ev) => (typeof ev?.timeStamp === 'number' && ev.timeStamp > 0 ? ev.timeStamp : performance.now())

// Takeover for non-default surfaces (ice, slime, soul sand) and flight; ordinary 0.6 ground is untouched.

// v' = (v + a) * retain, divided by noa's airDrag because this runs after noa's step (else 0.33% slow).
// `retain` is per 20 Hz tick, resampled by exponent r^(20*dt).
function driveAxis(body, axis, dtSec, retain, target, drag) {
  const f = retain ** (MC.TICKS_PER_SECOND * dtSec)
  const mult = Math.max(1 - (drag * dtSec) / body.mass, 0)
  const v = f * body.velocity[axis] + target * (1 - f)
  body.velocity[axis] = mult > 0 ? v / mult : v
}

// Speed multiplier and per-tick retention as ratios against ordinary ground (1 and 0.546).
function surfaceModel({ friction, speedFactor }) {
  const retain = MC.AIR_FRICTION * friction * speedFactor
  const plain = MC.AIR_FRICTION * MC.DEFAULT_FRICTION
  // Dividing by the 0.6 case cancels 0.21600002, so ordinary ground is exactly 1.
  const accel = (MC.DEFAULT_FRICTION / friction) ** 3
  return { retain, speedMult: (accel * (1 - plain)) / (1 - retain) }
}

function createDrive(noa, move) {
  const player = noa.playerEntity

  const base = {
    moveForce: move.moveForce,
    standing: move.standingFriction,
    running: move.runningFriction,
  }
  let held = false

  const hold = (on) => {
    if (on === held) return
    held = on
    move.moveForce = on ? 0 : base.moveForce
    move.standingFriction = on ? 0 : base.standing
    move.runningFriction = on ? 0 : base.running
  }

  const dragOf = (b) => (b.airDrag >= 0 ? b.airDrag : noa.physics.airDrag)

  // Vanilla samples one point, feet minus 0.5000001 at the box centre, because a resting y is the block boundary.
  const under = () => {
    const p = noa.ents.getPositionData(player).position
    return noa.getBlock(Math.floor(p[0]), Math.floor(p[1] - FOOT_PROBE), Math.floor(p[2]))
  }

  return {
    release: () => hold(false),

    surface: () => SURFACE_PHYSICS.get(under()) ?? null,

    under,

    horizontal(b, dtSec, retain, speed) {
      hold(true)
      const t = move.running ? speed : 0
      const drag = dragOf(b)
      driveAxis(b, 0, dtSec, retain, t * Math.sin(move.heading), drag)
      driveAxis(b, 2, dtSec, retain, t * Math.cos(move.heading), drag)
    },

    vertical(b, dtSec, retain, target) {
      driveAxis(b, 1, dtSec, retain, target, dragOf(b))
      if (target !== 0 || Math.abs(b.velocity[1]) > 1e-4) b._markActive?.()
    },
  }
}

// Vanilla's landing recurrence: the landing tick is an air tick (0.91), then a full ground accel before 0.546
// takes over. Run on vanilla's 50 ms clock and sampled onto noa's 33 ms steps; after ten ticks noa takes back over.
function createLanding() {
  const TICK = 1 / MC.TICKS_PER_SECOND
  const GROUND_RETAIN = MC.AIR_FRICTION * MC.DEFAULT_FRICTION
  let n = -1
  let t = 0
  const moved = [0, 0], stored = [0, 0], out = [0, 0]
  return {
    active: () => n >= 0,
    stop() { n = -1 },
    start(vx, vz, h) {
      n = 0; t = h
      moved[0] = vx * TICK; moved[1] = vz * TICK
      stored[0] = moved[0] * MC.AIR_FRICTION; stored[1] = moved[1] * MC.AIR_FRICTION
    },
    done: () => n >= 10,
    step(h, ax, az) {
      let dx = 0, dz = 0, rem = h
      while (rem > 1e-9) {
        const end = (n + 1) * TICK
        const span = Math.min(rem, end - t)
        dx += moved[0] * span; dz += moved[1] * span
        t += span; rem -= span
        if (t >= end - 1e-9) {
          n++
          moved[0] = stored[0] + ax; moved[1] = stored[1] + az
          stored[0] = moved[0] * GROUND_RETAIN; stored[1] = moved[1] * GROUND_RETAIN
        }
      }
      out[0] = dx / TICK / h; out[1] = dz / TICK / h
      return out
    },
  }
}

// Block movement (climb, cobweb, slime, honey; rules in blockMovement.js). This runs after noa's physics step,
// so velocity is pre-compensated as target + g*dt. Jump impulses are dropped while climbing or stuck.
const CLIMB_UP = (0.2 - 0.08) * 0.98 * 20   // 2.352 b/s, the wiki's 2.35
const CLIMB_DOWN = 0.15 * 20               // 3.0 b/s
const CLIMB_SIDE = 0.15 * 20               // per axis
const HONEY_SLIDE = 0.05 * 20              // 1.0 b/s
const GROUND_ACCEL_SHARE = 1 - MC.AIR_FRICTION * MC.DEFAULT_FRICTION  // 0.454

function climbTarget(move, c) {
  const { body } = c
  const vy = body.velocity[1]
  const pushing = (body.resting[0] !== 0 || body.resting[2] !== 0) && move.running
  if (pushing || c.S.jump) return CLIMB_UP
  if (c.sneaking && vy < c.g) return 0
  if (vy - c.g < -CLIMB_DOWN) return -CLIMB_DOWN
  return null
}

function climb(move, c) {
  const { body } = c
  body._impulses[1] = 0
  body.velocity[0] = Math.max(-CLIMB_SIDE, Math.min(CLIMB_SIDE, body.velocity[0]))
  body.velocity[2] = Math.max(-CLIMB_SIDE, Math.min(CLIMB_SIDE, body.velocity[2]))
  const target = climbTarget(move, c)
  if (target !== null && !(c.grounded && target <= 0)) body.velocity[1] = target + c.g
}

function findStuckIn(noa, dat) {
  for (const id of blocksInside(noa, dat.position, dat.width, dat.height)) {
    const m = blockMovement(id)?.stuckIn
    if (m) return m
  }
  return null
}

// Vanilla zeroes velocity each tick, so movement is one tick of input accel and gravity times the multiplier.
function stick(bm, c, stuckIn) {
  const { body } = c
  body._impulses[1] = 0
  const share = GROUND_ACCEL_SHARE * (c.grounded && !c.inFluid ? 1 : MC.AIR_CONTROL)
  bm.drive.horizontal(body, c.secs, 0, bm.move.maxSpeed * share * stuckIn[0])
  if (!c.grounded) body.velocity[1] = -0.08 * 0.98 * stuckIn[1] * MC.TICKS_PER_SECOND + c.g
}

function onHoney(noa, dat) {
  const wide = blocksInside(noa, dat.position, dat.width + 0.05, Math.min(dat.height, 0.9))
  for (const id of wide) {
    if (blockMovement(id)?.slide) return true
  }
  return false
}

// Honey slide (HoneyBlock.isSlidingDown). Checked one tick of gravity ahead so a held -1 b/s keeps sliding.
function honeySlide(noa, c) {
  const { body } = c
  if (c.grounded || body.velocity[1] - c.g >= -0.08 * 20 || !onHoney(noa, c.dat)) return false
  const vy = body.velocity[1]
  if (vy < -0.13 * 20) {
    const k = -HONEY_SLIDE / vy
    body.velocity[0] *= k
    body.velocity[2] *= k
  }
  body.velocity[1] = -HONEY_SLIDE + c.g
  return true
}

// Slime bounces a landing that is not sneaked.
function bounces(noa, c) {
  return !c.sneaking && c.grounded && !!blockMovement(blockUnder(noa, c.dat.position))?.bounce
}

function createBlockMoves(noa, move, drive) {
  const player = noa.playerEntity
  const bm = { move, drive }
  let wasAirborne = false
  let lastVy = 0
  let climbing = false
  let stuck = false

  const feetBlock = (p) => noa.getBlock(Math.floor(p[0]), Math.floor(p[1] + 1e-3), Math.floor(p[2]))

  function tick(body, secs, S, { sneaking, inFluid }) {
    const dat = noa.ents.getPositionData(player)
    const g = MC.GRAVITY * body.gravityMultiplier * secs
    const c = { body, secs, S, sneaking, inFluid, dat, g, grounded: body.atRestY() < 0 }

    climbing = !!blockMovement(feetBlock(dat.position))?.climbable
    if (climbing) climb(move, c)

    const stuckIn = findStuckIn(noa, dat)
    stuck = !!stuckIn
    if (stuckIn) stick(bm, c, stuckIn)

    const sliding = !climbing && !stuck && honeySlide(noa, c)

    if (wasAirborne && lastVy < -1 && bounces(noa, c)) body.velocity[1] = -lastVy

    wasAirborne = !c.grounded
    lastVy = body.velocity[1]
    body.mcFallReset = climbing || stuck || sliding
    return { ownsHorizontal: stuck }
  }

  return {
    tick,
    get climbing() { return climbing },
    get stuck() { return stuck },
  }
}

// Flight for creative and spectator. Noclip swaps noa.physics.testSolid, which affects every body.
function createFlight(noa, move, drive) {
  const player = noa.playerEntity
  const body = () => noa.ents.getPhysics(player).body

  const solidTest = noa.physics.testSolid
  const groundAirMoveMult = move.airMoveMult

  let mayFly = false
  let alwaysFlying = false   // spectator: flight is the mode, not a toggle
  let flying = false
  let lastJumpPress = -Infinity
  let liftedOff = false

  const setFlying = (on) => {
    if (flying === on) return
    flying = on
    liftedOff = false
    body().gravityMultiplier = on ? 0 : 1
    move.airMoveMult = on ? 1 : groundAirMoveMult
    if (!on) body().velocity[1] = 0
  }

  const setNoClip = (on) => {
    noa.physics.testSolid = on ? () => false : solidTest
  }

  noa.inputs.down.on('jump', (ev) => {
    if (!mayFly || alwaysFlying) return
    const now = pressTime(ev)
    if (now - lastJumpPress < DOUBLE_TAP_MS) {
      setFlying(!flying)
      lastJumpPress = -Infinity
      return
    }
    lastJumpPress = now
  })

  return {
    get flying() { return flying },
    get mayFly() { return mayFly },

    setAbilities(caps) {
      mayFly = caps.mayFly
      alwaysFlying = caps.startsFlying
      setNoClip(caps.noClip)
      if (!mayFly) setFlying(false)
      else if (caps.startsFlying) setFlying(true)
    },

    tick(dt, S, speed) {
      if (!flying) return
      const b = body()

      if (!alwaysFlying) {
        if (b.atRestY() >= 0) liftedOff = true
        else if (liftedOff) { setFlying(false); return }
      }

      const dtSec = dt / 1000

      const up = (S.jump ? 1 : 0) - (S.sneak ? 1 : 0)
      drive.vertical(b, dtSec, MC.FLY_VERTICAL_RETENTION, up * MC.FLY_VERTICAL_SPEED)
      drive.horizontal(b, dtSec, MC.FLY_RETENTION, speed)
    },
  }
}

/**
 * How the player travels this tick. `swim` is being in a fluid (travel's fluid branch, whatever the pose);
 * the land kinds pick the ground gait, sneak and crawl both at sneak speed.
 * @typedef {{ kind: 'fly', speed: number }
 *   | { kind: 'swim', speed: number }
 *   | { kind: 'walk' | 'sprint' | 'sneak' | 'crawl' }} MoveMode
 */

/** @returns {MoveMode} */
function landMode(sneaking, crawling, sprinting) {
  if (sneaking) return { kind: 'sneak' }
  if (crawling) return { kind: 'crawl' }
  return { kind: sprinting ? 'sprint' : 'walk' }
}

/** @returns {MoveMode} */
function resolveMode(ctx, sneaking, crawling) {
  const sprinting = ctx.st.sprinting
  if (ctx.flight.flying) return { kind: 'fly', speed: sprinting ? MC.FLY_SPRINT_SPEED : MC.FLY_SPEED }
  // In a fluid, travel's fluid branch replaces ground movement; maxSpeed() is pre-compensated for fluid drag.
  const fluid = ctx.fluids?.maxSpeed() ?? null
  return fluid === null ? landMode(sneaking, crawling, sprinting) : { kind: 'swim', speed: fluid }
}

/** @param {MoveMode} mode */
const onLand = (mode) => mode.kind !== 'fly' && mode.kind !== 'swim'

/** @param {MoveMode} mode */
function modeSpeed(mode, sprinting) {
  switch (mode.kind) {
    case 'fly': { return mode.speed }
    case 'swim': {
      return sprinting && live.inWaterNow ? mode.speed * (MC.SPRINT_SWIM_SPEED / MC.SWIM_SPEED) : mode.speed
    }
    case 'sneak':
    case 'crawl': { return MC.SNEAK_SPEED }
    case 'sprint': { return MC.SPRINT_SPEED }
    case 'walk': { return MC.WALK_SPEED }
  }
}

const airborne = (body) => body.atRestY() >= 0
const hungry = (survival) => (survival?.food ?? Infinity) <= 6

// Water breaks sprint unless swimming; a crawl on land does too.
function waterBreaksSprint(underWater) {
  const wet = live.inWaterNow
  const swimLost = live.swimming ? !wet : wet && !underWater
  return swimLost || (live.pose === 'swimming' && !wet)
}

function updateSprint(ctx, S, flying, underWater) {
  const { st } = ctx
  if (S.sprint && S.forward) st.sprinting = true
  if (!S.forward || live.crouching) st.sprinting = false
  if (!flying && (hungry(ctx.survival) || waterBreaksSprint(underWater))) st.sprinting = false
}

// Player.updateSwimming: starting needs eyes under; keeping only needs water.
function updateSwimming(sprinting, flying, underWater) {
  const wet = live.inWaterNow
  live.swimming = !flying && sprinting && (live.swimming ? wet : wet && underWater)
}

function stepSwimAmount(secs) {
  const step = MC.SWIM_AMOUNT_STEP * (secs * MC.TICKS_PER_SECOND)
  live.swimAmount = live.pose === 'swimming'
    ? Math.min(1, live.swimAmount + step) : Math.max(0, live.swimAmount - step)
}

// Shift descends while flying. `sneaking` is the pose and holds under a low ceiling; edge protection asks
// about the key (Player.isStayingOnGroundSurface).
function readState(ctx, S, secs) {
  const flying = ctx.flight.flying
  const shiftHeld = S.sneak && !flying
  live.inWaterNow = ctx.fluids?.feet === 'water'
  const underWater = ctx.fluids?.eyes === 'water'
  updateSprint(ctx, S, flying, underWater)
  updateSwimming(ctx.st.sprinting, flying, underWater)
  const sneaking = updatePose(ctx.noa, shiftHeld)
  const crawling = live.pose === 'swimming' && !live.inWaterNow
  stepSwimAmount(secs)
  return { shiftHeld, sneaking, crawling }
}

function applySpeeds(ctx, mode, body) {
  const { noa, move } = ctx
  // No air-control penalty underwater, or moveForce * 0.2 caps swimming at 1.73 b/s.
  if (mode.kind !== 'fly') move.airMoveMult = mode.kind === 'swim' ? 1 : MC.AIR_CONTROL
  const gear = modeSpeed(mode, ctx.st.sprinting)
  move.maxSpeed = gear
  const under = blockUnder(noa, noa.ents.getPositionData(noa.playerEntity).position)
  move.jumpImpulse = JUMP_IMPULSE * (blockMovement(under)?.jumpFactor ?? 1)
  if (onLand(mode)) move.maxSpeed = landSpeed(noa, body, move, gear)
  return gear
}

// Vertical air drag, travelInAir's (vy - 0.08) * 0.98, gives terminal velocity 78.4 b/s.
// Not while flying or in a fluid. JUMP_IMPULSE is calibrated with this on.
function applyAirDrag(noa, body, secs) {
  const noaDrag = airDragOf(noa, body)
  const already = Math.max(1 - (noaDrag * secs) / body.mass, 1e-3)
  body.velocity[1] *= MC.VERTICAL_AIR_RETENTION ** (secs * MC.TICKS_PER_SECOND) / already
}

// SlimeBlock.stepOn scales horizontal velocity by 0.4 + |vy| * 0.2.
function driveSurface(ctx, f) {
  const { body, surface } = f
  const under = blockMovement(ctx.drive.under())
  const vyTick = Math.abs(body.velocity[1]) / MC.TICKS_PER_SECOND
  const stepOn = under?.stepOn && f.mode.kind !== 'sneak' && vyTick < 0.1 ? under.stepOn + vyTick * 0.2 : 1
  const { retain, speedMult } = surfaceModel({ ...surface, speedFactor: surface.speedFactor * stepOn })
  ctx.drive.horizontal(body, f.secs, retain, f.gear * speedMult)
}

// Airborne, vanilla's travelInAir: moved = stored + accel; stored = moved * friction, 0.546 on the launch tick
// and 0.91 after. The first handler blends the rest of the 50 ms launch tick into noa's 33 ms step.
// A body that left a fluid or a flight, not the ground, has no launch tick to model.
function driveAir(ctx, f) {
  const { st, move } = ctx
  const { body, secs } = f
  const kGround = MC.AIR_FRICTION * MC.DEFAULT_FRICTION
  body._forces[0] = body._forces[2] = 0
  if (st.fromGround && st.airTime === 0) {
    const a = Math.max(0, Math.min(1, (1 / MC.TICKS_PER_SECOND - secs) / secs))
    const k = a + (1 - a) * kGround
    body.velocity[0] = st.launch[0] * k
    body.velocity[2] = st.launch[1] * k
  }
  const share = f.mode.kind === 'sneak' ? 0.3 : 1
  const target = (st.sprinting ? AIR_SPRINT_TERMINAL : AIR_WALK_TERMINAL) * share
  if (st.fromGround && st.airTime > 0 && st.airTime < 1.5 * secs) {
    const acc = move.running ? target * (1 - MC.AIR_FRICTION) : 0
    body.velocity[0] = st.launch[0] * kGround + Math.sin(move.heading) * acc
    body.velocity[2] = st.launch[1] * kGround + Math.cos(move.heading) * acc
    ctx.drive.horizontal(body, secs, 1, 0)
  } else {
    ctx.drive.horizontal(body, secs, MC.AIR_FRICTION, target)
  }
  st.airTime += secs
}

const MAX_LANDING_SPEED = 2 * SPRINT_JUMP_LAUNCH

function landingSpeed(ctx, secs) {
  const p = ctx.noa.ents.getPositionData(ctx.noa.playerEntity).position
  const { lastPos } = ctx.st
  const vx = (p[0] - lastPos[0]) / secs, vz = (p[2] - lastPos[2]) / secs
  return Math.hypot(vx, vz) > MAX_LANDING_SPEED ? null : [vx, vz]
}

// Just landed: vanilla's landing recurrence, unless jump is held (then the launch code handles the carry).
function shouldRunLanding(ctx, f) {
  const { st } = ctx
  if (f.S.jump || ctx.blockMoves.climbing || st.landing.done()) return false
  if (st.landing.active()) return true
  return st.prevAirborne && st.fromGround && landingSpeed(ctx, f.secs) !== null
}

function driveLanding(ctx, f) {
  const { landing } = ctx.st
  const { move } = ctx
  const { body, secs } = f
  if (!landing.active()) {
    const v = landingSpeed(ctx, secs)
    landing.start(v[0], v[1], secs)
  }
  const acc = move.running ? (f.gear * (1 - MC.AIR_FRICTION * MC.DEFAULT_FRICTION)) / MC.TICKS_PER_SECOND : 0
  const v = landing.step(secs, Math.sin(move.heading) * acc, Math.cos(move.heading) * acc)
  body.velocity[0] = v[0]
  body.velocity[2] = v[1]
  ctx.drive.horizontal(body, secs, 1, 0)
}

// One owner of the horizontal per tick: a cobweb, a special surface, the air, the landing, or noa.
function driveHorizontal(ctx, f) {
  if (f.inBlock?.ownsHorizontal) return
  if (f.surface) { driveSurface(ctx, f); return }
  const land = onLand(f.mode)
  if (land && airborne(f.body)) { driveAir(ctx, f); return }
  if (land && shouldRunLanding(ctx, f)) { driveLanding(ctx, f); return }
  if (f.mode.kind !== 'fly') ctx.drive.release()
}

function settleLanding(ctx, f) {
  const { st } = ctx
  const land = onLand(f.mode)
  const onPlainGround = land && !airborne(f.body) && !f.surface
  if (!onPlainGround || f.S.jump || st.landing.done()) {
    if (onPlainGround && st.landing.active()) ctx.drive.release()
    st.landing.stop()
  }
  if (!land || !airborne(f.body)) st.airTime = 0
}

// Camera.tick: eyeHeight += (target - eyeHeight) * 0.5 a tick.
function easeEye(ctx, secs) {
  const { st } = ctx
  let targetEye = MC.EYE_HEIGHT
  if (live.pose === 'swimming') targetEye = MC.SWIM_EYE_HEIGHT
  else if (live.crouching) targetEye = MC.SNEAK_EYE_HEIGHT
  st.eyeHeight += (targetEye - st.eyeHeight) * (1 - 0.5 ** (secs * MC.TICKS_PER_SECOND))
  live.eyeNow = st.eyeHeight
  ctx.follow.offset[1] = st.eyeHeight
}

const airDragOf = (noa, body) => (body.airDrag >= 0 ? body.airDrag : noa.physics.airDrag)

function fluidDragOf(noa, body) {
  const drag = body.fluidDrag >= 0 ? body.fluidDrag : noa.physics.fluidDrag
  return drag * (1 - (1 - body.ratioInFluid) ** 2)
}

// Swim pitch follows the look (Player.travel); the recurrence is solved and resampled to noa's tick.
function swimPitch(ctx, f) {
  const { noa } = ctx
  const { body, secs } = f
  const d = -Math.sin(noa.camera.pitch)
  const q = d < -0.2 ? 0.085 : 0.06
  const p = noa.ents.getPositionData(noa.playerEntity).position
  if (d > 0 && !f.S.jump && ctx.fluids?.at?.(p[0], p[1] + 0.9, p[2]) !== 'water') return
  const k = 1 - 0.8 * (1 - q)
  const target = (0.8 * q * d / k) * MC.TICKS_PER_SECOND
  body.velocity[1] += (target - body.velocity[1]) * (1 - (1 - k) ** (secs * MC.TICKS_PER_SECOND))
  const used = body.inFluid ? fluidDragOf(noa, body) : airDragOf(noa, body)
  body.velocity[1] /= Math.max(1 - (used * secs) / body.mass, 1e-3)
}

function easeFov(ctx, mode, secs) {
  const sprintMult = ctx.st.sprinting ? SPRINT_FOV_MULT : 1
  const flyMult = mode.kind === 'fly' ? FLYING_FOV_MULT : 1
  const targetFov = ctx.fov.base * sprintMult * flyMult
  ctx.camera.fov += (targetFov - ctx.camera.fov) * (1 - Math.exp(-secs * FOV_EASE_PER_SEC))
}

function clampToLaunch(v) {
  const speed = Math.hypot(v[0], v[1])
  if (speed <= SPRINT_JUMP_LAUNCH) return
  v[0] *= SPRINT_JUMP_LAUNCH / speed
  v[1] *= SPRINT_JUMP_LAUNCH / speed
}

// Sprint-jump boost on each jump start, so held space bunny-hops. Launch clamped to SPRINT_JUMP_LAUNCH
// because noa's weak air drag lets slope hops compound.
function sprintJumpBoost(ctx, f) {
  const { boostNow } = ctx.st
  const { body } = f
  boostNow[0] = boostNow[1] = 0
  if (!f.S.jump || !ctx.st.sprinting || !onLand(f.mode) || airborne(body)) return
  const h = ctx.noa.camera.heading
  boostNow[0] = Math.sin(h) * MC.SPRINT_JUMP_BOOST
  boostNow[1] = Math.cos(h) * MC.SPRINT_JUMP_BOOST
  body.velocity[0] += boostNow[0]
  body.velocity[2] += boostNow[1]
  const v = [body.velocity[0], body.velocity[2]]
  clampToLaunch(v)
  body.velocity[0] = v[0]
  body.velocity[2] = v[1]
}

function gaitAccel(mode, sprinting) {
  if (mode.kind === 'sneak') return 0.3
  return sprinting ? 1.3 : 1
}

// Jump tick is a ground tick: stored * friction (0.546, or 0.91 if just landed) plus one ground accel plus boost.
function jumpTickVelocity(ctx, f) {
  const { st, move } = ctx
  const { body } = f
  const keep = st.prevAirborne ? MC.AIR_FRICTION : MC.AIR_FRICTION * MC.DEFAULT_FRICTION
  const rawX = body.velocity[0] - st.boostNow[0], rawZ = body.velocity[2] - st.boostNow[1]
  const g = [rawX * keep, rawZ * keep]
  if (move.running) {
    const acc = GROUND_ACCEL_PER_SEC * gaitAccel(f.mode, st.sprinting)
    g[0] += Math.sin(move.heading) * acc
    g[1] += Math.cos(move.heading) * acc
  }
  const m = Math.hypot(g[0], g[1])
  if (!st.prevAirborne && m > 0) {
    const want = Math.min(f.gear, Math.max(m, Math.hypot(rawX, rawZ)))
    g[0] *= want / m
    g[1] *= want / m
  }
  return g
}

// Move at the launch only when faster than the body's velocity (standing and short run-ups). Divided by noa's drag.
function launchJump(ctx, f) {
  const { launch, boostNow } = ctx.st
  const { body } = f
  const g = jumpTickVelocity(ctx, f)
  launch[0] = g[0] + boostNow[0]
  launch[1] = g[1] + boostNow[1]
  clampToLaunch(launch)
  if (Math.hypot(launch[0], launch[1]) <= Math.hypot(body.velocity[0], body.velocity[2])) return
  const drag = airDragOf(ctx.noa, body)
  const mult = Math.max(1 - (drag * f.dt / 1000) / body.mass, 1e-3)
  body.velocity[0] = launch[0] / mult
  body.velocity[2] = launch[1] / mult
  body._forces[0] = body._forces[2] = 0
}

// Ground ticks record the launch velocity; the two ticks after a jump hold it.
function trackLaunch(ctx, f) {
  const { st } = ctx
  const { body } = f
  st.sinceJump = f.S.jump ? 0 : st.sinceJump + 1
  if (st.sinceJump > 2) {
    st.launch[0] = body.velocity[0]
    st.launch[1] = body.velocity[2]
  } else if (st.sinceJump > 0) {
    body.velocity[0] = st.launch[0]
    body.velocity[2] = st.launch[1]
  } else {
    launchJump(ctx, f)
  }
}

function endTick(ctx, f, groundedNow) {
  const { st } = ctx
  const land = onLand(f.mode)
  if (!groundedNow) st.sinceJump = Infinity
  const p = ctx.noa.ents.getPositionData(ctx.noa.playerEntity).position
  st.lastPos[0] = p[0]
  st.lastPos[2] = p[2]
  st.prevAirborne = !groundedNow && land
  if (!land) st.fromGround = false
  else if (groundedNow) st.fromGround = true
}

function speedModesTick(ctx, dt) {
  const { noa, flight, st } = ctx
  const S = noa.inputs.state
  const secs = dt / 1000
  const { shiftHeld, sneaking, crawling } = readState(ctx, S, secs)
  let mode = resolveMode(ctx, sneaking, crawling)
  const body = noa.ents.getPhysics(noa.playerEntity).body
  const gear = applySpeeds(ctx, mode, body)
  flight.tick(dt, S, st.sprinting ? MC.FLY_SPRINT_SPEED : MC.FLY_SPEED)
  // Flight can end on touchdown; the rest of the tick is then a land tick that keeps the flying gear.
  if (mode.kind === 'fly' && !flight.flying) mode = landMode(sneaking, crawling, st.sprinting)
  if (onLand(mode) && airborne(body)) applyAirDrag(noa, body, secs)
  const inBlock = mode.kind === 'fly' ? null : ctx.blockMoves.tick(body, secs, S, { sneaking, inFluid: mode.kind === 'swim' })
  // Non-default surfaces only; a lookup miss releases the takeover.
  const surface = onLand(mode) && !airborne(body) ? ctx.drive.surface() : null
  const f = { S, dt, secs, body, mode, gear, inBlock, surface }
  driveHorizontal(ctx, f)
  settleLanding(ctx, f)
  finishTick(ctx, f, shiftHeld)
}

function finishTick(ctx, f, shiftHeld) {
  easeEye(ctx, f.secs)
  if (live.swimming && f.mode.kind === 'swim') swimPitch(ctx, f)
  easeFov(ctx, f.mode, f.secs)
  sprintJumpBoost(ctx, f)
  if (shiftHeld) preventWalkingOffEdge(ctx.noa)
  const groundedNow = !airborne(f.body)
  if (groundedNow && onLand(f.mode)) trackLaunch(ctx, f)
  endTick(ctx, f, groundedNow)
}

export function installSpeedModes(noa, move, survival, fluids = null) {
  noa.inputs.bind('sprint', 'ControlLeft')
  noa.inputs.bind('sneak', 'ShiftLeft')

  const camera = noa.rendering.camera
  const fov = { base: ((settings.get('fov') ?? BASE_FOV_DEG) * Math.PI) / 180 }
  camera.fov = fov.base
  settings.onChange((k, v) => { if (k === 'fov') fov.base = (v * Math.PI) / 180 })

  const drive = createDrive(noa, move)
  const flight = createFlight(noa, move, drive)
  const blockMoves = createBlockMoves(noa, move, drive)

  const st = {
    sprinting: false,
    lastForwardPress: -Infinity,
    airTime: 0,
    launch: [0, 0],
    boostNow: [0, 0],
    prevAirborne: false,
    fromGround: true,
    sinceJump: Infinity,
    landing: createLanding(),
    lastPos: [0, 0],
    eyeHeight: MC.EYE_HEIGHT,
  }
  const follow = noa.ents.getState(noa.camera.cameraTarget, 'followsEntity')
  const ctx = { noa, move, survival, fluids, drive, flight, blockMoves, camera, fov, follow, st }

  noa.inputs.down.on('forward', (ev) => {
    const now = pressTime(ev)
    if (now - st.lastForwardPress < DOUBLE_TAP_MS) st.sprinting = true
    st.lastForwardPress = now
  })

  noa.on('tick', (dt) => { speedModesTick(ctx, dt) })

  return {
    isSprinting: () => st.sprinting,
    // A hit's knockback: the air ticks carry the launch, so it has to be the launch.
    knock(vx, vz) { st.launch[0] = vx; st.launch[1] = vz; st.sinceJump = Infinity },
    flight,
    blockMoves,
    ...installMovementFeedback(noa),
  }
}

// Footstep and landing events. Steps are distance-based like Minecraft: one per 1/0.6 blocks.
// Landing reports impact speed; survival.js owns fall distance.
const STEP_DISTANCE = 1 / 0.6

function installMovementFeedback(noa) {
  const footstep = createEmitter()
  const land = createEmitter()

  const player = noa.playerEntity
  let travelled = STEP_DISTANCE // fire on the first step out of spawn, not 1.6 blocks in
  let lastX = null, lastZ = null
  let wasOnGround = true
  let fallSpeed = 0

  const groundBlock = (pos) =>
    noa.getBlock(Math.floor(pos[0]), Math.floor(pos[1] - 0.1), Math.floor(pos[2]))

  noa.on('tick', () => {
    const body = noa.ents.getPhysics(player).body
    const pos = noa.ents.getPositionData(player).position
    const onGround = body.atRestY() < 0

    if (!onGround) {
      fallSpeed = Math.max(0, -body.velocity[1])
    }

    if (onGround && !wasOnGround) {
      land.emit({ position: [pos[0], pos[1], pos[2]], blockId: groundBlock(pos), speed: fallSpeed })
      travelled = 0
      fallSpeed = 0
    }
    wasOnGround = onGround

    if (lastX !== null && onGround) {
      const dx = pos[0] - lastX
      const dz = pos[2] - lastZ
      travelled += Math.sqrt(dx * dx + dz * dz)
      if (travelled >= STEP_DISTANCE) {
        travelled = 0
        const blockId = groundBlock(pos)
        if (blockId) footstep.emit({ position: [pos[0], pos[1], pos[2]], blockId })
      }
    }
    lastX = pos[0]
    lastZ = pos[2]
  })

  return {
    onFootstep: footstep.on,
    /** @param fn ({ position, blockId, speed }) => void, speed in blocks/sec downward. */
    onLand: land.on,
  }
}

/**
 * Player.updatePlayerPose. Falls back to crouching, then crawling (swimming pose) when 1.8 does not fit.
 * Both the position data and the physics body hold the size; only the top moves.
 */
const POSE_HEIGHT = {
  standing: MC.PLAYER_HEIGHT, crouching: MC.SNEAK_HEIGHT, swimming: MC.SWIM_HEIGHT,
}
function desiredPose(shiftHeld) {
  if (live.swimming) return 'swimming'
  return shiftHeld ? 'crouching' : 'standing'
}

function choosePose(fits, shiftHeld) {
  if (!fits(MC.SWIM_HEIGHT)) return live.pose
  const desired = desiredPose(shiftHeld)
  if (fits(POSE_HEIGHT[desired])) return desired
  return fits(MC.SNEAK_HEIGHT) ? 'crouching' : 'swimming'
}

function updatePose(noa, shiftHeld) {
  const player = noa.playerEntity
  const { body } = noa.ents.getPhysics(player)
  live.pose = choosePose((h) => bodyFitsHeight(noa, body, h), shiftHeld)
  live.crouching = live.pose === 'crouching'

  const height = POSE_HEIGHT[live.pose]
  if (noa.ents.getPositionData(player).height !== height || Math.abs(body.aabb.vec[1] - height) > 1e-6) {
    noa.ents.setEntitySize(player, MC.PLAYER_WIDTH, height, MC.PLAYER_WIDTH)
    body.aabb.vec[1] = height
    body.aabb.max[1] = body.aabb.base[1] + height
  }
  return live.crouching
}

// Sneak edge protection restores position per axis (a queued force would otherwise creep you off), so you can
// still slide along the rim.

const FOOT_PROBE = 0.1

let safeX = null
let safeZ = null

function preventWalkingOffEdge(noa) {
  const player = noa.playerEntity
  const body = noa.ents.getPhysics(player).body

  if (body.atRestY() >= 0) {
    safeX = safeZ = null
    return
  }

  const dat = noa.ents.getPositionData(player)
  const [x, y, z] = dat.position
  const half = dat.width / 2
  const below = Math.floor(y - FOOT_PROBE)

  // Any part of the box over solid ground counts, as Entity.maybeBackOffFromEdge does; bridging depends on it.
  const grounded = (px, pz) => {
    for (const dx of [-half, half]) {
      for (const dz of [-half, half]) {
        if (noa.getBlock(Math.floor(px + dx), below, Math.floor(pz + dz)) !== 0) return true
      }
    }
    return false
  }

  if (grounded(x, z)) {
    safeX = x
    safeZ = z
    return
  }

  const xIsSafe = safeX !== null && grounded(safeX, z)
  const zIsSafe = safeZ !== null && grounded(x, safeZ)

  let nx = x
  let nz = z
  if (xIsSafe) {
    nx = safeX
    body.velocity[0] = 0
  } else if (zIsSafe) {
    nz = safeZ
    body.velocity[2] = 0
  } else {
    if (safeX !== null) { nx = safeX; body.velocity[0] = 0 }
    if (safeZ !== null) { nz = safeZ; body.velocity[2] = 0 }
  }

  if (nx !== x || nz !== z) noa.ents.setPosition(player, [nx, y, nz])
}

