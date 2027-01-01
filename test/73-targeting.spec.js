import { test, expect } from './fixtures.js'
import {
  waitTicks, waitFrames, teleport, look, useGamemode, doubleTapFly, setBlock,
  getBlock, eyeHeight, holdMouse, targetedBlock, isFlying, ID, HEADING, resetWorld,
} from './helpers/world.js'
import { shotRegion } from './helpers/shots.js'

// Block targeting clips the ray against each block's outline shape and keeps traversing on a miss, like vanilla BlockGetter.clip with ClipContext.Block.OUTLINE (cited in src/targeting.js). Rays go through noa.pick directly so aims can be given in tenths of a block.

const PY = 200
const CX = -24
const CZ = 64

// Ids duplicated so a renumber fails loudly.
const TORCH = 655

const CUBE_AT = [CX, PY + 1, CZ]
const SLAB_AT = [CX + 3, PY + 1, CZ]
const STAIR_AT = [CX + 6, PY + 1, CZ]
const TORCH_AT = [CX + 9, PY + 1, CZ]
const BACKSTOP = 3

// Mirrors noa's per-frame targeting arithmetic so tests can aim where the camera cannot.
const pick = (page, from, dir) => page.evaluate(([f, d]) => {
  const noa = window.noa
  const r = noa.pick(f, d, 12, noa.blockTargetIdCheck)
  if (!r) return null
  const adjacent = r.position.map(Math.floor)
  const normal = [...r.normal]
  return {
    cell: adjacent.map((a, i) => a - normal[i]),
    adjacent,
    normal,
    id: noa.getBlock(...adjacent.map((a, i) => a - normal[i])),
  }
}, [from, dir])

async function hover(page, x, y, z) {
  await useGamemode(page, 'creative')
  // doubleTapFly toggles, so check first.
  if (!await isFlying(page)) await doubleTapFly(page)
  const eh = await eyeHeight(page)
  await teleport(page, x, y - eh, z)
  await look(page, { heading: HEADING.southPlusZ, pitch: 0 })
  await waitTicks(page, 3)
}

async function buildRig(page) {
  // beforeAll runs before the page fixture's reset, so reset first or the rig is built in the previous spec's world.
  await resetWorld(page)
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

  await page.evaluate(async ([cx, py, cz, backstop]) => {
    const noa = window.noa
    const { BLOCK_TYPES } = await window.__src('blocks.js')
    const id = k => BLOCK_TYPES.find(d => d.key === k).id
    // Backstops give a missed ray something to hit. No floor so the eye can sit at any height.
    for (let x = -2; x <= 12; x++) {
      noa.world.setBlockID(3, cx + x, py + 1, cz + backstop)
      noa.world.setBlockID(3, cx + x, py + 2, cz + backstop)
    }
    // A torch needs support or attachment.js breaks it.
    noa.world.setBlockID(3, cx + 9, py, cz)
    noa.world.setBlockID(3, cx, py + 1, cz)
    noa.world.setBlockID(id('oak_slab'), cx + 3, py + 1, cz)
    noa.world.setBlockID(id('oak_stairs'), cx + 6, py + 1, cz)
    noa.world.setBlockID(id('torch'), cx + 9, py + 1, cz)
  }, [CX, PY, CZ, BACKSTOP])
  await waitTicks(page, 4)
}

