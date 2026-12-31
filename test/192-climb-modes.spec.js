import { test, expect } from './fixtures.js'
import { test as freshTest } from '@playwright/test'
import { bootWorld, waitTicks, useGamemode, markChat, chatLinesSince } from './helpers/world.js'
import { fakeStamper } from './helpers/fakeStamper.js'
import * as climb from '../src/builds/poi/the-climb.js'

/*
 * THE CLIMB'S EASY AND HARD MODES (src/climbRun.js).
 *
 * Landing n is checkpoint n: the respawn anchor square stage n ends on.
 * Checkpoint 0 is the start pad. Falls are real: the player walks
 * backwards off the landing's rim into the corridor, and the reset has to
 * catch them in the air, in the same world, with no trip and no fade.
 */

const DIM = 'poi:the-climb'

async function enterClimb(page) {
  const res = await page.evaluate(() => window.game.travel.teleportToPoi('the-climb'))
  expect(res.ok, res.error).toBe(true)
  await expect.poll(() => page.evaluate(() => window.game.dimensions.active), { timeout: 30_000 }).toBe(DIM)
  await page.evaluate(() => window.game.climb.ready)
}

const layout = (page) => page.evaluate(() => window.game.climb.layout())
const state = (page) => page.evaluate(() => {
  const c = window.game.climb
  return { mode: c.mode, cp: c.checkpoint, bar: window.game.titles.actionBar }
})
const pos = (page) => page.evaluate(() => [...window.noa.ents.getPosition(window.noa.playerEntity)])

/** Stand on a checkpoint and wait until resting there. */
async function standOn(page, stand) {
  await page.evaluate(async (p) => {
    const { noa } = window
    const body = noa.ents.getPhysics(noa.playerEntity).body
    for (let i = 0; i < 200; i++) {
      noa.ents.setPosition(noa.playerEntity, p)
      body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
      window.game.survival.clearFallTracking()
      await new Promise(r => setTimeout(r, 30))
      if (noa.getBlock(Math.floor(p[0]), p[1] - 1, Math.floor(p[2])) !== 0 && body.atRestY() < 0) break
    }
    await new Promise(r => setTimeout(r, 120))
  }, stand)
}

/** Aim at a block and right-click it with the mouse, as a player does. */
async function rightClick(page, at, from) {
  const aimed = await page.evaluate(async ([at, from]) => {
    const { noa } = window
    noa.camera.sensitivityMultOutsidePointerlock = 1
    const ticks = (n) => new Promise(r => setTimeout(r, n * 60))
    if (from) {
      noa.ents.setPosition(noa.playerEntity, from)
      await ticks(3)
    }
    for (let tries = 0; tries < 4; tries++) for (const sign of [1, -1]) {
      /* The board of a standing sign is its upper half; a floor block's top
       * face is what a player looks down at. */
      const eye = noa.ents.getPositionData(noa.camera.cameraTarget).position
      const d = [at[0] + 0.5 - eye[0], at[1] + (tries % 2 ? 0.75 : 0.5) - eye[1], at[2] + 0.5 - eye[2]]
      noa.inputs.pointerState.dx = noa.inputs.pointerState.dy = 0
      noa.camera.heading = Math.atan2(d[0], d[2])
      noa.camera.pitch = sign * -Math.atan2(d[1], Math.hypot(d[0], d[2]))
      await ticks(4)
      const t = noa.targetedBlock?.position
      if (t && t[0] === at[0] && t[1] === at[1] && t[2] === at[2]) return true
    }
    return false
  }, [at, from])
  expect(aimed, `could not aim at ${at}`).toBe(true)
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
  await waitTicks(page, 2)
}

/** Pick a mode with the sign, from just in front of it on the walk in. */
async function choose(page, mode) {
  const L = await layout(page)
  const s = L.signs[mode]
  await standOn(page, [s[0] + 0.5, s[1], s[2] - 2.5])
  await rightClick(page, s, null)
  expect((await state(page)).mode).toBe(mode)
}

/** Set the checkpoint at landing n by right-clicking its anchor. */
async function setCheckpoint(page, n) {
  const L = await layout(page)
  await standOn(page, L.checkpoints[n].stand)
  await rightClick(page, L.checkpoints[n].anchor, null)
}

/*
 * Walk backwards off landing n (back is down the course, and every landing
 * sits on its island's rim over a corridor) until the reset puts us
 * somewhere. Watches every tick for a fade, a trip, a world change and
 * health lost on the way.
 */
