import { test, expect } from './fixtures.js'
import {
  HEADING, look, teleport, position, settleOnGround, waitTicks, snapshotRegion, resetWorld,
} from './helpers/world.js'

// Slabs and stairs: ids, which half a click picks, and collision measured by walking a real player onto a built rig. Ids, collider and mesh are separate claims.

// Fixed world coordinates so the terrain fixture can undo them. Both rigs sit below the superflat floor and depend on noa's vertical add distance from spawn; writes to unloaded chunks are dropped silently.
const IDS_AT = { x: 8, y: 72, z: 0, wide: 80, deep: 64 }
const ORIENT_AT = { x: -10, y: 76, z: 0 }
// Within noa's load range from spawn (unloaded writes are dropped). y=180 avoids 66-torch's room at y=200.
const RIG = { x: 20, y: 180, z: 20 }

const STONE = 3

test.describe('non-cube blocks', () => {
  test('every one of them places, reads back and gets instanced',
    async ({ page, terrain, errors, browserName }) => {
      // Chromium only: uploading ~4800 shape meshes loses the WebGL context on WebKit. A real world draws about 135.
      test.skip(browserName !== 'chromium',
        'uploads every shape mesh at once; WebKit drops the WebGL context past a few thousand')
      await terrain.keep(
        [IDS_AT.x, IDS_AT.y, IDS_AT.z],
        [IDS_AT.x + IDS_AT.wide - 1, IDS_AT.y, IDS_AT.z + IDS_AT.deep - 1])
      const since = errors.mark()

      const placement = await page.evaluate(async ({ x, y, z, wide }) => {
        const noa = window.noa
        const { BLOCK_TYPES } = await window.__src('blocks.js')
        const defs = BLOCK_TYPES.filter(d => d.shape)
        const bad = []
        defs.forEach((d, i) => {
          // setBlockID, not noa.setBlock: this checks the id round trip, not orientation.
          const bx = x + (i % wide), bz = z + Math.floor(i / wide)
          noa.world.setBlockID(d.id, bx, y, bz)
          const got = noa.getBlock(bx, y, bz)
          if (got !== d.id) bad.push(`${d.key}: wrote ${d.id}, read ${got}`)
        })
        return { count: defs.length, bad }
      }, IDS_AT)

      expect(placement.bad, `${placement.bad.length} of ${placement.count} ids did not`
        + ` round-trip: ${placement.bad.slice(0, 5).join(' | ')}`).toEqual([])
      // Both bounds: an empty defs table makes every assertion vacuously true, and an overflow leaves blocks behind.
      expect(placement.count,
        'no non-cube blocks were placed at all, so the round-trip above'
        + ' proved nothing').toBeGreaterThan(100)
      expect(placement.count,
        `${placement.count} non-cube blocks, more than the`
        + ` ${IDS_AT.wide * IDS_AT.deep} the scratch box holds`
        + ' -- add a row to IDS_AT.deep, which is what the last three families did')
        .toBeLessThanOrEqual(IDS_AT.wide * IDS_AT.deep)

      // One base mesh per placed shape; a failed mesh still round-trips its id.
      const meshed = await page.evaluate(() => {
        let meshes = 0, instances = 0
        for (const m of window.noa.rendering.getScene().meshes) {
          if (m.metadata?.noa_object_base_mesh && m.thinInstanceCount > 0) {
            meshes++; instances += m.thinInstanceCount
          }
        }
        return { meshes, instances }
      })
      expect(meshed.meshes, `only ${meshed.meshes} base meshes for`
        + ` ${placement.count} shapes (${meshed.instances} instances)`)
        .toBeGreaterThanOrEqual(placement.count)

      // Babylon logs a failed shape build instead of throwing.
      expect(errors.since(since), 'placing every non-cube block logged an error')
        .toEqual([])
    })

  test('the click decides which way a stair faces and which half a slab is',
    async ({ page, terrain }) => {
      await terrain.keep(
        [ORIENT_AT.x, ORIENT_AT.y, ORIENT_AT.z], [ORIENT_AT.x, ORIENT_AT.y, ORIENT_AT.z])

      // Driven through noa.setBlock with a hand-set targetedBlock to cover the orientation table; 06-mining covers the click path.
      const orient = await page.evaluate(async ({ x, y, z }) => {
        const noa = window.noa
        const { BLOCK_TYPES, BLOCK_BY_ID } = await window.__src('blocks.js')
        const id = k => BLOCK_TYPES.find(d => d.key === k).id
        const shape = () => BLOCK_BY_ID.get(noa.getBlock(x, y, z)).shape
        const out = {}

        noa._pickResult.position[1] = y
        noa.targetedBlock = { position: [x, y - 1, z], normal: [0, 1, 0], adjacent: [x, y, z] }
        // Quarter turns are +Z, +X, -Z, -X with Minecraft's names (FACINGS in src/blockMeshes.js).
        for (const [dir, heading] of [['south', 0], ['west', Math.PI / 2],
          ['north', Math.PI], ['east', 3 * Math.PI / 2]]) {
          noa.camera.heading = heading
          noa.setBlock(id('oak_stairs'), x, y, z)
          out[dir] = shape()
        }
        noa.camera.heading = 0
        noa.setBlock(id('oak_slab'), x, y, z); out.slabFromTop = shape()

        noa.targetedBlock = { position: [x, y + 1, z], normal: [0, -1, 0], adjacent: [x, y, z] }
        noa.setBlock(id('oak_slab'), x, y, z); out.slabFromBelow = shape()
        noa.setBlock(id('oak_stairs'), x, y, z); out.stairsUpsideDown = shape()

        noa.targetedBlock = { position: [x + 1, y, z], normal: [1, 0, 0], adjacent: [x, y, z] }
        noa._pickResult.position[1] = y + 0.8
        noa.setBlock(id('oak_slab'), x, y, z); out.slabSideHigh = shape()
        noa._pickResult.position[1] = y + 0.2
        noa.setBlock(id('oak_slab'), x, y, z); out.slabSideLow = shape()

        noa.setBlock(0, x, y, z)
        noa.targetedBlock = null
        return out
      }, ORIENT_AT)

      const all = JSON.stringify(orient)
      for (const dir of ['south', 'west', 'north', 'east']) {
        expect(orient[dir], `facing ${dir} placed ${orient[dir]} -- ${all}`)
          .toBe(`stairs_${dir}_bottom`)
      }
      expect(orient.slabFromTop, `clicking a top face gave ${all}`).toBe('slab_bottom')
      expect(orient.slabFromBelow, `clicking a bottom face gave ${all}`).toBe('slab_top')
      expect(orient.stairsUpsideDown, `clicking a bottom face gave ${all}`)
        .toBe('stairs_south_top')
      // A side face splits at half height from the pick position.
      expect(orient.slabSideHigh, `clicking high on a side gave ${all}`).toBe('slab_top')
      expect(orient.slabSideLow, `clicking low on a side gave ${all}`).toBe('slab_bottom')
    })
})

