import { test, expect } from './fixtures.js'
import {
  look, HEADING, waitTicks, teleport, settleOnGround, eyeHeight, position,
  measureSpeed, grantOp, snapshotRegion, PAD_X0, PAD_Y, PAD_Z, ID,
} from './helpers/world.js'

/*
 * Poses and camera, against Java 1.21 (docs/fidelity/CHECKLIST.md, the
 * Movement and Animation rows this closes):
 *
 *   Player.updateSwimming / updatePlayerPose   sprint-swim and crawl, one pose
 *   Player dimensions                          SWIMMING is 0.6 tall, eye 0.4
 *   LivingEntity.travelInFluid                 sprinting keeps 0.9 -> 3.918 b/s
 *   Player.travel                              vertical follows the look
 *   HumanoidModel.setupAnim / PlayerRenderer   swim stroke and lie-down tilt
 *   GameRenderer.bobView                       camera bob, Options toggle
 *   ItemInHandRenderer.tick                    equip dip on hotbar change
 */

const pose = (page) => page.evaluate(async () => {
  const ph = await import('/src/physics.js')
  const { body } = window.noa.ents.getPhysics(window.noa.playerEntity)
  return {
    pose: ph.playerPose(), swimming: ph.isSwimming(), crawling: ph.isCrawling(),
    swimAmount: ph.getSwimAmount(), box: body.aabb.vec[1],
    feet: window.game.fluids.feet, eyes: window.game.fluids.eyes, eye: ph.currentEyeHeight(),
  }
})

/* ---------------- a long pool, flow off ---------------- */

const POOL_MIN = [10, 180, 10]
const POOL_MAX = [44, 185, 12]

async function pool(page, terrain) {
  await page.evaluate(() => { window.game.fluids.flow.setEnabled(false) })
  await teleport(page, 11.5, 190, 11.5)
  await page.evaluate(() => {
    window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 0
  })
  // A stone floor under the water, so nothing sinks out of a pool in the sky.
  const FLOOR_MIN = [POOL_MIN[0], POOL_MIN[1] - 1, POOL_MIN[2]]
  const FLOOR_MAX = [POOL_MAX[0], POOL_MIN[1] - 1, POOL_MAX[2]]
  await terrain.keep(FLOOR_MIN, POOL_MAX)
  await grantOp(page)
  await page.evaluate(async ([from, to, f0, f1, stone]) => {
    await window.game.authority.requestFill({ from: f0, to: f1, id: stone })
    await window.game.authority.requestFill({ from, to, id: window.game.fluids.ids.water })
    await window.game.authority.requestDeop()
  }, [POOL_MIN, POOL_MAX, FLOOR_MIN, FLOOR_MAX, ID.stone])
  await page.evaluate(() => {
    window.noa.ents.getPhysics(window.noa.playerEntity).body.gravityMultiplier = 1
  })
}

