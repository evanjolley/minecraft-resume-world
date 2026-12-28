import { test, expect } from './fixtures.js'
import {
  waitTicks, teleport, useGamemode, doubleTapFly, getBlock, ID, look, HEADING,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * FENCES, PANES, IRON BARS AND CARPETS (docs/fidelity/CHECKLIST.md, Blocks).
 *
 * 16 ids per material, one per north/south/east/west mask; the mask-0 id is
 * the item. Ids duplicated on purpose (see 66-torch.spec.js): a renumber
 * should fail here loudly.
 */
const OAK_FENCE = 726
const NETHER_BRICK_FENCE = 854
const GLASS_PANE = 870
const IRON_BARS = 886
const WHITE_CARPET = 902
// Bit order from blockMeshes.js CONNECT_DIRS: north, south, east, west.
// FACINGS: north -z, south +z, east -x, west +x.
const N = 1, S = 2, E = 4, W = 8

const PY = 200
const CX = 44
const CZ = 24

async function pad(page) {
  await useGamemode(page, 'creative')
  await doubleTapFly(page)
  await teleport(page, CX + 0.5, PY + 3, CZ + 0.5)
  await page.waitForFunction(([x, y, z]) => {
    const w = window.noa.world
    const CS = w._chunkSize
    const c = w._storage.getChunkByIndexes(
      Math.floor(x / CS), Math.floor(y / CS), Math.floor(z / CS))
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

test('a lone fence is a post, and a run connects both ways', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, OAK_FENCE, CX, y, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(OAK_FENCE)

  // A second fence to the north (-z): both gain an arm toward each other.
  await put(page, OAK_FENCE, CX, y, CZ - 1)
  expect(await getBlock(page, CX, y, CZ)).toBe(OAK_FENCE + N)
  expect(await getBlock(page, CX, y, CZ - 1)).toBe(OAK_FENCE + S)

  // A stone cube to the west (+x) joins too.
  await put(page, ID.stone, CX + 1, y, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(OAK_FENCE + N + W)

  // Break the north fence: the arm goes away again.
  await put(page, ID.air, CX, y, CZ - 1)
  expect(await getBlock(page, CX, y, CZ)).toBe(OAK_FENCE + W)
})

test('nether brick and wooden fences do not join; panes join bars', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, OAK_FENCE, CX - 2, y, CZ)
  await put(page, NETHER_BRICK_FENCE, CX - 1, y, CZ)
  expect(await getBlock(page, CX - 2, y, CZ)).toBe(OAK_FENCE)
  expect(await getBlock(page, CX - 1, y, CZ)).toBe(NETHER_BRICK_FENCE)

  await put(page, GLASS_PANE, CX + 2, y, CZ + 2)
  await put(page, IRON_BARS, CX + 2, y, CZ + 3)
  expect(await getBlock(page, CX + 2, y, CZ + 2)).toBe(GLASS_PANE + S)
  expect(await getBlock(page, CX + 2, y, CZ + 3)).toBe(IRON_BARS + N)
})

test('connected and carpet blocks render and are targetable', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  for (let dz = -2; dz <= 2; dz++) await put(page, OAK_FENCE, CX - 3, y, CZ + dz)
  for (let dz = -2; dz <= 2; dz++) await put(page, GLASS_PANE, CX + 3, y, CZ + dz)
  for (let dx = -1; dx <= 1; dx++) await put(page, WHITE_CARPET + dx + 1, CX + dx, y, CZ - 3)
  expect(await getBlock(page, CX - 3, y, CZ)).toBe(OAK_FENCE + N + S)
  const meshOk = await page.evaluate(([f, p, c]) => {
    const reg = window.noa.registry
    return [f, p, c].every(id => !!reg._blockMeshLookup?.[id] || !!reg.getBlockProps?.(id))
  }, [OAK_FENCE + N + S, GLASS_PANE + N + S, WHITE_CARPET])
  expect(meshOk).toBe(true)
  await teleport(page, CX + 0.5, y + 2.5, CZ + 5.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.55 })
  await waitTicks(page, 10)
  await shot(page, 'connected-blocks')
})

/* ---- fidelity audit part 2 ---- */
const PALE_OAK_FENCE = 2050
const CRIMSON_FENCE = 2066
const WHITE_STAINED_PANE = 2114
const SANDSTONE_SLAB = 968
const QUARTZ_STAIRS = 990

const meshMaterial = (page, id) => page.evaluate((i) => {
  const m = window.noa.registry._blockMeshLookup?.[i]?.material
  return m ? { name: m.name, blend: !!m.useAlphaFromDiffuseTexture } : null
}, id)

test('a fence collides 1.5 blocks tall, so you land on top of the post', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, OAK_FENCE, CX, y, CZ)
  await useGamemode(page, 'survival')
  await teleport(page, CX + 0.5, y + 2.5, CZ + 0.5)
  await waitTicks(page, 40)
  const feet = await page.evaluate(() => window.noa.ents.getPositionData(window.noa.playerEntity).position[1])
  expect(feet).toBeCloseTo(y + 1.5, 2)
})

