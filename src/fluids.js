import { MC, settlingSpeed, currentEyeHeight } from './physics.js'
/*
 * The one thing this file imports from the block table, and it is not the
 * table: FLUID_FLOW is sixteen rows of {key, fluid, level, falling} saying
 * what a flow level MEANS. The ids still arrive from main.js through
 * setIds/installFluids, the way the note above byId insists -- a level is a
 * shape, an id is a registration, and only the second one is blocks.js's
 * business to hand over.
 */
import { FLUID_FLOW } from './blocks.js'
import { installFluidGeometry, cornerHeight, flowVector, ownHeight } from './fluidGeometry.js'
import { entityBox, everyBody } from './entityBox.js'

/*
 * Water and lava: being in one, moving through one, and what each does to you.
 *
 * WHAT NOA GIVES YOU, AND WHAT IT DOES NOT. Worth knowing before touching any
 * of this, because the gap is larger than the docs suggest.
 *
 * Free:
 *   - `fluid: true` on a block registration flips solid and opaque off, so you
 *     fall into water instead of standing on it, and the crosshair raycast
 *     (blocks.js's blockTargetIdCheck) skips it so you cannot mine or place it.
 *   - voxel-physics-engine's applyFluidForces runs every step, works out how
 *     much of the player's box is under the surface, and applies an Archimedes
 *     force plus a heavier drag. `body.inFluid` and `body.ratioInFluid` are the
 *     result and are correct.
 *   - `body.fluidDrag` is a PER-BODY override of that drag. Genuinely useful.
 *
 * Not free, and this is the trap:
 *   - `fluidDensity` and `viscosity` on a block registration are DEAD in noa
 *     0.33. registry.js stores them in blockProps and nothing reads them back.
 *     applyFluidForces uses the engine-global `self.fluidDensity`; the drag
 *     term uses the engine-global `self.fluidDrag` or the per-body override.
 *     So the engine has no idea that lava is thicker than water, and the only
 *     way to tell it is to change the global as you swim between them -- which
 *     is what setFluid() below does, and why it is commented as global.
 *   - There is no swimming. Nothing converts "jump is held" into upward motion
 *     while off the ground, so the climb is applied here as a force.
 *   - There is no drowning, no burning, and no fall-damage cancel.
 *
 * ------------------------------------------------------------------
 * MINECRAFT'S NUMBERS, and how they map onto a continuous integrator.
 *
 * Minecraft's fluid movement is three per-tick numbers in LivingEntity.travel:
 * an acceleration, a velocity retention, and (for the climb) an impulse.
 *
 *   water:  -0.005 b/tick^2 down   (gravity 0.08 / 16), retention 0.8/tick
 *   lava:   -0.02  b/tick^2 down   (gravity 0.08 / 4),  retention 0.5/tick
 *   climb:  +0.04  b/tick^2        (LivingEntity.jumpInLiquid -- and note it
 *                                   is the SAME value in both fluids)
 *
 * Accelerations convert cleanly: a tick is 0.05 s, so b/tick^2 * 400 = b/s^2.
 * 0.005 -> 2, 0.02 -> 8, 0.04 -> 16. Those go straight in.
 *
 * The RETENTIONS do not convert, and trying is the mistake worth naming. The
 * obvious move is to turn 0.8-per-20Hz-tick into a continuous decay rate
 * (-ln(0.8)/0.05 = 4.46/s) and use that. It gives the wrong answer, because
 * noa's drag is LINEAR -- voxel-physics-engine does `v *= 1 - drag*dt/mass`,
 * not `v *= exp(-drag*dt)`. The one thing that linear form buys you is that
 * terminal velocity is exactly `accel / drag` at any timestep, so the drag
 * constants below are derived from MINECRAFT'S TERMINAL SPEEDS instead:
 *
 *   water sinking:  0.5 b/s   ->  drag = 3.529
 *   lava sinking:   0.8 b/s   ->  drag = 7.5
 *
 * (Minecraft's own terminal, from `v' = 0.8v - 0.005`: 0.005/0.2 = 0.025
 * b/tick = 0.5 b/s. Lava, from `v' = 0.5v - 0.02`: 0.02/0.5 = 0.04 = 0.8 b/s.
 * The two drag figures are computed at runtime by dragFor(), which is where
 * the one-tick correction they carry is explained.)
 *
 * The climb then falls out without being fitted, which is the check that says
 * the model is right rather than merely tuned:
 *
 *   water rise = 14/3.529 - 14/30 = 3.5 b/s -- Minecraft: 0.175 b/tick = 3.5
 *   lava rise  = 8/7.5    - 8/30  = 0.8 b/s -- Minecraft: 0.04  b/tick = 0.8
 *
 * and so does the sneak sink, added later against the same two constants:
 *
 *   water sneak = 18/3.529 - 18/30 = 4.5 b/s -- Minecraft: 0.225 b/tick = 4.5
 *   lava sneak  = 24/7.5   - 24/30 = 2.4 b/s -- Minecraft: 0.12  b/tick = 2.4
 *
 * Four figures landing on the published ones to the digit, off two constants
 * fitted to the SINK speeds alone. That is the whole justification for the
 * drag numbers, and it is why they are not the thing to reach for when the
 * water feels wrong.
 *
 * ------------------------------------------------------------------
 * WHAT TERMINAL SPEED DOES NOT TELL YOU, which is the entry plunge.
 *
 * Solving the drag backwards from terminal pins the STEADY STATE and says
 * nothing about the transient. Minecraft's 0.8 is not a drag coefficient at
 * all -- it is a flat per-tick velocity retention, and the rate at which a
 * plunge bleeds off is a second, independent fact about the fluid.
 *
 * Both models decay geometrically toward terminal, so they are comparable:
 *
 *   Minecraft      0.8 per 20 Hz tick    -> 1.15e-2 per second
 *   this, drag 3.529 @ 30 Hz  0.88237    -> 2.34e-2 per second
 *
 * Twice as much speed surviving each second, which comes out as exactly 1.25x
 * the overshoot at any entry speed -- measured, not estimated: a 20-block drop
 * enters at 34 b/s and reaches 9.9 blocks down where Minecraft reaches 7.4.
 *
 * AND THE TWO CANNOT BOTH BE HAD FROM ONE LINEAR DRAG. noa's terminal is
 * `a*dt*(1-k)/k` with k = drag*dt/mass, so pinning terminal at 0.5 b/s with
 * a = 2 b/s^2 at 30 Hz FORCES k = 0.1176. Matching Minecraft's decay instead
 * (k = 0.1382) drops terminal to 0.416, and dragging the climb back to match
 * needs SWIM_UP_ACCEL refitted from 16 to 19.25 -- at which point every
 * agreement above is a fit rather than a check. Rejected for exactly that.
 *
 * So the transient is corrected on its own, in sinkTransient() below, as a
 * per-tick factor on the EXCESS over terminal. Terminal is a fixed point of
 * both models, so correcting only the excess leaves the sink, the climb, the
 * sneak sink and the horizontal speed untouched to the last digit.
 *
 * The other half of the entry depth is not this file's: noa's airDrag of 0.1
 * gives a falling terminal of ~318 b/s against Minecraft's 78.4, so a tall
 * drop arrives FASTER here than there (57.9 b/s off 60 blocks, against 46.8).
 * That is physics.js's airDrag and the jump impulse is calibrated against it.
 * Noted in docs rather than changed.
 *
 * ------------------------------------------------------------------
 * BEING IN A FLUID IS BINARY IN MINECRAFT, AND IS NOT IN NOA.
 *
 * Entity.travel picks its fluid branch off `isInWater()`, a yes/no test, and
 * everything inside that branch is at full strength however little of you is
 * under the surface. noa instead models Archimedes properly: the buoyant force
 * is scaled by `ratioInFluid`, the fraction of the box below the surface.
 *
 * That difference has one very visible consequence. The buoyancy that cancels
 * gravity is 30 b/s^2 at full submersion, so at ratio r the net is 30r - 32,
 * and the climb's +16 balances it at r = 0.533 -- feet 0.96 blocks below the
 * surface. That is a STABLE FLOAT LINE: hold jump at the surface of a lake and
 * you rise to 0.96 under it and stop, forever, which is why you could not get
 * out onto a shore. Measured at y=200.04 against a surface at 201, bobbing.
 *
 * So the ratio is compensated back out while the feet are under the surface
 * (see the buoyancy top-up in the tick), and the binary edge is `atFeet`,
 * which is where Minecraft's own edge is: its jump gate is
 * `isInWater() && getFluidHeight(WATER) > 0`, and that height is measured up
 * from the BOTTOM of the box, so it goes to zero the moment the feet clear.
 *
 * noa also fades the DRAG with `1 - (1-ratio)^2`, and that is NOT divided back
 * out. Dividing it would send the coefficient past mass/dt at small ratios,
 * where noa clamps the whole velocity to zero and you read as hitting a wall.
 * The transient correction below handles it from the other end instead, by
 * asking what retention noa actually applied rather than assuming the
 * nominal one -- same result on the vertical axis, no coefficient to blow up.
 *
 * Horizontal is the one place Minecraft's own arithmetic and its own
 * measurements disagree slightly: `v' = 0.8(v + 0.02)` gives 0.1 b/tick =
 * 2.0 b/s, while the wiki's measured figure for a partly-submerged player is
 * 1.97 b/s (2.20 swimming along the surface, 3.918 sprint-swimming). 2.0 is
 * used, because it is the number the game's own code produces.
 *
 * NOT REPRODUCED, deliberately, each because it needs machinery this world
 * does not have:
 *   - sprint-swimming (the crawl pose) and its 0.9 retention -> 3.918 b/s.
 *     There is no swim pose, no animation and no 0.6-tall hitbox here.
 *   - Depth Strider, Respiration, Dolphin's Grace. No enchantments exist.
 *   - The -0.003 clamp in getFluidFallingAdjustedMovement. At normal gravity
 *     its two conditions are mutually exclusive (|y-0.005| >= 0.003 AND
 *     |y-0.005| < 0.003), so it is unreachable dead code unless Slow Falling
 *     is active, and there are no potions here either.
 *   - Flowing fluids. Every fluid voxel here is a full still block: no levels,
 *     no current pushing you downstream, no falling water column.
 */

