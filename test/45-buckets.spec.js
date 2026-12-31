import { test, expect } from './fixtures.js'
import {
  SURFACE_Y, SPAWN, HEADING, aim, getBlock, setBlock, waitTicks, useGamemode, targetedBlock,
  holdMouse,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Buckets: an empty bucket picks up a source only (BucketItem uses ClipContext.Fluid.SOURCE_ONLY). Flow ids are still registered though flow is cut (docs/CUT-FEATURES.md).

// Rig from 13-drops: a lone block at eye level 2.5 blocks east, outside pickup reach, inside dig reach.
const RIG_Z = Math.floor(SPAWN[2])
const TARGET = [-3, SURFACE_Y + 1, RIG_Z]
const FACE = [-2, SURFACE_Y + 1, RIG_Z]

// Ids duplicated so a renumber fails loudly. water_1 is a flow level, a separate id from the source.
const ID = {
  air: 0, stone: 3, water: 636, lava: 637, water_1: 639,
}

const itemId = (page, key) => page.evaluate(k => window.game.itemId(k), key)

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

async function aimAt(page, terrain, id) {
  // The rig lays its own floor and air rather than trusting the hub.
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
    // Survival: adventure refuses buckets, as in vanilla.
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
    await aimAt(page, terrain, ID.air)
    const bucket = await itemId(page, 'bucket')
    await hold(page, bucket)

    // Place and bucket in one evaluate: an orphan flow level drains within a few ticks.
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
    // ItemUtils.createFilledResult: empties stack to 16, so the filled bucket goes elsewhere.
    await aimAt(page, terrain, ID.water)
    const bucket = await itemId(page, 'bucket')
    await hold(page, bucket, 3)

    await page.evaluate(() => window.game.buckets.fill())
    expect(await slot0(page)).toEqual({ id: bucket, count: 2 })
    expect(await invTotal(page, await itemId(page, 'water_bucket'))).toBe(1)
  })

  test('creative pours the fluid and keeps the bucket', async ({ page, terrain }) => {
    // Abilities.instabuild: in creative the world changes, the hand does not.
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
