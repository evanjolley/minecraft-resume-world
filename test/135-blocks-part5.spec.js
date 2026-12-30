import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, useGamemode, doubleTapFly, getBlock, ID, look, HEADING,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * BLOCKS PART 5 (docs/fidelity/CHECKLIST.md, Blocks): farmland and the hoe,
 * the crop and sugar cane survival rules, the full door hinge rule, pressed
 * buttons and plates, fence gates in walls and fences joining gates, rail
 * shapes, glazed terracotta facing and the cube-family face audit.
 * Ids duplicated on purpose so a renumber fails here loudly.
 */
const FARMLAND = 4894
const WHEAT = 4865
const SUGAR_CANE = 4893
const OAK_DOOR = 4352
const OAK_BUTTON = 4002 // floor south, the item
const STONE_BUTTON = 3998 + 12 * 8 + 4
const OAK_PLATE = 3982
const OAK_GATE = 4110 // north closed; the item is south closed (+2)
const OAK_FENCE = 726
const COBBLE_WALL = 2402
const SAND = 63
const WATER = 636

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
    for (let dx = -6; dx <= 6; dx++) {
      for (let dz = -6; dz <= 6; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 4; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, ID.stone, ID.air])
  await waitTicks(page, 2)
}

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
const hoe = (page, x, y, z, held = 'wooden_hoe') => page.evaluate(async ([a, b, c, h]) => {
  const { useHoe } = await window.__src('blocks.js')
  return useHoe(window.noa, window.noa.getBlock(a, b, c), [a, b, c], h, [0, 1, 0])
}, [x, y, z, held])
const boxes = (page, id) => page.evaluate((i) => window.game.shapes.shapeBoxesFor(i) ?? null, id)
/** The drawn model's boxes (x0..z1 only), for shapes that do not collide. */
const model = (page, id) => page.evaluate(async (i) => {
  const { BLOCK_BY_ID } = await window.__src('blocks.js')
  const { SHAPE_BOXES } = await window.__src('blockMeshes.js')
  return SHAPE_BOXES[BLOCK_BY_ID.get(i).shape].map(b => b.slice(0, 6))
}, id)

test('a hoe tills grass and dirt into farmland; crops need farmland; cane needs water or cane', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, ID.grass, CX, PY, CZ)
  expect(await hoe(page, CX, PY, CZ, 'stick')).toBe(false)
  expect(await hoe(page, CX, PY, CZ)).toBe(true)
  expect(await keyAt(page, CX, PY, CZ)).toBe('farmland')
  // farmland.json: 15 px tall, and the player stands on it at that height.
  expect(await boxes(page, FARMLAND)).toEqual([[0, 0, 0, 1, 15 / 16, 1]])
  // Not with a block on top.
  await put(page, ID.dirt, CX + 1, PY, CZ)
  await put(page, ID.stone, CX + 1, y, CZ)
  expect(await hoe(page, CX + 1, PY, CZ)).toBe(false)
  expect(await keyAt(page, CX + 1, PY, CZ)).toBe('dirt')

  // Wheat on farmland stays; on stone it pops; taking the farmland away pops it.
  await put(page, WHEAT, CX, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('wheat_stage0')
  await put(page, WHEAT, CX + 2, y, CZ)
  expect(await getBlock(page, CX + 2, y, CZ)).toBe(ID.air)
  await put(page, ID.stone, CX, PY, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(ID.air)

  // Sugar cane: sand with water beside it holds a column; on stone, or on
  // dry sand, it pops; breaking the bottom cane takes the column with it.
  await put(page, SAND, CX - 3, PY, CZ)
  await put(page, SUGAR_CANE, CX - 3, y, CZ)
  expect(await getBlock(page, CX - 3, y, CZ)).toBe(ID.air)
  await put(page, WATER, CX - 4, PY, CZ)
  for (let i = 0; i < 3; i++) await put(page, SUGAR_CANE, CX - 3, y + i, CZ)
  expect(await keyAt(page, CX - 3, y + 2, CZ)).toBe('sugar_cane_block')
  await put(page, SUGAR_CANE, CX - 1, y, CZ)
  expect(await getBlock(page, CX - 1, y, CZ)).toBe(ID.air)
  await put(page, ID.air, CX - 3, y, CZ)
  expect([await getBlock(page, CX - 3, y + 1, CZ), await getBlock(page, CX - 3, y + 2, CZ)]).toEqual([ID.air, ID.air])
})

test('door hinge follows DoorBlock.getHinge: solid sides, neighbouring doors, then the click', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
  // Facing south, the player's right is west (+x). Solid blocks there push the hinge right.
  await put(page, ID.stone, CX + 1, y, CZ)
  await put(page, ID.stone, CX + 1, y + 1, CZ)
  await put(page, OAK_DOOR, CX, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('oak_door_south_right_lower')
  // Solid on the left (east, -x) keeps it left.
  await put(page, ID.stone, CX - 4, y, CZ)
  await put(page, OAK_DOOR, CX - 3, y, CZ)
  expect(await keyAt(page, CX - 3, y, CZ)).toBe('oak_door_south_left_lower')
  // A tie with a click on the right-hand half of the block below: right.
  const hinge = await page.evaluate(async ([x, yy, z]) => {
    const { doorHinge, DOOR_OF } = await window.__src('blocks.js')
    const d = DOOR_OF.get(4352)
    const s = { ...d, facing: 'south' }
    // This world's +x is west, the player's right when looking south.
    return [doorHinge(window.noa, s, x, yy, z, [0.8, 0.5]), doorHinge(window.noa, s, x, yy, z, [0.2, 0.5]),
      doorHinge(window.noa, s, x, yy, z, null)]
  }, [CX + 3, y, CZ + 3])
  expect(hinge).toEqual(['right', 'left', 'left'])
})

