import { test, expect } from './fixtures.js'
import { look, HEADING, measureSpeed, waitTicks } from './helpers/world.js'

// Air strafing and the sprint-jump impulse, reported together but separate rules.

// Most sideways velocity one vanilla air-strafe tick can buy (0.026 b/tick^2, 45 deg, per second).
const VANILLA_AIR_STRAFE_TICK = 0.026 / Math.SQRT2 * 20   // 0.3677 b/s

/** Minecraft's 0.02-in-air against 0.1-on-ground. */
const MC_AIR_CONTROL = 0.2

test.describe('air control', () => {
  test.beforeEach(async ({ page, flatGround }) => {
    // 120 long: a sprint jump covers ground fast.
    await flatGround.build({ length: 120 })
    await look(page, { heading: HEADING.westPlusX })
  })

  test('a sprint jump goes where you LOOK, not where you are strafing', async ({ page }) => {
    for (const k of ['ControlLeft', 'KeyW']) await page.keyboard.down(k)
    try {
      await page.waitForTimeout(1200)

      // Inputs written inside the tick loop to hit the single impulse tick; keyboard events land on an unknown tick.
      const rows = await page.evaluate((want) => new Promise((resolve) => {
        const noa = window.noa
        const body = noa.ents.getPhysics(noa.playerEntity).body
        const out = []
        let armed = false
        const stop = () => {
          noa.inputs.state.right = false
          noa.inputs.state.jump = false
          noa.off('tick', fn)
        }
        const fn = () => {
          out.push([body.velocity[0], body.velocity[2]])
          if (!armed && out.length >= 3) {
            armed = true
            noa.inputs.state.right = true
            noa.inputs.state.jump = true
          }
          if (out.length >= want) { stop(); resolve(out) }
        }
        noa.on('tick', fn)
      }), 8)

      // Strafe moves velocity about 1.2 b/s per tick; the impulse moves it 4.
      let best = 1, bestLen = 0
      for (let i = 1; i < rows.length; i++) {
        const len = Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1])
        if (len > bestLen) { bestLen = len; best = i }
      }
      const dvx = rows[best][0] - rows[best - 1][0]
      const dvz = rows[best][1] - rows[best - 1][1]

      expect(bestLen, `largest velocity step was ${bestLen.toFixed(4)} b/s`)
        .toBeGreaterThan(3)

      // Resolve against the camera so a fixture heading change cannot make this a tautology.
      const h = await page.evaluate(() => window.noa.camera.heading)
      const forward = dvx * Math.sin(h) + dvz * Math.cos(h)
      const sideways = Math.abs(dvx * Math.cos(h) - dvz * Math.sin(h))

      expect(sideways,
        `the sprint-jump impulse put ${sideways.toFixed(4)} b/s sideways in one tick; ` +
        `vanilla's whole air-strafe budget for a tick is ${VANILLA_AIR_STRAFE_TICK.toFixed(4)}`)
        .toBeLessThanOrEqual(VANILLA_AIR_STRAFE_TICK)

      // Vanilla: the impulse is 4 b/s along the facing.
      expect(Math.abs(forward - 4),
        `forward impulse was ${forward.toFixed(4)} b/s, want 4`)
        .toBeLessThan(0.2)
    } finally {
      for (const k of ['KeyW', 'ControlLeft']) await page.keyboard.up(k)
    }
  })

  test('steering in the air buys vanilla\'s 0.0196 b/tick, a fifth of the ground', async ({ page }) => {
    // Walk, not sprint, so no impulse swamps the strafe.
    const oneTick = (air) => page.evaluate((isAir) => new Promise((resolve) => {
      const noa = window.noa
      const body = noa.ents.getPhysics(noa.playerEntity).body
      const samples = []
      let phase = isAir ? 'jump' : 'settle'
      const stop = (value) => { noa.inputs.state.right = false; noa.off('tick', fn); resolve(value) }
      const fn = () => {
        const airborne = body.atRestY() >= 0
        if (phase === 'jump') {
          noa.inputs.state.jump = true
          if (airborne) { noa.inputs.state.jump = false; phase = 'rise' }
          return
        }
        if (phase === 'rise' || phase === 'settle') { phase = 'strafe'; return }
        if (phase === 'strafe') { samples.push(body.velocity[2]); noa.inputs.state.right = true; phase = 'read'; return }
        samples.push(body.velocity[2])
        // noa polls inputs before this tick event, so the write shows up two ticks later; samples[1] is the dead tick.
        if (samples.length < 3) return
        stop(Math.abs(samples[2] - samples[1]))
      }
      noa.on('tick', fn)
    }), air)

    await page.keyboard.down('KeyW')
    let ground, airborne
    try {
      await page.waitForTimeout(1200)
      ground = await oneTick(false)
      await waitTicks(page, 20)
      airborne = await oneTick(true)
    } finally {
      await page.keyboard.up('KeyW')
    }

    expect(ground, `ground strafe bought ${ground.toFixed(4)} b/s in a tick`).toBeGreaterThan(0.5)
    // Against vanilla air number: travelInAir at 30 Hz buys 2/3 of a vanilla tick (0.0196 b/tick^2 walking).
    const VANILLA_AIR_30HZ = 0.0196 / Math.SQRT2 * 20 * (20 / 30)
    expect(Math.abs(airborne - VANILLA_AIR_30HZ) / VANILLA_AIR_30HZ,
      `air strafe ${airborne.toFixed(4)} b/s in a tick, vanilla ${VANILLA_AIR_30HZ.toFixed(4)} (ratio to noa ground ${(airborne / ground).toFixed(4)}, vanilla ${MC_AIR_CONTROL})`)
      .toBeLessThan(0.1)
  })

  test('jumping while you walk does not speed you up', async ({ page }) => {
    // Vanilla: a walking bunny-hop is about 9% slower (the jump tick pays friction, airborne ticks accelerate at 0.02).
    const walk = await measureSpeed(page, ['KeyW'])
    await waitTicks(page, 20)
    const hopping = await measureSpeed(page, ['KeyW', 'Space'], { sampleMs: 1500 })

    expect(hopping,
      `walk-hopping ${hopping.toFixed(4)} b/s vs walking ${walk.toFixed(4)} b/s`)
      .toBeLessThanOrEqual(walk * 1.005)
  })
})
