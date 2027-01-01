import { test, expect } from './fixtures.js'
import {
  ID, SURFACE_Y, HEADING, aim, holdMouse, getBlock, setBlock, position,
  teleport, settleOnGround, waitTicks, useGamemode, gamemode, caps, isFlying,
  isOperator, doubleTapFly, targetedBlock, measureSpeed, DROP_X, DROP_Z, tapKey, invCount,
} from './helpers/world.js'

const FLY_SPEED = 10.89

const DOWN = Math.PI / 2
const GRASS_BREAK_MS = 900

// Spawn is the hub, so the block underfoot is paved; each break test makes it grass.
const UNDER = [0, SURFACE_Y - 1, 11]
const grassUnderfoot = async (page, terrain) => {
  await terrain.keep(UNDER, UNDER)
  await setBlock(page, ID.grass, ...UNDER)
}

const health = (page) => page.evaluate(() => window.game.survival.health)

test.describe('adventure, the default', () => {
  test('a visitor arrives in adventure mode with no privileges', async ({ page }) => {
    // Adventure keeps strangers from taking the world apart; op undoes it.
    expect(await gamemode(page)).toBe('adventure')
    expect(await isOperator(page)).toBe(false)
    expect(await caps(page)).toMatchObject({ mayBuild: false, mayBreak: false })
  })

  test('holding left click on a block does not break it, however long',
    async ({ page, terrain }) => {
      await grassUnderfoot(page, terrain)
      await aim(page, { pitch: DOWN })
      // The crosshair is on the block, so the refusal is the mode, not a missed raycast.
      expect(await targetedBlock(page)).toMatchObject({ position: UNDER })

      // Three times the break time, in case the timer is only slowed.
      await holdMouse(page, GRASS_BREAK_MS * 3)

      expect(await getBlock(page, ...UNDER)).toBe(ID.grass)
      expect(await invCount(page, ID.dirt), 'adventure mining produced a drop').toBe(0)
    })

  test('right-clicking a block face does not place, and costs nothing',
    async ({ page, terrain }) => {
      const WALL = [2, SURFACE_Y + 1, 11]
      await terrain.keep([1, SURFACE_Y, 11], [2, SURFACE_Y + 1, 11])
      await setBlock(page, ID.planks, ...WALL)
      await page.evaluate(() => window.game.inventory.add(5, 10))

      await aim(page, { heading: HEADING.westPlusX, pitch: 0 })
      expect(await targetedBlock(page)).toMatchObject({ position: WALL })

      await page.mouse.down({ button: 'right' })
      await page.mouse.up({ button: 'right' })
      await waitTicks(page, 3)

      expect(await getBlock(page, 1, SURFACE_Y + 1, 11)).toBe(ID.air)
      expect(await invCount(page, ID.planks),
        'a refused place still consumed the item').toBe(10)
    })

  test('you can still be hurt: adventure is not creative', async ({ page }) => {
    await teleport(page, 0.5, SURFACE_Y + 12, 0.5)
    await settleOnGround(page)
    expect(await health(page)).toBeLessThan(20)
  })
})

