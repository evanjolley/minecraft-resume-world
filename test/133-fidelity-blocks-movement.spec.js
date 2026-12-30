import { test, expect } from './fixtures.js'
import { look, HEADING, waitTicks, settleOnGround, PAD_X0, PAD_Y, PAD_Z } from './helpers/world.js'

/*
 * Climbing, cobwebs, slime and honey: the block-movement rows of
 * docs/fidelity/CHECKLIST.md. The rules live in src/blockMovement.js and
 * src/physics.js (createBlockMoves).
 *
 * The world has no ladder, cobweb or honey texture yet, so these specs give
 * an existing block the field instead (a def gains `climbable`, `stuckIn` or
 * `slide` for the length of one test). blockMovement() reads the def live,
 * so this exercises exactly the code a real ladder will. Short grass is the
 * stand-in for the non-solid ones, honeycomb for the solid honey.
 *
 * Vanilla numbers, per tick then per second:
 *   climb up    (0.2 - 0.08) * 0.98 = 0.1176  -> 2.352 b/s
 *   climb down  0.15                          -> 3.0 b/s
 *   cobweb fall (0 - 0.08) * 0.98 * 0.05      -> 0.0784 b/s
 *   cobweb walk 0.098 * 0.25                  -> 0.49 b/s
 *   honey slide 0.05                          -> 1.0 b/s
 */

const X = PAD_X0 + 6
const Z = PAD_Z

/** Flag `key`'s def with `field` for the test, and say its id. */
const flag = (page, key, field, value) => page.evaluate(async ([k, f, v]) => {
  const { BLOCK_BY_ID } = await window.__src('blocks.js')
  const def = [...BLOCK_BY_ID.values()].find((b) => b.key === k)
  def[f] = v
  return def.id
}, [key, field, value])

const unflag = (page, key, field) => page.evaluate(async ([k, f]) => {
  const { BLOCK_BY_ID } = await window.__src('blocks.js')
  delete [...BLOCK_BY_ID.values()].find((b) => b.key === k)[f]
}, [key, field])

const fill = (page, id, x, y0, y1, z) => page.evaluate(([i, a, b0, b1, c]) => {
  for (let y = b0; y <= b1; y++) window.noa.setBlock(i, a, y, c)
}, [id, x, y0, y1, z])

/** Mean vertical speed over `ms` of game time, after `warm` ms. */
const verticalSpeed = (page, warm = 500, ms = 600) => page.evaluate(([w, m]) => new Promise((resolve) => {
  const noa = window.noa
  let t = 0, y0 = null
  const on = (dt) => {
    t += dt
    const y = noa.ents.getPositionData(noa.playerEntity).position[1]
    if (t >= w && y0 === null) { y0 = y; t = w }
    if (y0 !== null && t >= w + m) { noa.off('tick', on); resolve((y - y0) / (m / 1000)) }
  }
  noa.on('tick', on)
}), [warm, ms])

const stand = async (page, x, y, z) => {
  await page.evaluate(([a, b, c]) => {
    const noa = window.noa
    noa.ents.setPosition(noa.playerEntity, [a, b, c])
    const body = noa.ents.getPhysics(noa.playerEntity).body
    body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
    window.game.survival.clearFallTracking()
  }, [x, y, z])
  await waitTicks(page, 2)
}