async function fallFrom(page, n) {
  const L = await layout(page)
  const c = L.checkpoints[n]
  await standOn(page, c.stand)
  return page.evaluate(async ([c, dim]) => {
    const { noa, game } = window
    const fade = () => document.getElementById('travel-fade')
    let trips = 0
    const off = game.travel.onTravel(() => { trips++ })
    const health = game.survival.health ?? game.survival.state?.health
    noa.camera.heading = c.heading
    const S = noa.inputs.state
    const start = [...noa.ents.getPosition(noa.playerEntity)]
    let prev = null, faded = false, otherWorld = false, reset = false
    let lowest = start[1]
    const out = await new Promise((resolve) => {
      let t = 0
      const fn = () => {
        t++
        const p = noa.ents.getPosition(noa.playerEntity)
        S.backward = true
        if (game.dimensions.active !== dim) otherWorld = true
        const f = fade()
        if (f && f.style.visibility === 'visible' && f.style.opacity !== '0') faded = true
        /* The reset is a jump in position no tick of falling could make. */
        if (prev && Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]) > 1.5) reset = true
        else lowest = Math.min(lowest, p[1])
        prev = [...p]
        if (reset || t > 400) {
          S.backward = false
          noa.off('tick', fn)
          resolve()
        }
      }
      noa.on('tick', fn)
    })
    void out
    await new Promise(r => setTimeout(r, 400))
    off()
    return {
      reset, faded, otherWorld, trips, fell: start[1] - lowest,
      at: [...noa.ents.getPosition(noa.playerEntity)],
      dim: game.dimensions.active,
      healthLost: (health ?? 0) - (game.survival.health ?? game.survival.state?.health ?? 0),
      dead: game.survival.dead,
    }
  }, [c, DIM])
}

const near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

test.describe('the climb: easy and hard', () => {
  test.beforeEach(async ({ page }) => {
    test.setTimeout(120_000)
    await enterClimb(page)
  })

  test('no catchers remain under any stage', async () => {
    const s = fakeStamper(climb.meta.size)
    climb.build(s)
    const bad = []
    const CATCH = new Set(['water', 'hay_block', 'slime_block', 'honey_block', 'cobweb', 'powder_snow'])
    /* The whole volume under the sections: from the ground up to the summit. */
    for (let y = 0; y <= climb.SUMMIT.H; y++) {
      for (let x = 0; x < climb.SIZE.w; x++) {
        for (let z = 0; z < climb.SIZE.d; z++) if (CATCH.has(s.get(x, y, z))) bad.push(`${s.get(x, y, z)} at ${x},${y},${z}`)
      }
    }
    /* And the ground itself: no pools dug under stage 1 (the moat is the
     * two corridors, x 35..37 and z 38..40). */
    for (let x = 0; x < climb.SIZE.w; x++) {
      for (let z = 0; z < climb.SIZE.d; z++) {
        const moat = (x >= 35 && x <= 37) || (z >= 38 && z <= 40)
        if (!moat && s.get(x, -1, z) === 'water') bad.push(`pool at ${x},-1,${z}`)
      }
    }
    expect(bad.slice(0, 10)).toEqual([])
  })

  test('the signs choose easy and hard; hard refuses checkpoints', async ({ page }) => {
    expect((await state(page)).mode).toBe(null)
    await choose(page, 'easy')
    expect((await state(page)).bar).toContain('Easy')
    await choose(page, 'hard')
    expect((await state(page)).bar).toContain('Hard')
    await setCheckpoint(page, 2)
    const st = await state(page)
    expect(st.cp).toBe(0)
    expect(st.bar).toContain('No checkpoints')
  })

  test('easy: a checkpoint at landing 2, a fall from landing 3 lands exactly on it', async ({ page }) => {
    await choose(page, 'easy')
    await setCheckpoint(page, 2)
    const st = await state(page)
    expect(st.cp).toBe(2)
    expect(st.bar).toContain('Checkpoint set')
    const chat = await markChat(page)
    const r = await fallFrom(page, 3)
    const L = await layout(page)
    expect(r.reset, `fell ${r.fell} and was not put back`).toBe(true)
    expect(r.fell).toBeGreaterThan(1.5)
    expect(near(r.at, L.checkpoints[2].stand), `at ${r.at}`).toBeLessThan(0.5)
    expect(r.dim).toBe(DIM)
    expect(r.otherWorld).toBe(false)
    expect(r.faded).toBe(false)
    expect(r.trips).toBe(0)
    expect(r.healthLost).toBe(0)
    expect(r.dead).toBe(false)
    expect(await chatLinesSince(page, chat)).toEqual([])
  })

  test('easy: the default checkpoint is the start', async ({ page }) => {
    await choose(page, 'easy')
    const r = await fallFrom(page, 3)
    const L = await layout(page)
    expect(r.reset).toBe(true)
    expect(near(r.at, L.checkpoints[0].stand), `at ${r.at}`).toBeLessThan(0.5)
  })

  test('hard: a fall goes back to the start', async ({ page }) => {
    await choose(page, 'hard')
    const r = await fallFrom(page, 3)
    const L = await layout(page)
    expect(r.reset).toBe(true)
    expect(near(r.at, L.checkpoints[0].stand), `at ${r.at}`).toBeLessThan(0.5)
    expect(r.trips).toBe(0)
    expect(r.faded).toBe(false)
  })

  test('many rapid falls never leave you anywhere but the checkpoint', async ({ page }) => {
    await choose(page, 'easy')
    await setCheckpoint(page, 4)
    const L = await layout(page)
    const want = L.checkpoints[4].stand
    const res = await page.evaluate(async ([cps, dim]) => {
      const { noa, game } = window
      const body = noa.ents.getPhysics(noa.playerEntity).body
      const wait = (ms) => new Promise(r => setTimeout(r, ms))
      let trips = 0
      const off = game.travel.onTravel(() => { trips++ })
      const worlds = new Set()
      for (let i = 0; i < 12; i++) {
        /* Stand on some landing, then drop off its rim at once, sometimes
         * before the last reset's floor hold has even let go. */
        const c = cps[1 + (i % 7)]
        noa.ents.setPosition(noa.playerEntity, c.stand)
        body.velocity[0] = body.velocity[1] = body.velocity[2] = 0
        game.survival.clearFallTracking()
        for (let k = 0; k < 40 && body.atRestY() >= 0; k++) await wait(20)
        /* Three below the landing, out over the open walk in (plot z 2.5,
         * x 20.5), where nothing stands at any height above the ground. */
        const o = [cps[0].stand[0] - 8.5, cps[0].stand[1], cps[0].stand[2] - 12.5]
        noa.ents.setPosition(noa.playerEntity, [o[0] + 20.5, c.stand[1] - 3, o[2] + 2.5])
        worlds.add(game.dimensions.active)
        await wait(i % 3 === 0 ? 0 : 50 * (i % 3))
      }
      await wait(1500)
      off()
      return { at: [...noa.ents.getPosition(noa.playerEntity)], worlds: [...worlds], dim: game.dimensions.active, trips, dead: game.survival.dead }
    }, [L.checkpoints, DIM])
    expect(res.dim).toBe(DIM)
    expect(res.worlds).toEqual([DIM])
    expect(res.trips).toBe(0)
    expect(res.dead).toBe(false)
    expect(near(res.at, want), `at ${res.at}, want ${want}`).toBeLessThan(0.5)
  })

  test('creative players are left alone', async ({ page }) => {
    await choose(page, 'hard')
    await useGamemode(page, 'creative')
    const r = await fallFrom(page, 3)
    const L = await layout(page)
    expect(near(r.at, L.checkpoints[0].stand)).toBeGreaterThan(5)
  })

  test('a trip back in clears the run', async ({ page }) => {
    await choose(page, 'easy')
    await setCheckpoint(page, 2)
    await enterClimb(page)
    const st = await state(page)
    expect(st.mode).toBe(null)
    expect(st.cp).toBe(0)
  })
})

