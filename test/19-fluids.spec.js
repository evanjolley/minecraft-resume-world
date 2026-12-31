import { test, expect } from './fixtures.js'
import {
  grantOp, look, HEADING, measureSpeed, teleport, waitTicks, waitGameMs, waitForResident,
} from './helpers/world.js'

// Minecraft's numbers, restated not imported (see 02-physics), from LivingEntity.travel, Entity.baseTick and Entity.lavaHurt; derivations in src/fluids.js.
const MC = {
  // Sinking is gravity/16 against 0.8 retention; rising adds jumpInLiquid's 0.04.
  WATER_SINK: 0.5,
  WATER_RISE: 3.5,
  LAVA_SINK: 0.8,
  // v' = 0.8(v + 0.02) settles at 0.1 b/tick; the wiki measures 1.97.
  SWIM: 2.0,

  // Entity.getMaxAirSupply, and the -20 the counter reaches before the first hit.
  AIR_SECONDS: 15,
  DROWN_AT_SECONDS: 16,
  DROWN_DAMAGE: 2,
  AIR_REFILL_SECONDS: 3.75,

  // Entity.lavaHurt: 4 health, let through every 10 ticks by i-frames.
  LAVA_DPS: 8,
  BURN_SECONDS: 15,
  FIRE_DPS: 1,
}

// 1.5% as in 02-physics: noa integrates continuously against MC's fixed 20 Hz.
const TOL = 0.015
const near = (actual, want, tol = TOL) => Math.abs(actual - want) <= want * tol

// A fluid block in mid-air at y 200+, with the flow engine off until afterEach; a draining pool would leak into later specs and measure the wrong thing.
async function pool(page, terrain, kind, [x0, y0, z0], [x1, y1, z1]) {
  await grantOp(page)
  await terrain.keep([x0, y0, z0], [x1, y1, z1])
  await waitForResident(page, [x0, y0, z0], [x1, y1, z1])
  await page.evaluate(async ([k, from, to]) => {
    const id = window.game.fluids.ids[k]
    await window.game.authority.requestFill({ from, to, id })
  }, [kind, [x0, y0, z0], [x1, y1, z1]])
  await page.evaluate(async () => { await window.game.authority.requestDeop() })
}

/** Terminal vertical speed in b/s, positive up, sampled inside the tick (see measureSpeed). */
function measureVerticalSpeed(page, ms = 800) {
  return page.evaluate((window_ms) => new Promise((resolve) => {
    const noa = window.noa
    const y = () => noa.ents.getPositionData(noa.playerEntity).position[1]
    // Game time, not performance.now(): catch-up ticks land at one wall instant.
    let y0 = 0, t = 0, armed = false
    const fn = (tickMs) => {
      if (!armed) { y0 = y(); armed = true; return }
      t += tickMs
      if (t < window_ms) return
      noa.off('tick', fn)
      resolve(((y() - y0) / t) * 1000)
    }
    noa.on('tick', fn)
  }), ms)
}

const health = (page) => page.evaluate(() => window.game.survival.health)

// Drive breathe and lavaBurn directly (the same functions fluids.js ticks) in one synchronous evaluate; awaiting between steps lets real ticks refill air.
const breathTrace = (page, steps, step = 0.05) =>
  page.evaluate(([list, dt]) => {
    const s = window.game.survival
    const row = document.getElementById('air-row')
    return list.map(([total, submerged]) => {
      for (let t = 0; t < total - 1e-9; t += dt) s.breathe(Math.min(dt, total - t), submerged)
      return {
        air: s.air,
        health: s.health,
        rowVisible: row.style.display !== 'none',
        bubbles: [...row.children].filter(b => b.style.display !== 'none').length,
      }
    })
  }, [steps, step])

