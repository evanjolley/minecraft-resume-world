import { test, expect } from './fixtures.js'
import { leaveWorld, resetWorld, waitForChunksIdle } from './helpers/world.js'
import { typeCommand, arrivedAt, evanFooting, readInvariants, installPlayWatch } from './helpers/play.js'

/*
 * AI EVAN STAYS ON HIS FLOOR WHEN HIS CHUNK GOES AWAY AND COMES BACK.
 *
 * The order-dependent failure fixed in dc9e99d (src/npc.js, settleDown). A
 * world change settles him straight onto the floor with no velocity; the body
 * sleeps from its first step, so `lastRest` was never written. Then anything
 * that evicts his chunk (a void death, a long trip below the world) froze him
 * a tick late with nothing to put him back on: 0.03 into his floor block, and
 * when the chunk came back he fell through it and stood a block down inside
 * stone bricks. Found only when spec 171's /tp omaha round trip happened to
 * run before spec 18's void death; each passed alone.
 *
 * Here the order is the test: world change, then the eviction, then the
 * chunk's return, and his footing read before and after.
 *
 * KNOWN LIMIT: with dc9e99d's lastRest line reverted these still pass. The
 * sink needs his sleeping body woken in the one physics step between his
 * chunk's removal and his freeze, and noa skips physics entirely while the
 * visitor's own chunk is missing, which a jump to the void always causes.
 * The suite run that found it hit that window by luck. What these do catch
 * is the same class of bug for the visitor: the first run of this file found
 * the player respawning inside the hub floor after a void death, fixed in
 * src/respawn.js (holdUntilFloor).
 */

/* Wait for him to stand still on resident ground after a world change. */
async function evanSettled(page) {
  await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 15_000, polling: 100 })
  return evanFooting(page)
}

/* Drop the visitor far below the world, wait until Evan's chunk is gone. */
async function evictEvanChunk(page, { die }) {
  await page.evaluate((die) => {
    const { noa, game } = window
    game.survival.clearFallTracking()
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    /* Under VOID_Y (-70) kills; just above it, held with no gravity, is the
     * "long /tp" that evicts without a death. */
    noa.ents.setPosition(noa.playerEntity, [0.5, die ? -90 : -60, 0.5])
    if (!die) body.gravityMultiplier = 0
  }, die)
  await page.waitForFunction(() => {
    const { noa, game } = window
    const p = game.EVAN_POS
    const c = noa.world._getChunkByCoords(Math.floor(p[0]), Math.floor(p[1]) - 1, Math.floor(p[2]))
    return !c || c.isDisposed
  }, null, { timeout: 30_000, polling: 100 })
  /* A few hundred ms with the chunk gone, which is where he used to sink. */
  await page.waitForTimeout(600)
}

async function comeHome(page, { died }) {
  if (died) {
    await page.waitForFunction(() => window.game.survival.dead, null, { timeout: 15_000 })
    await page.locator('#respawn-btn').click()
    await page.waitForFunction(() => !window.game.survival.dead, null, { timeout: 10_000 })
  } else {
    await page.evaluate(() => {
      window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1
    })
    await typeCommand(page, '/hub')
    await arrivedAt(page, 'hub')
  }
  await waitForChunksIdle(page, 30_000).catch(() => {})
}

const expectSane = (f, label) => {
  const where = JSON.stringify(f)
  expect(f.feetSolid, `${label}: Evan's feet are inside ${f.feetIn} ${where}`).toBe(false)
  expect(f.chestSolid, `${label}: Evan's chest is inside a block ${where}`).toBe(false)
  expect(f.floorBelow, `${label}: nothing under Evan ${where}`).toBe(true)
}

test.describe('AI Evan after a world change and an evicted chunk', () => {
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => {
      const b = window.noa.ents.getPhysics(window.noa.playerEntity).body
      b.gravityMultiplier = 1
    })
    await leaveWorld(page)
  })

  for (const [poi, die] of [['omaha', true], ['harvard', false], ['bilibili', true]]) {
    test(`/tp ${poi} and back, then ${die ? 'a void death' : 'a long trip under the world'}: he is still on his floor`,
      async ({ page }) => {
        test.setTimeout(120_000)
        await installPlayWatch(page)
        const home = await evanSettled(page)
        expectSane(home, 'at the start')

        await typeCommand(page, `/tp ${poi}`)
        await arrivedAt(page, poi)
        await typeCommand(page, '/hub')
        await arrivedAt(page, 'hub')
        const settled = await evanSettled(page)
        expectSane(settled, 'after the round trip')

        await evictEvanChunk(page, { die })
        await comeHome(page, { died: die })

        const after = await evanSettled(page)
        expectSane(after, 'after his chunk came back')
        /* Same column, same height: his rest height did not move by the 0.03
         * he used to sink, let alone a block. He has no mind under webdriver
         * (main.js), so nothing else moves him. */
        expect(after.at[1], `he moved from ${settled.at} to ${after.at}`).toBeCloseTo(settled.at[1], 2)
        expect(Math.hypot(after.at[0] - settled.at[0], after.at[2] - settled.at[2])).toBeLessThan(0.05)

        const inv = await readInvariants(page)
        expect(inv.bad, JSON.stringify(inv)).toEqual([])
      })
  }

  /*
   * The order the full suite ran when it found the bug: 171 left in omaha,
   * the reset brought the visitor home through dimensions.enter rather than a
   * trip, 18 hovered the visitor at y=-68 with no gravity while the floor it
   * builds there meshed, then let go and died, and the next reset put the
   * visitor back at spawn with no respawn click at all.
   */
  test('the suite order that found it: enter omaha, reset home, hover in the void, die, reset', async ({ page }) => {
    test.setTimeout(120_000)
    await installPlayWatch(page)
    await typeCommand(page, '/tp omaha')
    await arrivedAt(page, 'omaha')
    await resetWorld(page)
    const settled = await evanSettled(page)
    expectSane(settled, 'after the reset home')

    await evictEvanChunk(page, { die: false })
    await page.waitForTimeout(2000)
    await page.evaluate(() => {
      window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1
      const { noa } = window
      noa.ents.setPosition(noa.playerEntity, [0.5, -80, 0.5])
    })
    await page.waitForFunction(() => window.game.survival.dead, null, { timeout: 15_000 })
    await resetWorld(page)
    await waitForChunksIdle(page, 30_000).catch(() => {})

    const after = await evanSettled(page)
    expectSane(after, 'after his chunk came back')
    expect(after.at[1], `he moved from ${settled.at} to ${after.at}`).toBeCloseTo(settled.at[1], 2)
  })
})