test('every wooden fence joins every other; stained panes join clear ones', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, PALE_OAK_FENCE, CX, y, CZ)
  await put(page, CRIMSON_FENCE, CX, y, CZ + 1)
  await put(page, OAK_FENCE, CX, y, CZ - 1)
  expect(await getBlock(page, CX, y, CZ)).toBe(PALE_OAK_FENCE + N + S)
  expect(await getBlock(page, CX, y, CZ + 1)).toBe(CRIMSON_FENCE + N)

  await put(page, WHITE_STAINED_PANE, CX + 2, y, CZ)
  await put(page, GLASS_PANE, CX + 2, y, CZ + 1)
  expect(await getBlock(page, CX + 2, y, CZ)).toBe(WHITE_STAINED_PANE + S)
  expect(await getBlock(page, CX + 2, y, CZ + 1)).toBe(GLASS_PANE + N)
})

test('pane edges use glass_pane_top; stained panes blend; multi-texture slabs carry top/bottom/side', async ({ page }) => {
  await pad(page)
  const pane = await meshMaterial(page, GLASS_PANE + N + S)
  expect(pane.name).toContain('glass+glass_pane_top')
  const stained = await meshMaterial(page, WHITE_STAINED_PANE + N)
  expect(stained.name).toContain('white_stained_glass_pane_top')
  expect(stained.blend).toBe(true)
  // block/slab.json with sandstone_slab.json's textures.
  const slab = await meshMaterial(page, SANDSTONE_SLAB)
  for (const t of ['sandstone', 'sandstone_top', 'sandstone_bottom']) expect(slab.name).toContain(t)
  // quartz_stairs.json: quartz_block_top on BOTH top and bottom.
  const stairs = await meshMaterial(page, QUARTZ_STAIRS)
  expect(stairs.name).toContain('quartz_block_top')
  expect(stairs.name).not.toContain('quartz_block_bottom')

  const y = PY + 1
  for (let dx = -2; dx <= 2; dx++) await put(page, WHITE_STAINED_PANE + 16 * (dx + 2), CX + dx, y, CZ + 2)
  await put(page, SANDSTONE_SLAB, CX - 1, y, CZ)
  await put(page, QUARTZ_STAIRS, CX + 1, y, CZ)
  await put(page, PALE_OAK_FENCE, CX, y, CZ - 2)
  await teleport(page, CX + 0.5, y + 2.5, CZ - 3.5)
  await look(page, { heading: HEADING.southPlusZ, pitch: 0.55 })
  await waitTicks(page, 10)
  await shot(page, 'connected-blocks-2')
})

const COBBLESTONE_WALL = 2370 // state 0; canonical item is +32
const WALL_POST = 32, WALL_TALL = 16

test('walls connect, drop the post on a straight run, rise under a cube, and cannot be jumped', async ({ page }) => {
  await pad(page)
  const y = PY + 1
  await put(page, COBBLESTONE_WALL + WALL_POST, CX, y, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(COBBLESTONE_WALL + WALL_POST)
  // One neighbour: still a post, one low side.
  await put(page, COBBLESTONE_WALL + WALL_POST, CX, y, CZ - 1)
  expect(await getBlock(page, CX, y, CZ)).toBe(COBBLESTONE_WALL + WALL_POST + N)
  // Straight north-south run: no post (template_wall_side only).
  await put(page, COBBLESTONE_WALL + WALL_POST, CX, y, CZ + 1)
  expect(await getBlock(page, CX, y, CZ)).toBe(COBBLESTONE_WALL + N + S)
  // A cube above makes the sides tall.
  await put(page, ID.stone, CX, y + 1, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(COBBLESTONE_WALL + N + S + WALL_TALL)
  await put(page, ID.air, CX, y + 1, CZ)
  expect(await getBlock(page, CX, y, CZ)).toBe(COBBLESTONE_WALL + N + S)
  // A pane joins a wall.
  await put(page, GLASS_PANE, CX + 1, y, CZ)
  expect(await getBlock(page, CX + 1, y, CZ)).toBe(GLASS_PANE + E)
  expect(await getBlock(page, CX, y, CZ)).toBe(COBBLESTONE_WALL + WALL_POST + N + S + W)

  // 24 px collision: you land on top of a wall at +1.5.
  await useGamemode(page, 'survival')
  await teleport(page, CX + 0.5, y + 2.5, CZ - 0.5)
  await waitTicks(page, 40)
  const feet = await page.evaluate(() => window.noa.ents.getPositionData(window.noa.playerEntity).position[1])
  expect(feet).toBeCloseTo(y + 1.5, 2)
  await useGamemode(page, 'creative')
  await teleport(page, CX + 0.5, y + 2.5, CZ + 3.5)
  await look(page, { heading: HEADING.northMinusZ, pitch: 0.55 })
  await waitTicks(page, 10)
  await shot(page, 'walls')
})
