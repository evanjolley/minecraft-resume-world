import { test, expect } from './fixtures.js'
import {
  look, HEADING, waitTicks, fovDegrees, teleport, settleOnGround, useGamemode,
  doubleTapFly, DROP_X, DROP_Z, SURFACE_Y, waitSettled, waitOrFail,
} from './helpers/world.js'

// Player animation and camera against Minecraft 1.21's numbers; each expectation is a row in docs/fidelity/CHECKLIST.md. Read off the live nodes and perspective.pose / perspective.stride.

const DEG = Math.PI / 180
const persp = (page) => page.evaluate(() => {
  const p = window.game.perspective
  const r = p.model.parts.armRight.pivot.rotation
  const l = p.model.parts.armLeft.pivot.rotation
  return {
    pose: p.pose, stride: p.stride,
    armRight: { x: r.x, y: r.y, z: r.z }, armLeft: { x: l.x, y: l.y, z: l.z },
    bodyYaw: p.model.root.rotation.y, heading: window.noa.camera.heading,
  }
})

const strideAmount = async (page) => (await persp(page)).stride.amount

/* Phase per simulated second. Both reads happen inside noa ticks and the time is the sum of their dt,
 * because the stride advances per tick: under software GL the game shell drops backlog ticks, and a
 * wall-clock denominator read that as a slow (18.5) or, with round-trip jitter, a fast (21.6) cycle. */
function strideRate(page, ms) {
  return page.evaluate((span) => new Promise((resolve) => {
    const noa = window.noa
    const swing = () => window.game.perspective.stride.swing
    let a = null, simMs = 0, t0 = 0
    const onTick = (dt) => {
      if (a === null) { a = swing(); t0 = performance.now(); return }
      simMs += dt
      if (performance.now() - t0 < span) return
      noa.off('tick', onTick)
      resolve({ rate: (swing() - a) / (simMs / 1000), amount: window.game.perspective.stride.amount })
    }
    noa.on('tick', onTick)
  }), ms)
}

async function holdNothing(page) {
  await page.evaluate(() => {
    const g = window.game
    g.inventory.slots.fill(null)
    g.inventory.select(0)
    g.inventory.emitChange()
  })
}

test.describe('walk cycle: WalkAnimationState', () => {
  // position += speed per tick, speed -> min(4 * blocks/tick, 1) at 0.4/tick. Walk 4.317 b/s: amplitude 0.8634, phase 17.27/s. Sprint: amplitude 1, phase 20/s.
  test('walking: amplitude 0.863 and 17.3 radians of phase a second', async ({ page, flatGround }) => {
    await flatGround.build()
    await look(page, { heading: HEADING.westPlusX })
    await page.keyboard.down('KeyW')
    await waitSettled(page, strideAmount, { changedFrom: 0, eps: 0.01 })
    const m = await strideRate(page, 1500)
    await page.keyboard.up('KeyW')
    expect(m.amount).toBeCloseTo(0.8634, 1)
    expect(Math.abs(m.rate - 17.27), `rate ${m.rate.toFixed(2)}`).toBeLessThan(1.5)
  })

  test('sprinting: amplitude 1 and 20 radians a second', async ({ page, flatGround }) => {
    await flatGround.build()
    await look(page, { heading: HEADING.westPlusX })
    await page.keyboard.down('KeyW')
    await page.keyboard.down('ControlLeft')
    await waitSettled(page, strideAmount, { changedFrom: 0, eps: 0.01 })
    const m = await strideRate(page, 1200)
    await page.keyboard.up('ControlLeft')
    await page.keyboard.up('KeyW')
    expect(m.amount).toBeCloseTo(1, 2)
    expect(Math.abs(m.rate - 20), `rate ${m.rate.toFixed(2)}`).toBeLessThan(1.5)
  })

  test('standing still: the phase stops and the arms only breathe', async ({ page }) => {
    await settleOnGround(page)
    await holdNothing(page)
    await waitSettled(page, strideAmount)
    const m = await strideRate(page, 600)
    expect(m.rate).toBeLessThan(0.05)
    const s = await persp(page)
    // bobModelPart: zRot += m * (cos(age * 0.09) * 0.05 + 0.05), m = +1 right, -1 left.
    expect(s.armRight.z).toBeGreaterThanOrEqual(0)
    expect(s.armRight.z).toBeLessThanOrEqual(0.1 + 1e-6)
    expect(s.armLeft.z).toBeCloseTo(-s.armRight.z, 6)
    const age = s.pose.ageInTicks
    expect(s.armRight.z).toBeCloseTo(Math.cos(age * 0.09) * 0.05 + 0.05, 4)
    expect(s.armRight.x).toBeCloseTo(Math.sin(age * 0.067) * 0.05, 4)
  })
})