/* ------------------------------------------------------------------ *
 * Which fluid, and where on the body
 * ------------------------------------------------------------------ */

/**
 * Per-fluid tuning, keyed by the block key blocks.js registers.
 *
 * `down` is the net downward acceleration Minecraft applies IN that fluid,
 * after buoyancy -- not gravity minus something, the final figure. `drag` is
 * noa's linear drag coefficient derived from the terminal speed above.
 */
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
 * Fluid sensing plus the movement side of being in one.
 *
 * Separated from the damage side (installFluidEffects, below) for a boring
 * but load-bearing reason: physics.js needs the sensor while it is wiring up
 * movement, and survival.js has to exist before anything can drown you. One
 * function that did both would force main.js into an ordering it cannot have.
 *
 * @param noa
 * @param move  noa's movement component state, for `responsiveness` -- see
 *   maxSpeed() for why a swim speed cannot just be assigned.
 */
export function createFluids(noa, move) {
  const player = noa.playerEntity
  const body = () => noa.ents.getPhysics(player).body

  /*
   * The player's own displacement and mass, read from the body rather than
   * from MC.PLAYER_WIDTH/HEIGHT. noa builds the box from its own
   * playerWidth/playerHeight options, and if those ever drift from
   * Minecraft's the buoyancy would silently stop matching -- the failure
   * would look like "swimming feels slightly wrong", which is unfindable.
   */
  const box = body().aabb
  const volume = box.vec[0] * box.vec[1] * box.vec[2]
  const mass = body().mass

  /**
   * noa's buoyant force is `-gravity * fluidDensity * volumeDisplaced`, so the
   * density that produces a chosen net downward acceleration is algebra:
   *
   *   net = g*gravMult - g*density*volume/mass
   *   density = (g*gravMult - net) * mass / (g * volume)
   *
   * Inverted here rather than hardcoded because g, the box and the mass are
   * all things someone could reasonably change, and every one of them moves
   * this number.
   */
  const densityFor = (net) => ((MC.GRAVITY - net) * mass) / (MC.GRAVITY * volume)

  /*
   * The physics step, in seconds. Every coefficient below depends on it,
   * which is the one genuinely surprising thing in this file.
   *
   * voxel-physics-engine integrates as `v = (v + a*dt) * (1 - drag*dt/mass)`
   * -- acceleration first, drag SECOND, applied to the already-accelerated
   * velocity. So terminal is not `a/drag`, it is
   *
   *   v = (a/drag) * (1 - drag*dt/mass)   equivalently   v = a/drag - a*dt/mass
   *
   * and the `a*dt` deficit is one whole tick of free acceleration that never
   * gets dragged. At noa's 30 Hz that is 13% of the sink speed in water and
   * 33% in lava -- measured 0.431 against a predicted 0.5, and 0.536 against
   * 0.8, which is what sent me reading the integrator. Inverting it gives the
   * drag that lands on a chosen terminal:
   *
   *   drag = a / (v + a*dt/mass)
   *
   * AND IT IS MASS-DEPENDENT, through that correction and only through it --
   * which is why the mass is a parameter now rather than the closed-over
   * player's. The steady-state half, `a/drag`, has no mass in it; the deficit
   * `a*dt/m` does, because noa's drag multiplier is `1 - drag*dt/m`. So a
   * heavier body given the player's coefficient would settle at a different
   * terminal speed than the one that coefficient was fitted to.
   *
   * Today every body in this world has noa's default mass of 1 (nothing in
   * src/ assigns `body.mass`, and voxel-physics-engine's addBody defaults it),
   * so Evan's number comes out bit-identical to the player's. Parameterised
   * anyway: the day something heavy swims, the alternative is a silently
   * wrong terminal velocity, which is the exact failure mode this file's
   * header spends forty lines warning about.
   */
  const dt = 1 / noa.tickRate
  const dragFor = (accel, terminal, m = mass) => accel / (terminal + (accel * dt) / m)

  /*
   * id -> key. Handed in rather than imported, so this file never needs the
   * block table -- registerBlocks already returns the map and main.js has it.
   * Empty until then, which makes every sample read as "not in a fluid": the
   * right answer during the boot frames before blocks exist.
   */
  let byId = new Map()
  /*
   * EVERY flow level maps to its fluid here, not just the two sources. This is
   * the line that keeps the hard-won half of this file honest: a player
   * standing in `water_3` is standing in water, and buoyancy, drowning, the
   * entry transient and the burn all have to agree with that. Miss it and
   * flowing water becomes a hole you fall through.
   */
  let sourceIds = {}
  /*
   * id -> the whole FLUID_FLOW row, which byId deliberately throws away.
   *
   * byId answers "which fluid", and that is all every existing caller wants.
   * The jump gate wants HOW DEEP, and depth is the level: `(8 - level) / 9`,
   * fluidGeometry's ownHeight. Rejected: widening byId's values to the row and
   * reaching for `.fluid` at its fourteen call sites -- a rename that touches
   * every line of the file that has ever been right, to serve one new caller.
   */
  let metaById = new Map()
  const setIds = (ids) => {
    byId = new Map(FLUID_FLOW.map(f => [ids[f.key], f.fluid]))
    metaById = new Map(FLUID_FLOW.map(f => [ids[f.key], f]))
    /*
     * The SOURCE id of each fluid, kept separately, and it has to be.
     *
     * `get ids()` below used to invert byId, which was exact while byId held
     * one id per fluid. It now holds eighteen, and Object.fromEntries keeps
     * the LAST duplicate -- so `ids.water` silently became the id of
     * `water_falling` and every test that fills a pool or hunts for the ocean
     * looked for a block that is not there. Eight failures across
     * 28-underwater and 30-water-entry, all of them this one line, and none of
     * them anywhere near the code they were testing.
     */
    sourceIds = Object.fromEntries(
      FLUID_FLOW.filter(f => f.level === 0 && !f.falling).map(f => [f.fluid, ids[f.key]]))
  }

  /** Which fluid occupies a world point, or null. */
  const fluidAt = (x, y, z) =>
    byId.get(noa.getBlock(Math.floor(x), Math.floor(y), Math.floor(z))) ?? null

  let atFeet = null
  let atEyes = null

  /*
   * Feet and eyes are sampled separately because Minecraft asks two different
   * questions of them. Damage and movement are "is the entity IN the fluid",
   * which is the body; breath is `isEyeInFluid`, which is strictly the eye
   * point -- standing chest-deep in a pond you are slowed and you are not
   * drowning, and one sample could not tell you both.
   *
   * THE BODY QUESTION IS A BOX, NOT A POINT, and that is Minecraft's own
   * test rather than a refinement of it. Entity.updateFluidHeightAndDoFluidPushing
   * deflates the bounding box by 0.001 and walks every voxel column it
   * overlaps, `floor(minX)` through `ceil(maxX)` and the same in Z. A single
   * sample at the centre is only the same answer while the box sits inside one
   * column -- press against a shoreline with half the box over the sand and
   * the centre reads the sand, and the swim push cuts while you are still
   * visibly in the water.
   *
   * ONE Y LEVEL, though, and deliberately: the gate this feeds is
   * `isInWater() && getFluidHeight(WATER) > 0`, and that height is measured
   * up from the BOTTOM of the box. Scanning the whole 1.8 blocks would keep
   * you "in water" with your feet on dry land, which is the opposite of the
   * bug. So the scan is the columns the box covers, at the feet.
   *
   * The 0.001 replaces the old 0.1 probe, and that is the second half of
   * getting out of water: 0.1 cut the climb a tenth of a block BEFORE the
   * surface, which is a tenth less coast to clear the lip with. 0.001 is
   * vanilla's own epsilon and is there for the same off-by-a-boundary reason
   * the 0.1 was -- the position IS the bottom of the box.
   */
  /*
   * ONE ENTITY'S FEET, and it takes an entity because it has to. This was a
   * closed-over sample of the player alone, and that is the shape the drag
   * bug had -- see the tick.
   *
   * The box comes from entityBox.js, which means from the POSITION COMPONENT
   * rather than from `body.aabb`, and that is not a style preference. noa has
   * a floating origin -- it shifts the whole scene when you wander far enough
   * from it -- so the physics body's aabb is in LOCAL coordinates while
   * noa.getBlock takes global ones. Reading the corners off the aabb looks
   * right, builds, and reports "not in a fluid" everywhere, which is how this
   * was found: the player sank straight through a pool with the climb never
   * firing. entityBox.js documents the identical trap from the placement side
   * and is the reason this is a call rather than ten lines of arithmetic --
   * the frame conversion that never happens cannot be forgotten twice.
   *
   * COST: the columns the box covers, at ONE y. A 0.6-wide body is one column
   * unless it straddles a boundary, so this is 1 to 4 `getBlock` calls per
   * body per tick, against the ~27 the flow push's own scan already does for
   * the same body. Rejected: handing the push's scan back here so each body
   * is walked once. The push is installed later and only exists once the
   * block ids do, while this tuning has to run from boot and has to be right
   * in a STILL pool, where the push returns null and scans nothing.
   */
  /*
   * ONE CELL'S HEIGHT, vanilla's FlowingFluid.getHeight rather than the
   * renderer's.
   *
   * Two different questions share the word "height" in this codebase and only
   * one of them belongs here. fluidGeometry's cornerHeight averages four
   * columns with the x10 weighting, because a SURFACE has to be continuous or
   * it reads as a staircase. Physics asks no such thing: getFluidHeight walks
   * cells and takes `q + fluidState.getHeight(...)`, one cell at a time, no
   * averaging. Using the corner version here would make how high you can jump
   * depend on what the water looks like from the block next door.
   *
   * The `fluid above` rule is vanilla's and is not an optimisation: a cell
   * with more of the same fluid on top of it is full, whatever its own level
   * says, which is what stops a level-7 cell under a falling column reading as
   * an ankle-deep puddle you could jump out of.
   */
  const cellHeight = (meta, x, y, z) =>
    byId.get(noa.getBlock(x, y + 1, z)) === meta.fluid ? 1 : ownHeight(meta)

  /*
   * WHICH fluid and HOW DEEP, in one scan, because they come off the same
   * cells and Minecraft reads them off the same loop.
   *
   * `height` is Entity.updateFluidHeightAndDoFluidPushing's `e`: the largest
   * `cellY + cellHeight - box.min[1]` over the columns scanned, i.e. how far
   * the fluid surface stands ABOVE THE BOTTOM OF THE BOX. Starting the max at
   * zero is vanilla's `if (f >= aABB.minY)` guard by another route -- a cell
   * whose surface is below your feet contributes nothing either way.
   *
   * KNOWN DIVERGENCE, left alone on purpose: vanilla sets isInWater from that
   * same guard, so a 1/9-deep puddle you are standing ON TOP of is not water
   * to it, while `fluid` below still says water. Changing that would move the
   * drag, the buoyancy and the breath gates, which is the tuning this file's
   * header says not to disturb, to fix nothing anybody has reported. The jump
   * gate reads `height`, which is 0 there, so the gate agrees with vanilla
   * even where `fluid` does not.
   */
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
        // First one found wins the FLUID, which is exactly what the early
        // return used to do, so nothing downstream of atFeet changed. Only
        // cells of that same fluid are allowed to raise the height, the way
        // vanilla asks getFluidHeight(WATER) and getFluidHeight(LAVA)
        // separately.
        if (!fluid) fluid = meta.fluid
        if (meta.fluid !== fluid) continue
        height = Math.max(height, y + cellHeight(meta, x, y, z) - box.min[1])
      }
    }
    return fluid ? { fluid, height } : NOT_IN_FLUID
  }

  /** 'water', 'lava' or null. The question everything but the jump gate asks. */
  const feetFluid = (box) => feetFluidSample(box).fluid

  /*
   * THE JUMP GATE. Reported from play: "i can currently jump too high in
   * water. Its like im propelled up if i jump from one block depth."
   *
   * WHAT WAS WRONG IS THAT VANILLA CHOOSES AND THIS WORLD WAS ADDING. The
   * aiStep branch quoted at MC.FLUID_JUMP_THRESHOLD is an either/or: deep
   * enough water gets you jumpInLiquid's flat +0.04 b/tick^2 and NEVER
   * jumpFromGround's 0.42 b/tick impulse, which is the whole reason you cannot
   * leap out of a pond in Minecraft. In one-block-deep water here your feet
   * are on the bottom, so noa says grounded and its movement component handed
   * out the full JUMP_IMPULSE -- on top of the buoyancy top-up above AND the
   * +16 b/s^2 climb below. Three upward contributions where vanilla applies
   * one. The file's own header had already written the gate down (`its jump
   * gate is isInWater() && getFluidHeight(WATER) > 0`) and nothing enforced it.
   *
   * WHY `state.jumping` AND NOT `jumpImpulse`. Zeroing the impulse would work
   * and reads smaller, but it is a number this file does not own -- physics.js
   * calibrated 9.585 against gravity, the tick rate and air drag, and npc.js
   * copies it. Borrowing a field means remembering to give it back, on every
   * path out of the water including the one where the entity is removed
   * mid-swim. Clearing the input borrows nothing: receivesInputs writes
   * `state.jumping` fresh from the key every single tick, so "give it back" is
   * just not clearing it next tick. Same reason tuneOthers keeps no
   * bookkeeping and the flow push, which really does borrow, needs a Map.
   *
   * WHY ORDER 25 AND NOT THE `tick` EVENT, which is where the rest of this
   * file lives. noa's tick is physics -> entity systems -> emit('tick'), so
   * the tick event is a frame LATE to stop anything the movement component
   * (order 30) did. One frame is 33 ms and 0.14 blocks of walk, and the frame
   * it would miss is the frame you enter the water -- the launch the report is
   * about. 25 sits between receivesInputs (20) and movement (30), which is
   * exactly where vanilla's own decision sits: aiStep resolves the jump before
   * travel runs.
   *
   * A COMPONENT WITH NO ENTITIES, used as a scheduling slot. ent-comp's tick
   * calls every registered system in order whether or not anything holds the
   * component, so this is a hook at a chosen point in the order rather than a
   * per-entity behaviour -- which is what it wants to be, because the set it
   * has to cover is "every body with a movement component" and that set grows
   * without asking. Rejected: adding the component to the player and to Evan.
   * That is the shape the fluid drag bug had -- code that was right about the
   * player and silent about the NPC who turned up later -- and Evan carries a
   * copy of the same jumpImpulse, so he would have been the next report.
   *
   * NOT DONE, and it is the other half of the same either/or: making the climb
   * below the ELSE of this gate, so a shallow puddle gets the ground jump and
   * no +16. Vanilla is strict about that and this is not, so standing in a
   * 1/9-deep puddle here you get both. It is not worth doing ALONE, because a
   * larger divergence already owns that case -- `atFeet` is voxel-granular, so
   * a puddle keeps you "in water" for the whole first block of the jump and
   * you rise under water's -2 b/s^2 rather than air's -32, where vanilla's
   * height-based isInWater drops you the instant your feet clear 1/9 of a
   * block. Gating the climb would trim the smaller error and leave the bigger
   * one, in a case nobody has reported, while moving drag, buoyancy and breath
   * -- the tuning this file's header says not to disturb. One change, one bug.
   */
  noa.ents.createComponent({
    name: 'fluidJumpGate',
    order: 25,
    state: {},
    system: () => {
      for (const state of noa.ents.getStatesList(noa.ents.names.movement)) {
        // Cheapest test first: nobody is trying to jump on most ticks, and
        // the scan below costs one to four getBlock calls per body.
        if (!state.jumping) continue
        const { height } = feetFluidSample(entityBox(noa, state.__id))
        if (height > MC.FLUID_JUMP_THRESHOLD) state.jumping = false
      }
    },
  })

  const sample = () => {
    const p = noa.ents.getPositionData(player).position
    // The pose's eye, not a fixed 1.62: a swimmer's eye is at 0.4.
    atEyes = fluidAt(p[0], p[1] + currentEyeHeight(), p[2])
    atFeet = feetFluid(entityBox(noa, player))
  }

  /*
   * Applied at the vertical tuning and at the climb, and swapped as you cross
   * from one fluid to the other.
   *
   * THE DENSITY IS GLOBAL, and that is a real limitation rather than a
   * shortcut: voxel-physics-engine has one `fluidDensity` for the whole
   * simulation, so a second physics body swimming in the other fluid at the
   * same time would get this one's buoyancy. physics.js's noclip has the
   * identical caveat for the identical reason, and the identical fix if it
   * ever matters: the flag has to move into the body.
   *
   * THIS PARAGRAPH USED TO SAY "there is exactly one body in this world today
   * (the player)", and that sentence is how the drag bug happened. Evan has
   * had a body since npc.js gave him one -- 1.85 blocks of him -- and the
   * whole tuning tick was still reading and writing the player's. Reported
   * from play: "I seem to flow the correct speed in water, Evan moves super
   * fast." The flow push iterates every body and Evan got the full shove with
   * his ground friction zeroed; nothing ever set his `fluidDrag`, so he fell
   * through to voxel-physics-engine's default of 0.4 against the player's
   * fitted 3.5 -- an order of magnitude less water to push through, under an
   * identical force.
   *
   * Evan still shares the player's BUOYANCY, and that is the limitation above
   * rather than a second bug: there is one global density and a humanoid in
   * water wants roughly the player's anyway. Rejected: letting whichever body
   * is in a fluid write the global, so Evan gets buoyancy when the player is
   * dry. It is one variable and two writers, and the tick the player enters
   * the water is the tick it would be wrong for the one body whose numbers
   * this file's header says not to disturb.
   *
   * The drag does NOT have that problem -- `body.fluidDrag` is per-body, and
   * is set per-body here precisely so only half of this is global. That is
   * the seam, and `tuneDrag` is it.
   */

  /**
   * The only half that is per-body: the water a body has to push through.
   *
   * `-1` is voxel-physics-engine's sentinel for "use the engine default", and
   * restoring it on the way out is not tidiness. A body left with water drag
   * on dry land keeps 3.5 of resistance in the air, which reads as walking
   * through treacle and is nowhere near the water anyone would go looking in.
   */
  const tuneDrag = (b, feet) => {
    const t = feet && TUNING[feet]
    b.fluidDrag = t ? dragFor(t.down, t.sink, b.mass) : -1
  }

  const applyTuning = (b) => {
    tuneDrag(b, atFeet)
    const t = atFeet && TUNING[atFeet]
    if (!t) {
      /*
       * And the global density back to nothing, which the first version did
       * not do. Left at water's 1.447 it is a loaded gun: noa's own inFluid
       * is sampled at the box's MIN CORNER while atFeet now scans every
       * column, so the two can disagree by a frame at a shoreline, and the
       * frame they disagree on would get buoyancy with no drag to hold it.
       */
      noa.physics.fluidDensity = 0
      return
    }
    /*
     * A flying player has gravityMultiplier 0, so there is no weight for
     * buoyancy to cancel and the full upward force would launch them out of
     * the water. Creative flight underwater should hover, the way it does
     * everywhere else.
     */
    noa.physics.fluidDensity = b.gravityMultiplier === 0 ? 0 : densityFor(t.down)
  }

  /**
   * Everyone else in the water. Drag, and nothing else.
   *
   * NO BOOKKEEPING, and that is deliberate against the push's `savedFriction`
   * Map a few hundred lines down. This runs over EVERY body EVERY tick and
   * writes one of two answers, so "he left the water" needs no event, no
   * remembered previous state and no cleanup when an entity is removed --
   * the body simply stops being in the list. The push cannot do that because
   * it has to give a borrowed value back; this owns the field outright.
   *
   * The player is skipped because applyTuning has already done him, with the
   * global density he is the only one allowed to set.
   */
  const tuneOthers = () => {
    for (const id of everyBody(noa)) {
      if (id === player) continue
      const b = noa.ents.getPhysics(id)?.body
      if (b) tuneDrag(b, feetFluid(entityBox(noa, id)))
    }
  }

  /*
   * REJECTED, and worth writing down because it was the obvious fix and it was
   * measurably unnecessary: turning noa's autostep on while in a fluid.
   *
   * main.js keeps `playerAutoStep: false` because Minecraft's step height is 0.6
   * -- a slab, never a full block -- and noa's is a whole block, which would
   * walk you up the parkour course. So this world has NO step at all where
   * vanilla has 0.6, and swimming into a bank does read as swimming into a wall:
   * the trace of the original bug had resting[0] pinned for a hundred ticks.
   *
   * It was built, and then reverted: with the buoyancy above restored, held jump
   * lifts the feet clear of the surface and the coast carries you onto the land
   * with the step switched off. Reverting the step made no test go red, and a
   * behaviour change no test covers is not one to ship under a water fix.
   *
   * The 0.6 step remains a real fidelity gap, on its own, for its own change.
   */

  /**
   * The per-tick factor that turns noa's decay toward terminal into
   * Minecraft's.
   *
   * Both models are geometric in the EXCESS over terminal -- noa's
   * `v' = (v + a*dt)(1-k)` rearranges to `v' - vT = (1-k)(v - vT)` exactly --
   * so the whole difference between them is one ratio, and applying it by hand
   * costs nothing and moves nothing else. `retain^(20*dt)` is Minecraft's
   * per-20-Hz-tick number resampled onto this tick rate, which is the only
   * place in this file a retention IS allowed to convert continuously: it is
   * a pure decay with no acceleration riding on it.
   */
  const sinkTransient = (t, b) => {
    /*
     * The retention noa ACTUALLY applied this step, not the nominal one. It
     * differs whenever the box is partly out of the water, because noa fades
     * its drag with `1 - (1-ratio)^2` -- and partly out of the water is
     * precisely where a plunge begins, so using the nominal figure
     * under-corrects the two ticks that matter most. Measured 11% over
     * Minecraft on a 5-block drop with the nominal, and on the number below.
     *
     * The `inFluid` branch is not defensive: noa decides it from the box's MIN
     * CORNER while `atFeet` scans every column the box covers, so at a
     * shoreline they can disagree for a frame, and on that frame noa used air
     * drag.
     */
    const used = b.inFluid
      ? dragFor(t.down, t.sink) * (1 - (1 - b.ratioInFluid) ** 2)
      : (b.airDrag >= 0 ? b.airDrag : noa.physics.airDrag)
    return Math.min(1, t.retain ** (20 * dt) / Math.max(1 - (used * dt) / mass, 1e-6))
  }

  noa.on('tick', () => {
    sample()
    const b = body()
    applyTuning(b)
    /*
     * BEFORE the early return below, which is the player's. Everything after
     * this line -- the buoyancy top-up, the climb, the entry transient --
     * reads the player's input state and the player's box, and bails when the
     * player is dry. Evan's drag is not the player's business and must not
     * ride on the player being wet.
     */
    tuneOthers()

    const t = atFeet && TUNING[atFeet]
    if (!t || b.gravityMultiplier === 0) return

    /*
     * BUOYANCY TOP-UP. noa applies `-gravity * density * volume * ratio`, the
     * physically correct Archimedes force; Minecraft applies its fluid branch
     * at full strength the instant you are in one. The header has the whole
     * argument -- the short version is that the ratio term is what pins you
     * 0.96 blocks under the surface with jump held and will not let you out.
     *
     * The deficit is `(G - down) * (1 - ratio)`: at ratio 1 it is zero and
     * this line does nothing, which is why nothing measured deep in a shaft
     * moves. `ratioInFluid` is noa's from the step just run rather than one
     * computed here, because it has to be the same number noa scaled by or
     * the two do not cancel.
     *
     * Crouching displaces less water, 1.5 blocks of box against 1.8, and
     * Minecraft does not care. The density is global and Evan shares it, so
     * the shortfall is made up here on the player rather than by raising it.
     */
    /*
     * NOT gated on noa's `inFluid`. noa decides that from where the body was
     * before its step, so on the first tick below the surface it is still
     * false: the step that follows would fall under full gravity with no
     * buoyancy, which is a whole extra 1.07 b/s on the fastest step of the
     * plunge and most of why a 5-block drop sank 3.46 blocks in a second
     * against vanilla's 3.19. Vanilla's fluid branch applies from the tick
     * the feet are wet, so the deficit is the full one until noa catches up.
     */
    const [w, h, d] = b.aabb.vec
    const share = b.inFluid ? b.ratioInFluid * (w * h * d) / volume : 0
    if (share < 1) {
      b.applyForce([0, (MC.GRAVITY - t.down) * (1 - share) * mass, 0])
    }

    /*
     * The climb, and its mirror. Minecraft's jumpInLiquid adds a flat +0.04
     * b/tick^2 while the jump key is held and you are in a fluid; goDownInWater
     * subtracts exactly the same 0.04 while sneak is held. Neither has a ground
     * check and neither has a cooldown, which is why holding a key is how you
     * swim in both directions -- and they live in separate `if`s in aiStep, so
     * holding both really does cancel to nothing. Written the same way here
     * rather than as an if/else for that reason.
     *
     * FORCES, not impulses, because noa's applyForce is divided by dt in the
     * integrator and applyImpulse is not: an impulse would make the rate depend
     * on the frame rate.
     */
    const S = noa.inputs.state
    if (S.jump) b.applyForce([0, MC.SWIM_UP_ACCEL * mass, 0])
    if (S.sneak) b.applyForce([0, -MC.SINK_DOWN_ACCEL * mass, 0])

    /*
     * And the entry plunge, corrected to Minecraft's decay rate.
     *
     * GATED THREE WAYS, and each gate is load-bearing rather than cautious.
     * The correction's fixed point is the PASSIVE terminal, so it is only
     * valid while passive sinking is the only thing happening: with jump held
     * the fixed point is +3.5 and this would drag the climb down to -0.5, and
     * with sneak held it is -4.5. And it is only applied below terminal
     * because that is the only regime with an excess to bleed -- a body slower
     * than terminal is accelerating INTO it, which noa's drag already does at
     * the right rate for the speeds involved.
     */
    if (!S.jump && !S.sneak && b.velocity[1] < -t.sink) {
      b.velocity[1] = -t.sink + (b.velocity[1] + t.sink) * sinkTransient(t, b)
    }
  })

  return {
    setIds,

    /** key -> block id, so a test or the console can place a pool. */
    get ids() { return { ...sourceIds } },

    /** 'water', 'lava' or null -- what the body is in. */
    get feet() { return atFeet },
    /** 'water', 'lava' or null -- what the eyes are in, for breath. */
    get eyes() { return atEyes },
    /** 'water', 'lava' or null at a world point. */
    at: fluidAt,

    /**
     * The horizontal speed cap physics.js should use, or null to leave it
     * alone. INFLATED ON PURPOSE.
     *
     * noa's movement component pushes with a force proportional to how far
     * below maxSpeed you are (`responsiveness * deficit`), and fluid drag
     * pulls back with `drag * v`. Those balance at
     *
     *   v = maxSpeed * responsiveness / (responsiveness + drag)
     *
     * which is strictly below maxSpeed. Assigning Minecraft's 2.0 b/s
     * directly gets you 1.58 -- the first version did exactly that, and the
     * symptom was swimming that felt right and measured 20% slow. The factor
     * is recomputed from `move.responsiveness` rather than baked in, because
     * that constant lives in physics.js and would otherwise drift away from
     * the correction that depends on it.
     */
    maxSpeed() {
      const t = atFeet && TUNING[atFeet]
      if (!t) return null
      // Solved exactly by physics.js's settlingSpeed, not approximated: the
      // continuous form reads about 2.5% slow at this much drag.
      return settlingSpeed(
        t.forward, move.responsiveness, dragFor(t.down, t.sink), dt, mass)
    },
  }
}

