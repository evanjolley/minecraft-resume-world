import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, useGamemode, doubleTapFly, getBlock, ID, look, HEADING,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * BLOCKS PART 3 (docs/fidelity/CHECKLIST.md, Blocks): ladders, snow layers,
 * pressure plates, buttons, fence gates, trapdoors, rails. Ids duplicated on
 * purpose so a renumber fails here loudly.
 */
const LADDER = 3970 // north, south, east, west
const SNOW = 3974 // 1..8 layers
const OAK_PLATE = 3982
const OAK_BUTTON = 3998 // 8 states: wall n,s,e,w; floor s,e; ceiling s,e
const OAK_GATE = 4110 // per facing [closed, open]: north, south, east, west
const OAK_TRAPDOOR = 4206 // facing x half x open
const RAIL = 4350

const PY = 200
const CX = 60
const CZ = 40

async function pad(page) {
  await useGamemode(page, 'creative')
  await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 3, CZ + 0.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
    return !!c && !c.isDisposed
  }, [CX, PY, CZ], { timeout: 20_000 })
  await page.evaluate(([cx, cz, y, stone, air]) => {
    for (let dx = -4; dx <= 4; dx++) {
      for (let dz = -4; dz <= 4; dz++) {
        window.noa.setBlock(stone, cx + dx, y, cz + dz)
        for (let dy = 1; dy <= 3; dy++) window.noa.setBlock(air, cx + dx, y + dy, cz + dz)
      }
    }
  }, [CX, CZ, PY, ID.stone, ID.air])
  await waitTicks(page, 2)
}

const put = (page, id, x, y, z) =>
  page.evaluate(([i, a, b, c]) => window.noa.setBlock(i, a, b, c), [id, x, y, z])
const boxes = (page, id) => page.evaluate((i) => window.game.shapes.shapeBoxesFor(i) ?? null, id)
const feetY = (page) => page.evaluate(() => window.noa.ents.getPositionData(window.noa.playerEntity).position[1])

test('ladder: the Ladder item places, hangs on its wall, is climbable and 3 px deep', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  const info = await page.evaluate(async () => {
    const items = await window.__src('items.js')
    const blocks = await window.__src('blocks.js')
    const ladder = items.ITEM_BY_KEY.get('ladder')
    return {
      places: items.itemPlaces(ladder.id), id: ladder.id,
      climbable: [...blocks.CLIMBABLE], drop: items.dropRuleForKey('ladder_east')?.why,
    }
  })
  expect(info.places).toBe(LADDER)
  expect(info.id).toBe(1033) // unchanged: no item renumbered
  expect(info.climbable).toEqual([LADDER, LADDER + 1, LADDER + 2, LADDER + 3])
  expect(info.drop).toContain('Ladder')

  // facing north hangs on the block to its south (+z): LadderBlock NORTH_AABB z 13..16.
  await put(page, ID.stone, CX, y, CZ + 1)
  await put(page, LADDER, CX, y, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(LADDER)
  const b = await boxes(page, LADDER)
  expect(b).toEqual([[0, 0, 13 / 16, 1, 1, 1]])
  // Take the wall away and the ladder comes off with it.
  await put(page, ID.air, CX, y, CZ + 1)
  expect(await getBlock(page, CX, y, CZ)).toBe(ID.air)
  // With nothing behind it, it cannot be placed at all.
  await put(page, LADDER + 2, CX, y, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(ID.air)
})

test('snow layers: 2 px per layer, collision one layer lower, and snow on snow stacks', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  expect(await boxes(page, SNOW)).toEqual([])
  expect(await boxes(page, SNOW + 3)).toEqual([[0, 0, 0, 1, 6 / 16, 1]])
  expect(await boxes(page, SNOW + 7)).toEqual([[0, 0, 0, 1, 14 / 16, 1]])
  await put(page, SNOW, CX, y, CZ)
  // A click on the top face of that layer, holding snow: the layer grows.
  const after = await page.evaluate(([id, x, yy, z]) => {
    const noa = window.noa
    noa.targetedBlock = { position: [x, yy, z], normal: [0, 1, 0], adjacent: [x, yy + 1, z] }
    noa.setBlock(id, x, yy + 1, z)
    return [noa.getBlock(x, yy, z), noa.getBlock(x, yy + 1, z)]
  }, [SNOW, CX, y, CZ])
  expect(after).toEqual([SNOW + 1, ID.air])
})