test.describe('fluid blocks', () => {
  test('water and lava are fluids the engine will not let you touch', async ({ page }) => {
    const flags = await page.evaluate(() => {
      const r = window.noa.registry
      const { water, lava } = window.game.fluids.ids
      const of = (id) => ({
        fluid: r.getBlockFluidity(id),
        solid: r.getBlockSolidity(id),
        opaque: r.getBlockOpacity(id),
        targetable: window.noa.blockTargetIdCheck(id),
      })
      return { water: of(water), lava: of(lava) }
    })

    // Not targetable makes fluids unminable and unplaceable without special cases.
    expect(flags.water).toEqual({ fluid: true, solid: false, opaque: false, targetable: false })
    // Lava is opaque: vanilla renders it on the solid layer.
    expect(flags.lava).toEqual({ fluid: true, solid: false, opaque: true, targetable: false })
  })

  test('there is no water or lava item, the way there is none in Minecraft',
    async ({ page }) => {
      // Vanilla has buckets, not fluid items.
      const found = await page.evaluate(() => {
        try { return [window.game.itemId('water'), window.game.itemId('lava')] }
        catch (e) { return e.message }
      })
      expect(found).toContain('no such item')
    })
})

test.describe('swimming', () => {
  // Three wide: applyFluidForces samples at the player box's min corner.
  const SHAFT_MIN = [10, 200, 10]
  const SHAFT_MAX = [12, 223, 12]
  const SHAFT_TOP = [11.5, 220, 11.5]

  test('you sink at Minecraft\'s rate rather than falling', async ({ page, terrain }) => {
    await pool(page, terrain, 'water', SHAFT_MIN, SHAFT_MAX)
    await teleport(page, ...SHAFT_TOP)
    // Five time constants (1/drag = 0.28 s) so the mean is within 0.5% of terminal.
    await waitGameMs(page, 1500)

    const v = await measureVerticalSpeed(page, 1500)
    expect(await page.evaluate(() => window.game.fluids.feet)).toBe('water')
    expect(near(-v, MC.WATER_SINK), `sank at ${(-v).toFixed(3)} b/s vs ${MC.WATER_SINK}`)
      .toBe(true)
  })

  test('holding jump swims up', async ({ page, terrain }) => {
    await pool(page, terrain, 'water', SHAFT_MIN, SHAFT_MAX)
    await teleport(page, 11.5, 201, 11.5)
    await page.keyboard.down('Space')
    try {
      await waitGameMs(page, 1500)
      const v = await measureVerticalSpeed(page, 1500)
      expect(near(v, MC.WATER_RISE), `rose at ${v.toFixed(3)} b/s vs ${MC.WATER_RISE}`).toBe(true)
    } finally {
      await page.keyboard.up('Space')
    }
  })

  test('swimming forward is less than half walking speed', async ({ page, terrain }) => {
    await pool(page, terrain, 'water', [-12, 205, -1], [12, 209, 1])
    await teleport(page, -11.5, 207, 0.5)
    await look(page, { heading: HEADING.westPlusX })

    const v = await measureSpeed(page, ['KeyW'], { warmupMs: 1200, sampleMs: 1000 })
    expect(await page.evaluate(() => window.game.fluids.feet)).toBe('water')
    expect(near(v, MC.SWIM), `swam at ${v.toFixed(3)} b/s vs ${MC.SWIM}`).toBe(true)
  })

  test('lava is four times as thick as water', async ({ page, terrain }) => {
    await pool(page, terrain, 'lava', SHAFT_MIN, SHAFT_MAX)
    // Creative, or lava kills the player mid-measurement.
    await page.evaluate(async () => {
      const a = window.game.authority
      await a.requestOp('diamond-pickaxe')
      await a.requestGamemode('creative')
    })
    await teleport(page, ...SHAFT_TOP)
    await waitGameMs(page, 1000)

    const v = await measureVerticalSpeed(page, 1500)
    expect(near(-v, MC.LAVA_SINK), `sank at ${(-v).toFixed(3)} b/s vs ${MC.LAVA_SINK}`).toBe(true)
  })

  test('falling into water cancels the fall damage entirely', async ({ page, terrain }) => {
    await pool(page, terrain, 'water', [20, 200, 20], [22, 206, 22])
    await teleport(page, 21.5, 228, 21.5)
    await page.waitForFunction(() => window.game.fluids.feet === 'water', null, { timeout: 10_000 })
    await waitTicks(page, 10)
    expect(await health(page)).toBe(20)
  })
})

