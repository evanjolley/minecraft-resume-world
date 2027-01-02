import { test, expect } from './fixtures.js'
import {
  HEADING, ID, PAD_X0, PAD_Y, PAD_Z, look, usePad, waitTicks, tapKey, waitOrFail,
} from './helpers/world.js'

// Water jump. Vanilla LivingEntity.aiStep (1.21.8) chooses: jumpFromGround iff onGround and fluidHeight <= 0.4, else jumpInLiquid (+0.04 b/tick^2).
// Two paired claims: no launch from one-block water, and you can still climb out. The rig is a stone tray with a 3x3 source pool and a four-block bank so climbing out does not fall off the edge.

const TRAY = { x0: PAD_X0 + 6, z0: PAD_Z - 2, floorY: PAD_Y - 1 }

const MIDDLE = [TRAY.x0 + 2.5, PAD_Y, TRAY.z0 + 2.5]

// Vanilla peak: 0.889 (source height) + 0.175^2 / (2 * 0.08) = 1.08 above the floor. Here atFeet is voxel-granular so about 1.19, measured 1.277.
// Without the gate it reads 2.209; 1.45 separates a bob from a jump.
const VANILLA_BOB = 1.08
const BOB_CEILING = 1.45

async function usePond(page) {
  // usePad polls until setBlock sticks.
  const removePad = await usePad(page, { length: 4 })

  await page.evaluate(([x0, z0, floorY, stone, middle]) => {
    const noa = window.noa
    const water = window.game.fluids.ids.water
    const y = floorY + 1
    for (let dx = 0; dx <= 8; dx++) {
      for (let dz = 0; dz <= 4; dz++) {
        const x = x0 + dx
        const z = z0 + dz
        noa.setBlock(stone, x, floorY, z)
        const pond = dx >= 1 && dx <= 3 && dz >= 1 && dz <= 3
        noa.setBlock(pond ? water : stone, x, y, z)
        for (let dy = 1; dy <= 4; dy++) noa.setBlock(0, x, y + dy, z)
      }
    }
    noa.ents.setPosition(noa.playerEntity, middle)
    const b = noa.ents.getPhysics(noa.playerEntity).body
    b.velocity[0] = b.velocity[1] = b.velocity[2] = 0
  }, [TRAY.x0, TRAY.z0, TRAY.floorY, ID.stone, MIDDLE])

  await waitTicks(page, 12)
  // Wait for the landing too: right after boot the pond chunk can lag the writes.
  await waitOrFail(page, 'the player never landed on the tray', () =>
    window.noa.ents.getPhysics(window.noa.playerEntity).body.atRestY() < 0,
  { timeout: 5_000, state: () => window.noa.ents.getPosition(window.noa.playerEntity).map((v) => +v.toFixed(2)) })

  // Taking the tray and pad away drops the player 64 blocks to a fall death; the next test's reset
  // respawns them. Specs used to call settleOnGround after this, which only passed when it read the
  // body's rest flag before the next physics tick and timed out on a slow runner once the fall began.
  return async () => {
    await page.evaluate(([x0, z0, floorY]) => {
      const noa = window.noa
      for (let dx = 0; dx <= 8; dx++) {
        for (let dz = 0; dz <= 4; dz++) {
          for (let dy = 0; dy <= 2; dy++) noa.setBlock(0, x0 + dx, floorY + dy, z0 + dz)
        }
      }
    }, [TRAY.x0, TRAY.z0, TRAY.floorY])
    await removePad()
  }
}

// Returns the tick count too, so a sampler that never fired fails instead of passing vacuously.
async function armPeak(page) {
  await page.evaluate(() => {
    const noa = window.noa
    const y = () => noa.ents.getPositionData(noa.playerEntity).position[1]
    const start = y()
    let peak = start
    let ticks = 0
    const fn = () => { ticks++; const c = y(); if (c > peak) peak = c }
    noa.on('tick', fn)
    window.__peak = () => { noa.off('tick', fn); return { rise: peak - start, ticks } }
  })
}

const readPeak = (page) => page.evaluate(() => window.__peak())

const feetFluid = (page) => page.evaluate(() => window.game.fluids.feet)
const playerY = (page) =>
  page.evaluate(() => window.noa.ents.getPositionData(window.noa.playerEntity).position[1])

