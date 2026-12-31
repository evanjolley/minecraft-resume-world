/*
 * The world registry (src/dimensions.js): the hub plus one world per POI.
 * The Nether, mountains and archive worlds this file used to cover were cut
 * (docs/CUT-FEATURES.md); what is left is switching between the hub and a
 * POI world, and /world staying operator-only.
 */
import { test, expect } from './fixtures.js'
import { chatCommand, grantOp, visibleCommands, waitFrames, waitTicks } from './helpers/world.js'

const POI_WORLD = 'poi:omaha'

const enter = (page, name) => page.evaluate(n => window.game.dimensions.enter(n), name)

async function settleChunks(page) {
  await waitTicks(page, 20)
  await waitFrames(page, 10)
}

const survey = (page) => page.evaluate(() => ({
  active: window.game.dimensions.active,
  worldName: window.noa.worldName,
  island: window.game.dimensions.islandDimension,
  terrain: window.game.terrain,
}))

test.afterEach(async ({ page }) => {
  if (await page.evaluate(() => window.game.dimensions.active) !== 'overworld') {
    await enter(page, 'overworld')
    await settleChunks(page)
  }
})

test('the registry is the hub plus one world per POI, and you boot into the hub', async ({ page }) => {
  const names = await page.evaluate(() => window.game.dimensions.names)
  expect(names[0]).toBe('overworld')
  expect(names.slice(1).every(n => n.startsWith('poi:'))).toBe(true)
  const s = await survey(page)
  expect(s.active).toBe('overworld')
  expect(s.island).toBe('overworld')
})

test('hopping back and forth does not rebuild anything', async ({ page }) => {
  expect((await enter(page, POI_WORLD)).ok).toBe(true)
  await settleChunks(page)
  const poiWidth = (await survey(page)).terrain.width

  await enter(page, 'overworld')
  await settleChunks(page)
  expect((await survey(page)).terrain.width).toBe(128)
  // Still built while standing somewhere else: the second entry reuses it.
  expect(await page.evaluate(() => window.game.dimensions.loaded)).toContain(POI_WORLD)

  const back = await enter(page, POI_WORLD)
  expect(back.ok).toBe(true)
  await settleChunks(page)
  const s = await survey(page)
  expect(s.active).toBe(POI_WORLD)
  expect(s.island).toBe(POI_WORLD)
  expect(s.terrain.width).toBe(poiWidth)
})

test('/world switches, and it is still operator-only', async ({ page }) => {
  await page.evaluate(() => window.game.authority.requestDeop())
  expect(await visibleCommands(page)).not.toContain('world')

  await grantOp(page)
  const opped = await visibleCommands(page)
  expect(opped).toContain('world')
  expect(opped).toContain('dimension')

  const out = await chatCommand(page, `/world ${POI_WORLD}`)
  expect(out.some(l => l.kind === 'error')).toBe(false)
  await page.waitForFunction((w) => window.game.dimensions.active === w,
    POI_WORLD, { timeout: 30_000, polling: 100 })

  // The alias reaches the same switch.
  await chatCommand(page, '/dimension overworld')
  await page.waitForFunction(() => window.game.dimensions.active === 'overworld',
    null, { timeout: 30_000, polling: 100 })
  await settleChunks(page)
  expect((await survey(page)).terrain.width).toBe(128)
})
