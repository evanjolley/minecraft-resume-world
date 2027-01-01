import { test, expect } from './fixtures.js'
import {
  ID, SURFACE_Y, HEADING, aim, holdMouse, targetedBlock, getBlock, setBlock,
  waitTicks, useGamemode, SPAWN, invCount,
} from './helpers/world.js'

// Mining times are recovered from interact.js's published { frac, dt } (total = sum dt / frac), so a 300 ms chew measures a 7.5 s break.
// Minecraft: ticks = ceil(hardness * (canHarvest ? 30 : 100) / toolSpeed). Stone: hand 7.5, wooden 1.15, stone 0.6, iron 0.4, diamond 0.3, netherite 0.25, golden 0.2 (wiki).

/** East is -X in this engine. */
const TARGET = [-3, SURFACE_Y + 1, Math.floor(SPAWN[2])]
const RIG_MIN = [-4, SURFACE_Y - 1, TARGET[2] - 1]
const RIG_MAX = [0, SURFACE_Y + 2, TARGET[2] + 1]

const STONE = {
  hand: 7.5,
  wooden_pickaxe: 1.15,
  stone_pickaxe: 0.6,
  iron_pickaxe: 0.4,
  diamond_pickaxe: 0.3,
  netherite_pickaxe: 0.25,
  golden_pickaxe: 0.2,
}

const floorIds = (page) =>
  page.evaluate(() => window.game.drops.list.map(d => d.id))

// Tool item ids are positional above ITEM_BASE.
const idOf = (page, key) => page.evaluate((k) => window.game.itemId(k), key)

async function hold(page, key) {
  await page.evaluate(() => {
    window.game.inventory.slots[0] = null
    window.game.inventory.select(0)
  })
  if (!key) return
  const id = await idOf(page, key)
  await page.evaluate((i) => {
    window.game.inventory.slots[0] = { id: i, count: 1 }
    window.game.inventory.emitChange()
  }, id)
}

async function aimAtTarget(page, terrain, id) {
  await terrain.keep(RIG_MIN, RIG_MAX)
  await page.evaluate(([min, max, floorId]) => {
    for (let x = min[0]; x <= max[0]; x++) {
      for (let z = min[2]; z <= max[2]; z++) {
        window.noa.setBlock(floorId, x, min[1], z)
        for (let y = min[1] + 1; y <= max[1]; y++) window.noa.setBlock(0, x, y, z)
      }
    }
  }, [RIG_MIN, RIG_MAX, ID.stone])
  await setBlock(page, id, ...TARGET)
  await aim(page, { heading: HEADING.eastMinusX, pitch: 0 })
  expect(await targetedBlock(page)).toMatchObject({ position: TARGET })
}

// Holds the button until the game has published one mid-break sample, then lets go. A fixed
// wall-clock hold raced the tick loop: on a slow runner the press and the release could both land
// between two ticks, so the game never saw the button held and there was nothing to measure.
// One sample is enough, since total = elapsed / frac exactly.
async function breakSeconds(page) {
  await page.evaluate(() => {
    window.__prog = []
    window.__progOff = window.game.interaction.onBreakProgress(
      (e) => { if (e.position) window.__prog.push([e.frac, e.dt]) })
  })
  await page.mouse.down()
  await page.waitForFunction(() => window.__prog.some(([frac]) => frac > 0 && frac < 1))
  await page.mouse.up()
  await waitTicks(page, 2)
  return page.evaluate(() => {
    window.__progOff()
    // frac clamps to 1 on the breaking frame, so walk cumulative dt to the last sample before the pop.
    let elapsed = 0
    let best = 0
    for (const [frac, dt] of window.__prog) {
      elapsed += dt
      if (frac > 0 && frac < 1) best = elapsed / frac
    }
    return best
  })
}

