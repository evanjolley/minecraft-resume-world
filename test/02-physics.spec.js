import { test, expect } from './fixtures.js'
import {
  measureJumpApex, measureSpeed, look, HEADING, armApexSampler, readApex, tapKey,
  teleport, settleOnGround, SURFACE_Y, PAD_X0, PAD_Y, PAD_Z, DROP_X, DROP_Z,
} from './helpers/world.js'

// Minecraft Java's real numbers, so drift shows as a diff.
const MC = {
  JUMP_APEX: 1.2522, WALK: 4.317, SPRINT: 5.612, SNEAK: 1.295,
  // Not a constant in MC: the 0.2/tick jump impulse averaged over a hop.
  SPRINT_JUMP: 7.127,
}

// noa integrates continuously against MC's fixed 20 Hz, so 1.5%.
const TOL = 0.015

// Ground speeds are tight: measureSpeed counts ticks, and 0.3% catches losing landSpeed's drag correction (0.664%).
const SPEED_TOL = 0.003
const near = (actual, want, tol = TOL) => Math.abs(actual - want) <= want * tol

test.describe('movement physics', () => {
  test.beforeEach(async ({ page }) => {
    // Clear sky over DROP_X so the apex is not clipped.
    await teleport(page, DROP_X, SURFACE_Y, DROP_Z)
    await settleOnGround(page)
    await look(page, { heading: HEADING.eastMinusX })
  })

  test('a jump peaks at Minecraft height, so 1-block steps clear and 2 never do',
    async ({ page }) => {
      const apex = await measureJumpApex(page)
      expect(apex, `apex was ${apex.toFixed(4)} blocks`).toBeGreaterThan(1)
      expect(near(apex, MC.JUMP_APEX), `apex ${apex.toFixed(4)} vs ${MC.JUMP_APEX}`).toBe(true)
    })

  test('holding jump does not go higher than tapping it', async ({ page }) => {
    // noa's default jump keeps pushing while held (a Mario jump).
    const tapped = await measureJumpApex(page)
    const held = await measureJumpApex(page, { holdMs: 400 })
    expect(held, `held ${held.toFixed(4)} vs tapped ${tapped.toFixed(4)}`)
      .toBeLessThanOrEqual(tapped + 0.02)
  })

  test('airJumps is 0, so hammering space mid-air never gains height', async ({ page }) => {
    expect(await page.evaluate(() => window.game.move.airJumps)).toBe(0)

    const single = await measureJumpApex(page)

    await armApexSampler(page)
    await tapKey(page, 'Space')
    for (let i = 0; i < 4; i++) await tapKey(page, 'Space')
    const hammered = await readApex(page)

    expect(hammered, `mid-air re-jumps reached ${hammered.toFixed(4)} vs ${single.toFixed(4)}`)
      .toBeLessThanOrEqual(single + 0.05)
  })

  // Each ground-speed test lays its own flat pad.
  test('walking settles at Minecraft walk speed', async ({ page, flatGround }) => {
    await flatGround.build()
    const v = await measureSpeed(page, ['KeyW'])
    expect(near(v, MC.WALK, SPEED_TOL), `walk ${v.toFixed(3)} b/s vs ${MC.WALK}`).toBe(true)
  })

  test('sprinting settles at Minecraft sprint speed', async ({ page, flatGround }) => {
    await flatGround.build()
    const v = await measureSpeed(page, ['ControlLeft', 'KeyW'])
    expect(near(v, MC.SPRINT, SPEED_TOL), `sprint ${v.toFixed(3)} b/s vs ${MC.SPRINT}`).toBe(true)
  })

  // Sprint-jumping (~7.13 b/s) beats sprinting (5.61). Space is held, as players bunny-hop. Wider tolerance: an emergent average over the hop cycle.
  test('sprint-jumping is faster than sprinting, the way it is in Minecraft',
    async ({ page, flatGround }) => {
      await flatGround.build({ length: 34 })
      const sprint = await measureSpeed(page, ['ControlLeft', 'KeyW'], { sampleMs: 2000 })

      await teleport(page, PAD_X0 + 0.5, PAD_Y, PAD_Z + 0.5)
      const jumping = await measureSpeed(page, ['ControlLeft', 'KeyW', 'Space'],
        { warmupMs: 1400, sampleMs: 2000 })

      const where = `sprint ${sprint.toFixed(3)}, sprint-jump ${jumping.toFixed(3)} b/s`
      expect(jumping, `${where} -- sprint-jumping is not faster`).toBeGreaterThan(sprint * 1.1)
      expect(Math.abs(jumping - MC.SPRINT_JUMP) <= MC.SPRINT_JUMP * 0.05,
        `${where} vs Minecraft's ${MC.SPRINT_JUMP}`).toBe(true)
    })

  test('sneaking settles at Minecraft sneak speed', async ({ page, flatGround }) => {
    await flatGround.build()
    // Longer sample: sneak covers little ground.
    const v = await measureSpeed(page, ['ShiftLeft', 'KeyW'], { sampleMs: 1200 })
    expect(near(v, MC.SNEAK, SPEED_TOL), `sneak ${v.toFixed(3)} b/s vs ${MC.SNEAK}`).toBe(true)
  })
})

test.describe('a short tap', () => {
  test.beforeEach(async ({ page }) => {
    await teleport(page, DROP_X, SURFACE_Y, DROP_Z)
    await settleOnGround(page)
    await look(page, { heading: HEADING.eastMinusX })
  })

  test('a tap that starts and ends between two ticks still jumps, as high as any other',
    async ({ page }) => {
      // On a slow machine an 80 ms tap can fall between two ticks, and a jump read only from the
      // key state each tick never saw it (177's first jump on webkit). Down and up in one task is
      // that case with no timing left in it.
      const single = await measureJumpApex(page)
      await armApexSampler(page)
      await page.evaluate(() => {
        dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }))
        dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }))
      })
      const tapped = await readApex(page)
      expect(near(tapped, single), `between-ticks tap reached ${tapped.toFixed(4)} vs ${single.toFixed(4)}`)
        .toBe(true)
    })
})
