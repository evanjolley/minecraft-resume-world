import { test, expect } from './fixtures.js'
import {
  look, HEADING, tapKey, waitTicks, eyeHeight, fovDegrees, gearSpeed, teleport, position,
  settleOnGround, snapshotRegion, PAD_X0, PAD_Y, PAD_Z, padEdgeX, waitSettled,
} from './helpers/world.js'
import { shotRegion } from './helpers/shots.js'

const WALK = 4.317, SPRINT = 5.612, SNEAK = 1.295
// 70 * 1.15: getFieldOfViewModifier, (1.3 + 1) / 2 for the sprint attribute.
const BASE_FOV = 70, SPRINT_FOV = 80.5
const EYE = 1.62, SNEAK_EYE = 1.27

const maxSpeed = gearSpeed

/* The FOV and eye-height eases run at ~9/s and ~14/s. The specs wait for the
 * eased value to STOP moving (waitSettled) and then assert where it stopped,
 * which is not tautological: an ease that plateaus at the wrong number fails
 * the same way it did after the old fixed one-second sleep. */
const EASE_MS = 1000
const gearAndFov = async (page) => [await maxSpeed(page), await fovDegrees(page)]

test.describe('sprint', () => {
  test.beforeEach(async ({ page }) => {
    await look(page, { heading: HEADING.westPlusX })
  })

  test('holding ctrl while moving forward engages sprint and kicks FOV to 80.5',
    async ({ page }) => {
      expect(await fovDegrees(page)).toBeCloseTo(BASE_FOV, 1)

      await page.keyboard.down('KeyW')
      await page.keyboard.down('ControlLeft')
      await waitSettled(page, gearAndFov, { changedFrom: [WALK, BASE_FOV] })

      const speed = await maxSpeed(page)
      const fov = await fovDegrees(page)
      await page.keyboard.up('ControlLeft')
      await page.keyboard.up('KeyW')

      expect(speed, `maxSpeed was ${speed}`).toBeCloseTo(SPRINT, 3)
      expect(fov, `FOV was ${fov.toFixed(2)} deg`).toBeCloseTo(SPRINT_FOV, 1)
    })

  test('a double-tap of forward latches sprint the same as ctrl does', async ({ page }) => {
    // Real key events, deliberately. The double-tap detector hangs off noa's
    // keydown event because a tap can start and finish between two ticks --
    // a synthetic KeyboardEvent or a state poke would test the wrong path,
    // and did exactly that when this feature first shipped broken.
    await tapKey(page, 'KeyW')
    await page.keyboard.down('KeyW')
    await waitSettled(page, gearAndFov, { changedFrom: [WALK, BASE_FOV] })

    const speed = await maxSpeed(page)
    const fov = await fovDegrees(page)
    await page.keyboard.up('KeyW')

    expect(speed, `maxSpeed was ${speed}`).toBeCloseTo(SPRINT, 3)
    expect(fov, `FOV was ${fov.toFixed(2)} deg`).toBeCloseTo(SPRINT_FOV, 1)
  })

  test('ctrl with no forward input does not sprint', async ({ page }) => {
    await page.keyboard.down('ControlLeft')
    await waitTicks(page, 4)
    const speed = await maxSpeed(page)
    await page.keyboard.up('ControlLeft')
    expect(speed).toBeCloseTo(WALK, 3)
  })

  test('releasing forward cancels the sprint and the FOV falls back to 70',
    async ({ page }) => {
      await page.keyboard.down('KeyW')
      await page.keyboard.down('ControlLeft')
      const sprinting = await waitSettled(page, gearAndFov, { changedFrom: [WALK, BASE_FOV] })
      await page.keyboard.up('KeyW')
      await page.keyboard.up('ControlLeft')
      await waitSettled(page, gearAndFov, { changedFrom: sprinting })

      expect(await maxSpeed(page)).toBeCloseTo(WALK, 3)
      const fov = await fovDegrees(page)
      expect(fov, `FOV was ${fov.toFixed(2)} deg`).toBeCloseTo(BASE_FOV, 1)
    })

  /*
   * One boost PER HOP. 02-physics measures the speed this produces; this is
   * the mechanism, and it is the one that regressed.
   *
   * The boost used to fire on the rising edge of the jump key, which is the
   * same thing as "a jump started" only for the first hop of a run. Hold space
   * -- the way bunny-hopping is actually played -- and noa starts a fresh jump
   * on every tick you touch the ground, while a rising edge fires once. The
   * trace below is what tells those two apart: it counts the launches, not the
   * average speed, so a build that boosts once and coasts fails with a number
   * rather than sneaking through on a wide tolerance.
   */
  test('the sprint-jump boost lands on every hop, not just the first',
    async ({ page, flatGround }) => {
      // 4.2 s of held sprint-jumping is a bit over 30 blocks, and real
      // terrain has no 30-block run in it, so build one. The assertions --
      // three launches and a trough above 0.95 * SPRINT -- are unchanged.
      await flatGround.build({ length: 40 })
      await page.keyboard.down('KeyW')
      await page.keyboard.down('ControlLeft')
      await page.keyboard.down('Space')
      // Until the first hop -- the one the old build got right -- is over:
      // off the ground once and back on it, before sampling starts.
      await page.evaluate(() => new Promise((resolve) => {
        const noa = window.noa
        const body = noa.ents.getPhysics(noa.playerEntity).body
        let airborne = false
        const fn = () => {
          if (body.atRestY() >= 0) airborne = true
          else if (airborne) { noa.off('tick', fn); resolve() }
        }
        noa.on('tick', fn)
      }))

      const r = await page.evaluate(() => new Promise((resolve) => {
        const noa = window.noa
        const body = noa.ents.getPhysics(noa.playerEntity).body
        const speeds = []
        let left = 90                     // 3 s: four or five hops
        const fn = () => {
          speeds.push(Math.hypot(body.velocity[0], body.velocity[2]))
          if (--left <= 0) { noa.off('tick', fn); resolve(speeds) }
        }
        noa.on('tick', fn)
      }))
      for (const k of ['Space', 'ControlLeft', 'KeyW']) await page.keyboard.up(k)

      // A launch is a tick that gained most of the 4 b/s impulse. Nothing else
      // in this engine can add 2 b/s to a sprinting player in 33 ms.
      const launches = r.filter((v, i) => i > 0 && v - r[i - 1] > 2).length
      expect(launches, `${launches} launches in 3 s of held-space sprint-jumping`)
        .toBeGreaterThanOrEqual(3)

      // And the troughs: the slowest tick of the cycle is the landing, which
      // is where a stray dose of standing friction would show up as a stall.
      const slowest = Math.min(...r)
      expect(slowest, `slowest tick in the cycle was ${slowest.toFixed(3)} b/s`)
        .toBeGreaterThan(SPRINT * 0.95)
    })

  test('sneaking beats sprinting when both are held', async ({ page }) => {
    await page.keyboard.down('KeyW')
    await page.keyboard.down('ControlLeft')
    await waitSettled(page, maxSpeed, { changedFrom: WALK, ticks: 1 })
    await page.keyboard.down('ShiftLeft')
    await waitTicks(page, 4)

    const speed = await maxSpeed(page)
    for (const k of ['ShiftLeft', 'ControlLeft', 'KeyW']) await page.keyboard.up(k)
    expect(speed).toBeCloseTo(SNEAK, 3)
  })
})