test.describe('breath', () => {
  test('the air meter lasts 15 seconds, then drowns you at 2 a second',
    async ({ page }) => {
      // Straddle 16 s: the boundary is summed from float dt, not integer ticks.
      const [t14, t155, t159, t161, t172] = await breathTrace(page, [
        [14, true], [1.5, true], [0.4, true], [0.2, true], [1.1, true],
      ])

      expect(t14.air).toBeGreaterThan(0)
      expect(t14.health).toBe(20)

      // Bar empty past 15 s, with a second of grace before damage.
      expect(t155.air).toBe(0)
      expect(t155.health).toBe(20)
      expect(t159.health).toBe(20)

      expect(t161.health).toBe(20 - MC.DROWN_DAMAGE)
      // Counter resets to 0, not -20.
      expect(t172.health).toBe(20 - MC.DROWN_DAMAGE * 2)
    })

  test('air comes back four times faster than it goes', async ({ page }) => {
    // Recovery is +4 a tick against -1.
    const [empty, partial, full] = await breathTrace(page, [
      [MC.AIR_SECONDS, true],
      [MC.AIR_REFILL_SECONDS - 0.5, false],
      [0.6, false],
    ])

    expect(empty.air).toBe(0)
    expect(partial.air).toBeGreaterThan(0)
    expect(partial.air).toBeLessThan(300)
    expect(full.air).toBe(300)
  })

  test('the bubble row is hidden at a full meter and appears as it drains',
    async ({ page }) => {
      const [fresh, half, gone] = await breathTrace(page, [
        [0, true], [7.5, true], [8, true],
      ])

      expect(fresh).toMatchObject({ rowVisible: false, bubbles: 10 })

      expect(half.rowVisible).toBe(true)
      expect(half.bubbles).toBeGreaterThanOrEqual(5)
      expect(half.bubbles).toBeLessThanOrEqual(6)

      expect(gone.bubbles).toBe(0)
    })
})

test.describe('lava', () => {
  test('lava deals 8 a second, not 4', async ({ page }) => {
    // lavaHurt is 4, but i-frames let it through twice a second.
    await page.evaluate(() => {
      for (let t = 0; t < 1 - 1e-9; t += 0.05) window.game.survival.lavaBurn(0.05)
    })
    expect(await health(page)).toBe(20 - MC.LAVA_DPS)
  })

  test('lava sets you on fire for 15 seconds after you climb out',
    async ({ page }) => {
      await page.evaluate(() => window.game.survival.lavaBurn(0.05))
      expect(await page.evaluate(() => window.game.survival.burning)).toBe(true)

      // Burning: 1 a second for 15 s via survival's tick handler. Waited in ticks, since noa's dt is fixed and wall clock stalls.
      const r = await page.evaluate(() => new Promise((resolve) => {
        const noa = window.noa
        const s = window.game.survival
        // Read start health in the same round trip that arms the counter.
        const h0 = s.health
        let ticks = 0
        const want = Math.round(2.5 * noa.tickRate)
        const fn = () => {
          if (++ticks < want) return
          noa.off('tick', fn)
          resolve({ lost: h0 - s.health, ticks, dead: s.dead })
        }
        noa.on('tick', fn)
      }))
      const lost = r.lost
      expect(lost, `burned for ${lost} over ${r.ticks} ticks`
        + ` (2.5 s of game time) at ${MC.FIRE_DPS}/s, dead=${r.dead}`)
        .toBeGreaterThanOrEqual(2)
      expect(lost).toBeLessThanOrEqual(3)
      expect(await page.evaluate(() => window.game.survival.burning)).toBe(true)
    })

  test('water puts you out', async ({ page, terrain }) => {
    await page.evaluate(() => window.game.survival.lavaBurn(0.05))
    expect(await page.evaluate(() => window.game.survival.burning)).toBe(true)

    await pool(page, terrain, 'water', [30, 200, 30], [32, 204, 32])
    await teleport(page, 31.5, 202, 31.5)
    await page.waitForFunction(() => window.game.fluids.feet === 'water', null, { timeout: 10_000 })
    await waitTicks(page, 3)
    expect(await page.evaluate(() => window.game.survival.burning)).toBe(false)

    // Regeneration off first, or healing masks fire damage.
    await page.evaluate(async () => {
      const a = window.game.authority
      await a.requestOp('diamond-pickaxe')
      await a.requestGamerule('naturalRegeneration', 'false')
      await a.requestDeop()
    })
    const before = await health(page)
    await page.waitForTimeout(2000)
    expect(await health(page)).toBe(before)
  })
})