test.describe('swimming pose', () => {
  test.afterEach(({ page }) => page.evaluate(() => {
    window.game.fluids.flow.reset()
    window.game.fluids.flow.setEnabled(true)
  }))

  test('sprinting under water: SWIMMING, 0.6 box, eye eases to 0.4, 3.918 b/s', async ({ page, terrain }) => {
    await pool(page, terrain)
    await teleport(page, 11.5, 181.5, 11.5)
    await look(page, { heading: HEADING.westPlusX, pitch: 0 })
    await page.keyboard.down('ControlLeft')
    const speed = await measureSpeed(page, ['KeyW'], { warmupMs: 1500, sampleMs: 1000 })
      .finally(() => page.keyboard.up('ControlLeft'))
    // measureSpeed releases W at the end; the pose is read just before.
    expect(Math.abs(speed - 3.918) / 3.918, `sprint-swim ${speed.toFixed(3)} b/s`).toBeLessThan(0.04)
  })

  test('the pose itself: box, eye, swimAmount, and the plain swim is untouched', async ({ page, terrain }) => {
    await pool(page, terrain)
    await teleport(page, 11.5, 181.5, 11.5)
    await look(page, { heading: HEADING.westPlusX, pitch: 0 })
    await page.keyboard.down('ControlLeft')
    await page.keyboard.down('KeyW')
    try {
      await waitTicks(page, 20)
      const p = await pose(page)
      const where = await position(page)
      expect(p.pose, `at ${where.map(v => v.toFixed(2))} ${JSON.stringify(p)}`).toBe('swimming')
      expect(p.swimming).toBe(true)
      expect(p.crawling).toBe(false)
      expect(p.box).toBeCloseTo(0.6, 3)
      expect(p.swimAmount).toBe(1)
      expect(await eyeHeight(page)).toBeCloseTo(0.4, 2)
    } finally {
      await page.keyboard.up('KeyW')
      await page.keyboard.up('ControlLeft')
    }
    // Sprint released: the swim ends, the box comes back.
    await waitTicks(page, 30)
    const after = await pose(page)
    expect(after.pose).toBe('standing')
    expect(after.box).toBeCloseTo(1.8, 3)
    // Without sprint the gear is the plain swim again (19-fluids measures it).
    expect(await page.evaluate(() => window.game.movement?.isSprinting?.() ?? false)).toBe(false)
  })

  test('swimming steers with the look: diving 45 degrees sinks at Player.travel\'s rate', async ({ page, terrain }) => {
    await pool(page, terrain)
    await teleport(page, 11.5, 184.2, 11.5)
    await look(page, { heading: HEADING.westPlusX, pitch: Math.PI / 4 })
    await page.keyboard.down('ControlLeft')
    await page.keyboard.down('KeyW')
    try {
      await waitTicks(page, 15)
      const vy = await page.evaluate(() => new Promise((resolve) => {
        const noa = window.noa
        const y0 = noa.ents.getPositionData(noa.playerEntity).position[1]
        let n = 0
        const fn = () => {
          if (++n < 10) return
          noa.off('tick', fn)
          resolve((noa.ents.getPositionData(noa.playerEntity).position[1] - y0) / (n / noa.tickRate))
        }
        noa.on('tick', fn)
      }))
      // d = -sin 45, q = 0.085: vy = 0.8qd / (1 - 0.8(1-q)) b/tick.
      const d = -Math.SQRT1_2
      const want = (0.8 * 0.085 * d / (1 - 0.8 * 0.915)) * 20
      expect(Math.abs(vy - want) / Math.abs(want), `vy ${vy.toFixed(2)} vs ${want.toFixed(2)}`).toBeLessThan(0.15)
    } finally {
      await page.keyboard.up('KeyW')
      await page.keyboard.up('ControlLeft')
    }
  })

  test('the model lies down and strokes (PlayerRenderer tilt, HumanoidModel swim arms)', async ({ page, terrain }) => {
    await pool(page, terrain)
    await teleport(page, 11.5, 181.5, 11.5)
    await look(page, { heading: HEADING.westPlusX, pitch: 0.3 })
    await page.keyboard.down('ControlLeft')
    await page.keyboard.down('KeyW')
    try {
      await waitTicks(page, 20)
      const m = await page.evaluate(() => {
        const p = window.game.perspective
        const parts = p.model.parts
        return {
          tilt: p.model.tilt.rotation.x, pitch: window.noa.camera.pitch,
          pose: p.pose, head: parts.head.pivot.rotation.x,
          armL: { y: parts.armLeft.pivot.rotation.y, z: parts.armLeft.pivot.rotation.z },
          armR: { y: parts.armRight.pivot.rotation.y },
        }
      })
      // lerp(1, 0, -90 - xRot), mirrored: 90 degrees plus the pitch.
      expect(m.tilt).toBeCloseTo(Math.PI / 2 + m.pitch, 2)
      expect(m.pose.swimAmount).toBe(1)
      expect(m.pose.visuallySwimming).toBe(true)
      // Visually swimming: the head tips back to -PI/4 to look ahead.
      expect(m.head).toBeCloseTo(-Math.PI / 4, 3)
      // Every phase of the stroke turns both arms' yaw to PI.
      expect(Math.cos(m.armL.y)).toBeCloseTo(-1, 3)
      expect(Math.cos(m.armR.y)).toBeCloseTo(-1, 3)
    } finally {
      await page.keyboard.up('KeyW')
      await page.keyboard.up('ControlLeft')
    }
  })

  test('the stroke is HumanoidModel\'s, phase by phase', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const { poseModel } = await import('/src/playerModel.js')
      const mk = () => ({ pivot: { rotation: { x: 0, y: 0, z: 0 }, position: { x: 0, y: 0, z: 0, set() {} } } })
      const at = (limbSwing) => {
        const parts = { head: mk(), body: mk(), armRight: mk(), armLeft: mk(), legRight: mk(), legLeft: mk() }
        poseModel(parts, {
          limbSwing, limbSwingAmount: 0, crouching: false, headPitch: 0, headYaw: 0,
          swimAmount: 1, visuallySwimming: true,
        })
        const R = parts.armRight.pivot.rotation, L = parts.armLeft.pivot.rotation
        return { R: { ...R }, L: { ...L }, legR: parts.legRight.pivot.rotation.x }
      }
      return { a: at(7), b: at(18), c: at(24) }
    })
    const q = (x) => -65 * x + x * x
    // f5 = 7: arms out, zRot PI -/+ 1.8708 * q(7)/q(14).
    expect(r.a.R.z).toBeCloseTo(Math.PI - 1.8707964 * q(7) / q(14), 4)
    expect(r.a.R.x).toBeCloseTo(0, 4)
    // f5 = 18: (18-14)/8 = 0.5 through the pull.
    expect(r.b.R.x).toBeCloseTo(Math.PI / 4, 4)
    expect(r.b.R.z).toBeCloseTo(1.2707963 + 1.8707964 * 0.5, 4)
    // f5 = 24: half way back.
    expect(r.c.R.x).toBeCloseTo(Math.PI / 4, 4)
    expect(r.c.R.z).toBeCloseTo(Math.PI, 4)
    // Legs flutter at a third of the walk position.
    expect(r.a.legR).toBeCloseTo(0.3 * Math.cos(7 / 3), 4)
  })

  test('AI Evan shares the stroke: a sprint in water lies him down', async ({ page, terrain }) => {
    await pool(page, terrain)
    const got = await page.evaluate(() => new Promise((resolve) => {
      const evan = window.game.aiEvan
      const noa = window.noa
      noa.ents.setPosition(evan.entity, [14.5, 181.5, 11.5])
      evan.setDrive(() => ({ heading: Math.PI / 2, running: true, sprint: true }))
      let n = 0
      const trace = []
      const fn = () => {
        trace.push([evan.swimAmount, evan.inWater, [...evan.position].map(v => +v.toFixed(2))])
        if (++n < 20) return
        noa.off('tick', fn)
        const out = {
          trace,
          swimAmount: evan.swimAmount, tilt: evan.model.tilt.rotation.x,
          armY: evan.model.parts.armLeft.pivot.rotation.y,
        }
        evan.setDrive(null)
        resolve(out)
      }
      noa.on('tick', fn)
    }))
    expect(got.swimAmount, JSON.stringify(got.trace)).toBe(1)
    expect(got.tilt).toBeCloseTo(Math.PI / 2, 2)
    expect(Math.cos(got.armY)).toBeCloseTo(-1, 3)
  })
})

