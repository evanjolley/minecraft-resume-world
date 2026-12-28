import { test, expect } from './fixtures.js'
import {
  look, HEADING, waitTicks, fovDegrees, teleport, settleOnGround, useGamemode,
  doubleTapFly, DROP_X, DROP_Z, SURFACE_Y,
} from './helpers/world.js'

/*
 * Player animation and camera, checked against Minecraft 1.21's own numbers.
 * Every expectation here is a row in docs/fidelity/CHECKLIST.md.
 *
 * The model is read off the live Babylon nodes and the stride state the
 * renderer actually used (perspective.pose / perspective.stride), never off
 * a re-derivation of our own arithmetic.
 */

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

/** Stride phase advanced per second over `ms`, and the amplitude at the end. */
async function strideRate(page, ms) {
  const a = await persp(page)
  const t0 = Date.now()
  await page.waitForTimeout(ms)
  const b = await persp(page)
  return { rate: (b.stride.swing - a.stride.swing) / ((Date.now() - t0) / 1000), amount: b.stride.amount }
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
  /*
   * position += speed per tick, speed -> min(4 * blocks/tick, 1) at 0.4/tick.
   * Walking 4.317 b/s is 0.2159 b/tick -> amplitude 0.8634, phase 17.27/s.
   * Sprinting 5.612 b/s -> amplitude clamps to 1, phase 20/s.
   */
  test('walking: amplitude 0.863 and 17.3 radians of phase a second', async ({ page, flatGround }) => {
    await flatGround.build()
    await look(page, { heading: HEADING.westPlusX })
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(900)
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
    await page.waitForTimeout(900)
    const m = await strideRate(page, 1200)
    await page.keyboard.up('ControlLeft')
    await page.keyboard.up('KeyW')
    expect(m.amount).toBeCloseTo(1, 2)
    expect(Math.abs(m.rate - 20), `rate ${m.rate.toFixed(2)}`).toBeLessThan(1.5)
  })

  test('standing still: the phase stops and the arms only breathe', async ({ page }) => {
    await settleOnGround(page)
    await holdNothing(page)
    await page.waitForTimeout(800)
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
  await page.waitForTimeout(500)
  const s = await persp(page)
  expect(s.pose.holding).toBe(true)
  const bobX = Math.sin(s.pose.ageInTicks * 0.067) * 0.05
  // At rest the walk term is 0, so xRot = 0 * 0.5 - PI/10, plus the idle sway.
  expect(s.armRight.x - bobX).toBeCloseTo(-Math.PI / 10, 3)
  // The left hand is empty and hangs.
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
    await page.waitForTimeout(600)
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
    await page.waitForTimeout(600)
    expect(await fovDegrees(page)).toBeCloseTo(77, 1)
    await look(page, { heading: HEADING.eastMinusX })
    await page.keyboard.down('KeyW')
    await page.keyboard.down('ControlLeft')
    await page.waitForTimeout(900)
    const fov = await fovDegrees(page)
    await page.keyboard.up('ControlLeft')
    await page.keyboard.up('KeyW')
    expect(fov).toBeCloseTo(88.55, 1)
  })

  test('strafing turns the torso into the strafe, head stays on the crosshair', async ({ page }) => {
    await fly(page)
    await look(page, { heading: HEADING.eastMinusX })
    await page.keyboard.down('KeyD')
    await page.waitForTimeout(1200)
    const s = await persp(page)
    await page.keyboard.up('KeyD')
    let off = (s.bodyYaw - s.heading) % (2 * Math.PI)
    if (off > Math.PI) off -= 2 * Math.PI
    if (off < -Math.PI) off += 2 * Math.PI
    /*
     * tickHeadTurn: body lerps 0.3/tick toward the 90-degree travel direction,
     * then is pulled back 0.2/tick while the head is more than 50 degrees off.
     * Those two settle around 45-55 degrees, never past the 75 clamp.
     */
    expect(Math.abs(off) / DEG).toBeGreaterThan(35)
    expect(Math.abs(off) / DEG).toBeLessThan(75.01)
    expect(s.stride.amount).toBeCloseTo(1, 1)
  })
})