/*
 * RELOAD, for real: a fresh context that opts in to persistence (as
 * test/61-persistence.spec.js does), so localStorage and IndexedDB cross a
 * real navigation. The save is made mid-fall, in the air, on purpose.
 */
freshTest.describe('the climb: reload', () => {
  for (const mode of ['easy', 'hard']) {
    freshTest(`${mode}: a reload mid-climb comes back to the ${mode === 'easy' ? 'checkpoint' : 'start'}`, async ({ page }) => {
      freshTest.setTimeout(150_000)
      await page.addInitScript(() => localStorage.setItem('world:persist', '1'))
      await bootWorld(page)
      await enterClimb(page)
      await choose(page, mode)
      if (mode === 'easy') await setCheckpoint(page, 2)
      const L = await layout(page)
      const c = L.checkpoints[5]
      await standOn(page, c.stand)
      /* Mid-air, a block off the landing and falling: the save must not
       * record this spot. */
      await page.evaluate((c) => {
        const { noa } = window
        noa.ents.setPosition(noa.playerEntity, [c.stand[0], c.stand[1] + 1.5, c.stand[2]])
        return window.game.persist.saveLocal()
      }, c)
      /* Not reloadWorld: its gate is the hub's ground under the hub spawn,
       * and a reload into the climb never loads the hub. */
      await page.reload({ waitUntil: 'domcontentloaded' })
      await page.waitForFunction(() => !!(window.noa && window.game?.climb), null, { timeout: 60_000, polling: 100 })
      await expect.poll(() => page.evaluate(() => window.game.dimensions.active), { timeout: 60_000 }).toBe(DIM)
      const want = L.checkpoints[mode === 'easy' ? 2 : 0].stand
      await expect.poll(async () => near(await pos(page), want), { timeout: 30_000 }).toBeLessThan(0.5)
      await waitTicks(page, 20)
      expect(near(await pos(page), want)).toBeLessThan(0.5)
      const st = await state(page)
      expect(st.mode).toBe(mode)
      expect(st.cp).toBe(mode === 'easy' ? 2 : 0)
    })
  }
})
