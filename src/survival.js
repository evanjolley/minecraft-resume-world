import { MC } from './physics.js'
import { blockMovement, blockUnder } from './blockMovement.js'
import { createEmitter } from './emitter.js'

// Health and hunger are in half units, as in Minecraft: 20 health = 10 hearts.

export const MAX_HEALTH = 20
export const MAX_FOOD = 20

// Off so a visitor reading a plot never starves.
const HUNGER_DRAIN_ENABLED = false

// @param rules  gamemode/game-rule gates, answered by authority.js.
export function createSurvival(noa, {
  allowDamage = () => true,
  allowRegen = () => true,
  damageReduction = (amount) => amount,
} = {}) {
  const state = {
    health: MAX_HEALTH,
    food: MAX_FOOD,
    saturation: 5,
    xpLevel: 0,
    xpProgress: 0,
    dead: false,
    // Air in ticks, Minecraft's unit: 300 max, -1 a tick submerged, +4 back. The HUD divides by 30.
    air: MC.AIR_TICKS,
    burning: false,
  }

  Object.defineProperty(state, 'maxHealth', {
    get: () => MAX_HEALTH,
    enumerable: true,
  })

  const listeners = new Set()
  const changed = () => listeners.forEach(fn => fn(state))
  state.onChange = fn => { listeners.add(fn); fn(state); return () => listeners.delete(fn) }

  const player = noa.playerEntity
  const body = () => noa.ents.getPhysics(player).body

  // Hurt and death events, separate from onChange so listeners need not diff health.
  const hurt = createEmitter()
  const died = createEmitter()
  state.onHurt = hurt.on
  state.onDeath = died.on

  // @param detail  extra facts about this hit (fall distance for the death message), merged into both events.
  state.damage = (amount, cause = 'generic', detail = null) => {
    if (state.dead || amount <= 0) return
    // The one gate for invulnerability and the fallDamage rule.
    if (!allowDamage(cause)) return
    amount = damageReduction(amount, cause)
    if (amount <= 0) return
    state.health = Math.max(0, state.health - amount)
    if (state.health === 0) state.dead = true
    changed()
    hurt.emit({ amount, health: state.health, cause, ...detail })
    if (state.dead) died.emit({ cause, ...detail })
  }

  state.heal = (amount) => {
    if (state.dead) return
    state.health = Math.min(state.maxHealth, state.health + amount)
    changed()
  }

  // FoodData.eat, 1.21: nutrition capped at 20, saturation capped at the new food level.
  state.eat = (nutrition, saturation) => {
    state.food = Math.min(MAX_FOOD, state.food + nutrition)
    state.saturation = Math.min(state.food, state.saturation + saturation)
    changed()
  }

  // Reset with the rest: vanilla gives a respawned player a new FoodData.
  let regenTimer = 0
  let drainTimer = 0

  state.reset = () => {
    regenTimer = 0
    drainTimer = 0
    state.health = MAX_HEALTH
    state.food = MAX_FOOD
    state.saturation = 5
    state.dead = false
    airTicks = MC.AIR_TICKS
    state.air = MC.AIR_TICKS
    state.extinguish()
    changed()
  }

  // Fall damage: ceil(distance - 3) from the peak since last ground contact (LivingEntity.calculateFallDamage, 1.21).
  // The peak resets on touching ground, not on jumping.
  let peakY = null

  noa.on('tick', () => {
    const y = noa.ents.getPositionData(player).position[1]
    const onGround = body().atRestY() < 0

    if (onGround) {
      if (peakY !== null) {
        const fallen = peakY - y
        // Jump Boost raises the safe distance a block per level. Block.fallOn: hay and honey take 80% off, slime all unless sneaking.
        const pos = noa.ents.getPositionData(player).position
        const landedOn = blockMovement(blockUnder(noa, pos))
        let mult = landedOn?.fallDamage ?? 1
        if (landedOn?.bounce && noa.inputs.state.sneak) mult = 1
        const excess = Math.ceil((fallen - MC.FALL_SAFE_BLOCKS) * mult - 1e-9)
        // fallDistance picks vanilla's death message (over five blocks is 'fell from a high place').
        if (excess > 0) state.damage(excess, 'fall', { fallDistance: fallen })
        peakY = null
      }
    } else if (body().mcFallReset) {
      peakY = y
    } else {
      peakY = peakY === null ? y : Math.max(peakY, y)
    }
  })

  // Void death bypasses damage() (vanilla's out-of-world source ignores invulnerability) but still fires the death event.
  state.onVoidFall = () => {
    if (state.dead) return
    state.health = 0
    state.dead = true
    peakY = null
    changed()
    hurt.emit({ amount: MAX_HEALTH, health: 0, cause: 'void' })
    died.emit({ cause: 'void' })
  }

  // Otherwise the respawn takes fall damage for the drop already died from.
  state.clearFallTracking = () => { peakY = null }

  // /kill bypasses the gate: vanilla's kills a creative player too.
  state.kill = () => {
    if (state.dead) return
    state.health = 0
    state.dead = true
    peakY = null
    changed()
    hurt.emit({ amount: MAX_HEALTH, health: 0, cause: 'command' })
    died.emit({ cause: 'command' })
  }

  // Breath, drowning and burning are driven by fluids.js, so there is one answer to 'am I in water'.

  // Goes negative: the 20 ticks below zero are the grace before the first hit.
  let airTicks = MC.AIR_TICKS

  // @param secs        elapsed time
  // @param submerged   whether the EYES are in water (vanilla isEyeInFluid).
  state.breathe = (secs, submerged) => {
    if (state.dead) return
    const ticks = secs * MC.TICKS_PER_SECOND
    const before = airTicks

    // Water Breathing freezes the drain; it does not refill.

    if (!submerged) {
      if (airTicks >= MC.AIR_TICKS) return
      airTicks = Math.min(MC.AIR_TICKS, airTicks + ticks * MC.AIR_REFILL_PER_TICK)
    } else {
      airTicks -= ticks
      // Vanilla hurts at -20 and resets to 0, so drowning is one hit a second.
      if (airTicks <= -MC.DROWN_GRACE_TICKS) {
        airTicks = 0
        state.damage(MC.DROWN_DAMAGE, 'drown')
      }
    }

    state.air = Math.max(0, Math.round(airTicks))
    if (before !== airTicks) changed()
  }

  // Fire in seconds remaining, with a separate interval timer, because noa's dt varies.
  let fireSeconds = 0
  let fireTimer = 0
  let lavaTimer = 0

  state.ignite = (seconds) => {
    if (state.dead) return
    // Fire Resistance stops ignition itself, not just the damage.
    if (seconds <= fireSeconds) return
    fireSeconds = seconds
    state.burning = true
    changed()
  }

  state.extinguish = () => {
    fireSeconds = 0
    fireTimer = 0
    lavaTimer = 0
    if (state.burning) { state.burning = false; changed() }
  }

  state.lavaBurn = (secs) => {
    if (state.dead) return
    state.ignite(MC.BURN_SECONDS)
    // Vanilla suppresses fire damage while in lava.
    fireTimer = 0

    lavaTimer -= secs
    if (lavaTimer <= 0) {
      lavaTimer = MC.LAVA_DAMAGE_INTERVAL
      state.damage(MC.LAVA_DAMAGE, 'lava')
    }
  }

  noa.on('tick', (dt) => {
    if (state.dead || fireSeconds <= 0) return
    const secs = dt / 1000
    fireSeconds -= secs
    fireTimer += secs
    if (fireTimer >= MC.FIRE_INTERVAL) {
      fireTimer -= MC.FIRE_INTERVAL
      state.damage(MC.FIRE_DAMAGE, 'onFire')
    }
    if (fireSeconds <= 0) state.extinguish()
  })

  // Regenerate at food >= 18, starve at 0. Exhaustion simplified to a flat drain.

  noa.on('tick', (dt) => {
    if (state.dead) return
    const secs = dt / 1000

    if (HUNGER_DRAIN_ENABLED) {
      drainTimer += secs
      if (drainTimer > 30) {
        drainTimer = 0
        if (state.food > 0) { state.food--; changed() }
      }
      if (state.food === 0) {
        regenTimer += secs
        if (regenTimer > 4) { regenTimer = 0; state.damage(1, 'starve') }
        return
      }
    }

    if (state.food >= 18 && state.health < state.maxHealth && allowRegen()) {
      regenTimer += secs
      if (regenTimer > 4) { regenTimer = 0; state.heal(1) }
    }
  })

  return state
}