test('holding an item raises the arm 18 degrees: ArmPose.ITEM', async ({ page }) => {
  await settleOnGround(page)
  await page.evaluate(() => {
    const g = window.game
    g.inventory.slots.fill(null)
    g.inventory.add(g.itemId('diamond_sword') ?? 1, 1)
    g.inventory.select(0)
    g.inventory.emitChange()
  })
  await waitOrFail(page, 'the player model never took the holding pose', () => window.game.perspective.pose.holding,
    { timeout: 5_000 })
  await waitTicks(page, 2)
  const s = await persp(page)
  expect(s.pose.holding).toBe(true)
  const bobX = Math.sin(s.pose.ageInTicks * 0.067) * 0.05
  // At rest xRot = -PI/10 plus idle sway.
  expect(s.armRight.x - bobX).toBeCloseTo(-Math.PI / 10, 3)
  expect(s.armLeft.x + bobX).toBeCloseTo(0, 3)
  await holdNothing(page)
})

test.describe('flying', () => {
  async function fly(page) {
    await teleport(page, DROP_X, SURFACE_Y, DROP_Z)
    await settleOnGround(page)
    await useGamemode(page, 'creative')
    await doubleTapFly(page)
    await page.keyboard.down('Space')
    await page.waitForFunction((y) => window.noa.ents
      .getPositionData(window.noa.playerEntity).position[1] > y,
    SURFACE_Y + 1.5, { timeout: 5_000, polling: 50 })
    await page.keyboard.up('Space')
    await teleport(page, DROP_X, 205, DROP_Z)
    await waitTicks(page, 3)
  }

  test('descending with Shift does not crouch the model (updatePlayerPose)', async ({ page }) => {
    await fly(page)
    await page.keyboard.down('ShiftLeft')
    await page.waitForTimeout(300)
    const s = await persp(page)
    await page.keyboard.up('ShiftLeft')
    expect(await page.evaluate(() => window.game.flight.flying)).toBe(true)
    expect(s.pose.crouching).toBe(false)
  })

  test('FOV: x1.1 flying, x1.265 sprint-flying', async ({ page }) => {
    await fly(page)
    const flyingFov = await waitSettled(page, fovDegrees)
    expect(flyingFov).toBeCloseTo(77, 1)
    await look(page, { heading: HEADING.eastMinusX })
    await page.keyboard.down('KeyW')
    await page.keyboard.down('ControlLeft')
    const fov = await waitSettled(page, fovDegrees, { changedFrom: flyingFov, eps: 0.01 })
    await page.keyboard.up('ControlLeft')
    await page.keyboard.up('KeyW')
    expect(fov).toBeCloseTo(88.55, 1)
  })

  test('strafing turns the torso into the strafe, head stays on the crosshair', async ({ page }) => {
    await fly(page)
    await look(page, { heading: HEADING.eastMinusX })
    await page.keyboard.down('KeyD')
    const turn = async (p) => { const v = await persp(p); return [v.bodyYaw, v.stride.amount] }
    await waitSettled(page, turn, { changedFrom: await turn(page), eps: 0.005 })
    const s = await persp(page)
    await page.keyboard.up('KeyD')
    let off = (s.bodyYaw - s.heading) % (2 * Math.PI)
    if (off > Math.PI) off -= 2 * Math.PI
    if (off < -Math.PI) off += 2 * Math.PI
    // tickHeadTurn: body lerps 0.3/tick toward travel, pulled back 0.2/tick past 50 degrees; settles 45-55, clamp 75.
    expect(Math.abs(off) / DEG).toBeGreaterThan(35)
    expect(Math.abs(off) / DEG).toBeLessThan(75.01)
    expect(s.stride.amount).toBeCloseTo(1, 1)
  })
})
