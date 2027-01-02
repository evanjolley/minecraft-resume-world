import { test, expect } from './fixtures.js'
import {
  ID, SURFACE_Y, SPAWN, HEADING, aim, targetedBlock, getBlock, setBlock,
  waitTicks, useGamemode, tapKey, measureFps, waitSettled, invCount, waitOrFail,
} from './helpers/world.js'
import { shotRegion } from './helpers/shots.js'

// Dropped item entities: a broken block falls to the floor first, so most assertions pair inventory unchanged, then changed.

// Eye level, 2.5 blocks east: outside pickup reach, inside dig reach. Lays its own floor on the hub spawn row.
const TARGET = [-3, SURFACE_Y + 1, Math.floor(SPAWN[2])]
const RIG_MIN = [-4, SURFACE_Y - 1, TARGET[2] - 1]
const RIG_MAX = [0, SURFACE_Y + 2, TARGET[2] + 1]


const floor = (page) => page.evaluate(() => window.game.drops.list.map(d => ({
  id: d.id, count: d.count, x: d.x, y: d.y, z: d.z, age: d.age,
})))

const floorTotal = (page, id) => page.evaluate((want) => window.game.drops.list
  .filter(d => d.id === want)
  .reduce((n, d) => n + d.count, 0), id)

// Hold until gone: the break timer runs on tick dt, so a fixed hold flakes when a remesh steals a tick.
async function mineUntilGone(page, pos) {
  await page.mouse.down({ button: 'left' })
  try {
    await page.waitForFunction(
      (p) => window.noa.getBlock(p[0], p[1], p[2]) === 0, pos,
      { timeout: 20_000, polling: 20 })
  } finally {
    await page.mouse.up({ button: 'left' })
  }
  // The break resolves through an authority promise; the drop lands a microtask after the voxel.
  await waitTicks(page, 2)
}