test.describe('the crosshair hits the shape, not the cell', () => {
  test.beforeAll(async ({ world }) => {
    await buildRig(world.page)
  })

  test('the rig is actually there', async ({ page }) => {
    expect(await getBlock(page, ...CUBE_AT)).toBe(ID.stone)
    expect(await getBlock(page, ...TORCH_AT)).toBe(TORCH)
    const shapes = await page.evaluate(async (cells) => {
      const { BLOCK_BY_ID } = await window.__src('blocks.js')
      return cells.map(c => BLOCK_BY_ID.get(window.noa.getBlock(...c))?.shape ?? null)
    }, [SLAB_AT, STAIR_AT])
    expect(shapes).toEqual(['slab_bottom', 'stairs_north_bottom'])
    expect(await getBlock(page, SLAB_AT[0], SLAB_AT[1], SLAB_AT[2] + BACKSTOP))
      .toBe(ID.stone)
  })

  test('a ray through the air above a slab reaches the block behind it',
    async ({ page }) => {
      const [x, y, z] = SLAB_AT
      const over = await pick(page, [x + 0.5, y + 0.75, z - 2], [0, 0, 1])
      expect(over, 'nothing was hit at all -- is the backstop there?').not.toBeNull()
      expect(over.cell, `aiming above the slab targeted ${JSON.stringify(over)}`)
        .toEqual([x, y, z + BACKSTOP])

      const into = await pick(page, [x + 0.5, y + 0.25, z - 2], [0, 0, 1])
      expect(into.cell, 'aiming at the slab missed it').toEqual([x, y, z])
      expect(into.normal).toEqual([0, 0, -1])
    })

  test('a ray beside a torch reaches the block behind it', async ({ page }) => {
    const [x, y, z] = TORCH_AT
    // Vanilla torch outline is box(6, 0, 6, 10, 10, 10).
    const past = await pick(page, [x + 0.2, y + 0.3, z - 2], [0, 0, 1])
    expect(past, 'nothing was hit at all').not.toBeNull()
    expect(past.cell, `aiming beside the torch targeted ${JSON.stringify(past)}`)
      .toEqual([x, y, z + BACKSTOP])

    const hit = await pick(page, [x + 0.5, y + 0.3, z - 2], [0, 0, 1])
    expect(hit.cell, 'aiming at the torch missed it').toEqual([x, y, z])
    expect(hit.id, 'the torch is not targetable any more').toBe(TORCH)
  })

  test('a ray over a torch reaches the block behind it', async ({ page }) => {
    const [x, y, z] = TORCH_AT
    const over = await pick(page, [x + 0.5, y + 0.8, z - 2], [0, 0, 1])
    expect(over.cell, `aiming over the torch targeted ${JSON.stringify(over)}`)
      .toEqual([x, y, z + BACKSTOP])
  })

  test('the hit normal is the face of the shape, not the face of the cell',
    async ({ page }) => {
      const [x, y, z] = SLAB_AT
      const above = await pick(page, [x + 0.5, y + 4, z + 0.5], [0, -1, 0])
      expect(above.cell).toEqual([x, y, z])
      expect(above.normal).toEqual([0, 1, 0])
      expect(above.adjacent).toEqual([x, y + 1, z])

      const [sx, sy, sz] = STAIR_AT
      const tread = await pick(page, [sx + 0.5, sy + 4, sz + 0.75], [0, -1, 0])
      expect(tread.cell).toEqual([sx, sy, sz])
      expect(tread.normal).toEqual([0, 1, 0])
      expect(tread.adjacent).toEqual([sx, sy + 1, sz])

      // Enters through the cell's -z side then hits the slab top: a cell-granular picker would report [0, 0, -1].
      const grazed = await pick(page, [x + 0.5, y + 1.5, z - 0.9], [0, -1, 1])
      expect(grazed.cell, JSON.stringify(grazed)).toEqual([x, y, z])
      expect(grazed.normal, `entered through the side, hit the top: ${JSON.stringify(grazed)}`)
        .toEqual([0, 1, 0])
      expect(grazed.adjacent).toEqual([x, y + 1, z])
    })

  test('a torch is still targetable and still minable', async ({ page }) => {
    // Targeting must use the outline view; the collision view has the torch removed (PASS_THROUGH_SHAPES).
    const [x, y, z] = TORCH_AT
    await hover(page, x + 0.5, y + 0.3, z - 1.6)

    const target = await targetedBlock(page)
    expect(target, 'the crosshair is on nothing').not.toBeNull()
    expect(target.blockID, `the crosshair is on ${JSON.stringify(target)}`).toBe(TORCH)

    await holdMouse(page, 150)
    expect(await getBlock(page, x, y, z), 'the torch survived being mined').toBe(ID.air)
    await setBlock(page, TORCH, x, y, z)
    await waitTicks(page, 2)
  })

  test('what is placed against a block comes from the face and the height hit',
    async ({ page }) => {
      // Aim 0.8 up the cube face: only the true hit height gives a top slab. A slab supports nothing here (non-cubes register solid:false).
      const [x, y, z] = CUBE_AT
      await hover(page, x + 0.5, y + 0.8, z - 1.6)

      const target = await targetedBlock(page)
      expect(target, 'the crosshair is on nothing').not.toBeNull()
      expect(target.position, `aimed at the cube, got ${JSON.stringify(target)}`)
        .toEqual([x, y, z])
      expect(target.adjacent).toEqual([x, y, z - 1])

      const place = async (key) => {
        await page.evaluate(async (k) => {
          const { BLOCK_TYPES } = await window.__src('blocks.js')
          const inv = window.game.inventory
          const id = BLOCK_TYPES.find(d => d.key === k).id
          inv.add(id, 8)
          // add fills the first free slot, so select by id.
          inv.select(inv.slots.findIndex(s => s && s.id === id))
        }, key)
        await waitTicks(page, 2)
        await holdMouse(page, 120, 'right')
        await waitTicks(page, 3)
        const id = await getBlock(page, x, y, z - 1)
        const shape = await page.evaluate(async (i) => {
          const { BLOCK_BY_ID } = await window.__src('blocks.js')
          return BLOCK_BY_ID.get(i)?.shape ?? null
        }, id)
        await setBlock(page, ID.air, x, y, z - 1)
        await waitTicks(page, 2)
        return { id, shape }
      }

      const slab = await place('oak_slab')
      expect(slab.shape, `clicking high on a side face placed ${slab.id}`)
        .toBe('slab_top')

      // north = -z; a wall torch faces away from its wall.
      const torch = await place('torch')
      expect(torch.shape, `placing against the cube gave block ${torch.id}`)
        .toBe('torch_wall_north')
    })
})

