import { test, expect } from './fixtures.js'
import {
  ID, SURFACE_Y, HEADING, aim, holdMouse, targetedBlock, getBlock, setBlock,
  waitTicks, useGamemode, gamemode, standOnBedrock, SPAWN,
} from './helpers/world.js'
import { shotRegion } from './helpers/shots.js'

// noa clamps pitch just short of a right angle.
const DOWN = Math.PI / 2

// blocks.js hardness is bare-handed seconds.
const GRASS_BREAK_MS = 900

// The hub paves the spawn row, so tests lay their own grass.
const Z = Math.floor(SPAWN[2])
const grassUnderfoot = async (page, terrain) => {
  await terrain.keep([0, SURFACE_Y - 1, Z], [0, SURFACE_Y - 1, Z])
  await setBlock(page, ID.grass, 0, SURFACE_Y - 1, Z)
}

const invCount = (page, id) => page.evaluate((want) => window.game.inventory.slots
  .filter(s => s && s.id === want)
  .reduce((n, s) => n + s.count, 0), id)

// Adventure is the default, so every test asks for survival (10-gamemode covers adventure).
test.describe('mining', () => {
  test.beforeEach(async ({ page }) => {
    await useGamemode(page, 'survival')
    expect(await gamemode(page)).toBe('survival')
  })

  test('breaking grass drops dirt, not grass', async ({ page, terrain }) => {
    await grassUnderfoot(page, terrain)
    await aim(page, { pitch: DOWN })

    expect(await targetedBlock(page)).toMatchObject({ position: [0, SURFACE_Y - 1, Z] })

    await holdMouse(page, GRASS_BREAK_MS + 600)

    expect(await getBlock(page, 0, SURFACE_Y - 1, Z)).toBe(ID.air)
    // MC drop rule: grass drops dirt.
    expect(await invCount(page, ID.dirt)).toBe(1)
    expect(await invCount(page, ID.grass)).toBe(0)
  })

  test('releasing early throws the progress away instead of banking it',
    async ({ page, terrain }) => {
      await grassUnderfoot(page, terrain)
      await aim(page, { pitch: DOWN })

      // Two partial holds total more than one break time; progress must not survive release.
      await holdMouse(page, 500)
      await waitTicks(page, 3)
      await holdMouse(page, 600)

      expect(await getBlock(page, 0, SURFACE_Y - 1, Z)).toBe(ID.grass)
      expect(await invCount(page, ID.dirt)).toBe(0)
    })

  test('bedrock never breaks, however long you hold', async ({ page, terrain }) => {
    // Floor height comes from the game (worldFloor).
    const floor = await standOnBedrock(page, terrain)
    await aim(page, { pitch: DOWN })

    expect(await getBlock(page, 0, floor, 0)).toBe(ID.bedrock)
    expect(await targetedBlock(page)).toMatchObject({ position: [0, floor, 0] })

    // Bedrock still records hits: vanilla keeps the hit sound.
    await page.mouse.down({ button: 'left' })
    const hits = await page.evaluate(() => new Promise((resolve) => {
      const seen = []
      const off = window.game.interaction.onBreakProgress(
        (e) => { if (e.position) seen.push(e.frac) })
      setTimeout(() => { off(); resolve(seen) }, 3000)
    }))
    await page.mouse.up({ button: 'left' })
    await waitTicks(page, 2)

    expect(await getBlock(page, 0, floor, 0)).toBe(ID.bedrock)
    expect(await invCount(page, ID.bedrock)).toBe(0)
    expect(hits.length, 'punching bedrock published no progress at all')
      .toBeGreaterThan(10)
    // Non-zero progress would draw a crack on unbreakable bedrock.
    expect(hits.every(f => f === 0), 'bedrock accumulated break progress').toBe(true)
  })
})

test.describe('placing', () => {
  test.beforeEach(async ({ page }) => { await useGamemode(page, 'survival') })

  // A wall two east (east is -X). Looking flat targets a free face; looking down targets one inside the player, which must be refused.
  const WALL = [-2, SURFACE_Y + 1, Math.floor(SPAWN[2])]

  test('right-clicking a block face places from the selected hotbar slot',
    async ({ page, terrain }) => {
      await terrain.keep([-2, SURFACE_Y, WALL[2]], [-1, SURFACE_Y + 1, WALL[2]])
      await page.evaluate(([z, y]) => {
        for (const yy of [y, y + 1]) window.noa.setBlock(0, -1, yy, z)
      }, [WALL[2], SURFACE_Y])
      await setBlock(page, ID.planks, ...WALL)
      await page.evaluate(() => window.game.inventory.add(5, 10))

      await aim(page, { heading: HEADING.eastMinusX, pitch: 0 })
      expect(await targetedBlock(page)).toMatchObject({ position: WALL })

      await page.mouse.down({ button: 'right' })
      await page.mouse.up({ button: 'right' })
      await waitTicks(page, 2)

      expect(await getBlock(page, -1, SURFACE_Y + 1, WALL[2])).toBe(ID.planks)
      expect(await invCount(page, ID.planks)).toBe(9)
    })

  test('placing is refused when the block would be inside the player',
    async ({ page }) => {
      await page.evaluate(() => window.game.inventory.add(5, 10))
      await aim(page, { pitch: DOWN })

      // Without the entity-overlap check this entombs you.
      expect(await targetedBlock(page)).toMatchObject({
        position: [0, SURFACE_Y - 1, Math.floor(SPAWN[2])], adjacent: [0, SURFACE_Y, Math.floor(SPAWN[2])],
      })

      await page.mouse.down({ button: 'right' })
      await page.mouse.up({ button: 'right' })
      await waitTicks(page, 2)

      expect(await getBlock(page, 0, SURFACE_Y, Math.floor(SPAWN[2]))).toBe(ID.air)
      expect(await invCount(page, ID.planks), 'an item was consumed by a refused place')
        .toBe(10)
    })

  test('opening the inventory with E does not also place a block', async ({ page, terrain }) => {
    // noa binds alt-fire to KeyE too; both fire on one keydown, alt-fire first.
    await terrain.keep([-2, SURFACE_Y, 0], [-1, SURFACE_Y + 1, 0])
    await setBlock(page, ID.planks, ...WALL)
    await page.evaluate(() => window.game.inventory.add(5, 10))
    await aim(page, { heading: HEADING.eastMinusX, pitch: 0 })

    await page.keyboard.press('KeyE')
    await waitTicks(page, 2)

    expect(await getBlock(page, -1, SURFACE_Y + 1, 0),
      'E placed a block on its way to opening the inventory').toBe(ID.air)
    expect(await invCount(page, ID.planks)).toBe(10)
  })

  test('the block outline and crack overlay draw on the targeted block',
    async ({ page, terrain }) => {
      // Visual only.
      await terrain.keep([0, SURFACE_Y - 1, 0], [0, SURFACE_Y - 1, 0])
      await aim(page, { pitch: DOWN * 0.75 })
      await page.mouse.down({ button: 'left' })
      await page.waitForTimeout(500)
      await shotRegion(page, 'mining-crack', 'crosshair')
      await page.mouse.up({ button: 'left' })
    })
})