test.describe('creative', () => {
  test.beforeEach(async ({ page }) => { await useGamemode(page, 'creative') })

  test('blocks break instantly, in a fraction of their survival time',
    async ({ page, terrain }) => {
      await grassUnderfoot(page, terrain)
      await aim(page, { pitch: DOWN })

      await holdMouse(page, GRASS_BREAK_MS / 5)

      expect(await getBlock(page, ...UNDER)).toBe(ID.air)
      // Vanilla creative gives no drops.
      expect(await invCount(page, ID.dirt)).toBe(0)
      expect(await invCount(page, ID.grass)).toBe(0)
    })

  test('placing does not consume the stack', async ({ page, terrain }) => {
    const WALL = [2, SURFACE_Y + 1, 11]
    await terrain.keep([1, SURFACE_Y, 11], [2, SURFACE_Y + 1, 11])
    await setBlock(page, ID.planks, ...WALL)
    await page.evaluate(() => window.game.inventory.add(5, 10))

    await aim(page, { heading: HEADING.westPlusX, pitch: 0 })
    await page.mouse.down({ button: 'right' })
    await page.mouse.up({ button: 'right' })
    await waitTicks(page, 3)

    expect(await getBlock(page, 1, SURFACE_Y + 1, 11)).toBe(ID.planks)
    expect(await invCount(page, ID.planks), 'creative charged for a block').toBe(10)
  })

  test('a fall that would hurt in adventure does nothing', async ({ page }) => {
    await teleport(page, 0.5, SURFACE_Y + 12, 0.5)
    await settleOnGround(page)
    expect(await health(page)).toBe(20)
  })

  test('hearts and hunger leave the HUD', async ({ page }) => {
    // Vanilla hides the survival bars in creative.
    const shown = (id) => page.evaluate((i) =>
      getComputedStyle(document.getElementById(i)).display !== 'none', id)
    expect(await shown('status')).toBe(false)
    expect(await shown('xp-row')).toBe(false)
    expect(await shown('hotbar'), 'the hotbar belongs in creative').toBe(true)
  })
})

test.describe('flight', () => {
  test('double-tapping jump in creative leaves the ground and climbs',
    async ({ page }) => {
      await teleport(page, DROP_X, SURFACE_Y, DROP_Z)
      await settleOnGround(page)
      await useGamemode(page, 'creative')
      const [, y0] = await position(page)

      await doubleTapFly(page)
      expect(await isFlying(page), 'double-tap did not engage flight').toBe(true)

      // Clear the 1.25-block jump apex.
      await tapKey(page, 'Space', 1000)

      const [, y1] = await position(page)
      expect(y1 - y0, `climbed ${(y1 - y0).toFixed(2)} blocks`).toBeGreaterThan(4)

      // Measured after settling: releasing jump eases climb to zero, coasting ~0.7 blocks (MC.FLY_VERTICAL_RETENTION).
      await waitTicks(page, 12)
      const [, settled] = await position(page)
      expect(settled, 'coasted downward after releasing jump').toBeGreaterThan(y1 - 0.05)

      await waitTicks(page, 20)
      const [, y2] = await position(page)
      expect(Math.abs(y2 - settled), 'a flying player fell after releasing jump')
        .toBeLessThan(0.1)
      expect(await isFlying(page)).toBe(true)
    })

  test('a long frame between the two taps still counts as a double tap', async ({ page }) => {
    // The taps are timed by when the keys went down. A frame that blocks the page queues the
    // second keydown behind it, so timing the handler would miss a quick double tap.
    await teleport(page, DROP_X, SURFACE_Y, DROP_Z)
    await settleOnGround(page)
    await useGamemode(page, 'creative')
    // Both keydowns as the page saw them: when each went down, and when its handler ran.
    const seen = page.evaluate(() => new Promise((resolve) => {
      const downs = []
      addEventListener('keydown', (e) => {
        if (e.code !== 'Space' || e.repeat) return
        downs.push({ at: e.timeStamp, ran: performance.now() })
        if (downs.length === 2) resolve(downs)
      }, true)
    }))

    // The first release blocks the main thread for 700 ms, the way a long frame does. The second
    // press is sent right behind it, so it goes down at once and waits for the page to be free.
    await page.evaluate(() => {
      addEventListener('keyup', (e) => {
        if (e.code !== 'Space') return
        const t0 = performance.now()
        while (performance.now() - t0 < 700) { /* a long frame */ }
      }, { capture: true, once: true })
    })
    await page.keyboard.down('Space')
    await Promise.all([page.keyboard.up('Space'), page.keyboard.down('Space')])
    await page.keyboard.up('Space')
    await waitTicks(page, 2)

    const downs = await seen
    const [a, b] = downs
    expect(b.ran - a.ran, 'the second keydown was not held behind the long frame').toBeGreaterThan(350)
    expect(b.at - a.at, 'the presses themselves were not a quick double tap').toBeLessThan(350)
    expect(await isFlying(page), 'a long frame between the taps swallowed the double tap').toBe(true)
  })

  test('flight runs at Minecraft\'s speed, and sprinting doubles it',
    async ({ page }) => {
      await teleport(page, DROP_X, SURFACE_Y, DROP_Z)
      await settleOnGround(page)
      await useGamemode(page, 'creative')
      await doubleTapFly(page)
      // Touching down cancels the flight.
      await tapKey(page, 'Space', 700)

      // Up into open air, clear of trees. Teleport keeps flying true.
      await teleport(page, DROP_X, 210, DROP_Z)
      await waitTicks(page, 2)

      // Flight keeps 0.91 of speed per tick, so cruise is 98% reached at 2 s; a 900 ms warm-up reads the ramp.
      const WARM = { warmupMs: 2000 }

      const cruise = await measureSpeed(page, ['KeyW'], WARM)
      expect(cruise, `flew at ${cruise.toFixed(2)} b/s`).toBeGreaterThan(FLY_SPEED * 0.95)
      expect(cruise, `flew at ${cruise.toFixed(2)} b/s`).toBeLessThan(FLY_SPEED * 1.05)

      // Back to start: a sprint-flight covers nearly 60 blocks.
      await teleport(page, DROP_X, 210, DROP_Z)
      await waitTicks(page, 2)

      // Vanilla doubles flyingSpeed for sprint.
      const sprint = await measureSpeed(page, ['KeyW', 'ControlLeft'], WARM)
      expect(sprint, `sprint-flew at ${sprint.toFixed(2)} b/s`)
        .toBeGreaterThan(FLY_SPEED * 2 * 0.95)
      expect(sprint, `sprint-flew at ${sprint.toFixed(2)} b/s`)
        .toBeLessThan(FLY_SPEED * 2 * 1.05)

      expect(await isFlying(page), 'flight cut out mid-measurement').toBe(true)
    })

  test('adventure cannot fly at all', async ({ page }) => {
    const [, y0] = await position(page)
    await doubleTapFly(page)
    expect(await isFlying(page)).toBe(false)
    await tapKey(page, 'Space', 600)
    await settleOnGround(page)
    const [, y1] = await position(page)
    expect(Math.abs(y1 - y0)).toBeLessThan(0.2)
  })

  test('landing ends creative flight, the way vanilla clears it', async ({ page }) => {
    await useGamemode(page, 'creative')
    await doubleTapFly(page)
    expect(await isFlying(page)).toBe(true)

    await tapKey(page, 'ShiftLeft', 900)
    await waitTicks(page, 5)

    expect(await isFlying(page), 'still flying after touching down').toBe(false)
  })
})