test.describe('tool mining speed', () => {
  test.beforeEach(async ({ page }) => { await useGamemode(page, 'survival') })

  test('a bare hand takes Minecraft\'s seven and a half seconds on stone',
    async ({ page, terrain }) => {
      await hold(page, null)
      await aimAtTarget(page, terrain, ID.stone)
      expect(await breakSeconds(page)).toBeCloseTo(STONE.hand, 2)
    })

  test('an iron pickaxe is Minecraft\'s 18.75 times faster than a fist',
    async ({ page, terrain }) => {
      await hold(page, null)
      await aimAtTarget(page, terrain, ID.stone)
      const hand = await breakSeconds(page)

      await hold(page, 'iron_pickaxe')
      await waitTicks(page, 2)
      const iron = await breakSeconds(page)

      expect(iron).toBeCloseTo(STONE.iron_pickaxe, 2)
      expect(hand / iron).toBeCloseTo(STONE.hand / STONE.iron_pickaxe, 1)
    })

  test('every pickaxe tier hits its published number on stone',
    async ({ page, terrain }) => {
      await aimAtTarget(page, terrain, ID.stone)
      for (const [key, want] of Object.entries(STONE)) {
        // The fast tiers can finish the break before the release lands; put the stone back.
        await setBlock(page, ID.stone, ...TARGET)
        await hold(page, key === 'hand' ? null : key)
        await waitTicks(page, 2)
        expect(await breakSeconds(page), `${key} on stone`).toBeCloseTo(want, 2)
      }
    })

  test('the wrong tool is no better than no tool', async ({ page, terrain }) => {
    await aimAtTarget(page, terrain, ID.stone)

    await hold(page, 'iron_shovel')
    await waitTicks(page, 2)
    // A shovel is not in stone's mineable tag: same 7.5 s as a fist.
    expect(await breakSeconds(page)).toBeCloseTo(STONE.hand, 2)
  })

  test('an axe is for wood and a shovel is for dirt', async ({ page, terrain }) => {
    await aimAtTarget(page, terrain, ID.planks)
    await hold(page, 'iron_axe')
    await waitTicks(page, 2)
    expect(await breakSeconds(page)).toBeCloseTo(0.5, 2)

    await aimAtTarget(page, terrain, ID.dirt)
    await hold(page, 'iron_shovel')
    await waitTicks(page, 2)
    // 2.5 ticks rounds up to 3: 0.15 s.
    expect(await breakSeconds(page)).toBeCloseTo(0.15, 2)
  })
})

test.describe('tools and what a block drops', () => {
  test.beforeEach(async ({ page }) => { await useGamemode(page, 'survival') })

  test('stone punched by hand breaks and leaves nothing', async ({ page, terrain }) => {
    await hold(page, null)
    await aimAtTarget(page, terrain, ID.stone)

    await holdMouse(page, 8000)

    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await floorIds(page),
      'stone dropped cobblestone to a bare hand').toEqual([])
    expect(await invCount(page, ID.cobblestone)).toBe(0)
  })

  test('the same stone drops cobblestone to a pickaxe', async ({ page, terrain }) => {
    await hold(page, 'iron_pickaxe')
    await aimAtTarget(page, terrain, ID.stone)
    await holdMouse(page, 600)

    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await floorIds(page)).toEqual([ID.cobblestone])
  })

  test('a wooden pickaxe on diamond ore yields nothing', async ({ page, terrain }) => {
    // Vanilla needs_iron_tool: breaks, but drops nothing.
    const DIAMOND_ORE = 16
    await hold(page, 'wooden_pickaxe')
    await aimAtTarget(page, terrain, DIAMOND_ORE)

    expect(await breakSeconds(page)).toBeCloseTo(7.5, 2)

    await holdMouse(page, 8000)
    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await floorIds(page),
      'a wooden pickaxe got diamond ore out of the ground').toEqual([])
  })

  test('an iron pickaxe on diamond ore yields a DIAMOND', async ({ page, terrain }) => {
    const DIAMOND_ORE = 16
    await hold(page, 'iron_pickaxe')
    await aimAtTarget(page, terrain, DIAMOND_ORE)

    await holdMouse(page, 1000)
    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await floorIds(page)).toEqual([await idOf(page, 'diamond')])
  })

  test('coal ore drops coal', async ({ page, terrain }) => {
    await hold(page, 'stone_pickaxe')
    await aimAtTarget(page, terrain, await idOf(page, 'coal_ore'))
    await holdMouse(page, 3000)

    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await floorIds(page)).toEqual([await idOf(page, 'coal')])
  })

  test('shears take leaves whole', async ({ page, terrain }) => {
    const LEAVES = await idOf(page, 'oak_leaves')
    await hold(page, 'shears')
    await aimAtTarget(page, terrain, LEAVES)
    await holdMouse(page, 2000)

    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await floorIds(page)).toEqual([LEAVES])
  })

  test('an axe on leaves does not give leaves back', async ({ page, terrain }) => {
    // Vanilla rolls a 2% stick off leaves, so the floor is not asserted empty.
    const LEAVES = await idOf(page, 'oak_leaves')
    await hold(page, 'iron_axe')
    await aimAtTarget(page, terrain, LEAVES)
    await holdMouse(page, 2000)

    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await floorIds(page)).not.toContain(LEAVES)
  })
})