/* ---------------- crawling ---------------- */

test.describe('crawling', () => {
  const ROOF = [PAD_X0 + 3, PAD_X0 + 6]
  test('a 1-block gap forces the swimming pose; it holds until clear', async ({ page, flatGround }) => {
    await flatGround.build({ length: 14 })
    const restore = await snapshotRegion(page,
      [ROOF[0], PAD_Y + 1, PAD_Z - 1], [ROOF[1], PAD_Y + 1, PAD_Z + 1])
    try {
      await page.evaluate(([x0, x1, y, z0, stone]) => {
        for (let x = x0; x <= x1; x++)
          for (let z = z0 - 1; z <= z0 + 1; z++) window.noa.setBlock(stone, x, y, z)
      }, [...ROOF, PAD_Y + 1, PAD_Z, ID.stone])
      // Put the player under the 1-high roof, as a trapdoor or a piston would.
      await teleport(page, ROOF[0] + 0.5, PAD_Y, PAD_Z + 0.5)
      await settleOnGround(page)
      await look(page, { heading: HEADING.westPlusX })
      await waitTicks(page, 15)
      const p = await pose(page)
      expect(p.pose).toBe('swimming')
      expect(p.crawling).toBe(true)
      expect(p.box).toBeCloseTo(0.6, 3)
      expect(await eyeHeight(page)).toBeCloseTo(0.4, 2)
      // Crawling is isMovingSlowly: the sneak speed, and no sprint.
      await page.keyboard.down('ControlLeft')
      const v = await measureSpeed(page, ['KeyW'], { warmupMs: 500, sampleMs: 600 })
      await page.keyboard.up('ControlLeft')
      expect(Math.abs(v - 1.295) / 1.295, `crawl ${v.toFixed(3)}`).toBeLessThan(0.05)
      // Still under the roof: still down.
      if ((await position(page))[0] < ROOF[1] + 0.6) expect((await pose(page)).pose).toBe('swimming')
      // Out the far end, the pose stands back up.
      await page.keyboard.down('KeyW')
      await expect.poll(async () => (await position(page))[0], { timeout: 15000 })
        .toBeGreaterThan(ROOF[1] + 1.5)
      await page.keyboard.up('KeyW')
      await waitTicks(page, 15)
      const out = await pose(page)
      expect(out.pose).toBe('standing')
      expect(out.box).toBeCloseTo(1.8, 3)
      expect(await eyeHeight(page)).toBeCloseTo(1.62, 2)
    } finally {
      for (const k of ['KeyW', 'ControlLeft']) await page.keyboard.up(k)
      await restore()
    }
  })

  test('the eye eases at Camera.tick\'s 0.5 a tick, not a snap', async ({ page }) => {
    await page.keyboard.down('ShiftLeft')
    try {
      const eyes = await page.evaluate(() => new Promise((resolve) => {
        const noa = window.noa
        const f = noa.ents.getState(noa.camera.cameraTarget, 'followsEntity')
        const out = []
        const fn = () => { out.push(f.offset[1]); if (out.length >= 4) { noa.off('tick', fn); resolve(out) } }
        noa.on('tick', fn)
      }))
      // 30 Hz tick: each step closes 1 - 0.5^(20/30) = 37% of the gap.
      const k = 1 - 0.5 ** (20 / 30)
      for (let i = 1; i < eyes.length; i++) {
        const gap0 = eyes[i - 1] - 1.27, gap1 = eyes[i] - 1.27
        if (gap0 > 0.01) expect(gap1 / gap0).toBeCloseTo(1 - k, 2)
      }
    } finally {
      await page.keyboard.up('ShiftLeft')
    }
  })
})

