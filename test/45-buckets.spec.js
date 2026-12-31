import { test, expect } from './fixtures.js'
import {
  SURFACE_Y, SPAWN, HEADING, aim, getBlock, setBlock, waitTicks, useGamemode, targetedBlock,
  holdMouse,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/*
 * Buckets. Vanilla is the spec: an empty bucket picks up a SOURCE block and
 * nothing else. Flowing fluid cannot be bucketed (BucketItem passes
 * ClipContext.Fluid.SOURCE_ONLY to its raycast). The flow simulation is gone
 * (docs/CUT-FEATURES.md) but the flow-level block ids are still registered,
 * so the rule is still asserted against one.
 *
 * Checked by sabotage: `isSource` widened to `id >= WATER` in src/bucket.js
 * makes 'FLOWING water cannot be bucketed' fail, the bucket scooping id 639.
 */

/** The rig 13-drops.spec.js established: a lone block at eye level, two and a
 *  half blocks east, aimed at flat. Outside pickup reach, inside dig reach. */
const RIG_Z = Math.floor(SPAWN[2])   // the hub spawn row, as in 13-drops
const TARGET = [-3, SURFACE_Y + 1, RIG_Z]
/** The cell the ray passes through last before it stops -- the face clicked,
 *  and where a poured source lands. */
const FACE = [-2, SURFACE_Y + 1, RIG_Z]

/*
 * Block ids, duplicated from src/blocks.js on purpose. Same bargain as ID in
 * helpers/world.js: if someone
 * renumbers the palette these tests should fail loudly rather than quietly
 * follow along.
 *
 * `water_1` is a FLOW level, which is a separate block id from the source --
 * that separation is exactly what the source-only rule is asserted against.
 */
const ID = {
  air: 0, stone: 3, water: 636, lava: 637, water_1: 639,
}

const itemId = (page, key) => page.evaluate(k => window.game.itemId(k), key)

/** Put a stack in hotbar slot 0 and hold it. */
const hold = (page, id, count = 1) => page.evaluate(([i, n]) => {
  const inv = window.game.inventory
  inv.slots.fill(null)
  inv.carried = null
  inv.slots[0] = n ? { id: i, count: n } : null
  inv.select(0)
  inv.emitChange()
}, [id, count])

const slot0 = (page) => page.evaluate(() => {
  const s = window.game.inventory.slots[0]
  return s ? { id: s.id, count: s.count } : null
})

const invTotal = (page, id) => page.evaluate((want) => window.game.inventory.slots
  .filter(s => s && s.id === want).reduce((n, s) => n + s.count, 0), id)

const floorTotal = (page, id) => page.evaluate((want) => window.game.drops.list
  .filter(d => d.id === want).reduce((n, d) => n + d.count, 0), id)

const clearFloor = (page) => page.evaluate(() => { window.game.drops.list.length = 0 })

/** Aim flat at TARGET, having put `id` there. */
async function aimAt(page, terrain, id) {
  /* The world is the hub (resetWorld puts you at SPAWN), so the rig sits on
   * the spawn row and lays its own stone floor and clears its own air rather
   * than trusting the hub's paving and decoration around it. */
  const min = [-6, SURFACE_Y, RIG_Z - 2], max = [0, SURFACE_Y + 3, RIG_Z + 2]
  await terrain.keep(min, max)
  await page.evaluate(([min, max, floorId]) => {
    for (let x = min[0]; x <= max[0]; x++) {
      for (let z = min[2]; z <= max[2]; z++) {
        window.noa.setBlock(floorId, x, min[1], z)
        for (let y = min[1] + 1; y <= max[1]; y++) window.noa.setBlock(0, x, y, z)
      }
    }
  }, [min, max, ID.stone])
  await setBlock(page, id, ...TARGET)
  await aim(page, { heading: HEADING.eastMinusX, pitch: 0 })
}

test.describe('buckets', () => {
  test.beforeEach(async ({ page }) => {
    // Survival, not the adventure mode this world defaults to: a bucket
    // removes a block and places one, and adventure refuses both -- which is
    // vanilla's answer too, and is asserted at the bottom of this describe.
    await useGamemode(page, 'survival')
    await clearFloor(page)
  })

  test('an empty bucket takes a water source and comes back full', async ({ page, terrain }) => {
    await aimAt(page, terrain, ID.water)
    await hold(page, await itemId(page, 'bucket'))

    const hit = await page.evaluate(() => window.game.buckets.fill())
    expect(hit).toMatchObject({ kind: 'source', position: TARGET })
    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await slot0(page)).toEqual({ id: await itemId(page, 'water_bucket'), count: 1 })
  })

  test('an empty bucket takes a lava source and comes back full', async ({ page, terrain }) => {
    await aimAt(page, terrain, ID.lava)
    await hold(page, await itemId(page, 'bucket'))

    await page.evaluate(() => window.game.buckets.fill())
    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await slot0(page)).toEqual({ id: await itemId(page, 'lava_bucket'), count: 1 })
  })

  test('FLOWING water cannot be bucketed -- only a source can', async ({ page, terrain }) => {
    /*
     * THE test in this file. A flow level is its own block id, so a bucket
     * that asked "is this fluid-ish" would happily scoop it and hand you an
     * infinite water supply; vanilla's SOURCE_ONLY clip context is why it
     * cannot. The block must be untouched and the bucket must still be empty.
     */
    await aimAt(page, terrain, ID.air)
    const bucket = await itemId(page, 'bucket')
    await hold(page, bucket)

    /*
     * The flow block is PLACED AND BUCKETED INSIDE ONE evaluate, which is the
     * only honest way to run this: an orphan flow level with no source
     * upstream drains on fluids.js's own schedule, a few ticks after it
     * appears. Placing it over CDP and then reaching back for a second call
     * lost that race every time -- the block was already air, the bucket
     * refused it for the wrong reason, and the test passed while proving
     * nothing. Nothing can tick between these three lines: `fill()` only ever
     * awaits the authority, and that is a microtask.
     */
    const out = await page.evaluate(async ([p, flow]) => {
      window.noa.setBlock(flow, p[0], p[1], p[2])
      const hit = await window.game.buckets.fill()
      return { hit, after: window.noa.getBlock(p[0], p[1], p[2]) }
    }, [TARGET, ID.water_1])
    expect(out.hit).toBe(null)
    expect(out.after).toBe(ID.water_1)
    expect(await slot0(page)).toEqual({ id: bucket, count: 1 })
    expect(await invTotal(page, await itemId(page, 'water_bucket'))).toBe(0)
  })

  test('a water bucket pours a source on the face you clicked', async ({ page, terrain }) => {
    await aimAt(page, terrain, ID.stone)
    expect(await targetedBlock(page)).toMatchObject({ position: TARGET })
    const bucket = await itemId(page, 'bucket')
    await hold(page, await itemId(page, 'water_bucket'))

    await page.evaluate(() => window.game.buckets.pour(window.game.buckets.WATER))
    // The face, not the block: the stone is still stone and the source is in
    // the air cell in front of it.
    expect(await getBlock(page, ...TARGET)).toBe(ID.stone)
    expect(await getBlock(page, ...FACE)).toBe(ID.water)
    expect(await slot0(page)).toEqual({ id: bucket, count: 1 })
    await shot(page, '45-bucket-pours-a-source')
  })

  test('a lava bucket pours lava the same way', async ({ page, terrain }) => {
    await aimAt(page, terrain, ID.stone)
    await hold(page, await itemId(page, 'lava_bucket'))
    await page.evaluate(() => window.game.buckets.pour(window.game.buckets.LAVA))
    expect(await getBlock(page, ...FACE)).toBe(ID.lava)
  })

  test('filling one out of a stack of empties keeps the other empties', async ({ page, terrain }) => {
    /*
     * ItemUtils.createFilledResult. An empty bucket stacks to 16, so filling
     * one has to shrink the stack and put the FILLED bucket somewhere else --
     * you are still holding the other two.
     */
    await aimAt(page, terrain, ID.water)
    const bucket = await itemId(page, 'bucket')
    await hold(page, bucket, 3)

    await page.evaluate(() => window.game.buckets.fill())
    expect(await slot0(page)).toEqual({ id: bucket, count: 2 })
    expect(await invTotal(page, await itemId(page, 'water_bucket'))).toBe(1)
  })

  test('creative pours the fluid and keeps the bucket', async ({ page, terrain }) => {
    /*
     * Abilities.instabuild, the same rule that stops a creative placement
     * eating the stack (interact.js) and a creative break dropping a block
     * (itemEntity.js). The WORLD still changes; your hand does not.
     */
    await useGamemode(page, 'creative')
    await aimAt(page, terrain, ID.stone)
    const filled = await itemId(page, 'water_bucket')
    await hold(page, filled)

    await page.evaluate(() => window.game.buckets.pour(window.game.buckets.WATER))
    expect(await getBlock(page, ...FACE)).toBe(ID.water)
    expect(await slot0(page)).toEqual({ id: filled, count: 1 })
  })

  test('adventure mode refuses both halves', async ({ page, terrain }) => {
    await useGamemode(page, 'adventure')
    await aimAt(page, terrain, ID.water)
    await hold(page, await itemId(page, 'bucket'))
    expect(await page.evaluate(() => window.game.buckets.fill())).toBe(null)
    expect(await getBlock(page, ...TARGET)).toBe(ID.water)
  })
})
