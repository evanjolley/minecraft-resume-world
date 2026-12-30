import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, useGamemode, doubleTapFly, getBlock, ID, look, HEADING,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * BLOCKS PART 4 (docs/fidelity/CHECKLIST.md, Blocks): doors, the four extra
 * trapdoor woods, lanterns, soul torches, levers, crops, saplings, sugar
 * cane. Ids duplicated on purpose so a renumber fails here loudly.
 */
const OAK_DOOR = 4352 // 32 states: facing x hinge x open x half
const IRON_DOOR = OAK_DOOR + 12 * 32
const MANGROVE_TRAPDOOR = 4768
const LANTERN = 4832 // lantern, lantern_hanging, soul_lantern, soul_lantern_hanging
const SOUL_TORCH = 4836
const LEVER = 4849 // the item, floor north off; 24 states from 4841
const WHEAT = 4865
const SAPLING = 4885
const SUGAR_CANE = 4893
const FARMLAND = 4894

const PY = 200
const CX = 60
const CZ = 40

async function pad(page) {
  await useGamemode(page, 'creative')
  await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 4, CZ + 0.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })
  await page.evaluate(([cx, cz, y, stone, air]) => {
    for (let dx = -5; dx <= 5; dx++) {
      for (let dz = -5; dz <= 5; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 4; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, ID.stone, ID.air])
  await waitTicks(page, 2)
}

// No crosshair target, so placement reads as a command: the top face, the player's facing.
const put = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => { window.noa.targetedBlock = null; window.noa.setBlock(i, a, b, c) }, [id, x, y, z])
const keyAt = (page, x, y, z) => page.evaluate(async ([a, b, c]) => {
  const { BLOCK_BY_ID } = await window.__src('blocks.js')
  return BLOCK_BY_ID.get(window.noa.getBlock(a, b, c))?.key ?? 'air'
}, [x, y, z])
const use = (page, x, y, z) => page.evaluate(async ([a, b, c]) => {
  const { usePart3Block } = await window.__src('blocks.js')
  return usePart3Block(window.noa, window.noa.getBlock(a, b, c), [a, b, c])
}, [x, y, z])
const boxes = (page, id) => page.evaluate((i) => window.game.shapes.shapeBoxesFor(i) ?? null, id)

test('doors: two tall, facing from the player, open from either half, iron stays shut, double doors hinge right', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
  await put(page, OAK_DOOR, CX, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('oak_door_south_left_lower')
  expect(await keyAt(page, CX, y + 1, CZ)).toBe('oak_door_south_left_upper')
  // Closed, facing south: the 3 px slab on the north edge, and it collides.
  expect(await boxes(page, await getBlock(page, CX, y, CZ))).toEqual([[0, 0, 0, 1, 1, 3 / 16]])

  // Open from the top half: both halves swing; left hinge lies along the east (-x) side.
  expect(await use(page, CX, y + 1, CZ)).toBe(true)
  expect(await keyAt(page, CX, y, CZ)).toBe('oak_door_south_left_open_lower')
  expect(await keyAt(page, CX, y + 1, CZ)).toBe('oak_door_south_left_open_upper')
  expect(await boxes(page, await getBlock(page, CX, y, CZ))).toEqual([[0, 0, 0, 3 / 16, 1, 1]])
  expect(await use(page, CX, y, CZ)).toBe(true)
  expect(await keyAt(page, CX, y + 1, CZ)).toBe('oak_door_south_left_upper')

  // Second door to the west of it (+x): its left-hand neighbour (east) is a
  // left-hinged door of the same kind, so it hinges right.
  await put(page, OAK_DOOR, CX + 1, y, CZ)
  expect(await keyAt(page, CX + 1, y, CZ)).toBe('oak_door_south_right_lower')

  // Breaking either half takes the other.
  await put(page, ID.air, CX, y + 1, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(ID.air)
  // No room above: no door.
  await put(page, ID.stone, CX - 2, y + 1, CZ)
  await put(page, OAK_DOOR, CX - 2, y, CZ)
  expect(await getBlock(page, CX - 2, y, CZ)).toBe(ID.air)

  // Iron does not open by hand.
  await put(page, IRON_DOOR, CX + 3, y, CZ)
  expect(await keyAt(page, CX + 3, y + 1, CZ)).toBe('iron_door_south_left_upper')
  expect(await use(page, CX + 3, y, CZ)).toBe(false)

  // The item: one Oak Door, which places the canonical id.
  const item = await page.evaluate(async () => {
    const items = await window.__src('items.js')
    return { places: items.itemPlaces(items.ITEM_BY_KEY.get('oak_door').id),
      upper: items.ITEM_BY_KEY.has('oak_door_south_left_upper') }
  })
  expect(item).toEqual({ places: OAK_DOOR, upper: false })
})

test('new trapdoor woods, lanterns, soul torches and levers place their states', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, MANGROVE_TRAPDOOR, CX, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toMatch(/^mangrove_trapdoor/)
  expect(await use(page, CX, y, CZ)).toBe(true)
  expect(await keyAt(page, CX, y, CZ)).toMatch(/_open$/)

  // Lantern: a top-face click stands it; an underside click hangs it.
  await put(page, LANTERN, CX + 1, y, CZ)
  expect(await keyAt(page, CX + 1, y, CZ)).toBe('lantern')
  await put(page, ID.stone, CX + 2, y + 2, CZ)
  const hung = await page.evaluate(([id, x, yy, z]) => {
    const noa = window.noa
    noa.targetedBlock = { position: [x, yy + 1, z], normal: [0, -1, 0], adjacent: [x, yy, z] }
    noa.setBlock(id, x, yy, z)
    noa.targetedBlock = null
    return noa.getBlock(x, yy, z)
  }, [LANTERN + 2, CX + 2, y + 1, CZ])
  expect(hung).toBe(LANTERN + 3)
  expect(await boxes(page, LANTERN)).toEqual([
    [5 / 16, 0, 5 / 16, 11 / 16, 7 / 16, 11 / 16], [6 / 16, 7 / 16, 6 / 16, 10 / 16, 9 / 16, 10 / 16]])
  const light = await page.evaluate(() => [window.blockLight.EMISSION.lantern, window.blockLight.EMISSION.soul_lantern,
    window.blockLight.EMISSION.soul_torch])
  expect(light).toEqual([15, 10, 10])

  await put(page, SOUL_TORCH, CX + 3, y, CZ)
  expect(await keyAt(page, CX + 3, y, CZ)).toBe('soul_torch')

  // Lever: floor placement takes the player's facing; right-click toggles on and off.
  await look(page, { heading: HEADING.northMinusZ, pitch: 0 })
  await put(page, LEVER, CX - 1, y, CZ)
  expect(await keyAt(page, CX - 1, y, CZ)).toBe('lever')
  expect(await use(page, CX - 1, y, CZ)).toBe(true)
  expect(await keyAt(page, CX - 1, y, CZ)).toBe('lever_floor_north_on')
  expect(await use(page, CX - 1, y, CZ)).toBe(true)
  expect(await keyAt(page, CX - 1, y, CZ)).toBe('lever')
  // A wall lever hangs on its wall and drops with it.
  await put(page, ID.stone, CX - 3, y, CZ + 1)
  const wall = await page.evaluate(([id, x, yy, z]) => {
    const noa = window.noa
    noa.targetedBlock = { position: [x, yy, z + 1], normal: [0, 0, -1], adjacent: [x, yy, z] }
    noa.setBlock(id, x, yy, z)
    noa.targetedBlock = null
    return noa.getBlock(x, yy, z)
  }, [LEVER, CX - 3, y, CZ])
  expect(await keyAt(page, CX - 3, y, CZ)).toBe('lever_wall_north')
  expect(wall).toBe(4841) // wall north, off: the first state
  await put(page, ID.air, CX - 3, y, CZ + 1)
  expect(await getBlock(page, CX - 3, y, CZ)).toBe(ID.air)
})