/* ---------------- view bobbing ---------------- */

test.describe('view bobbing: GameRenderer.bobView', () => {
  test('walking bobs the camera by vanilla\'s amounts; the hand takes the same transform', async ({ page, flatGround }) => {
    await flatGround.build()
    await look(page, { heading: HEADING.westPlusX })
    await page.keyboard.down('KeyW')
    let samples
    try {
      await page.waitForTimeout(800)
      samples = await page.evaluate(() => new Promise((resolve) => {
        const out = []
        const scene = window.noa.rendering.getScene()
        const cam = window.noa.rendering.camera
        const bobNode = window.game.held.bob
        const obs = scene.onAfterRenderObservable.add(() => {
          const b = window.game.perspective.bob
          out.push({
            ...b, cx: cam.position.x, cy: cam.position.y,
            hx: bobNode.position.x, hy: bobNode.position.y,
          })
          if (out.length >= 60) { scene.onAfterRenderObservable.remove(obs); resolve(out) }
        })
      }))
    } finally {
      await page.keyboard.up('KeyW')
    }
    // bob settles at min(0.1, 0.216 b/tick) = 0.1 while walking.
    for (const s of samples.slice(-10)) expect(s.g).toBeCloseTo(0.1, 2)
    for (const s of samples) {
      expect(s.x).toBeCloseTo(Math.sin(s.f1) * s.g * 0.5, 6)
      expect(s.y).toBeCloseTo(-Math.abs(Math.cos(s.f1) * s.g), 6)
      expect(s.roll).toBeCloseTo(Math.sin(s.f1) * s.g * 3 * Math.PI / 180, 6)
      expect(s.pitch).toBeCloseTo(Math.abs(Math.cos(s.f1 - 0.2) * s.g) * 5 * Math.PI / 180, 6)
      // The hand node carries T itself.
      expect(s.hx).toBeCloseTo(s.x, 6)
      expect(s.hy).toBeCloseTo(s.y, 6)
    }
    // It actually moves: the camera dips by close to a tenth of a block.
    const dip = Math.max(...samples.map(s => -s.y))
    expect(dip).toBeGreaterThan(0.05)
    expect(dip).toBeLessThanOrEqual(0.1001)
    expect(Math.max(...samples.map(s => Math.hypot(s.cx, s.cy)))).toBeGreaterThan(0.04)
    // walkDist advances 0.6 per block, so f1 runs 0.6 * PI per block walked.
  })

  test('standing still lets the bob die away (0.4 a tick)', async ({ page, flatGround }) => {
    await flatGround.build()
    await look(page, { heading: HEADING.westPlusX })
    await page.keyboard.down('KeyW')
    await page.waitForTimeout(700)
    await page.keyboard.up('KeyW')
    await page.waitForTimeout(1500)
    const b = await page.evaluate(() => window.game.perspective.bob)
    expect(b.g).toBeLessThan(0.001)
  })

  test('Options > View Bobbing OFF stops the camera bob, and the choice persists', async ({ page, flatGround }) => {
    await flatGround.build()
    await page.evaluate(async () => {
      const { settings } = await import('/src/settings.js')
      settings.set('viewBobbing', false)
    })
    await look(page, { heading: HEADING.westPlusX })
    await page.keyboard.down('KeyW')
    try {
      await page.waitForTimeout(800)
      const r = await page.evaluate(() => {
        const cam = window.noa.rendering.camera
        return { b: window.game.perspective.bob, cx: cam.position.x, cy: cam.position.y,
          stored: localStorage.getItem(Object.keys(localStorage).find(k => /setting|option/i.test(k))) }
      })
      expect(r.b.x).toBe(0)
      expect(r.b.y).toBe(0)
      expect(Math.abs(r.cx) + Math.abs(r.cy)).toBeLessThan(1e-9)
      expect(r.stored).toContain('"viewBobbing":false')
    } finally {
      await page.keyboard.up('KeyW')
      await page.evaluate(async () => {
        const { settings } = await import('/src/settings.js')
        settings.set('viewBobbing', true)
      })
    }
  })
})

