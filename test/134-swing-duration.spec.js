import { test, expect } from './fixtures.js'
import { createSwing, SWING_TICKS } from '../src/swing.js'
import { useGamemode, aim } from './helpers/world.js'

/*
 * The arm swing lasts 6 game ticks, 300 ms: LivingEntity.getCurrentSwingDuration
 * with no Haste or Mining Fatigue. Pinned twice: the timer itself in node, and
 * the live swing in the page timed against the clock, so a frame-rate or
 * tick-rate assumption creeping into the wiring would show.
 */
test('the swing timer runs exactly 6 game ticks', () => {
  expect(SWING_TICKS).toBe(6)
  const s = createSwing()
  s.trigger()
  // 5.9 ticks in: still swinging. 6 ticks: done.
  s.update(5.9 / 20)
  expect(s.active).toBe(true)
  s.update(0.1 / 20)
  expect(s.active).toBe(false)
  // Half way through, the arc is at its peak.
  s.trigger(); s.update(3 / 20)
  expect(s.arc).toBeCloseTo(1, 6)
})

test('a punch in the world swings for 300 ms', async ({ page }) => {
  await useGamemode(page, 'creative')
  await aim(page, {})
  const ms = await page.evaluate(() => new Promise((resolve) => {
    const sw = window.game.swing
    const noa = window.noa
    sw.trigger()
    const t0 = performance.now()
    const fn = () => {
      if (!sw.active) { noa.off('beforeRender', fn); resolve(performance.now() - t0) }
    }
    noa.on('beforeRender', fn)
  }))
  // One rendered frame of slack either side under software GL.
  expect(ms, `swing lasted ${ms.toFixed(0)} ms`).toBeGreaterThan(300 - 40)
  expect(ms, `swing lasted ${ms.toFixed(0)} ms`).toBeLessThan(300 + 120)
})