// Rig built once per file (~2000 setBlockID calls); tests only read resting Y.
test.describe('walking on slabs and stairs', () => {
  let restoreRig

  test.beforeAll(async ({ world }) => {
    const page = world.page
    // Home first, or the beforeAll builds in whatever world the last spec left.
    await resetWorld(page)
    restoreRig = await snapshotRegion(page,
      [RIG.x, RIG.y, RIG.z], [RIG.x + 19, RIG.y + 8, RIG.z + 9])

    await page.evaluate(async ({ x: bx, y: by, z: bz, stone }) => {
      const noa = window.noa
      const { BLOCK_TYPES } = await window.__src('blocks.js')
      const id = k => BLOCK_TYPES.find(d => d.key === k).id

      for (let x = 0; x < 20; x++) for (let z = 0; z < 10; z++) {
        noa.world.setBlockID(stone, bx + x, by, bz + z)
      }
      for (let x = 2; x < 8; x++) for (let z = 2; z < 6; z++) {
        noa.world.setBlockID(id('stone_brick_slab'), bx + x, by + 1, bz + z)
      }
      // Five steps climbing +X (west in this world).
      for (let n = 0; n < 5; n++) for (let z = 2; z < 6; z++) {
        noa.world.setBlockID(id('oak_stairs_west_bottom'), bx + 8 + n, by + 1 + n, bz + z)
        for (let f = 0; f < n; f++) noa.world.setBlockID(stone, bx + 8 + n, by + 1 + f, bz + z)
      }
      for (let x = 13; x < 18; x++) for (let z = 2; z < 6; z++) {
        noa.world.setBlockID(stone, bx + x, by + 5, bz + z)
      }
      noa.world.setBlockID(id('stone_brick_slab_top'), bx + 15, by + 7, bz + 3)
      // A cube wall in its own lane: full blocks must not be steppable.
      for (let z = 7; z < 10; z++) noa.world.setBlockID(stone, bx + 4, by + 1, bz + z)
      // Alternating slab and cube steps, a half block each; the cube steps are where Evan got stuck.
      for (let i = 0; i < 8; i++) for (let z = 0; z < 2; z++) {
        const h = (i + 1) / 2, full = Math.floor(h) - 1
        for (let f = 0; f <= full; f++) noa.world.setBlockID(stone, bx + 6 + i, by + 1 + f, bz + z)
        if (h % 1) noa.world.setBlockID(id('stone_brick_slab'), bx + 6 + i, by + 2 + full, bz + z)
      }
      for (let x = 14; x < 20; x++) for (let z = 0; z < 2; z++) {
        for (let f = 0; f < 4; f++) noa.world.setBlockID(stone, bx + x, by + 1 + f, bz + z)
      }
      noa.world.setBlockID(id('stone_brick_slab'), bx + 15, by + 1, bz + 8)
      noa.world.setBlockID(stone, bx + 16, by + 1, bz + 8)
      noa.world.setBlockID(stone, bx + 16, by + 3, bz + 8)
    }, { ...RIG, stone: STONE })
  })

  test.afterAll(async () => { await restoreRig() })

  /** Drop in and poll atRestY instead of sleeping. */
  async function standAt(page, x, y, z) {
    await teleport(page, x, y, z)
    await settleOnGround(page)
    // Two ticks past first contact; at-rest can register a few mm high.
    await waitTicks(page, 2)
    return position(page)
  }

  async function walkEast(page, ms) {
    await look(page, { heading: HEADING.westPlusX })
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(ms)
    await page.keyboard.up('KeyW')
    await page.waitForTimeout(500)
    await settleOnGround(page)
    return position(page)
  }

  // 0.02 is the suite's physics tolerance; the failures caught are off by half a block.
  const TOLERANCE = 0.02

  test('falls onto a bottom slab and rests at half height', async ({ page }) => {
    const p = await standAt(page, RIG.x + 3.5, RIG.y + 6, RIG.z + 3.5)
    const want = RIG.y + 1.5
    expect(Math.abs(p[1] - want), `came to rest at y=${p[1].toFixed(4)}, want ${want}`)
      .toBeLessThan(TOLERANCE)
  })

  test('walks up onto a slab without jumping', async ({ page }) => {
    await standAt(page, RIG.x + 0.5, RIG.y + 1, RIG.z + 3.5)
    const p = await walkEast(page, 1200)
    const want = RIG.y + 1.5
    expect(Math.abs(p[1] - want), `walked to x=${p[0].toFixed(2)} y=${p[1].toFixed(4)},`
      + ` want y=${want}`).toBeLessThan(TOLERANCE)
    expect(p[0], `stopped at x=${p[0].toFixed(2)}`).toBeGreaterThan(RIG.x + 2)
    expect(p[0], `overshot to x=${p[0].toFixed(2)}`).toBeLessThan(RIG.x + 8)
  })

  test('climbs a five-step staircase without jumping', async ({ page }) => {
    const from = await standAt(page, RIG.x + 7.5, RIG.y + 1, RIG.z + 3.5)
    const p = await walkEast(page, 2600)
    const top = RIG.y + 6
    const trace = `(${from[0].toFixed(1)}, ${from[1].toFixed(1)})`
      + ` -> (${p[0].toFixed(1)}, ${p[1].toFixed(3)}), top is ${top}`
    // Read while still walking at the top of the climb, hence 5.98.
    expect(p[1], `did not reach the landing: ${trace}`).toBeGreaterThanOrEqual(top - 0.02)
    expect(p[0], `stalled on the stairs: ${trace}`).toBeGreaterThan(RIG.x + 12)
  })

  test('rests on the upper half of a top slab', async ({ page }) => {
    const p = await standAt(page, RIG.x + 15.5, RIG.y + 11, RIG.z + 3.5)
    const want = RIG.y + 8
    expect(Math.abs(p[1] - want), `came to rest at y=${p[1].toFixed(4)}, want ${want}`)
      .toBeLessThan(TOLERANCE)
  })

  test('climbs slab, block, slab, block without jumping', async ({ page }) => {
    const from = await standAt(page, RIG.x + 4.5, RIG.y + 1, RIG.z + 1)
    const p = await walkEast(page, 2600)
    const top = RIG.y + 5
    const trace = `(${from[0].toFixed(1)}, ${from[1].toFixed(1)})`
      + ` -> (${p[0].toFixed(2)}, ${p[1].toFixed(3)}), top is ${top}`
    expect(p[1], `stopped on the stair: ${trace}`).toBeGreaterThanOrEqual(top - 0.02)
    expect(p[0], `stalled on the stair: ${trace}`).toBeGreaterThan(RIG.x + 14)
  })

  test('a slab-to-cube step needs headroom', async ({ page }) => {
    await standAt(page, RIG.x + 14.5, RIG.y + 1, RIG.z + 8.5)
    const p = await walkEast(page, 1500)
    const want = RIG.y + 1.5
    expect(Math.abs(p[1] - want), `ended at y=${p[1].toFixed(3)}, want ${want}`)
      .toBeLessThan(TOLERANCE)
    expect(p[0], `squeezed under the ceiling to x=${p[0].toFixed(3)}`).toBeLessThan(RIG.x + 16)
  })

  // Every autostep height that lets slabs work could also make cubes climbable.
  test('a full cube is still not steppable', async ({ page }) => {
    await standAt(page, RIG.x + 1.5, RIG.y + 1, RIG.z + 8.5)
    const p = await walkEast(page, 1500)
    const want = RIG.y + 1
    expect(Math.abs(p[1] - want), `climbed to y=${p[1].toFixed(3)}, should still be ${want}`)
      .toBeLessThan(TOLERANCE)
    expect(p[0], `walked through the wall to x=${p[0].toFixed(3)}`)
      .toBeLessThan(RIG.x + 4)
  })
})