test.describe('the selection outline traces the block', () => {
  test.beforeAll(async ({ world }) => {
    await buildRig(world.page)
  })

  async function photograph(page, [x, y, z], name) {
    await hover(page, x + 0.5, y + 0.5, z - 4.5)
    // The page fixture's reset sent the player home after beforeAll built the rig, so its chunk can
    // still be reloading when we fly back. On a slow runner the first two looks landed before the
    // block was there (CI: cube and slab untargeted, stair and torch fine). Wait for the voxel.
    await page.waitForFunction(([a, b, c]) => window.noa.getBlock(a, b, c) !== 0, [x, y, z])
    await waitTicks(page, 3)
    await waitFrames(page, 3)
    await shotRegion(page, name, 'centre')
    return page.evaluate(() => {
      const noa = window.noa
      const mesh = noa.rendering.getScene().meshes.find(m => m.name === 'block-highlight')
      return {
        targeted: noa.targetedBlock ? [...noa.targetedBlock.position] : null,
        id: noa.targetedBlock ? noa.targetedBlock.blockID : 0,
        enabled: !!mesh && mesh.isEnabled(),
        vertices: mesh ? mesh.getTotalVertices() : 0,
        noaPlane: !!noa.rendering._highlightMesh,
      }
    })
  }

  test('a full block, a slab, a stair and a torch each get their own wireframe',
    async ({ page }) => {
      const cube = await photograph(page, CUBE_AT, 'targeting-outline-cube')
      const slab = await photograph(page, SLAB_AT, 'targeting-outline-slab')
      const stair = await photograph(page, STAIR_AT, 'targeting-outline-stair')
      const torch = await photograph(page, TORCH_AT, 'targeting-outline-torch')
      const all = JSON.stringify({ cube, slab, stair, torch })

      for (const [name, got] of Object.entries({ cube, slab, stair, torch })) {
        expect(got.enabled, `looking at the ${name} drew no outline -- ${all}`).toBe(true)
        expect(got.noaPlane, `noa's own highlight plane was built -- ${all}`).toBe(false)
      }
      expect(cube.id, all).toBe(ID.stone)
      expect(torch.id, all).toBe(TORCH)

      // One box is 4 uprights of 2 vertices plus 2 rings of 5 = 18; a stair is double.
      expect(cube.vertices, all).toBe(18)
      expect(slab.vertices, all).toBe(18)
      expect(torch.vertices, all).toBe(18)
      expect(stair.vertices, `a stair is two boxes -- ${all}`).toBe(36)
    })
})
