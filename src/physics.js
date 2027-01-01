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

let crouching = false
export const isCrouching = () => crouching

// `swimming` is Entity.isSwimming; `pose` is what the box and eye are (crawl shares Pose.SWIMMING).
let swimming = false
let pose = 'standing'
let swimAmount = 0
let eyeNow = 1.62
export const playerPose = () => pose
export const isSwimming = () => swimming
export const isCrawling = () => pose === 'swimming' && !inWaterNow
let inWaterNow = false
export const isPlayerInWater = () => inWaterNow
export const getSwimAmount = () => swimAmount
export const currentEyeHeight = () => eyeNow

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

function createBlockMoves(noa, move, drive) {
  const player = noa.playerEntity
  let wasAirborne = false
  let lastVy = 0
  let climbing = false
  let stuck = false

  const feetBlock = (p) => noa.getBlock(Math.floor(p[0]), Math.floor(p[1] + 1e-3), Math.floor(p[2]))

  function tick(body, secs, S, sneaking, inFluid) {
    const dat = noa.ents.getPositionData(player)
    const p = dat.position
    const g = MC.GRAVITY * body.gravityMultiplier * secs
    const grounded = body.atRestY() < 0
    let ownsHorizontal = false
    let resetFall = false

    climbing = !!blockMovement(feetBlock(p))?.climbable
    if (climbing) {
      body._impulses[1] = 0
      body.velocity[0] = Math.max(-CLIMB_SIDE, Math.min(CLIMB_SIDE, body.velocity[0]))
      body.velocity[2] = Math.max(-CLIMB_SIDE, Math.min(CLIMB_SIDE, body.velocity[2]))
      const vy = body.velocity[1]
      const pushing = (body.resting[0] !== 0 || body.resting[2] !== 0) && move.running
      let target = null
      if (pushing || S.jump) target = CLIMB_UP
      else if (sneaking && vy - g < 0) target = 0
      else if (vy - g < -CLIMB_DOWN) target = -CLIMB_DOWN
      if (target !== null && !(grounded && target <= 0)) body.velocity[1] = target + g
      resetFall = true
    }

    let stuckIn = null
    for (const id of blocksInside(noa, p, dat.width, dat.height)) {
      const m = blockMovement(id)?.stuckIn
      if (m) { stuckIn = m; break }
    }
    stuck = !!stuckIn
    if (stuckIn) {
      body._impulses[1] = 0
      // Vanilla zeroes velocity each tick, so movement is one tick of input accel and gravity times the multiplier.
      const share = GROUND_ACCEL_SHARE * (grounded && !inFluid ? 1 : MC.AIR_CONTROL)
      drive.horizontal(body, secs, 0, move.maxSpeed * share * stuckIn[0])
      ownsHorizontal = true
      if (!grounded) body.velocity[1] = -0.08 * 0.98 * stuckIn[1] * MC.TICKS_PER_SECOND + g
      resetFall = true
    }

    // Honey slide (HoneyBlock.isSlidingDown). Checked one tick of gravity ahead so a held -1 b/s keeps sliding.
    if (!grounded && !climbing && !stuck && body.velocity[1] - g < -0.08 * 20) {
      const wide = blocksInside(noa, p, dat.width + 0.05, Math.min(dat.height, 0.9))
      let slide = false
      for (const id of wide) if (blockMovement(id)?.slide) { slide = true; break }
      if (slide) {
        const vy = body.velocity[1]
        if (vy < -0.13 * 20) {
          const k = -HONEY_SLIDE / vy
          body.velocity[0] *= k
          body.velocity[2] *= k
        }
        body.velocity[1] = -HONEY_SLIDE + g
        resetFall = true
      }
    }

    if (grounded && wasAirborne && !sneaking && lastVy < -1) {
      if (blockMovement(blockUnder(noa, p))?.bounce) body.velocity[1] = -lastVy
    }

    wasAirborne = !grounded
    lastVy = body.velocity[1]
    body.mcFallReset = resetFall
    return { ownsHorizontal }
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

  noa.inputs.down.on('jump', () => {
    if (!mayFly || alwaysFlying) return
    const now = performance.now()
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

export function installSpeedModes(noa, move, survival, fluids = null) {
  noa.inputs.bind('sprint', 'ControlLeft')
  noa.inputs.bind('sneak', 'ShiftLeft')

  const camera = noa.rendering.camera
  let baseFov = ((settings.get('fov') ?? BASE_FOV_DEG) * Math.PI) / 180
  camera.fov = baseFov
  settings.onChange((k, v) => { if (k === 'fov') baseFov = (v * Math.PI) / 180 })

  const drive = createDrive(noa, move)
  const flight = createFlight(noa, move, drive)
  const blockMoves = createBlockMoves(noa, move, drive)

  let sprinting = false
  let lastForwardPress = -Infinity
  let airTime = 0
  const launch = [0, 0]
  const boostNow = [0, 0]
  let prevAirborne = false
  let fromGround = true
  let sinceJump = Infinity
  const landing = createLanding()
  const lastPos = [0, 0, 0]
  const MAX_LANDING_SPEED = 2 * SPRINT_JUMP_LAUNCH
  const landingSpeed = (dt) => {
    const p = noa.ents.getPositionData(noa.playerEntity).position
    const secs = dt / 1000
    const vx = (p[0] - lastPos[0]) / secs, vz = (p[2] - lastPos[2]) / secs
    return Math.hypot(vx, vz) > MAX_LANDING_SPEED ? null : [vx, vz]
  }

  const follow = noa.ents.getState(noa.camera.cameraTarget, 'followsEntity')
  let eyeHeight = MC.EYE_HEIGHT

  noa.inputs.down.on('forward', () => {
    const now = performance.now()
    if (now - lastForwardPress < DOUBLE_TAP_MS) sprinting = true
    lastForwardPress = now
  })

  noa.on('tick', (dt) => {
    const S = noa.inputs.state
    const forward = S.forward

    // Shift descends while flying. `sneaking` is the pose and holds under a low ceiling; edge protection asks
    // about the key (Player.isStayingOnGroundSurface).
    const shiftHeld = S.sneak && !flight.flying
    inWaterNow = fluids?.feet === 'water'
    const underWater = fluids?.eyes === 'water'

    if (S.sprint && forward) sprinting = true

    if (!forward) sprinting = false
    if (crouching) sprinting = false
    if (survival && survival.food <= 6 && !flight.flying) sprinting = false
    if (!flight.flying) {
      if (swimming ? !inWaterNow : inWaterNow && !underWater) sprinting = false
      if (pose === 'swimming' && !inWaterNow) sprinting = false
    }
    // Player.updateSwimming: starting needs eyes under; keeping only needs water.
    swimming = !flight.flying && sprinting &&
      (swimming ? inWaterNow : inWaterNow && underWater)
    const sneaking = updatePose(noa, shiftHeld)
    const crawling = pose === 'swimming' && !inWaterNow
    {
      const ticks = (dt / 1000) * MC.TICKS_PER_SECOND
      const step = MC.SWIM_AMOUNT_STEP * ticks
      swimAmount = pose === 'swimming'
        ? Math.min(1, swimAmount + step) : Math.max(0, swimAmount - step)
    }

    // In a fluid, travel's fluid branch replaces ground movement; maxSpeed() is pre-compensated for fluid drag.
    const swim = flight.flying ? null : fluids?.maxSpeed() ?? null

    // No air-control penalty underwater, or moveForce * 0.2 caps swimming at 1.73 b/s.
    if (!flight.flying) move.airMoveMult = swim !== null ? 1 : MC.AIR_CONTROL

    const flySpeed = sprinting ? MC.FLY_SPRINT_SPEED : MC.FLY_SPEED
    move.maxSpeed = flight.flying
      ? flySpeed
      : swim !== null
        ? (sprinting && inWaterNow ? swim * (MC.SPRINT_SWIM_SPEED / MC.SWIM_SPEED) : swim)
      : sneaking || crawling ? MC.SNEAK_SPEED
      : sprinting ? MC.SPRINT_SPEED
      : MC.WALK_SPEED

    const gear = move.maxSpeed

    move.jumpImpulse = JUMP_IMPULSE
      * (blockMovement(blockUnder(noa, noa.ents.getPositionData(noa.playerEntity).position))?.jumpFactor ?? 1)

    const body = noa.ents.getPhysics(noa.playerEntity).body

    if (!flight.flying && swim === null) move.maxSpeed = landSpeed(noa, body, move, gear)

    // One owner of the horizontal per tick. flight.tick returns without driving if flight ended, so the ground
    // branch re-reads flight.flying. It gets the Speed/Slowness-scaled gear, since moveForce is 0 in flight.
    flight.tick(dt, S, flySpeed)

    // Vertical air drag, travelInAir's (vy - 0.08) * 0.98, gives terminal velocity 78.4 b/s.
    // Not while flying, in a fluid, or under Levitation. JUMP_IMPULSE is calibrated with this on.
    if (!flight.flying && swim === null && body.atRestY() >= 0) {
      const secs = dt / 1000
      const noaDrag = body.airDrag >= 0 ? body.airDrag : noa.physics.airDrag
      const already = Math.max(1 - (noaDrag * secs) / body.mass, 1e-3)
      body.velocity[1] *= MC.VERTICAL_AIR_RETENTION ** (secs * MC.TICKS_PER_SECOND) / already
    }

    const inBlock = flight.flying ? null
      : blockMoves.tick(body, dt / 1000, S, sneaking, swim !== null)

    // Non-default surfaces only; a lookup miss releases the takeover. Airborne and fluid are excluded.
    const surface = flight.flying || swim !== null || body.atRestY() >= 0
      ? null : drive.surface()
    if (inBlock?.ownsHorizontal) {
      // A cobweb drives the horizontal this tick (createBlockMoves).
    } else if (surface) {
      // SlimeBlock.stepOn scales horizontal velocity by 0.4 + |vy| * 0.2.
      const under = blockMovement(drive.under())
      const vyTick = Math.abs(body.velocity[1]) / MC.TICKS_PER_SECOND
      const stepOn = under?.stepOn && !sneaking && vyTick < 0.1 ? under.stepOn + vyTick * 0.2 : 1
      const { retain, speedMult } = surfaceModel({ ...surface, speedFactor: surface.speedFactor * stepOn })
      drive.horizontal(body, dt / 1000, retain, gear * speedMult)
    } else if (!flight.flying && swim === null && body.atRestY() >= 0) {
      // Airborne, vanilla's travelInAir: moved = stored + accel; stored = moved * friction, 0.546 on the launch tick
      // and 0.91 after. The first handler blends the rest of the 50 ms launch tick into noa's 33 ms step.
      const secs = dt / 1000
      const kGround = MC.AIR_FRICTION * MC.DEFAULT_FRICTION
      body._forces[0] = body._forces[2] = 0
      if (!fromGround) {
        // Left a fluid or a flight, not the ground: no launch tick to model.
      } else if (airTime === 0) {
        const a = Math.max(0, Math.min(1, (1 / MC.TICKS_PER_SECOND - secs) / secs))
        const k = a + (1 - a) * kGround
        body.velocity[0] = launch[0] * k
        body.velocity[2] = launch[1] * k
      }
      const share = sneaking ? 0.3 : 1
      const target = (sprinting ? AIR_SPRINT_TERMINAL : AIR_WALK_TERMINAL) * share
      if (fromGround && airTime > 0 && airTime < 1.5 * secs) {
        const acc = move.running ? target * (1 - MC.AIR_FRICTION) : 0
        body.velocity[0] = launch[0] * kGround + Math.sin(move.heading) * acc
        body.velocity[2] = launch[1] * kGround + Math.cos(move.heading) * acc
        drive.horizontal(body, secs, 1, 0)
      } else {
        drive.horizontal(body, secs, MC.AIR_FRICTION, target)
      }
      airTime += secs
    } else if (!flight.flying && swim === null && !S.jump && !inBlock?.ownsHorizontal && !blockMoves.climbing
        && (landing.active() || (prevAirborne && fromGround && landingSpeed(dt) !== null)) && !landing.done()) {
      // Just landed: vanilla's landing recurrence, unless jump is held (then the launch code handles the carry).
      const secs = dt / 1000
      if (!landing.active()) {
        const v = landingSpeed(dt)
        landing.start(v[0], v[1], secs)
      }
      const acc = move.running ? (gear * (1 - MC.AIR_FRICTION * MC.DEFAULT_FRICTION)) / MC.TICKS_PER_SECOND : 0
      const v = landing.step(secs, Math.sin(move.heading) * acc, Math.cos(move.heading) * acc)
      body.velocity[0] = v[0]
      body.velocity[2] = v[1]
      drive.horizontal(body, secs, 1, 0)
    } else if (!flight.flying) {
      drive.release()
    }
    const onPlainGround = !flight.flying && swim === null && body.atRestY() < 0 && !surface
    if (!onPlainGround || S.jump || landing.done()) {
      if (landing.active() && onPlainGround) drive.release()
      landing.stop()
    }
    if (flight.flying || swim !== null || body.atRestY() < 0) airTime = 0

    // Camera.tick: eyeHeight += (target - eyeHeight) * 0.5 a tick.
    const targetEye = pose === 'swimming' ? MC.SWIM_EYE_HEIGHT
      : sneaking ? MC.SNEAK_EYE_HEIGHT : MC.EYE_HEIGHT
    eyeHeight += (targetEye - eyeHeight) * (1 - 0.5 ** ((dt / 1000) * MC.TICKS_PER_SECOND))
    eyeNow = eyeHeight
    follow.offset[1] = eyeHeight

    // Swim pitch follows the look (Player.travel); the recurrence is solved and resampled to noa's tick.
    if (swimming && swim !== null) {
      const d = -Math.sin(noa.camera.pitch)
      const q = d < -0.2 ? 0.085 : 0.06
      const p = noa.ents.getPositionData(noa.playerEntity).position
      if (d <= 0 || S.jump || fluids.at?.(p[0], p[1] + 0.9, p[2]) === 'water') {
        const k = 1 - 0.8 * (1 - q)
        const target = (0.8 * q * d / k) * MC.TICKS_PER_SECOND
        body.velocity[1] += (target - body.velocity[1])
          * (1 - (1 - k) ** ((dt / 1000) * MC.TICKS_PER_SECOND))
        const secs = dt / 1000
        const used = body.inFluid
          ? (body.fluidDrag >= 0 ? body.fluidDrag : noa.physics.fluidDrag) * (1 - (1 - body.ratioInFluid) ** 2)
          : (body.airDrag >= 0 ? body.airDrag : noa.physics.airDrag)
        body.velocity[1] /= Math.max(1 - (used * secs) / body.mass, 1e-3)
      }
    }

    const targetFov = baseFov
      * (sprinting ? SPRINT_FOV_MULT : 1) * (flight.flying ? FLYING_FOV_MULT : 1)
    camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-(dt / 1000) * FOV_EASE_PER_SEC))

    // Sprint-jump boost on each jump start, so held space bunny-hops. Launch clamped to SPRINT_JUMP_LAUNCH
    // because noa's weak air drag lets slope hops compound.
    boostNow[0] = boostNow[1] = 0
    if (S.jump && sprinting && !flight.flying && swim === null && body.atRestY() < 0) {
      const h = noa.camera.heading
      body.velocity[0] += Math.sin(h) * MC.SPRINT_JUMP_BOOST
      body.velocity[2] += Math.cos(h) * MC.SPRINT_JUMP_BOOST
      boostNow[0] = Math.sin(h) * MC.SPRINT_JUMP_BOOST
      boostNow[1] = Math.cos(h) * MC.SPRINT_JUMP_BOOST

      const speed = Math.hypot(body.velocity[0], body.velocity[2])
      if (speed > SPRINT_JUMP_LAUNCH) {
        const k = SPRINT_JUMP_LAUNCH / speed
        body.velocity[0] *= k
        body.velocity[2] *= k
      }
    }

    if (shiftHeld) preventWalkingOffEdge(noa)

    const groundedNow = body.atRestY() < 0
    if (!flight.flying && swim === null && groundedNow) {
      if (S.jump) sinceJump = 0
      else sinceJump++
      if (sinceJump > 2) {
        launch[0] = body.velocity[0]
        launch[1] = body.velocity[2]
      } else if (sinceJump > 0) {
        body.velocity[0] = launch[0]
        body.velocity[2] = launch[1]
      } else if (sinceJump === 0) {
        // Jump tick is a ground tick: stored * friction (0.546, or 0.91 if just landed) plus one ground accel plus boost.
        const keep = prevAirborne ? MC.AIR_FRICTION : MC.AIR_FRICTION * MC.DEFAULT_FRICTION
        let gx = (body.velocity[0] - boostNow[0]) * keep
        let gz = (body.velocity[2] - boostNow[1]) * keep
        if (move.running) {
          const acc = GROUND_ACCEL_PER_SEC * (sneaking ? 0.3 : sprinting ? 1.3 : 1)
          gx += Math.sin(move.heading) * acc
          gz += Math.cos(move.heading) * acc
        }
        if (!prevAirborne) {
          const m = Math.hypot(gx, gz), cap = gear
          const raw = Math.hypot(body.velocity[0] - boostNow[0], body.velocity[2] - boostNow[1])
          const want = Math.min(cap, Math.max(m, raw))
          if (m > 0) { gx *= want / m; gz *= want / m }
        }
        launch[0] = gx + boostNow[0]
        launch[1] = gz + boostNow[1]
        const ls = Math.hypot(launch[0], launch[1])
        if (ls > SPRINT_JUMP_LAUNCH) {
          launch[0] *= SPRINT_JUMP_LAUNCH / ls
          launch[1] *= SPRINT_JUMP_LAUNCH / ls
        }
        // Move at the launch only when faster than the body's velocity (standing and short run-ups). Divided by noa's drag.
        if (Math.hypot(launch[0], launch[1]) > Math.hypot(body.velocity[0], body.velocity[2])) {
          const drag = body.airDrag >= 0 ? body.airDrag : noa.physics.airDrag
          const mult = Math.max(1 - (drag * dt / 1000) / body.mass, 1e-3)
          body.velocity[0] = launch[0] / mult
          body.velocity[2] = launch[1] / mult
          body._forces[0] = body._forces[2] = 0
        }
      }
    }
    if (!groundedNow) sinceJump = Infinity
    { const p = noa.ents.getPositionData(noa.playerEntity).position; lastPos[0] = p[0]; lastPos[1] = p[1]; lastPos[2] = p[2] }
    prevAirborne = !groundedNow && !flight.flying && swim === null
    if (flight.flying || swim !== null) fromGround = false
    else if (groundedNow) fromGround = true
  })

  return {
    isSprinting: () => sprinting,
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
function updatePose(noa, shiftHeld) {
  const player = noa.playerEntity
  const { body } = noa.ents.getPhysics(player)
  const fits = (h) => bodyFitsHeight(noa, body, h)
  if (fits(MC.SWIM_HEIGHT)) {
    const desired = swimming ? 'swimming' : shiftHeld ? 'crouching' : 'standing'
    pose = fits(POSE_HEIGHT[desired]) ? desired
      : fits(MC.SNEAK_HEIGHT) ? 'crouching' : 'swimming'
  }
  crouching = pose === 'crouching'

  const height = POSE_HEIGHT[pose]
  if (noa.ents.getPositionData(player).height !== height || Math.abs(body.aabb.vec[1] - height) > 1e-6) {
    noa.ents.setEntitySize(player, MC.PLAYER_WIDTH, height, MC.PLAYER_WIDTH)
    body.aabb.vec[1] = height
    body.aabb.max[1] = body.aabb.base[1] + height
  }
  return crouching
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

