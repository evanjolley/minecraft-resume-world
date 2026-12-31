import { test, expect } from './fixtures.js'
import {
  measureClockRate, waitTicks, look, HEADING, 
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

/* Minecraft: 24000 ticks per day at 20 ticks/sec = a 20 minute day. */
const TICKS_PER_SECOND = 20
const TICKS_PER_DAY = 24000

test.describe('day/night cycle', () => {
  test('the clock advances at Minecraft 20 ticks per second', async ({ page }) => {
    const rate = await measureClockRate(page, 3000)
    expect(rate, `clock ran at ${rate.toFixed(2)} ticks/sec`)
      .toBeGreaterThan(TICKS_PER_SECOND * 0.95)
    expect(rate, `clock ran at ${rate.toFixed(2)} ticks/sec`)
      .toBeLessThan(TICKS_PER_SECOND * 1.05)
  })

  test('a full day is 24000 ticks and the clock wraps rather than growing',
    async ({ page }) => {
      expect(await page.evaluate(() => window.game.sky.TICKS_PER_DAY)).toBe(TICKS_PER_DAY)

      await page.evaluate((d) => window.game.sky.setTime(d - 5), TICKS_PER_DAY)
      await waitTicks(page, 20)
      const t = await page.evaluate(() => window.game.sky.getTime())
      expect(t, `time was ${t} after crossing midnight`).toBeLessThan(TICKS_PER_DAY)
      expect(t).toBeGreaterThanOrEqual(0)
    })

  test('setTime normalises a negative or out-of-range tick count', async ({ page }) => {
    const t = await page.evaluate((d) => {
      window.game.sky.setTime(-1000)
      const a = window.game.sky.getTime()
      window.game.sky.setTime(d * 3 + 500)
      return [a, window.game.sky.getTime()]
    }, TICKS_PER_DAY)
    expect(t[0]).toBe(TICKS_PER_DAY - 1000)
    expect(t[1]).toBe(500)
  })

  test('the sky colour actually changes between noon and midnight', async ({ page }) => {
    const read = () => page.evaluate(() =>
      [...window.noa.rendering.getScene().clearColor.asArray()])

    await page.evaluate(() => window.game.sky.setTime(6000))
    await waitTicks(page, 3)
    const noon = await read()

    await page.evaluate(() => window.game.sky.setTime(18000))
    await waitTicks(page, 3)
    const midnight = await read()

    expect(noon[2], `noon blue ${noon[2].toFixed(3)}`).toBeGreaterThan(0.8)
    expect(midnight[2], `midnight blue ${midnight[2].toFixed(3)}`).toBeLessThan(0.2)
  })

  test('night looks like night', async ({ page }) => {
    await page.evaluate(() => window.game.sky.setTime(18000))
    await waitTicks(page, 5)
    await shot(page, 'sky-midnight')
  })
})

// The cloud field repeats every 48 cells, so recentring or wrapping at one cell made the sky step 12 blocks. Checked with a position trace.
test.describe('cloud layer', () => {
  // Minecraft's 0.6 blocks/sec west, and west is +X here.
  const DRIFT = 0.6

  const traceOffset = (page, ticks) => page.evaluate((n) => new Promise((resolve) => {
    const noa = window.noa
    const mesh = window.game.sky.clouds.mesh
    const g = [0, 0, 0]
    const out = []
    const t0 = performance.now()
    let left = n
    const fn = () => {
      // noa's local frame is rebased as the player travels, so convert to global.
      noa.localToGlobal([mesh.position.x, mesh.position.y, mesh.position.z], g)
      const p = noa.ents.getPositionData(noa.playerEntity).position
      out.push([g[0] - p[0], g[2] - p[2], p[0]])
      if (--left > 0) return
      noa.off('tick', fn)
      resolve({ out, secs: (performance.now() - t0) / 1000 })
    }
    noa.on('tick', fn)
  }), ticks)

  test('the layer never steps backwards, however many cell boundaries you cross',
    async ({ page, flatGround }) => {
      await flatGround.build({ length: 64 })
      await look(page, { heading: HEADING.westPlusX })
      await page.keyboard.down('KeyW')
      await page.keyboard.down('ControlLeft')
      await page.keyboard.down('Space')
      await page.waitForTimeout(400)
      const { out, secs } = await traceOffset(page, 240)
      for (const k of ['Space', 'ControlLeft', 'KeyW']) await page.keyboard.up(k)

      const travelled = out[out.length - 1][2] - out[0][2]
      expect(travelled, `player covered only ${travelled.toFixed(1)} blocks`
        + ' -- too few cell boundaries for this to prove anything')
        .toBeGreaterThan(24)

      // One tick of drift is 0.02 blocks; bounds survive a stalled tick and still fail a 12-block step.
      let worst = 0
      for (let i = 1; i < out.length; i++) {
        const step = out[i][0] - out[i - 1][0]
        if (Math.abs(step) > Math.abs(worst)) worst = step
      }
      expect(worst, `worst per-tick step was ${worst.toFixed(4)} blocks`).toBeGreaterThan(-0.005)
      expect(worst, `worst per-tick step was ${worst.toFixed(4)} blocks`).toBeLessThan(0.1)

      const rate = (out[out.length - 1][0] - out[0][0]) / secs
      expect(rate, `drifted at ${rate.toFixed(3)} b/s`).toBeLessThan(DRIFT * 1.2)
      expect(rate, `drifted at ${rate.toFixed(3)} b/s`).toBeGreaterThan(DRIFT * 0.8)

      const dz = Math.max(...out.map(o => Math.abs(o[1])))
      expect(dz, `layer wandered ${dz.toFixed(4)} blocks on z`).toBeLessThan(0.001)
    })

  test('the cloud field repeats at exactly the distance the drift wraps by',
    async ({ page }) => {
      // The wrap is invisible only because the field is periodic at the wrap period.
      const r = await page.evaluate(() => {
        const c = window.game.sky.clouds
        let mismatches = 0
        for (let i = -200; i < 200; i++) {
          for (let j = -60; j < 60; j++) {
            if (c.cellAt(i, j) !== c.cellAt(i + c.periodCells, j)) mismatches++
          }
        }
        return {
          mismatches, offset: c.offset,
          period: c.period, periodCells: c.periodCells, cell: c.cell,
        }
      })
      expect(r.mismatches, `${r.mismatches} cells differ one period apart`).toBe(0)
      expect(r.period).toBe(r.periodCells * r.cell)
      expect(Math.abs(r.offset)).toBeLessThanOrEqual(r.period / 2)
    })
})