/*
 * How far INTO the box to start the fluid scan.
 *
 * The position IS the bottom of the box, so sampling at exactly y reads the
 * block the player is standing on when resting on a boundary -- the same
 * off-by-a-boundary that physics.js's groundBlock and the sneak edge guard
 * both bias around, in the other direction.
 *
 * This was 0.1 and is now Minecraft's own 0.001, the deflation
 * updateFluidHeightAndDoFluidPushing applies before its scan. 0.1 is a tenth
 * of a block of water you are treated as out of while still in it, at exactly
 * the moment -- the last tenth before the surface -- when you are trying to
 * leave and need every scrap of climb you can get.
 */
const BOX_EPSILON = 0.001

/* The "no fluid at the feet" answer, shared rather than rebuilt, because
 * feetFluidSample runs for every body every tick and this is the common case.
 * Frozen so a caller cannot write into the one object everybody gets back. */
const NOT_IN_FLUID = Object.freeze({ fluid: null, height: 0 })

/* ------------------------------------------------------------------ *
 * What fluids do to you
 * ------------------------------------------------------------------ */

/**
 * Drowning, burning and the fall-damage cancel.
 *
 * Everything here is expressed as a call into survival.js rather than as
 * arithmetic on health, for the same reason fall damage is: survival owns the
 * gates (creative invulnerability, the fallDamage game rule) and a second
 * place that subtracted from `health` would bypass all of them.
 */
