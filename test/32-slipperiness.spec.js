import { test, expect } from './fixtures.js'
import { look, HEADING, settleOnGround, measureSpeed, waitTicks } from './helpers/world.js'
import { pave, rampUp, coast } from './helpers/surfaces.js'

// Block friction and speed factor. Vanilla: friction 0.6 (ice 0.98, blue ice 0.989, slime 0.8); speedFactor 1 (soul sand, honey 0.4).
// Steady speed = 20 * a / (1 - friction*0.91*speedFactor), a = 0.1 * (0.21600002 / friction^3) * 0.98; gives 4.3172 at 0.6, vanilla's walking speed.
const VANILLA = {
  stone: { id: 3, speed: 4.3172 },
  ice: { id: 69, speed: 4.1575 },
  packed_ice: { id: 70, speed: 4.1575 },
  blue_ice: { id: 71, speed: 4.3773 },
  // SlimeBlock.stepOn also multiplies horizontal by 0.4 each grounded tick.
  slime_block: { id: 334, speed: 1.1666 },
  soul_sand: { id: 127, speed: 2.5078 },
}

// 1.5% as in 02-physics: noa integrates continuously against a fixed 20 Hz tick. Doing nothing reads 4.288 everywhere, outside it.
const TOL = 0.015
const near = (actual, want) => Math.abs(actual - want) <= want * TOL

const PAD = 80

async function standOn(page, flatGround, id) {
  await flatGround.build({ length: PAD })
  await pave(page, id, PAD)
  await look(page, { heading: HEADING.westPlusX })
  await settleOnGround(page)
  await waitTicks(page, 2)
}

test.describe('slipperiness', () => {
  for (const [name, { id, speed }] of Object.entries(VANILLA)) {
    test(`walking on ${name} settles at ${speed} b/s`, async ({ page, flatGround }) => {
      await standOn(page, flatGround, id)
      // 3 s warmup: ice takes about 30 noa ticks to reach 90% speed.
      const v = await measureSpeed(page, ['KeyW'], { warmupMs: 3000 })
      expect(near(v, speed), `${name} walk ${v.toFixed(4)} b/s vs ${speed}`).toBe(true)
    })
  }

  test('ice takes a second to get going, where stone takes a tenth',
    async ({ page, flatGround }) => {
      await standOn(page, flatGround, VANILLA.stone.id)
      const stone = await rampUp(page, ['KeyW'])
      await settleOnGround(page)

      await pave(page, VANILLA.ice.id, PAD)
      await waitTicks(page, 2)
      const ice = await rampUp(page, ['KeyW'])
      await settleOnGround(page)

      // Retention 0.546 on stone reaches 90% in 3.8 MC ticks, 0.8918 on ice in 20 (30 noa ticks). Loose on stone, tighter on ice.
      expect(stone.t90, `stone reached 90% in ${stone.t90} ticks`).toBeLessThan(10)
      expect(ice.t90, `ice reached 90% in ${ice.t90} ticks`).toBeGreaterThan(20)
      expect(ice.t90, `ice reached 90% in ${ice.t90} ticks`).toBeLessThan(40)
    })

  test('letting go on ice slides you nearly two blocks; on stone, none',
    async ({ page, flatGround }) => {
      await standOn(page, flatGround, VANILLA.stone.id)

      await page.keyboard.down('KeyW')
      await page.waitForTimeout(1200)
      await page.keyboard.up('KeyW')
      const stone = await coast(page)

      await settleOnGround(page)
      await pave(page, VANILLA.ice.id, PAD)
      await waitTicks(page, 2)

      await page.keyboard.down('KeyW')
      await page.waitForTimeout(3000)
      await page.keyboard.up('KeyW')
      const ice = await coast(page)

      // Ice slide: 0.2079 * 0.8918 / 0.1082 = 1.71 blocks; stone about 0.25. Wide band since keyup lands mid-tick.
      expect(ice.dist, `ice slid ${ice.dist.toFixed(3)} blocks`).toBeGreaterThan(1.3)
      expect(ice.dist, `ice slid ${ice.dist.toFixed(3)} blocks`).toBeLessThan(2.5)
      expect(stone.dist, `stone slid ${stone.dist.toFixed(3)} blocks`).toBeLessThan(0.3)
      expect(ice.t10, `ice fell to a tenth in ${ice.t10} ticks`).toBeGreaterThan(20)
      expect(stone.t10, `stone fell to a tenth in ${stone.t10} ticks`).toBeLessThan(8)

      expect(ice.stopped, 'the player never came to rest on ice').toBe(true)
    })

  test('ordinary ground is untouched by any of it', async ({ page, flatGround }) => {
    // On 0.6 blocks the slippery branch must not be taken at all; check moveForce and standingFriction, not speed.
    await standOn(page, flatGround, VANILLA.stone.id)
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(800)
    const held = await page.evaluate(() => ({
      moveForce: window.game.move.moveForce,
      standingFriction: window.game.move.standingFriction,
    }))
    await page.keyboard.up('KeyW')
    await settleOnGround(page)

    expect(held.moveForce, 'noa\'s push was disabled on ordinary ground').toBe(40)
    expect(held.standingFriction, 'ground friction was disabled on ordinary ground').toBe(4)
  })
})