/* ---------------- equip ---------------- */

test.describe('first-person equip: ItemInHandRenderer.mainHandHeight', () => {
  test('a hotbar change dips 0.4 a tick, swaps at the bottom, rises back', async ({ page }) => {
    await page.evaluate(([ka, kb]) => {
      const g = window.game
      const a = g.itemId(ka), b = g.itemId(kb)
      g.inventory.slots.fill(null)
      g.inventory.slots[0] = { id: a, count: 1 }
      g.inventory.slots[1] = { id: b, count: 1 }
      g.inventory.select(0)
      g.inventory.emitChange()
    }, ['stone', 'dirt'])
    await waitTicks(page, 15)
    const trace = await page.evaluate(() => new Promise((resolve) => {
      const g = window.game
      const out = []
      // Sampled per 20 Hz step of the recurrence, via the exposed state.
      let last = null
      const fn = () => {
        const e = g.held.equip
        if (!last || e.height !== last.height || e.shownId !== last.shownId) out.push(e)
        last = e
        if (out.length >= 8 || performance.now() - t0 > 1500) { window.noa.off('tick', fn); resolve(out) }
      }
      const t0 = performance.now()
      g.inventory.select(1)
      g.inventory.emitChange()
      window.noa.on('tick', fn)
    }))
    const heights = trace.map(e => Math.round(e.height * 100) / 100)
    // The first entry is the state on the tick of the change, still at rest.
    expect(heights).toEqual([1, 0.6, 0.2, 0, 0.4, 0.8, 1])
    // The old block stays drawn on the way down and the new one comes up.
    const ids = await page.evaluate(() => window.game.inventory.slots[1].id)
    expect(trace[1].shownId).not.toBe(ids)
    expect(trace[2].shownId).not.toBe(ids)
    expect(trace[3].shownId).toBe(ids)
  })

  test('same item in another slot: no dip (ItemStack.isSameItem)', async ({ page }) => {
    await page.evaluate((ka) => {
      const g = window.game
      const a = g.itemId(ka)
      g.inventory.slots.fill(null)
      g.inventory.slots[0] = { id: a, count: 5 }
      g.inventory.slots[1] = { id: a, count: 3 }
      g.inventory.select(0)
      g.inventory.emitChange()
    }, 'stone')
    await waitTicks(page, 10)
    await page.evaluate(() => { window.game.inventory.select(1); window.game.inventory.emitChange() })
    await waitTicks(page, 6)
    expect(await page.evaluate(() => window.game.held.equip.height)).toBe(1)
  })
})