test.describe('jumping in water', () => {
  test('one block of water takes the ground jump away and leaves the swim bob',
    async ({ page }) => {
      const restore = await usePond(page)
      try {
        expect(await feetFluid(page)).toBe('water')
        expect(await page.evaluate(
          () => window.noa.ents.getPhysics(window.noa.playerEntity).body.atRestY() < 0)).toBe(true)

        await armPeak(page)
        await tapKey(page, 'Space', 600)
        const { rise, ticks } = await readPeak(page)

        expect(ticks, 'the peak sampler never ran').toBeGreaterThan(10)
        console.log(`  peak rise in one-block water: ${rise.toFixed(4)} blocks (${ticks} ticks)`)
        expect(rise, `rose ${rise.toFixed(3)} blocks -- vanilla's bob is ${VANILLA_BOB}`)
          .toBeLessThan(BOB_CEILING)
        expect(rise, `rose only ${rise.toFixed(3)} blocks`).toBeGreaterThan(0.8)
      } finally {
        await restore()
      }
    })

  test('and you can still climb out of the pond onto the bank', async ({ page }) => {
    const restore = await usePond(page)
    try {
      // Space and W toward the rim; the rim top is one block above the pond floor.
      await look(page, { heading: HEADING.westPlusX })
      await page.keyboard.down('Space')
      await page.keyboard.down('KeyW')
      // Held until the player is up on the rim, then let go at once so they do
      // not walk off the far end (a fixed 2500 ms fell off). A fixed 1400 ms was wall time, which a
      // slow runner turns into fewer game ticks. Never getting out still fails, on the poll's timeout.
      // Standing on the rim, not the top of a swim bob: on the ground, at rim height, feet dry.
      await expect.poll(() => page.evaluate((rim) => {
        const n = window.noa
        const body = n.ents.getPhysics(n.playerEntity).body
        return body.atRestY() < 0 && n.ents.getPositionData(n.playerEntity).position[1] >= rim &&
          window.game.fluids.feet === null
      }, PAD_Y + 0.9), { intervals: [50] }).toBe(true)
      await page.keyboard.up('KeyW')
      await page.keyboard.up('Space')
      await waitTicks(page, 20)

      const y = await playerY(page)
      expect(y, `finished at y=${y.toFixed(3)}, rim top is ${PAD_Y + 1}`)
        .toBeGreaterThanOrEqual(PAD_Y + 0.9)
      expect(await feetFluid(page), 'still in the water').toBe(null)
    } finally {
      await page.keyboard.up('KeyW').catch(() => {})
      await page.keyboard.up('Space').catch(() => {})
      await restore()
    }
  })

  // Entity.getFluidJumpThreshold is 0.4, measured from the bottom of the box. Feet 0.4 into a source leave 0.489 of water (gated), 0.6 leaves 0.289 (not).
  // Move the player rather than placing a shallow flow so only height differs.
  test('the gate is the 0.4 fluid-jump threshold, measured from the feet',
    async ({ page }) => {
      const restore = await usePond(page)
      try {
        const jumpingAt = async (y) => page.evaluate(async ([pos]) => {
          const noa = window.noa
          const b = noa.ents.getPhysics(noa.playerEntity).body
          const was = b.gravityMultiplier
          b.gravityMultiplier = 0
          noa.ents.setPosition(noa.playerEntity, pos)
          b.velocity[0] = b.velocity[1] = b.velocity[2] = 0
          const seen = await new Promise((resolve) => {
            let n = 0
            const fn = () => {
              // Tick event runs after systems: order 20 writes jumping, 25 is the gate, 30 the jump.
              if (++n >= 3) { noa.off('tick', fn); resolve(window.game.move.jumping) }
            }
            noa.on('tick', fn)
          })
          b.gravityMultiplier = was
          return seen
        }, [[MIDDLE[0], y, MIDDLE[2]]])

        await page.keyboard.down('Space')
        const deep = await jumpingAt(PAD_Y + 0.4)
        const shallow = await jumpingAt(PAD_Y + 0.6)
        await page.keyboard.up('Space')

        expect(deep, '0.489 deep should have been gated').toBe(false)
        expect(shallow, '0.289 deep should not have been gated').toBe(true)
      } finally {
        await page.keyboard.up('Space').catch(() => {})
        await restore()
      }
    })

  // The gate applies to any body with a movement component (Evan has one, npc.js). A bare entity is used because Evan writes move.jumping himself every tick.
  test('the gate is on every body with a movement component, not on the player',
    async ({ page }) => {
      const restore = await usePond(page)
      try {
        const out = await page.evaluate(async ([wet, dry]) => {
          const noa = window.noa
          const id = noa.ents.add(wet, 0.6, 1.8, null, null, false, false)
          noa.ents.addComponent(id, noa.ents.names.movement, {})
          const move = noa.ents.getMovement(id)
          const tick = () => new Promise((resolve) => {
            const fn = () => { noa.off('tick', fn); resolve() }
            noa.on('tick', fn)
          })

          move.jumping = true
          await tick()
          const inWater = move.jumping

          noa.ents.setPosition(id, dry)
          move.jumping = true
          await tick()
          const onLand = move.jumping

          noa.ents.deleteEntity(id)
          return { inWater, onLand }
        }, [MIDDLE, [MIDDLE[0], PAD_Y + 3, MIDDLE[2]]])

        expect(out.inWater, 'a non-player body kept its jump in the pond').toBe(false)
        expect(out.onLand, 'the gate fired on a body that was not in water').toBe(true)

        expect(await page.evaluate(
          () => !!window.noa.ents.getMovement(window.game.aiEvan.entity)),
        'Evan has no movement component, so the gate would miss him').toBe(true)
      } finally {
        await restore()
      }
    })
})
