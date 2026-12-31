import { test, expect } from './fixtures.js'
import { grantOp, look, HEADING, ID, teleport, waitGameMs, waitForResident } from './helpers/world.js'

// Water entry, exit and sneak-sinking. Minecraft numbers are restated, not imported (Entity.travel, Entity.goDownInWater, LivingEntity.aiStep).
const MC = {
  // Entity.travel fluid branch: vertical motion times these, once per 20 Hz tick.
  WATER_RETENTION: 0.8,
  LAVA_RETENTION: 0.5,
  // Sinking: u' = 0.8u - 0.045 settles at 0.225 b/tick; lava u' = 0.5u - 0.06 at 0.12.
  WATER_SINK: 0.5,
  WATER_SNEAK_SINK: 4.5,
  LAVA_SNEAK_SINK: 2.4,
}

// noa integrates at 30 Hz against Minecraft's 20, so 1.5% rather than equality.
const TOL = 0.015
const near = (actual, want, tol = TOL) => Math.abs(actual - want) <= want * tol

// Pool in the air, three wide: applyFluidForces samples the box's min corner.
const SHAFT_MIN = [10, 170, 10]
const SHAFT_MAX = [12, 200, 12]
const SURFACE = 201

async function fill(page, terrain, spans) {
  await grantOp(page)
  for (const [, from, to] of spans) await terrain.keep(from, to)
  for (const [, from, to] of spans) await waitForResident(page, from, to)
  await page.evaluate(async (list) => {
    for (const [id, from, to] of list) {
      await window.game.authority.requestFill({ from, to, id })
    }
  }, await page.evaluate(([list, w, l]) => list.map(([k, from, to]) =>
    [k === 'water' ? w : k === 'lava' ? l : k, from, to]),
  [spans, await page.evaluate(() => window.game.fluids.ids.water),
    await page.evaluate(() => window.game.fluids.ids.lava)]))
  await page.evaluate(async () => { await window.game.authority.requestDeop() })
}

// Depth at a fixed time after crossing, since terminal sinking never stops. The Minecraft model gets the same entry speed.
const plunge = (page, above, settleMs) => page.evaluate(([surface, drop, ms]) =>
  new Promise((resolve) => {
    const noa = window.noa, p = noa.playerEntity
    const body = noa.ents.getPhysics(p).body
    noa.ents.setPosition(p, [11.5, surface + drop, 11.5])
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    let entryV = null, lastV = 0, v0 = 0, y0 = 0, ticks = 0
    const want = Math.round((ms / 1000) * noa.tickRate)
    const fn = () => {
      const y = noa.ents.getPositionData(p).position[1]
      if (entryV === null) {
        // Entry speed from the last tick above the surface; noa applies a tick of drag before y reads below.
        if (y >= surface) { lastV = -body.velocity[1]; return }
        entryV = lastV
        // Start the window at the measured y and speed, since the crossing is mid-tick.
        v0 = -body.velocity[1]
        y0 = y
      }
      if (++ticks < want) return
      noa.off('tick', fn)
      resolve({ entryV, v0, depth: y0 - y })
    }
    noa.on('tick', fn)
  }), [SURFACE, above, settleMs])

// Minecraft per 20 Hz tick: move, multiply by 0.8, subtract 0.005.
function vanillaDepth(entryVbps, secs, retention = MC.WATER_RETENTION, g = 0.005) {
  let v = -entryVbps / 20, y = 0
  for (let t = 0; t < secs * 20; t++) { v = retention * v - g; y += v }
  return -y
}