test.describe('spectator', () => {
  test('flies through solid terrain instead of landing on it', async ({ page }) => {
    await teleport(page, 0.5, SURFACE_Y + 4, 0.5)
    await useGamemode(page, 'spectator')

    expect(await isFlying(page)).toBe(true)

    await tapKey(page, 'ShiftLeft', 1500)
    await waitTicks(page, 3)

    const [x, y, z] = await position(page)
    const [cx, cz] = [Math.floor(x), Math.floor(z)]

    // Spectator passes through solid blocks: the column above must read back solid, so it did not come through a hole. Reads the world rather than assuming its thickness.
    for (let yy = SURFACE_Y - 4; yy < SURFACE_Y; yy++) {
      expect(await getBlock(page, cx, yy, cz), `nothing solid at y=${yy} to fly through`)
        .not.toBe(ID.air)
    }
    expect(y, `stopped at y=${y.toFixed(2)}`).toBeLessThan(SURFACE_Y - 4)
  })

  test('the player model is not drawn', async ({ page }) => {
    await useGamemode(page, 'spectator')
    const visible = await page.evaluate(() =>
      window.game.perspective.model.root.getChildMeshes().some(m => m.isVisible))
    expect(visible).toBe(false)
  })

  test('cannot break blocks either', async ({ page, terrain }) => {
    await grassUnderfoot(page, terrain)
    await aim(page, { pitch: DOWN })
    await useGamemode(page, 'spectator')
    await holdMouse(page, GRASS_BREAK_MS * 2)
    expect(await getBlock(page, ...UNDER)).toBe(ID.grass)
  })
})