test('plates, buttons and rails need their support and do not collide', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, OAK_PLATE, CX, y, CZ)
  await put(page, OAK_BUTTON + 4, CX + 1, y, CZ) // floor
  await put(page, RAIL, CX + 2, y, CZ)
  for (const [id, x] of [[OAK_PLATE, CX], [OAK_BUTTON + 4, CX + 1], [RAIL, CX + 2]]) {
    expect(await getBlock(page, x, y, CZ)).toBe(id)
    expect(await boxes(page, id)).toBeNull()
  }
  // A wall button (facing north) hangs on the block to its south.
  await put(page, ID.stone, CX + 3, y, CZ + 1)
  await put(page, OAK_BUTTON, CX + 3, y, CZ)
  expect(await getBlock(page, CX + 3, y, CZ)).toBe(OAK_BUTTON)
  await put(page, ID.air, CX + 3, y, CZ + 1)
  expect(await getBlock(page, CX + 3, y, CZ)).toBe(ID.air)
  // Floor ones go when the floor does.
  await put(page, ID.air, CX + 2, PY, CZ)
  expect(await getBlock(page, CX + 2, y, CZ)).toBe(ID.air)
})

test('fence gates and trapdoors open on right-click; a closed gate cannot be jumped', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  const GATE_SOUTH_CLOSED = OAK_GATE + 2
  await put(page, GATE_SOUTH_CLOSED, CX, y, CZ)
  expect((await boxes(page, GATE_SOUTH_CLOSED))[0][4]).toBe(1.5)
  expect(await boxes(page, GATE_SOUTH_CLOSED + 1)).toEqual([])
  const use = (x, yy, z) => page.evaluate(async ([a, b, c]) => {
    const { usePart3Block } = await window.__src('blocks.js')
    return usePart3Block(window.noa, window.noa.getBlock(a, b, c), [a, b, c])
  }, [x, yy, z])
  await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
  expect(await use(CX, y, CZ)).toBe(true)
  expect(await getBlock(page, CX, y, CZ)).toBe(GATE_SOUTH_CLOSED + 1)
  expect(await use(CX, y, CZ)).toBe(true)
  expect(await getBlock(page, CX, y, CZ)).toBe(GATE_SOUTH_CLOSED)

  await useGamemode(page, 'survival')
  await teleport(page, CX + 0.5, y + 2.5, CZ + 0.5)
  await waitTicks(page, 40)
  expect(await feetY(page)).toBeCloseTo(y + 1.5, 2)
  await useGamemode(page, 'creative')
  await doubleTapFly(page)

  // Trapdoor: north, bottom, closed -> open is a 3 px slab against the south side.
  await put(page, OAK_TRAPDOOR, CX + 2, y, CZ)
  expect(await boxes(page, OAK_TRAPDOOR)).toEqual([[0, 0, 0, 1, 3 / 16, 1]])
  expect(await use(CX + 2, y, CZ)).toBe(true)
  expect(await getBlock(page, CX + 2, y, CZ)).toBe(OAK_TRAPDOOR + 1)
  expect(await boxes(page, OAK_TRAPDOOR + 1)).toEqual([[0, 0, 13 / 16, 1, 1, 1]])
  // Iron does not open by hand.
  const IRON_TRAPDOOR = OAK_TRAPDOOR + 8 * 16
  await put(page, IRON_TRAPDOOR, CX + 3, y, CZ)
  expect(await use(CX + 3, y, CZ)).toBe(false)

  // Placement: a top-face click (no target) faces away from the player.
  const placedKey = async (heading, x) => {
    await look(page, { heading, pitch: 0 })
    await put(page, OAK_TRAPDOOR, x, y, CZ)
    return page.evaluate(async ([a, b, c]) => {
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      return BLOCK_BY_ID.get(window.noa.getBlock(a, b, c)).key
    }, [x, y, CZ])
  }
  expect(await placedKey(HEADING.southPlusZ, CX - 2)).toBe('oak_trapdoor') // north, bottom, closed
  expect(await placedKey(HEADING.northMinusZ, CX - 3)).toBe('oak_trapdoor_south_bottom')
})

test('part 3 blocks render', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  for (let i = 0; i < 4; i++) await put(page, ID.stone, CX - 3 + i, y, CZ - 2)
  await put(page, LADDER + 1, CX - 3, y, CZ - 1)
  await put(page, SNOW + 3, CX - 2, y, CZ - 1)
  await put(page, OAK_PLATE, CX - 1, y, CZ - 1)
  await put(page, OAK_BUTTON + 1, CX, y, CZ - 1)
  await put(page, OAK_GATE + 2, CX + 1, y, CZ - 1)
  await put(page, OAK_TRAPDOOR, CX + 2, y, CZ - 1)
  await put(page, RAIL, CX + 3, y, CZ - 1)
  await put(page, RAIL + 1, CX + 3, y, CZ)
  await teleport(page, CX + 0.5, y + 2.5, CZ + 3.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.5 })
  await waitTicks(page, 10)
  await shot(page, 'blocks-part3')
})