const verticalSpeed = (page, ms = 1200) => page.evaluate((window_ms) =>
  new Promise((resolve) => {
    const noa = window.noa
    const y = () => noa.ents.getPositionData(noa.playerEntity).position[1]
    // Game time, not performance.now(): catch-up tick bursts skew wall clock.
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

test.describe('entering water', () => {
  // One second is about four decay time constants.
  for (const drop of [5, 20, 60]) {
    test(`a ${drop}-block drop plunges no deeper than Minecraft's`, async ({ page, terrain }) => {
      await fill(page, terrain, [['water', SHAFT_MIN, SHAFT_MAX]])
      const { entryV, v0, depth } = await plunge(page, drop, 1000)
      const want = vanillaDepth(v0, 1)
      // 8% budget: noa's linear drag cannot match both the decay and the 0.5 b/s terminal at 30 Hz (see src/fluids.js). The bug read 25% over.
      expect(depth, `plunged ${depth.toFixed(2)} blocks in 1 s entering at`
        + ` ${entryV.toFixed(1)} b/s; Minecraft reaches ${want.toFixed(2)}`)
        .toBeLessThan(want * 1.08)
    })
  }

  test('the passive sink is still Minecraft\'s 0.5 b/s', async ({ page, terrain }) => {
    // Terminal must not move; the transient correction applies only to the excess.
    await fill(page, terrain, [['water', SHAFT_MIN, SHAFT_MAX]])
    await teleport(page, 11.5, 195, 11.5)
    await waitGameMs(page, 1500)
    const v = await verticalSpeed(page, 1500)
    expect(near(-v, MC.WATER_SINK), `sank at ${(-v).toFixed(3)} b/s`).toBe(true)
  })
})

test.describe('getting out of water', () => {
  // Shoreline: pool and land at the same top height; land eight wide.
  const POOL_MIN = [4, 190, 10], POOL_MAX = [12, 200, 12]
  const LAND_MIN = [13, 190, 10], LAND_MAX = [20, 200, 12]

  test('you can swim up onto the block next to you', async ({ page, terrain }) => {
    await fill(page, terrain, [
      ['water', POOL_MIN, POOL_MAX],
      [ID.stone, LAND_MIN, LAND_MAX],
    ])
    await teleport(page, 11.5, 196, 11.5)
    await look(page, { heading: HEADING.westPlusX })

    await page.keyboard.down('Space')
    await page.keyboard.down('KeyW')
    let out
    try {
      // Polled, not timed.
      out = await page.waitForFunction(() => {
        const p = window.noa.ents.getPositionData(window.noa.playerEntity).position
        return p[1] >= 200.99 && p[0] > 13 && window.game.fluids.feet === null
          ? { x: p[0], y: p[1] } : null
      }, null, { timeout: 8000 }).then(h => h.jsonValue())
    } finally {
      await page.keyboard.up('Space')
      await page.keyboard.up('KeyW')
    }
    expect(out.y, `climbed out at x=${out.x.toFixed(2)} y=${out.y.toFixed(2)}`)
      .toBeGreaterThanOrEqual(200.99)
  })

  test('the float line is not a ceiling: jump lifts you clear of the surface',
    async ({ page, terrain }) => {
      // Held jump in open water must raise the feet above the surface; noa's partial-submersion buoyancy otherwise balances below it.
      await fill(page, terrain, [['water', SHAFT_MIN, SHAFT_MAX]])
      await teleport(page, 11.5, 195, 11.5)
      await page.keyboard.down('Space')
      try {
        const top = await page.evaluate((surface) => new Promise((resolve) => {
          const noa = window.noa, p = noa.playerEntity
          let best = -Infinity, ticks = 0
          const fn = () => {
            best = Math.max(best, noa.ents.getPositionData(p).position[1])
            if (++ticks < 120) return
            noa.off('tick', fn); resolve(best)
          }
          noa.on('tick', fn)
        }), SURFACE)
        // The bug settled 0.96 under the surface.
        expect(top, `rose to ${top.toFixed(3)} against a surface at ${SURFACE}`)
          .toBeGreaterThan(SURFACE)
      } finally {
        await page.keyboard.up('Space')
      }
    })
})

test.describe('sinking on purpose', () => {
  test('holding sneak sinks you nine times faster', async ({ page, terrain }) => {
    // goDownInWater: -0.04 b/tick^2, no ground check; with the passive -0.005 that is 4.5 b/s against 0.5.
    await fill(page, terrain, [['water', SHAFT_MIN, SHAFT_MAX]])
    await teleport(page, 11.5, 199, 11.5)
    await page.keyboard.down('ShiftLeft')
    try {
      // 1.5 s warmup: time constant 0.28 s and the measurement is a mean.
      await waitGameMs(page, 1500)
      const v = await verticalSpeed(page, 1000)
      expect(await page.evaluate(() => window.game.fluids.feet)).toBe('water')
      expect(near(-v, MC.WATER_SNEAK_SINK), `sank at ${(-v).toFixed(3)} b/s`
        + ` vs ${MC.WATER_SNEAK_SINK}`).toBe(true)
    } finally {
      await page.keyboard.up('ShiftLeft')
    }
  })

  test('and in lava, where the same key is three times slower', async ({ page, terrain }) => {
    await fill(page, terrain, [['lava', SHAFT_MIN, SHAFT_MAX]])
    // Creative so lava damage does not kill mid-measurement.
    await page.evaluate(async () => {
      const a = window.game.authority
      await a.requestOp('diamond-pickaxe')
      await a.requestGamemode('creative')
    })
    await teleport(page, 11.5, 199, 11.5)
    await page.keyboard.down('ShiftLeft')
    try {
      await waitGameMs(page, 1000)
      const v = await verticalSpeed(page, 1000)
      expect(near(-v, MC.LAVA_SNEAK_SINK), `sank at ${(-v).toFixed(3)} b/s`
        + ` vs ${MC.LAVA_SNEAK_SINK}`).toBe(true)
    } finally {
      await page.keyboard.up('ShiftLeft')
    }
  })

  test('sneak and jump together cancel, the way two opposite forces should',
    async ({ page, terrain }) => {
      // aiStep fires jump and sneak from separate ifs, so both keys cancel; keep them independent forces in fluids.js.
      await fill(page, terrain, [['water', SHAFT_MIN, SHAFT_MAX]])
      await teleport(page, 11.5, 195, 11.5)
      await page.keyboard.down('Space')
      await page.keyboard.down('ShiftLeft')
      try {
        await page.waitForTimeout(1200)
        const v = await verticalSpeed(page, 1200)
        expect(near(-v, MC.WATER_SINK, 0.08), `drifted at ${(-v).toFixed(3)} b/s`
          + ` vs the passive ${MC.WATER_SINK}`).toBe(true)
      } finally {
        await page.keyboard.up('Space')
        await page.keyboard.up('ShiftLeft')
      }
    })
})