test('buttons spring back after 30 (wood) / 20 (stone) ticks; plates press under the player', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, OAK_BUTTON, CX, y, CZ)
  await put(page, STONE_BUTTON, CX + 1, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('oak_button')
  expect(await use(page, CX, y, CZ)).toBe(true)
  expect(await use(page, CX + 1, y, CZ)).toBe(true)
  expect(await keyAt(page, CX, y, CZ)).toBe('oak_button_floor_south_pressed')
  expect(await model(page, await getBlock(page, CX, y, CZ))).toEqual([[5 / 16, 0, 6 / 16, 11 / 16, 1 / 16, 10 / 16]])
  const t0 = Date.now()
  await page.waitForFunction(([x, yy, z, id]) => window.noa.getBlock(x, yy, z) === id,
    [CX + 1, y, CZ, STONE_BUTTON], { timeout: 5000, polling: 20 })
  const stone = Date.now() - t0
  await page.waitForFunction(([x, yy, z, id]) => window.noa.getBlock(x, yy, z) === id,
    [CX, y, CZ, OAK_BUTTON], { timeout: 5000, polling: 20 })
  const wood = Date.now() - t0
  expect(stone).toBeGreaterThan(700)
  expect(wood).toBeGreaterThan(stone + 300)

  // Pressure plate: stand on it and it goes down; step off and it comes back.
  await put(page, OAK_PLATE, CX + 3, y, CZ)
  await teleport(page, CX + 3.5, y, CZ + 0.5)
  await page.waitForFunction(([x, yy, z]) => window.noa.getBlock(x, yy, z) !== 3982,
    [CX + 3, y, CZ], { timeout: 5000 })
  expect(await keyAt(page, CX + 3, y, CZ)).toBe('oak_pressure_plate_pressed')
  await teleport(page, CX - 4.5, y + 2, CZ - 4.5)
  await page.waitForFunction(([x, yy, z]) => window.noa.getBlock(x, yy, z) === 3982,
    [CX + 3, y, CZ], { timeout: 5000 })
})

test('fences join a gate square to them; a gate between walls drops 3 px (in_wall)', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
  await put(page, OAK_GATE + 2, CX, y, CZ)
  expect(await keyAt(page, CX, y, CZ)).toBe('oak_fence_gate')
  // West of the gate (reaching it eastward, square to its south facing): joins.
  await put(page, OAK_FENCE, CX + 1, y, CZ)
  expect(await keyAt(page, CX + 1, y, CZ)).toBe('oak_fence_4')
  // South of it (along its facing): does not.
  await put(page, OAK_FENCE, CX, y, CZ + 1)
  expect(await keyAt(page, CX, y, CZ + 1)).toBe('oak_fence')

  await put(page, OAK_GATE + 2, CX - 3, y, CZ)
  await put(page, COBBLE_WALL, CX - 2, y, CZ)
  expect(await keyAt(page, CX - 3, y, CZ)).toBe('oak_fence_gate_south_closed_in_wall')
  expect(await use(page, CX - 3, y, CZ)).toBe(true)
  expect(await keyAt(page, CX - 3, y, CZ)).toBe('oak_fence_gate_south_open_in_wall')
  const lowered = await model(page, await getBlock(page, CX - 3, y, CZ))
  expect(Math.max(...lowered.map(b => b[4]))).toBeCloseTo(13 / 16, 5)
  await put(page, ID.air, CX - 2, y, CZ)
  expect(await keyAt(page, CX - 3, y, CZ)).toBe('oak_fence_gate_south_open')
})

test('door items are item sprites, and the cube face audit fixes hold', async ({ page }) => {
  const info = await page.evaluate(async () => {
    const items = await window.__src('items.js')
    const { BLOCK_TYPES, faceMaterials } = await window.__src('blocks.js')
    const def = (k) => BLOCK_TYPES.find(b => b.key === k)
    const door = items.ITEM_BY_KEY.get('oak_door')
    return {
      door: { flat: door.flat, texture: door.texture, from: door.from },
      // Read against the 1.21.8 jar: cube_column ends for these.
      faces: ['cut_sandstone', 'chiseled_red_sandstone', 'quartz_block', 'oak_log', 'furnace']
        .map(k => faceMaterials(def(k))),
    }
  })
  expect(info.door).toEqual({ flat: true, texture: 'oak_door', from: 'item' })
  const [cut, chis, quartz, log, furnace] = info.faces
  /*
   * Same TEXTURE on both ends, compared by base name. Since the oriented-cube
   * work (src/cubeFacing.js, test/136) the up face of a cube_column carries a
   * turned copy, `sandstone_top__obd`, to undo noa's up-face frame -- the
   * oak_log line below asserts exactly that -- and the down face does not.
   * The audit fix this guards is "the ends are the top texture, not the
   * side", which the base names still say.
   */
  const base = (name) => name.replace(/__[a-z]+$/, '')
  expect(base(cut[2])).toBe(base(cut[3]))
  expect(base(chis[2])).toBe(base(chis[3]))
  expect(base(cut[2])).toMatch(/_top$/)
  expect(base(quartz[2])).toBe('quartz_block_top')
  expect(quartz[3]).toBe('quartz_block_top')
  // Turned 180 to undo noa's up-face frame (src/cubeFacing.js, test/136).
  expect(log[2]).toBe('oak_log_top__obd')
  expect(log[0]).toBe('oak_log')
  expect(furnace).toContain('furnace_front')
})
