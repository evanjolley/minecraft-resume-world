import { MC, settlingSpeed, currentEyeHeight } from './physics.js'
// FLUID_FLOW rows describe what a flow level means; ids still arrive via setIds/installFluids.
import { FLUID_FLOW } from './blocks.js'
import { installFluidGeometry, cornerHeight, flowVector, ownHeight } from './fluidGeometry.js'
import { entityBox, everyBody } from './entityBox.js'

/*
 * Water and lava: sensing, movement and effects.
 * noa's per-block fluidDensity/viscosity are dead in 0.33; buoyancy reads the engine-global fluidDensity
 * and drag the engine-global fluidDrag or the per-body override. noa has no swimming, drowning or burning.
 * Minecraft (LivingEntity.travel, per tick): water -0.005 down with 0.8 retention, lava -0.02 with 0.5,
 * climb +0.04 in both. Accelerations convert by x400 to b/s^2. Retentions do not convert, because noa's
 * drag is linear, so drag is fitted to Minecraft's terminal sink speeds (water 0.5 b/s, lava 0.8 b/s);
 * the climb (3.5, 0.8 b/s) and sneak sink (4.5, 2.4 b/s) then match to the digit. Do not retune drag.
 * The entry plunge decay is corrected separately in sinkTransient. Minecraft's in-fluid test is binary, so
 * noa's ratioInFluid buoyancy is topped back up while the feet are wet (otherwise jump floats you 0.96 under
 * the surface). Horizontal swim is 2.0 b/s. Not reproduced: sprint-swimming, enchantments, potions, currents.
 * The global density is set as you cross fluids, see setFluid.
 */

// Per fluid: down is Minecraft's net downward acceleration in it; drag is noa's linear coefficient
// derived from the terminal speed.
const TUNING = {
  water: {
    down: MC.WATER_GRAVITY,
    sink: MC.WATER_SINK_SPEED,
    forward: MC.SWIM_SPEED,
    retain: MC.WATER_RETENTION,
  },
  lava: {
    down: MC.LAVA_GRAVITY,
    sink: MC.LAVA_SINK_SPEED,
    forward: MC.LAVA_SPEED,
    retain: MC.LAVA_RETENTION,
  },
}

/**
 * Fluid sensing and movement. Separate from installFluidEffects because physics.js needs the sensor
 * before survival.js exists.
 *
 * @param noa
 * @param move  noa's movement component state, for responsiveness (see maxSpeed).
 */