async function aimAtTarget(page, terrain, id = ID.dirt) {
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

test.describe('dropped items', () => {
  test.beforeEach(async ({ page }) => { await useGamemode(page, 'survival') })

  test('breaking a block leaves it on the floor instead of in your bag',
    async ({ page, terrain }) => {
      await aimAtTarget(page, terrain)
      await mineUntilGone(page, TARGET)

      expect(await getBlock(page, ...TARGET)).toBe(ID.air)

      expect(await invCount(page, ID.dirt),
        'the block went straight into the inventory instead of dropping').toBe(0)

      const items = await floor(page)
      expect(items).toHaveLength(1)
      expect(items[0]).toMatchObject({ id: ID.dirt, count: 1 })
      // Vanilla pops a resource from a random point in the block with a sideways kick.
      expect(Math.abs(items[0].x - (TARGET[0] + 0.5))).toBeLessThan(1)
      expect(Math.abs(items[0].z - (TARGET[2] + 0.5))).toBeLessThan(1)
    })

  test('a drop falls to the ground and stays there', async ({ page, terrain }) => {
    await aimAtTarget(page, terrain)
    // Sampled in-page on the spawn tick; it falls a block in a third of a second.
    await page.evaluate(() => {
      window.__spawnY = null
      const fn = () => {
        const d = window.game.drops.list[0]
        if (!d) return
        window.__spawnY = d.y
        window.noa.off('tick', fn)
      }
      window.noa.on('tick', fn)
    })
    await mineUntilGone(page, TARGET)

    expect(await page.evaluate(() => window.__spawnY)).toBeGreaterThan(SURFACE_Y + 0.5)

    await waitSettled(page, async (p) => (await floor(p))[0].y)
    const rested = (await floor(page))[0]
    // Surface y=64, item box 0.25 tall, so resting centre is 64.125.
    expect(rested.y).toBeCloseTo(SURFACE_Y + 0.125, 2)
  })

  test('walking over a drop collects it', async ({ page, terrain }) => {
    await aimAtTarget(page, terrain)
    await mineUntilGone(page, TARGET)
    expect(await invCount(page, ID.dirt)).toBe(0)
    expect(await floorTotal(page, ID.dirt)).toBe(1)

    // Forward is east (-X here) since noa movement is camera-relative.
    await tapKey(page, 'KeyW', 900)
    await waitTicks(page, 3)

    expect(await invCount(page, ID.dirt),
      'walked over the drop and it was not picked up').toBe(1)
    expect(await floorTotal(page, ID.dirt)).toBe(0)
  })

  test('a fresh drop cannot be picked up for Minecraft\'s ten ticks',
    async ({ page }) => {
      // Vanilla setDefaultPickUpDelay.
      const at = await page.evaluate(() => {
        const p = window.noa.ents.getPositionData(window.noa.playerEntity).position
        window.game.drops.popResource(2, 1, [Math.floor(p[0]), Math.floor(p[1]), Math.floor(p[2])])
        return window.game.drops.list[0].delay
      })
      expect(at).toBeCloseTo(0.5, 3)

      await waitTicks(page, 2)
      expect(await invCount(page, ID.dirt), 'picked up inside the delay').toBe(0)

      await waitOrFail(page, 'the dirt drop was never picked up after its delay', (want) => window.game.inventory.slots
        .some(s => s?.id === want), { arg: ID.dirt, timeout: 5_000, state: () => ({ drops: window.game.drops.list.length }) })
      expect(await invCount(page, ID.dirt)).toBe(1)
    })

  test('a collected drop flies into the player and pops', async ({ page }) => {
    // Vanilla slides a collected item into the player for a few ticks: counted out of the world, still drawn.
    const mid = await page.evaluate(([id, y]) => new Promise((resolve, reject) => {
      const p = window.noa.ents.getPositionData(window.noa.playerEntity).position
      const d = window.game.drops.spawn(id, 1, [p[0], y + 0.3, p[2]], [0, 0, 0], 0)
      if (!d) { reject(new Error('spawn refused the drop')); return }
      let ticks = 0
      const fn = () => {
        // Registered after itemEntity tick listener, so it sees the pickup tick state.
        if (d.collecting > 0 || ++ticks > 60) {
          window.noa.off('tick', fn)
          resolve({
            collecting: d.collecting > 0,
            inList: window.game.drops.list.includes(d),
            count: d.count,
            inv: window.game.inventory.slots.filter(s => s && s.id === id)
              .reduce((n, s) => n + s.count, 0),
          })
        }
      }
      window.noa.on('tick', fn)
    }), [ID.cobblestone, SURFACE_Y])

    expect(mid.collecting, 'the drop was never collected').toBe(true)
    expect(mid.inList, 'the drop vanished the instant it was collected').toBe(true)
    expect(mid.count, 'a collected drop is still carrying items').toBe(0)
    expect(mid.inv).toBe(1)

    await waitOrFail(page, 'the collect animation never finished', () => window.game.drops.list.length === 0,
      { timeout: 5_000, state: () => ({ drops: window.game.drops.list.length }) })
    expect(await floor(page), 'the collect animation never finished').toHaveLength(0)
  })

  test('picking something up makes Minecraft\'s pop', async ({ page }) => {
    const built = await page.evaluate(() => !!window.game.sounds.manifest)
    test.skip(!built, 'no sounds built -- run npm run sounds')

    // KeyZ is unbound and gives the trusted gesture AudioContext needs (helpers/audio.js).
    await page.keyboard.press('KeyZ')
    await page.waitForFunction(() => window.game.sounds.state === 'running',
      null, { timeout: 15_000, polling: 50 })
    // Wait for every sample: play() is a silent no-op while a sample is still decoding.
    await page.waitForFunction(() => {
      const s = window.game.sounds
      const m = s.manifest
      let total = 0
      for (const sets of Object.values(m.groups)) {
        for (const count of Object.values(sets)) total += count
      }
      for (const paths of Object.values(m.sets ?? {})) total += paths.length
      return s.decoded + s.decodeErrors.length >= total
    }, null, { timeout: 15_000, polling: 50 })

    await page.evaluate(([id, y]) => new Promise((resolve) => {
      const p = window.noa.ents.getPositionData(window.noa.playerEntity).position
      const d = window.game.drops.spawn(id, 1, [p[0], y + 0.3, p[2]], [0, 0, 0], 0)
      let ticks = 0
      const fn = () => {
        if (!d || d.collecting > 0 || ++ticks > 60) { window.noa.off('tick', fn); resolve() }
      }
      window.noa.on('tick', fn)
    }), [ID.cobblestone, SURFACE_Y])

    // Non-positional; vanilla doubled pitch.
    expect(await page.evaluate(() => window.game.sounds.lastPlayed))
      .toMatchObject({ event: 'pickup' })
  })

  test('creative drops nothing at all', async ({ page, terrain }) => {
    await useGamemode(page, 'creative')
    await aimAtTarget(page, terrain)

    await mineUntilGone(page, TARGET)

    expect(await getBlock(page, ...TARGET)).toBe(ID.air)
    expect(await floor(page), 'creative left an item on the floor').toHaveLength(0)
    expect(await invCount(page, ID.dirt)).toBe(0)
  })

  test('Q throws one item and Ctrl+Q throws the stack', async ({ page }) => {
    await page.evaluate((id) => window.game.inventory.add(id, 5), ID.dirt)
    await page.evaluate(() => window.game.inventory.select(0))

    await tapKey(page, 'KeyQ')
    await waitTicks(page, 2)

    expect(await invCount(page, ID.dirt)).toBe(4)
    expect(await floorTotal(page, ID.dirt)).toBe(1)

    // Vanilla throws at 0.3/tick forward.
    const [thrown] = await floor(page)
    const player = await page.evaluate(
      () => [...window.noa.ents.getPositionData(window.noa.playerEntity).position])
    expect(Math.hypot(thrown.x - player[0], thrown.z - player[2])).toBeGreaterThan(0.4)

    await page.keyboard.down('ControlLeft')
    await tapKey(page, 'KeyQ')
    await page.keyboard.up('ControlLeft')
    await waitTicks(page, 2)

    expect(await invCount(page, ID.dirt), 'Ctrl+Q left something in the slot').toBe(0)
    expect(await floorTotal(page, ID.dirt)).toBe(5)
  })

  test('two identical drops resting together merge into one stack',
    async ({ page }) => {
      await page.evaluate(([id, y]) => {
        const d = window.game.drops
        d.spawn(id, 1, [10, y + 0.2, 10], [0, 0, 0])
        d.spawn(id, 1, [10.2, y + 0.2, 10.1], [0, 0, 0])
      }, [ID.cobblestone, SURFACE_Y])

      await waitTicks(page, 3)

      const items = await floor(page)
      expect(items, 'two cobblestone drops side by side stayed separate').toHaveLength(1)
      expect(items[0].count).toBe(2)
    })

  test('different items lying together do not merge', async ({ page }) => {
    await page.evaluate(([a, b, y]) => {
      const d = window.game.drops
      d.spawn(a, 1, [10, y + 0.2, 10], [0, 0, 0])
      d.spawn(b, 1, [10.1, y + 0.2, 10], [0, 0, 0])
    }, [ID.cobblestone, ID.dirt, SURFACE_Y])

    await waitTicks(page, 3)
    expect(await floor(page)).toHaveLength(2)
  })

  test('drops despawn after Minecraft\'s five minutes', async ({ page }) => {
    // 6000 ticks; aged just under and just over to pin the constant.
    await page.evaluate(([id, y]) => {
      const d = window.game.drops
      d.spawn(id, 1, [12, y + 0.2, 12], [0, 0, 0])
      d.spawn(id, 1, [-12, y + 0.2, -12], [0, 0, 0])
      d.list[0].age = 299
      d.list[1].age = 300
    }, [ID.cobblestone, SURFACE_Y])

    await waitTicks(page, 2)

    const left = await floor(page)
    expect(left, 'the 299-second drop despawned early').toHaveLength(1)
    expect(left[0].age).toBeGreaterThan(299)
  })

  test('fifty drops on the ground do not cost the frame rate', async ({ page }) => {
    // Ratio against this machine: swiftshader fps varies 10 to 40.
    await aim(page, { heading: Math.PI / 4, pitch: 0.2 })
    const meshesBefore = await page.evaluate(() => window.game.drops.meshes)
    const before = await measureFps(page)

    await page.evaluate(([id, y]) => {
      for (let i = 0; i < 50; i++) {
        window.game.drops.spawn(id, 1,
          [20 + (i % 10) * 0.8, y + 0.2, 20 + Math.floor(i / 10) * 0.8], [0, 0, 0])
      }
    }, [ID.cobblestone, SURFACE_Y])
    await waitTicks(page, 2)

    expect(await page.evaluate(() => window.game.drops.count),
      'fifty drops merged or were dropped on the floor of the pool').toBe(50)
    // Meshes are pooled per item type, so assert a delta: a mesh per drop would read +50.
    expect(await page.evaluate(() => window.game.drops.meshes) - meshesBefore,
      'fifty drops built more than one mesh').toBeLessThanOrEqual(1)

    const after = await measureFps(page)
    expect(after / before,
      `fifty drops took the frame rate from ${before.toFixed(1)} to ${after.toFixed(1)}`)
      .toBeGreaterThan(0.7)
  })

  test('a drop looks like a dropped item', async ({ page }) => {
    // Visual check only.
    await aim(page, { heading: HEADING.eastMinusX, pitch: 0.25 })
    await page.evaluate(([y]) => {
      const d = window.game.drops
      d.spawn(1, 1, [-3.4, y + 1.4, -0.4], [0, 0, 0])
      d.spawn(4, 1, [-3.0, y + 1.4, 0.6], [0, 0, 0])
      d.spawn(5, 1, [-2.4, y + 1.4, 0.1], [0, 0, 0])
    }, [SURFACE_Y])
    await waitTicks(page, 3)
    await shotRegion(page, 'drops-air', 'centre')

    await waitSettled(page, async (p) => (await floor(p)).map(d => d.y))
    await shotRegion(page, 'drops-ground', 'centre')
  })
})

// Drop tables: dropFor is pure and returns a distribution, so assertions are exact.

/** The loot table for breaking `blockKey` while holding `heldKey`. */
const dropTable = (page, blockKey, heldKey = null) =>
  page.evaluate(([b, h]) => window.game.loot.dropFor(
    window.game.itemId(b), h ? window.game.itemId(h) : 0), [blockKey, heldKey])

/** One alternative, spelled the way items.js spells it. */
const entry = async (page, key, min = 1, max = min, chance = 1) =>
  ({ id: await idOf(page, key), min, max, chance })

const idOf = (page, key) => page.evaluate((k) => window.game.itemId(k), key)

test.describe('block drop tables', () => {
  test('every block in the palette has a deliberate drop decision',
    async ({ page }) => {
      // Every block must be claimed by an items.js rule, so none silently drops itself.
      expect(await page.evaluate(() => window.game.loot.unmapped())).toEqual([])
    })

  test('ores drop their mineral, not the ore block', async ({ page }) => {
    expect(await dropTable(page, 'coal_ore', 'iron_pickaxe'))
      .toEqual([[await entry(page, 'coal')]])
    expect(await dropTable(page, 'iron_ore', 'stone_pickaxe'))
      .toEqual([[await entry(page, 'raw_iron')]])
    expect(await dropTable(page, 'nether_quartz_ore', 'wooden_pickaxe'))
      .toEqual([[await entry(page, 'quartz')]])
  })

  test('the ores that come in handfuls use Minecraft\'s ranges',
    async ({ page }) => {
      expect(await dropTable(page, 'copper_ore', 'stone_pickaxe'))
        .toEqual([[await entry(page, 'raw_copper', 2, 5)]])
      expect(await dropTable(page, 'redstone_ore', 'iron_pickaxe'))
        .toEqual([[await entry(page, 'redstone', 4, 5)]])
      expect(await dropTable(page, 'lapis_ore', 'stone_pickaxe'))
        .toEqual([[await entry(page, 'lapis_lazuli', 4, 9)]])
      expect(await dropTable(page, 'nether_gold_ore', 'iron_pickaxe'))
        .toEqual([[await entry(page, 'gold_nugget', 2, 6)]])
    })

  test('a deepslate ore drops exactly what its stone counterpart does',
    async ({ page }) => {
      // Deepslate variants match by stripping the prefix.
      for (const ore of ['coal_ore', 'lapis_ore', 'diamond_ore', 'copper_ore']) {
        expect(await dropTable(page, `deepslate_${ore}`, 'diamond_pickaxe'),
          `deepslate_${ore}`).toEqual(await dropTable(page, ore, 'diamond_pickaxe'))
      }
    })

  test('gravel is one roll with two outcomes, not two rolls', async ({ page }) => {
    // One pool with alternatives: flint 10% OTHERWISE gravel, never both or neither.
    expect(await dropTable(page, 'gravel', 'iron_shovel')).toEqual([[
      await entry(page, 'flint', 1, 1, 0.1),
      await entry(page, 'gravel'),
    ]])
  })

  test('clay gives four balls and a bookshelf gives three books',
    async ({ page }) => {
      expect(await dropTable(page, 'clay', 'iron_shovel'))
        .toEqual([[await entry(page, 'clay_ball', 4)]])
      expect(await dropTable(page, 'bookshelf', 'iron_axe'))
        .toEqual([[await entry(page, 'book', 3)]])
    })

  test('the silk-touch-only blocks drop nothing at all', async ({ page }) => {
    // No silk touch in this world (see items.js).
    for (const key of ['glass', 'blue_stained_glass', 'ice', 'packed_ice',
      'sculk', 'bee_nest', 'budding_amethyst']) {
      expect(await dropTable(page, key, 'diamond_pickaxe'), key).toEqual([])
    }
    // Tinted glass is vanilla only surviving glass.
    expect(await dropTable(page, 'tinted_glass', 'iron_pickaxe'))
      .toEqual([[await entry(page, 'tinted_glass')]])
  })

  test('leaves need shears, and give sticks to anything else', async ({ page }) => {
    expect(await dropTable(page, 'oak_leaves', 'shears'))
      .toEqual([[await entry(page, 'oak_leaves')]])
    expect(await dropTable(page, 'jungle_leaves', 'shears'))
      .toEqual([[await entry(page, 'jungle_leaves')]])

    // 2% for 1 or 2 sticks; vanilla sapling and apple are not in this palette.
    const sticks = [[await entry(page, 'stick', 1, 2, 0.02)]]
    for (const leaf of ['oak_leaves', 'dark_oak_leaves', 'cherry_leaves']) {
      expect(await dropTable(page, leaf, 'iron_axe'), leaf).toEqual(sticks)
      expect(await dropTable(page, leaf, null), `${leaf} by hand`).toEqual(sticks)
    }
  })

  test('a scripted random makes a 10% flint exact', async ({ page }) => {
    // roll takes its generator, so branches are pinned. A draw is only taken for chance < 1 or a range wider than one.
    const roll = (blockKey, heldKey, seq) => page.evaluate(([b, h, s]) => {
      let i = 0
      const g = window.game
      return g.loot.roll(g.loot.dropFor(g.itemId(b), g.itemId(h)),
        () => s[i++ % s.length])
    }, [blockKey, heldKey, seq])

    expect(await roll('gravel', 'iron_shovel', [0.05]))
      .toEqual([{ id: await idOf(page, 'flint'), count: 1 }])
    // The comparison is random() >= chance, so 0.1 fails a 10% chance.
    expect(await roll('gravel', 'iron_shovel', [0.1]))
      .toEqual([{ id: await idOf(page, 'gravel'), count: 1 }])

    const lapis = await idOf(page, 'lapis_lazuli')
    expect(await roll('lapis_ore', 'iron_pickaxe', [0])).toEqual([{ id: lapis, count: 4 }])
    expect(await roll('lapis_ore', 'iron_pickaxe', [0.999])).toEqual([{ id: lapis, count: 9 }])

    expect(await roll('oak_leaves', 'iron_axe', [0.5])).toEqual([])
    expect(await roll('oak_leaves', 'iron_axe', [0.01, 0.99]))
      .toEqual([{ id: await idOf(page, 'stick'), count: 2 }])
  })
})
