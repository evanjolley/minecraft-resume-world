import { test, expect } from './fixtures.js'
import { look, HEADING, settleOnGround, ID, PAD_Y, PAD_Z, PAD_X0, waitForChunksIdle } from './helpers/world.js'

// Sprint-jumping up a slope, where the boost chain could compound; flat ground hides it.

// Pitch 1-in-6: steeper hits risers and breaks the chain, shallower is not a climb.
const STEP_RUN = 6
const STEPS = 14
const FLAT_LEAD = 6         // run-up, so the chain is already at speed

// Vanilla steady chain launch: (0.02548 / 0.09 * 0.91 + 0.1274 + 0.2) b/tick = 11.70 b/s.
const LAUNCH = (0.02548 / 0.09 * 0.91 + 0.1274 + 0.2) * 20

// +X is west in this world.
async function buildStaircase(page) {
  // Player goes up first: setBlock is a no-op on unloaded chunks. Gravity frozen meanwhile.
  await page.evaluate(([x0, y, z]) => {
    const noa = window.noa
    noa.ents.setPosition(noa.playerEntity, [x0 + 0.5, y, z + 0.5])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.__stairGravity = body.gravityMultiplier
    body.gravityMultiplier = 0
  }, [PAD_X0, PAD_Y, PAD_Z])

  // A pending chunk fill can overwrite our writes.
  await waitForChunksIdle(page, 20_000).catch(() => {})

  await page.waitForFunction(([x0, y, z, stone]) => {
    window.noa.setBlock(stone, x0, y - 1, z)
    return window.noa.getBlock(x0, y - 1, z) === stone
  }, [PAD_X0, PAD_Y, PAD_Z, ID.stone], { timeout: 15_000, polling: 100 })

  const cells = await page.evaluate(([x0, y, z, stone, steps, run, lead]) => {
    const noa = window.noa
    const touched = []
    const put = (id, px, py, pz) => { touched.push([px, py, pz]); noa.setBlock(id, px, py, pz) }
    const heightAt = (i) =>
      i < lead ? 0 : Math.min(Math.floor((i - lead) / run) + 1, steps)

    const len = lead + steps * run + 6
    for (let i = -2; i < len; i++) {
      const h = heightAt(i)
      for (let dz = -1; dz <= 1; dz++) {
        // Filled from the base so each step is a riser.
        for (let k = 0; k <= h; k++) put(stone, x0 + i, y - 1 + k, z + dz)
        for (let k = 0; k < 6; k++) put(0, x0 + i, y + h + k, z + dz)
      }
    }
    noa.ents.getPhysics(noa.playerEntity).body.gravityMultiplier = window.__stairGravity ?? 1
    delete window.__stairGravity
    return touched
  }, [PAD_X0, PAD_Y, PAD_Z, ID.stone, STEPS, STEP_RUN, FLAT_LEAD])

  await settleOnGround(page)
  await page.evaluate(() => window.game.survival.clearFallTracking())
  await look(page, { heading: HEADING.westPlusX })

  return () => page.evaluate((list) => {
    for (const [x, y, z] of list) window.noa.setBlock(0, x, y, z)
  }, cells)
}

function traceTicks(page, ticks) {
  return page.evaluate((n) => new Promise((resolve) => {
    const noa = window.noa
    const body = noa.ents.getPhysics(noa.playerEntity).body
    const out = []
    let left = n
    const fn = () => {
      out.push({
        grounded: body.atRestY() < 0,
        speed: Math.hypot(body.velocity[0], body.velocity[2]),
        y: noa.ents.getPositionData(noa.playerEntity).position[1],
      })
      if (--left <= 0) { noa.off('tick', fn); resolve(out) }
    }
    noa.on('tick', fn)
  }), ticks)
}

test.describe('sprint-jumping up a slope', () => {
  test("the boost chain never launches faster than vanilla's steady chain launch",
    async ({ page }) => {
      const restore = await buildStaircase(page)
      try {
        // Armed before the keys: compounding peaks over the first steps.
        const trace = traceTicks(page, 150)
        await page.keyboard.down('KeyW')
        await page.keyboard.down('ControlLeft')
        await page.keyboard.down('Space')
        const rows = await trace
        for (const k of ['Space', 'ControlLeft', 'KeyW']) await page.keyboard.up(k)

        const climbed = rows[rows.length - 1].y - rows[0].y
        const fastest = Math.max(...rows.map(r => r.speed))
        const contacts = rows.filter((r, i) => r.grounded && !(i > 0 && rows[i - 1].grounded)).length

        // Must actually climb, or this is the flat test.
        expect(climbed, `only climbed ${climbed.toFixed(1)} blocks`).toBeGreaterThan(4)
        expect(contacts, `${contacts} ground contacts -- did the player hop at all?`)
          .toBeGreaterThan(6)

        // A tick above LAUNCH inherited the previous hop boost.
        expect(fastest, `fastest tick on the climb was ${fastest.toFixed(3)} b/s`
          + ` against a ${LAUNCH.toFixed(3)} b/s launch`)
          .toBeLessThan(LAUNCH * 1.01)
      } finally {
        await restore()
      }
    })

  test('and still gets a boost on every hop while climbing', async ({ page }) => {
    // Capping must not drop boosts after the first hop.
    const restore = await buildStaircase(page)
    try {
      const trace = traceTicks(page, 150)
      await page.keyboard.down('KeyW')
      await page.keyboard.down('ControlLeft')
      await page.keyboard.down('Space')
      const rows = await trace
      for (const k of ['Space', 'ControlLeft', 'KeyW']) await page.keyboard.up(k)

      // Launch = a tick gaining most of the 4 b/s impulse (as in 03-sprint-sneak).
      const launches = rows.filter((r, i) => i > 0 && r.speed - rows[i - 1].speed > 2).length
      expect(launches, `${launches} launches in 5 s of climbing`).toBeGreaterThanOrEqual(6)
    } finally {
      await restore()
    }
  })
})