test('seeds place crops, sugar cane places cane, and the drops follow vanilla loot tables', async ({ page }) => {
  await pad(page)
  const info = await page.evaluate(async () => {
    const items = await window.__src('items.js')
    const p = (k) => items.itemPlaces(items.ITEM_BY_KEY.get(k).id)
    const rule = (k) => items.dropRuleForKey(k)?.why ?? null
    return {
      seeds: [p('wheat_seeds'), p('carrot'), p('potato'), p('beetroot_seeds'), p('sugar_cane'), p('wheat')],
      cropItem: items.ITEM_BY_KEY.has('wheat_stage0'),
      ripe: rule('wheat_stage7'), unripe: rule('wheat_stage3'), cane: rule('sugar_cane_block'),
    }
  })
  expect(info.seeds).toEqual([WHEAT, WHEAT + 8, WHEAT + 12, WHEAT + 16, SUGAR_CANE, 0])
  expect(info.cropItem).toBe(false)
  expect(info.ripe).toContain('age 7')
  expect(info.unripe).toContain('seed')
  expect(info.cane).toContain('Sugar Cane')
  // A crop needs ground under it: farmland (part 5, test/135).
  const y = PY + 1
  await put(page, FARMLAND, CX, PY, CZ)
  await put(page, WHEAT + 7, CX, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('wheat_stage7')
  await put(page, ID.air, CX, PY, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(ID.air)
})

test('part 4 blocks render', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  for (let i = 0; i < 9; i++) await put(page, ID.stone, CX - 4 + i, y, CZ - 3)
  await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
  await put(page, OAK_DOOR, CX - 4, y, CZ - 1)
  await put(page, OAK_DOOR + 5 * 32, CX - 3, y, CZ - 1) // dark oak
  await use(page, CX - 3, y, CZ - 1)
  await put(page, IRON_DOOR, CX - 2, y, CZ - 1)
  await put(page, LANTERN, CX - 1, y, CZ - 1)
  await put(page, LANTERN + 2, CX - 1, y + 1, CZ - 2)
  await put(page, SOUL_TORCH, CX, y, CZ - 1)
  await put(page, LEVER, CX + 1, y, CZ - 1)
  for (const [dx, dz] of [[2, -1], [2, 0], [3, -1]]) await put(page, FARMLAND, CX + dx, PY, CZ + dz)
  await put(page, WHEAT + 7, CX + 2, y, CZ - 1)
  await put(page, WHEAT + 3, CX + 2, y, CZ)
  await put(page, WHEAT + 11, CX + 3, y, CZ - 1)
  await put(page, SAPLING, CX + 3, y, CZ)
  // Cane on sand with water beside the sand (part 5 rule).
  await put(page, 63, CX + 4, PY, CZ - 1) // sand
  await put(page, 636, CX + 5, PY, CZ - 1) // water
  await put(page, SUGAR_CANE, CX + 4, y, CZ - 1)
  await put(page, SUGAR_CANE, CX + 4, y + 1, CZ - 1)
  await put(page, MANGROVE_TRAPDOOR, CX + 4, y, CZ)
  await teleport(page, CX + 0.5, y + 2, CZ + 4.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.35 })
  await waitTicks(page, 10)
  await shot(page, 'blocks-part4')
})
