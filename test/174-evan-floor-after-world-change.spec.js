import { test, expect } from './fixtures.js'
import { leaveWorld, resetWorld, waitForChunksIdle } from './helpers/world.js'
import { typeCommand, arrivedAt, evanFooting, readInvariants, installPlayWatch } from './helpers/play.js'

// Evan stays on his floor when his chunk is evicted and returns (fix dc9e99d, npc.js settleDown writes lastRest).
// The play-like tests pass even without the fix; the last test builds the exact window (body woken in the step between chunk removal and freeze) and fails without it.

async function evanSettled(page) {
  await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 15_000, polling: 100 })
  return evanFooting(page)
}

async function evictEvanChunk(page, { die }) {
  await page.evaluate((die) => {
    const { noa, game } = window
    game.survival.clearFallTracking()
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    // Below VOID_Y (-70) kills; just above, held with no gravity, evicts without a death.
    noa.ents.setPosition(noa.playerEntity, [0.5, die ? -90 : -60, 0.5])
    if (!die) body.gravityMultiplier = 0
  }, die)
  await page.waitForFunction(() => {
    const { noa, game } = window
    const p = game.EVAN_POS
    const c = noa.world._getChunkByCoords(Math.floor(p[0]), Math.floor(p[1]) - 1, Math.floor(p[2]))
    return !c || c.isDisposed
  }, null, { timeout: 30_000, polling: 100 })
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
  await waitForChunksIdle(page, 30_000, 'hub before the check')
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
        // He has no mind under webdriver (main.js), so nothing else moves him.
        expect(after.at[1], `he moved from ${settled.at} to ${after.at}`).toBeCloseTo(settled.at[1], 2)
        expect(Math.hypot(after.at[0] - settled.at[0], after.at[2] - settled.at[2])).toBeLessThan(0.05)

        const inv = await readInvariants(page)
        expect(inv.bad, JSON.stringify(inv)).toEqual([])
      })
  }

  // Suite order that found it: 171 in omaha, reset home, 18's void hover and death, reset.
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
    await waitForChunksIdle(page, 30_000, 'after respawn and reset')

    const after = await evanSettled(page)
    expectSane(after, 'after his chunk came back')
    expect(after.at[1], `he moved from ${settled.at} to ${after.at}`).toBeCloseTo(settled.at[1], 2)
  })

  // Visitor one chunk west keeps noa running physics while his floor chunk is removed and his body woken for one step.
  test('his chunk is evicted while the visitor stays in a loaded chunk: he is put back on his floor', async ({ page }) => {
    test.setTimeout(60_000)
    await typeCommand(page, '/tp omaha')
    await arrivedAt(page, 'omaha')
    await typeCommand(page, '/hub')
    await arrivedAt(page, 'hub')
    const settled = await evanSettled(page)
    expectSane(settled, 'after the round trip')

    const trace = await page.evaluate(async () => {
      const { noa, game } = window
      const w = noa.world, s = w._chunkSize
      const p = game.EVAN_POS
      const [i, j, k] = w._coordsToChunkIndexes(Math.floor(p[0]), Math.floor(p[1]) - 1, Math.floor(p[2]))
      const vx = i * s - 12.5, vz = p[2]
      let vy = p[1] + 20
      while (vy > p[1] - 10 && noa.getBlock(Math.floor(vx), vy - 1, Math.floor(vz)) === 0) vy--
      noa.ents.setPosition(noa.playerEntity, vx, vy, vz)
      await new Promise(r => setTimeout(r, 300))
      const visitor = w._coordsToChunkIndexes(...noa.ents.getPosition(noa.playerEntity))
      if (visitor.join() === [i, j, k].join()) throw new Error('the visitor is in his chunk')
      const body = noa.ents.getPhysics(game.aiEvan.entity).body
      let removed = false
      const wake = (id) => { if (id.startsWith(`${i}|${j}|${k}|`)) { removed = true; body.applyImpulse([0, 0, 0]) } }
      w.on('chunkBeingRemoved', wake)
      w._chunksToRemove.add(i, j, k)
      const t0 = performance.now()
      while (!removed && performance.now() - t0 < 5000) await new Promise(r => setTimeout(r, 16))
      w.off('chunkBeingRemoved', wake)
      return { removed, visitor, evan: [i, j, k] }
    })
    expect(trace.removed, JSON.stringify(trace)).toBe(true)
    await waitForChunksIdle(page, 30_000, 'after Evan\'s chunk was removed')
    await page.waitForTimeout(1000)

    const after = await evanSettled(page)
    expectSane(after, 'after his chunk came back')
    expect(after.at[1], `he moved from ${settled.at} to ${after.at}`).toBeCloseTo(settled.at[1], 2)
  })
})