test.describe('block movement', () => {
  test('a climbable climbs at 2.35 b/s, slides at 3, and sneaking holds', async ({ page, flatGround }) => {
    await flatGround.build({ length: 12 })
    const grass = await flag(page, 'short_grass', 'climbable', true)
    try {
      await fill(page, grass, X, PAD_Y, PAD_Y + 12, Z)
      await fill(page, 3, X + 1, PAD_Y, PAD_Y + 14, Z)   // the wall behind it
      await stand(page, X + 0.5, PAD_Y, Z + 0.5)
      await look(page, { heading: HEADING.westPlusX })

      await page.keyboard.down('KeyW')
      const up = await verticalSpeed(page, 400, 1000)
      await page.keyboard.up('KeyW')
      expect(up, `climbed at ${up.toFixed(3)} b/s`).toBeGreaterThan(2.352 * 0.92)
      expect(up, `climbed at ${up.toFixed(3)} b/s`).toBeLessThan(2.352 * 1.08)

      await page.keyboard.down('ShiftLeft')
      const held = await verticalSpeed(page, 200, 600)
      expect(Math.abs(held), `sneaking drifted ${held.toFixed(3)} b/s`).toBeLessThan(0.05)
      await page.keyboard.up('ShiftLeft')

      const down = await verticalSpeed(page, 300, 500)
      expect(down, `slid at ${down.toFixed(3)} b/s`).toBeLessThan(-3 * 0.92)
      expect(down, `slid at ${down.toFixed(3)} b/s`).toBeGreaterThan(-3 * 1.08)

      // Climbing resets the fall: sliding the whole ladder down costs nothing.
      await settleOnGround(page)
      expect(await page.evaluate(() => window.game.survival.health)).toBe(20)
    } finally {
      await fill(page, 0, X, PAD_Y, PAD_Y + 12, Z)
      await fill(page, 0, X + 1, PAD_Y, PAD_Y + 14, Z)
      await unflag(page, 'short_grass', 'climbable')
    }
  })

  test('a cobweb holds you: 0.078 b/s falling and 0.49 b/s walking', async ({ page, flatGround }) => {
    await flatGround.build({ length: 12 })
    const grass = await flag(page, 'short_grass', 'stuckIn', [0.25, 0.05, 0.25])
    try {
      for (const dz of [-1, 0, 1]) {
        for (let dx = 0; dx < 6; dx++) await fill(page, grass, X + dx, PAD_Y, PAD_Y + 6, Z + dz)
      }
      await stand(page, X + 0.5, PAD_Y + 4, Z + 0.5)
      const fall = await verticalSpeed(page, 300, 1000)
      expect(fall, `fell at ${fall.toFixed(4)} b/s`).toBeLessThan(-0.0784 * 0.8)
      expect(fall, `fell at ${fall.toFixed(4)} b/s`).toBeGreaterThan(-0.0784 * 1.2)

      await stand(page, X + 0.5, PAD_Y, Z + 0.5)
      await look(page, { heading: HEADING.westPlusX })
      const x0 = await page.evaluate(() => window.noa.ents.getPositionData(window.noa.playerEntity).position[0])
      await page.keyboard.down('KeyW')
      const t0 = await page.evaluate(() => performance.now())
      await page.waitForTimeout(1500)
      const [x1, t1] = await page.evaluate(() => [window.noa.ents.getPositionData(window.noa.playerEntity).position[0], performance.now()])
      await page.keyboard.up('KeyW')
      const v = (x1 - x0) / ((t1 - t0) / 1000)
      expect(v, `walked through web at ${v.toFixed(3)} b/s`).toBeGreaterThan(0.49 * 0.6)
      expect(v, `walked through web at ${v.toFixed(3)} b/s`).toBeLessThan(0.49 * 1.3)
    } finally {
      for (const dz of [-1, 0, 1]) {
        for (let dx = 0; dx < 6; dx++) await fill(page, 0, X + dx, PAD_Y, PAD_Y + 6, Z + dz)
      }
      await unflag(page, 'short_grass', 'stuckIn')
    }
  })

  test('slime bounces a fall back up and takes no damage; sneaking lands flat', async ({ page, flatGround }) => {
    await flatGround.build({ length: 12 })
    await page.evaluate(([x, y, z]) => {
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) window.noa.setBlock(334, x + dx, y - 1, z + dz)
    }, [X, PAD_Y, Z])
    try {
      await stand(page, X + 0.5, PAD_Y + 8, Z + 0.5)
      const apex = await page.evaluate(([floor]) => new Promise((resolve) => {
        const noa = window.noa
        let landed = false, best = -Infinity, n = 0
        const on = () => {
          const body = noa.ents.getPhysics(noa.playerEntity).body
          const y = noa.ents.getPositionData(noa.playerEntity).position[1]
          if (!landed && body.atRestY() < 0) landed = true
          if (landed) best = Math.max(best, y - floor)
          if (++n > 150) { noa.off('tick', on); resolve(best) }
        }
        noa.on('tick', on)
      }), [PAD_Y])
      // Vanilla: an 8-block drop bounces to about 6 (drag eats the rest).
      expect(apex, `bounced to ${apex.toFixed(2)}`).toBeGreaterThan(4.5)
      expect(apex, `bounced to ${apex.toFixed(2)}`).toBeLessThan(8)
      await settleOnGround(page)
      expect(await page.evaluate(() => window.game.survival.health)).toBe(20)

      await page.keyboard.down('ShiftLeft')
      await stand(page, X + 0.5, PAD_Y + 8, Z + 0.5)
      await settleOnGround(page)
      await waitTicks(page, 10)
      const y = await page.evaluate(() => window.noa.ents.getPositionData(window.noa.playerEntity).position[1])
      await page.keyboard.up('ShiftLeft')
      expect(y - PAD_Y, 'sneaking onto slime still bounced').toBeLessThan(0.1)
      expect(await page.evaluate(() => window.game.survival.health), 'sneak landing takes the full fall').toBeLessThan(20)
    } finally {
      await page.evaluate(([x, y, z]) => {
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) window.noa.setBlock(3, x + dx, y - 1, z + dz)
      }, [X, PAD_Y, Z])
      await page.evaluate(() => window.game.survival.heal(20))
    }
  })

  test('honey: falling against its side slides at 1 b/s', async ({ page, flatGround }) => {
    await flatGround.build({ length: 12 })
    const honey = await flag(page, 'honeycomb_block', 'slide', true)
    try {
      await fill(page, honey, X + 1, PAD_Y, PAD_Y + 14, Z)
      // Pressed against it: the box edge is 0.3 from centre, the wall at X+1.
      await stand(page, X + 0.69, PAD_Y + 12, Z + 0.5)
      const v = await verticalSpeed(page, 400, 500)
      expect(v, `slid at ${v.toFixed(3)} b/s`).toBeLessThan(-1 * 0.85)
      expect(v, `slid at ${v.toFixed(3)} b/s`).toBeGreaterThan(-1 * 1.15)
    } finally {
      await fill(page, 0, X + 1, PAD_Y, PAD_Y + 14, Z)
      await unflag(page, 'honeycomb_block', 'slide')
    }
  })
})