export function createFluids(noa, move) {
  const player = noa.playerEntity
  const body = () => noa.ents.getPhysics(player).body

  // Read from the body so buoyancy follows noa's own player box.
  const box = body().aabb
  const volume = box.vec[0] * box.vec[1] * box.vec[2]
  const mass = body().mass

  // noa buoyancy is -g * density * volume, so density = (g*gravMult - net) * mass / (g * volume).
  const densityFor = (net) => ((MC.GRAVITY - net) * mass) / (MC.GRAVITY * volume)

  // voxel-physics-engine integrates v = (v + a*dt) * (1 - drag*dt/mass), so terminal is a/drag - a*dt/mass
  // and drag = a / (v + a*dt/mass). Mass-dependent through the a*dt/m term.
  const dt = 1 / noa.tickRate
  const dragFor = (accel, terminal, m = mass) => accel / (terminal + (accel * dt) / m)

  // id -> fluid key, handed in from main.js. Empty during boot, which reads as not in a fluid.
  let byId = new Map()
  // Every flow level maps to its fluid, or flowing water would be a hole you fall through.
  let sourceIds = {}
  // id -> the whole FLUID_FLOW row, for depth.
  let metaById = new Map()
  const setIds = (ids) => {
    byId = new Map(FLUID_FLOW.map(f => [ids[f.key], f.fluid]))
    metaById = new Map(FLUID_FLOW.map(f => [ids[f.key], f]))
    // Source ids kept separately: byId has many ids per fluid and inverting it picks the last.
    sourceIds = Object.fromEntries(
      FLUID_FLOW.filter(f => f.level === 0 && !f.falling).map(f => [f.fluid, ids[f.key]]))
  }

  const fluidAt = (x, y, z) =>
    byId.get(noa.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))) ?? null

  let atFeet = null
  let atEyes = null

  // Feet and eyes are separate questions (in the fluid vs isEyeInFluid). The feet test scans every column
  // the box covers, at one y, deflated by 0.001 like Entity.updateFluidHeightAndDoFluidPushing.
  /*
   * Takes any entity. The box comes from entityBox.js because body.aabb is in noa's local (floating origin)
   * frame while noa.getBlock takes global coordinates.
   */
  // Vanilla FlowingFluid.getHeight, one cell at a time, not the renderer's averaged corner height.
  // A cell with the same fluid above it is full.
  const cellHeight = (meta, x, y, z) =>
    byId.get(noa.getBlock(x, y + 1, z)) === meta.fluid ? 1 : ownHeight(meta)

  // Fluid and height in one scan. height is how far the surface stands above the box bottom
  // (Entity.updateFluidHeightAndDoFluidPushing). A puddle under the feet still reports the fluid, unlike vanilla.
  const feetFluidSample = (box) => {
    if (!box) return NOT_IN_FLUID
    const y = Math.floor(box.min[1] + BOX_EPSILON)
    const x1 = Math.floor(box.max[0] - BOX_EPSILON)
    const z1 = Math.floor(box.max[2] - BOX_EPSILON)
    let fluid = null
    let height = 0
    for (let x = Math.floor(box.min[0] + BOX_EPSILON); x <= x1; x++) {
      for (let z = Math.floor(box.min[2] + BOX_EPSILON); z <= z1; z++) {
        const meta = metaById.get(noa.getBlock(x, y, z))
        if (!meta) continue
        // First fluid found wins; only cells of that fluid raise the height.
        if (!fluid) fluid = meta.fluid
        if (meta.fluid !== fluid) continue
        height = Math.max(height, y + cellHeight(meta, x, y, z) - box.min[1])
      }
    }
    return fluid ? { fluid, height } : NOT_IN_FLUID
  }

  const feetFluid = (box) => feetFluidSample(box).fluid

  // Jump gate: in deep enough fluid vanilla uses jumpInLiquid instead of the ground jump, never both.
  // Clears state.jumping rather than borrowing jumpImpulse. Runs as an entity-less component at order 25,
  // between receivesInputs (20) and movement (30), because the tick event is a frame late.
  noa.ents.createComponent({
    name: 'fluidJumpGate',
    order: 25,
    state: {},
    system: () => {
      for (const state of noa.ents.getStatesList(noa.ents.names.movement)) {
        if (!state.jumping) continue
        const { height } = feetFluidSample(entityBox(noa, state.__id))
        if (height > MC.FLUID_JUMP_THRESHOLD) state.jumping = false
      }
    },
  })

  const sample = () => {
    const p = noa.ents.getPositionData(player).position
    // The pose's eye, not a fixed 1.62.
    atEyes = fluidAt(p[0], p[1] + currentEyeHeight(), p[2])
    atFeet = feetFluid(entityBox(noa, player))
  }

  /*
   * The density is global in voxel-physics-engine, so every body shares the player's buoyancy.
   * Drag is per-body (body.fluidDrag), set for every body so NPCs do not keep the 0.4 default.
   */

  // -1 is voxel-physics-engine's 'use the default' sentinel; restore it or water drag follows you onto land.
  const tuneDrag = (b, feet) => {
    const t = feet && TUNING[feet]
    b.fluidDrag = t ? dragFor(t.down, t.sink, b.mass) : -1
  }

  const applyTuning = (b) => {
    tuneDrag(b, atFeet)
    const t = atFeet && TUNING[atFeet]
    if (!t) {
      /*
       * Reset the global density: noa samples inFluid at the box min corner, so it can disagree with atFeet
       * for a frame at a shoreline.
       */
      noa.physics.fluidDensity = 0
      return
    }
    // A flying player has no weight to cancel, so buoyancy would launch them.
    noa.physics.fluidDensity = b.gravityMultiplier === 0 ? 0 : densityFor(t.down)
  }

  /**
   * Drag for every non-player body. No bookkeeping: each tick writes one of two answers. The player is done
   * by applyTuning, the only writer of the global density.
   */
  const tuneOthers = () => {
    for (const id of everyBody(noa)) {
      if (id === player) continue
      const b = noa.ents.getPhysics(id)?.body
      if (b) tuneDrag(b, feetFluid(entityBox(noa, id)))
    }
  }

  // Both models decay geometrically in the excess over terminal, so one ratio converts noa's decay to
  // Minecraft's. retain^(20*dt) resamples the 20 Hz retention.
  const sinkTransient = (t, b) => {
    // Use the retention noa actually applied; it fades drag with 1 - (1-ratio)^2 when partly submerged.
    const used = b.inFluid
      ? dragFor(t.down, t.sink) * (1 - (1 - b.ratioInFluid) ** 2)
      : (b.airDrag >= 0 ? b.airDrag : noa.physics.airDrag)
    return Math.min(1, t.retain ** (20 * dt) / Math.max(1 - (used * dt) / mass, 1e-6))
  }

  noa.on('tick', () => {
    sample()
    const b = body()
    applyTuning(b)
    // Before the player's early return below.
    tuneOthers()

    const t = atFeet && TUNING[atFeet]
    if (!t || b.gravityMultiplier === 0) return

    /*
     * Buoyancy top-up of (G - down) * (1 - ratio), using noa's own ratioInFluid so the terms cancel. Crouching
     * displaces less, but the density is global and shared, so the top-up happens here.
     */
    // Not gated on noa's inFluid, which lags one tick on entry.
    const [w, h, d] = b.aabb.vec
    const share = b.inFluid ? b.ratioInFluid * (w * h * d) / volume : 0
    if (share < 1) {
      b.applyForce([0, (MC.GRAVITY - t.down) * (1 - share) * mass, 0])
    }

    // jumpInLiquid +0.04 and goDownInWater -0.04, separate ifs so holding both cancels. Forces, not impulses,
    // so the rate is frame-rate independent.
    const S = noa.inputs.state
    if (S.jump) b.applyForce([0, MC.SWIM_UP_ACCEL * mass, 0])
    if (S.sneak) b.applyForce([0, -MC.SINK_DOWN_ACCEL * mass, 0])

    // Plunge correction only while passively sinking faster than terminal; its fixed point is the passive terminal.
    if (!S.jump && !S.sneak && b.velocity[1] < -t.sink) {
      b.velocity[1] = -t.sink + (b.velocity[1] + t.sink) * sinkTransient(t, b)
    }
  })

  return {
    setIds,

    get ids() { return { ...sourceIds } },

    get feet() { return atFeet },
    get eyes() { return atEyes },
    at: fluidAt,

    // Horizontal speed cap, inflated: movement force and fluid drag balance at
    // maxSpeed * responsiveness / (responsiveness + drag).
    maxSpeed() {
      const t = atFeet && TUNING[atFeet]
      if (!t) return null
      return settlingSpeed(
        t.forward, move.responsiveness, dragFor(t.down, t.sink), dt, mass)
    },
  }
}