test.describe('sneak', () => {
  test('sneak is hold-to-crouch, not a toggle: the eye drops 1.62 -> 1.27 and returns',
    async ({ page }) => {
      expect(await eyeHeight(page)).toBeCloseTo(EYE, 2)

      await page.keyboard.down('ShiftLeft')
      const crouched = await waitSettled(page, eyeHeight, { changedFrom: EYE })

      await page.keyboard.up('ShiftLeft')
      const stood = await waitSettled(page, eyeHeight, { changedFrom: crouched })

      expect(crouched, `crouched eye ${crouched.toFixed(4)}`).toBeCloseTo(SNEAK_EYE, 2)
      expect(stood, `eye after release ${stood.toFixed(4)}`).toBeCloseTo(EYE, 2)
    })

  /*
   * Edge protection, tested at a real lip with a real drop under it.
   *
   * It used to be tested at the island's rim, where everything past x=39 was
   * open void. The world has no rim any more -- it is a 128x128 cut of real
   * terrain with an invisible wall around it, and you cannot walk off it
   * anywhere. So the test builds the ledge it needs: a stone pad in the air
   * with a two-hundred-block drop off its far lip.
   *
   * The BEHAVIOUR under test did not move an inch. Sneak still has to stop
   * you at an edge, walking still has to take you over it, and both halves
   * still run from the same start block so the only difference between them
   * is whether shift is held.
   */
  const PAD_LEN = 8
  const EDGE_X = padEdgeX(PAD_LEN)          // last solid column of the pad
  const RIM_START = () => [EDGE_X + 0.5, PAD_Y, PAD_Z + 0.5]

  test('sneaking at the lip refuses to walk you off the edge',
    async ({ page, flatGround }) => {
      await flatGround.build({ length: PAD_LEN })
      await teleport(page, ...RIM_START())
      await settleOnGround(page)
      await look(page, { heading: HEADING.westPlusX })

      const start = await position(page)
      await page.keyboard.down('ShiftLeft')
      await page.keyboard.down('KeyW')
      // Until the player stops: at the lip if sneak works, far below if not.
      await waitSettled(page, position, { changedFrom: start, ticks: 8 })
      const [x, y] = await position(page)
      await page.keyboard.up('KeyW')
      await page.keyboard.up('ShiftLeft')

      // Still standing on the last column, not hanging off it. The leading
      // edge is half a width plus the 0.1 lookahead, so the stop belongs just
      // under x = EDGE_X + 0.7, with the feet still on the pad.
      const where = `ended at x=${x.toFixed(3)} y=${y.toFixed(3)}`
      expect(y, `${where} -- fell off the ledge while sneaking`).toBeCloseTo(PAD_Y, 1)
      // Overhang is the POINT of sneaking, so this only asserts you are still
      // supported, not that you stopped short. The box is 0.6 wide against a
      // 1.0 block, so a sneaking player hangs most of their body over the
      // drop -- that is what makes bridging possible.
      expect(x, `${where} -- lost all footing on the lip`).toBeLessThan(EDGE_X + 1.6)
      expect(x, `${where} -- never actually walked`).toBeGreaterThan(EDGE_X + 0.45)
    })

  test('walking the same lip without sneak drops you off it',
    async ({ page, flatGround }) => {
      // The control case. Without it, a sneak test passes just as happily
      // against a build where the player cannot move at all.
      await flatGround.build({ length: PAD_LEN })
      await teleport(page, ...RIM_START())
      await settleOnGround(page)
      await look(page, { heading: HEADING.westPlusX })

      await page.keyboard.down('KeyW')
      // Until the player is well below the pad; the timeout is the failure.
      await page.waitForFunction((floor) => window.noa.ents
        .getPositionData(window.noa.playerEntity).position[1] < floor,
      PAD_Y - 5, { timeout: 5_000, polling: 50 }).catch(() => {})
      const [x, y] = await position(page)
      await page.keyboard.up('KeyW')

      expect(x, `x was ${x.toFixed(3)}`).toBeGreaterThan(EDGE_X + 1)
      expect(y, `y was ${y.toFixed(3)} -- did not fall`).toBeLessThan(PAD_Y - 5)
    })

  /*
   * The collision box: 1.8 standing, 1.5 crouched. A lane roofed with top
   * slabs is a gap of exactly 1.5, which is the one a standing player cannot
   * enter and a crouched one can.
   */
  const ROOF = [PAD_X0 + 3, PAD_X0 + 5]
  const boxHeight = (page) => page.evaluate(() => {
    const { ents, playerEntity } = window.noa
    const { vec, base, max } = ents.getPhysics(playerEntity).body.aabb
    return {
      data: ents.getPositionData(playerEntity).height,
      body: vec[1],
      extent: max[1] - base[1],
    }
  })
  const withRoof = async (page, flatGround, run) => {
    await flatGround.build({ length: 14 })
    const restore = await snapshotRegion(page,
      [ROOF[0], PAD_Y + 1, PAD_Z - 1], [ROOF[1], PAD_Y + 1, PAD_Z + 1])
    try {
      await page.evaluate(([x0, x1, y, z0]) => {
        const id = window.game.ids.stone_brick_slab_top
        if (!id) throw new Error('no top slab id')
        for (let x = x0; x <= x1; x++)
          for (let z = z0 - 1; z <= z0 + 1; z++) window.noa.world.setBlockID(id, x, y, z)
      }, [...ROOF, PAD_Y + 1, PAD_Z])
      await teleport(page, PAD_X0 + 0.5, PAD_Y, PAD_Z + 0.5)
      await settleOnGround(page)
      await look(page, { heading: HEADING.westPlusX })
      await run()
    } finally {
      for (const k of ['KeyW', 'ShiftLeft']) await page.keyboard.up(k)
      await restore()
    }
  }

  test('sneaking shrinks the collision box to 1.5 and standing restores it',
    async ({ page }) => {
      await page.keyboard.down('ShiftLeft')
      await waitTicks(page, 3)
      const low = await boxHeight(page)
      await page.keyboard.up('ShiftLeft')
      await waitTicks(page, 3)
      const tall = await boxHeight(page)
      for (const k of ['data', 'body', 'extent']) {
        expect(low[k], `crouched ${k}`).toBeCloseTo(1.5, 3)
        expect(tall[k], `standing ${k}`).toBeCloseTo(1.8, 3)
      }
    })

  test('a 1.5-block gap stops a standing player', async ({ page, flatGround }) => {
    await withRoof(page, flatGround, async () => {
      const start = await position(page)
      await page.keyboard.down('KeyW')
      await waitSettled(page, position, { changedFrom: start, ticks: 8 })
      const [x] = await position(page)
      expect(x, `x was ${x.toFixed(3)}`).toBeCloseTo(ROOF[0] - 0.3, 1)
    })
  })

  test('a sneaking player fits under it, and cannot stand up until clear',
    async ({ page, flatGround }) => {
      await withRoof(page, flatGround, async () => {
        await page.keyboard.down('ShiftLeft')
        await page.keyboard.down('KeyW')
        await expect.poll(async () => (await position(page))[0], { timeout: 15000 })
          .toBeGreaterThan(ROOF[0] + 1)
        await page.keyboard.up('KeyW')

        // Shift released under the roof: still crouched, still slow, not
        // pushed anywhere.
        await page.keyboard.up('ShiftLeft')
        // A measurement window, kept as a sleep on purpose: the claim is that
        // NOTHING happens (no stand-up, no push) for as long as a stand-up
        // ease would take, so there is no condition to wait for.
        await page.waitForTimeout(EASE_MS)
        const [x, y] = await position(page)
        expect(x).toBeLessThan(ROOF[1] + 0.7)
        expect(y).toBeCloseTo(PAD_Y, 2)
        expect((await boxHeight(page)).body).toBeCloseTo(1.5, 3)
        expect(await eyeHeight(page)).toBeCloseTo(SNEAK_EYE, 2)
        expect(await maxSpeed(page)).toBeCloseTo(SNEAK, 3)

        // Walk out with Shift up, and stand on the far side.
        await page.keyboard.down('KeyW')
        await expect.poll(async () => (await position(page))[0], { timeout: 15000 })
          .toBeGreaterThan(ROOF[1] + 1.4)
        await page.keyboard.up('KeyW')
        await waitTicks(page, 3)
        expect((await boxHeight(page)).body).toBeCloseTo(1.8, 3)
        expect(await maxSpeed(page)).toBeCloseTo(WALK, 3)
      })
    })

  test('the crouched player model reads as crouched', async ({ page }) => {
    // Visual only. "Is the model visibly lower and hunched" is a judgement
    // about pixels; the numeric part (eye height) is asserted above, and
    // faking a numeric check on the mesh transform here would pin the
    // implementation rather than the behaviour.
    // Real F5, which is also the only way to change perspective -- the
    // module exposes `mode` read-only.
    await page.keyboard.press('F5')
    await page.keyboard.down('ShiftLeft')
    await waitSettled(page, eyeHeight, { changedFrom: EYE })
    expect(await page.evaluate(() => window.game.perspective.mode)).toBe('third-back')
    await shotRegion(page, 'sneak-third-person', 'centre')
    await page.keyboard.up('ShiftLeft')
    await page.keyboard.press('F5')
    await page.keyboard.press('F5')
  })
})
