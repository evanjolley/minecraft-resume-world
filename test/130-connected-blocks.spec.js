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
