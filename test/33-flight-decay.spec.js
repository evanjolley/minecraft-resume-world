import { test, expect } from './fixtures.js'
import {
  teleport, settleOnGround, useGamemode, doubleTapFly, waitTicks, look, HEADING,
  DROP_X, DROP_Z, SURFACE_Y,
} from './helpers/world.js'
import { coast } from './helpers/surfaces.js'

/*
 * How creative flight stops (10-gamemode asserts top speeds). Vanilla Player.travel when flying keeps 0.91 of x/z
 * (travelInAir) and sets y to d2 * 0.6, dropping gravity and the 0.98 drag. Horizontal: 0.5444/tick cruise coasts
 * 5.51 blocks, a tenth at 24.4 ticks. Vertical: 7.5 b/s, a tenth at 4.5 ticks. noa global airDrag 0.1 alone coasts 68 blocks.
 */
const MC = {
  CRUISE: 10.889,
  VERTICAL: 7.5,
  // Blocks of travel after the key comes up, and ticks to a tenth of cruise.
  // The tick figures are converted to noa's 30 Hz from Minecraft's 20.
  COAST_BLOCKS: 5.51,
  COAST_T10: 37,
  RISE_BLOCKS: 0.56,
  RISE_T10: 7,
}

async function takeOff(page) {
  await teleport(page, DROP_X, SURFACE_Y, DROP_Z)
  await settleOnGround(page)
  await useGamemode(page, 'creative')
  await doubleTapFly(page)
  // Off the ground first: touching down clears flight, and a cleared flight
  // would be measured as a walk.
  await page.keyboard.down('Space')
  await page.waitForTimeout(700)
  await page.keyboard.up('Space')
  // teleport keeps flying true and zeroes velocity.
  await teleport(page, DROP_X, 205, DROP_Z)
  await look(page, { heading: HEADING.eastMinusX })
  await waitTicks(page, 3)
}

test.describe('creative flight slows down like Minecraft', () => {
  test('letting go at cruise glides five and a half blocks, and stops',
    async ({ page }) => {
      await takeOff(page)

      // 0.91 a tick ramps slowly too: 90% of cruise at 1.2 s.
      await page.keyboard.down('KeyW')
      await page.waitForTimeout(3000)
      await page.keyboard.up('KeyW')

      const stop = await coast(page, 'h')

      expect(stop.v0, `cruise was ${stop.v0.toFixed(3)} b/s`)
        .toBeGreaterThan(MC.CRUISE * 0.95)

      expect(stop.dist, `glided ${stop.dist.toFixed(2)} blocks`)
        .toBeGreaterThan(MC.COAST_BLOCKS * 0.8)
      expect(stop.dist, `glided ${stop.dist.toFixed(2)} blocks`)
        .toBeLessThan(MC.COAST_BLOCKS * 1.25)

      // Band is +-30% of 37 ticks.
      expect(stop.t10, `fell to a tenth of cruise in ${stop.t10} ticks`).not.toBe(null)
      expect(stop.t10, `fell to a tenth of cruise in ${stop.t10} ticks`)
        .toBeGreaterThan(MC.COAST_T10 * 0.7)
      expect(stop.t10, `fell to a tenth of cruise in ${stop.t10} ticks`)
        .toBeLessThan(MC.COAST_T10 * 1.3)

      expect(stop.stopped, 'the flier never came to rest').toBe(true)
    })

  test('climbing stops five times quicker than flying does', async ({ page }) => {
    await takeOff(page)
    await teleport(page, DROP_X, 180, DROP_Z)
    await waitTicks(page, 2)

    await page.keyboard.down('Space')
    await page.waitForTimeout(1500)
    const top = await page.evaluate(() =>
      window.noa.ents.getPhysics(window.noa.playerEntity).body.velocity[1])
    await page.keyboard.up('Space')

    const stop = await coast(page, 'v')

    // flyingSpeed * 3 per tick against 0.6 retention = 7.5 b/s; rising is slower than flying forward.
    expect(Math.abs(top - MC.VERTICAL), `climbed at ${top.toFixed(3)} b/s`)
      .toBeLessThan(MC.VERTICAL * 0.03)

    expect(stop.t10, `stopped climbing in ${stop.t10} ticks`)
      .toBeLessThan(MC.RISE_T10 * 2)
    expect(stop.dist, `coasted up ${stop.dist.toFixed(2)} blocks`)
      .toBeLessThan(MC.RISE_BLOCKS * 2)

    // Ratio, so it survives retuning: 0.6 vs 0.91 retention.
    expect(MC.COAST_T10 / stop.t10, 'the two axes decay at the same rate')
      .toBeGreaterThan(3)
  })
})