function installFluidEffects(noa, { fluids, survival }) {
  noa.on('tick', (dt) => {
    const secs = dt / 1000

    /*
     * Breath. survival.js runs the clock; this only reports whether the eyes
     * are under water. Lava deliberately does NOT drown you -- vanilla's air
     * supply drains on `isEyeInFluid(FluidTags.WATER)` only, and a player in
     * lava is dead from the lava long before breath would matter.
     */
    survival.breathe(secs, fluids.eyes === 'water')

    if (fluids.feet === 'water') {
      /*
       * Water cancels fall damage OUTRIGHT, it does not reduce it.
       * Entity.updateInWaterStateAndDoWaterCurrents calls resetFallDistance()
       * every tick you are touching water, so a 100-block drop into one block
       * of water hurts exactly as much as stepping off a kerb. The same call
       * clears fire, which is why extinguish lives on this branch too.
       *
       * Lava is the near-miss worth knowing: it only HALVES fall distance per
       * tick (`fallDistance *= 0.5`) rather than zeroing it. Not reproduced --
       * survival.js tracks a peak height rather than an accumulating distance,
       * so there is nothing to halve.
       */
      survival.clearFallTracking()
      survival.extinguish()
    }

    if (fluids.feet === 'lava') {
      /*
       * Entity.lavaHurt: 4 damage, and setSecondsOnFire(15) refreshed every
       * tick you remain in it. The damage rate is NOT 4 per second -- hurt()
       * sets invulnerableTime to 20 ticks but lets an equal-or-greater hit
       * through once past half of that, so an unchanging 4 lands every 10
       * ticks. Half a second. 8 health per second, four hearts, which is why
       * a full-health player in lava dies in two and a half seconds.
       */
      survival.lavaBurn(secs)
    }
  })
}

/**
 * Wire the whole thing up. One call, so main.js has one line to read.
 *
 * Water and lava are STATIC here: the flow simulation was cut
 * (docs/CUT-FEATURES.md). What stays is the shape pass -- fluidGeometry.js
 * still lowers a source's surface to vanilla's 8/9 and slopes any leftover
 * level ids -- and `fluids.flow`, the handle that pass and sounds.js read.
 */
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
    /** id -> level info, for the HUD, the tests and sounds.js. */
    metaOf: (id) => metaById.get(id) ?? null,
    world,
    /** A cell's own surface height, 0..1: vanilla's (8 - level)/9. */
    heightAt: (x, y, z) => {
      const m = world.fluidAt(x, y, z)
      return m ? ownHeight(m) : 0
    },
    /** The surface height of a fluid corner, 0..1. Exposed for the specs. */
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