// Vanilla's 0.001 deflation; the position is the box bottom.
const BOX_EPSILON = 0.001

// Shared and frozen; the common case on every body every tick.
const NOT_IN_FLUID = Object.freeze({ fluid: null, height: 0 })

// Drowning, burning and fall-damage cancel, all through survival.js, which owns the gates.
function installFluidEffects(noa, { fluids, survival }) {
  noa.on('tick', (dt) => {
    const secs = dt / 1000

    // Only water drains air (isEyeInFluid(WATER)).
    survival.breathe(secs, fluids.eyes === 'water')

    if (fluids.feet === 'water') {
      // Water resets fall distance every tick, so it cancels fall damage. Lava halves it in vanilla; not
      // reproduced because survival.js tracks peak height.
      survival.clearFallTracking()
      survival.extinguish()
    }

    if (fluids.feet === 'lava') {
      // Entity.lavaHurt: 4 damage every 10 ticks (half the invulnerability window), plus fire.
      survival.lavaBurn(secs)
    }
  })
}

// Water and lava are static; flow simulation was cut (docs/CUT-FEATURES.md).
export function installFluids(noa, { blockIds, fluids, survival }) {
  fluids.setIds(blockIds)
  installFluidEffects(noa, { fluids, survival })
  const metaById = new Map(FLUID_FLOW.map(f => [blockIds[f.key], f]))
  const solidity = noa.registry.getBlockSolidity
  const world = {
    fluidAt: (x, y, z) => metaById.get(noa.getBlock(x, y, z)) || null,
    isSolid: (x, y, z) => !!solidity(noa.getBlock(x, y, z)),
  }
  const flow = {
    metaOf: (id) => metaById.get(id) ?? null,
    world,
    heightAt: (x, y, z) => {
      const m = world.fluidAt(x, y, z)
      return m ? ownHeight(m) : 0
    },
    cornerHeightAt: (x, y, z) => {
      const m = world.fluidAt(x, y, z)
      return m ? cornerHeight(world, m.fluid, x, y, z) : 0
    },
    flowVectorAt: (x, y, z) => flowVector(world, x, y, z),
    geometry: installFluidGeometry(noa, world),
  }
  fluids.flow = flow
  return flow
}
