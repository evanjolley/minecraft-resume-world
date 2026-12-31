import { test, expect } from './fixtures.js'
import { bootWorld, waitTicks, OP_PASSPHRASE } from './helpers/world.js'
import { watchErrors } from './helpers/errors.js'
import {
  installPlayWatch, readInvariants, expectNotStuckBlack, typeCommand, arrivedAt,
  clickSign, emulateHidden, restoreVisibility, pageNow,
} from './helpers/play.js'

/*
 * THE SEQUENCES EVAN HIT, AND THEIR NEIGHBOURS.
 *
 * Each reported bug came from a moment the isolated specs never stage:
 *   1. the first jump after spawn moved wrong;
 *   2. a hub sign clicked, then a black screen with the sheep still audible;
 *   3. a flight ended with a double tap, a landing, then a black screen.
 * The fixes are in src/renderWatchdog.js, src/renderLerp.js, src/viewBob.js
 * and src/travel.js. These put the same moments under different timing:
 * moving when the sign is clicked, landing from several heights, the tab
 * hidden or the window resized while the fade is up.
 *
 * What is measured on every frame is the camera: the player's render
 * position (what the camera follows), in world coordinates. A black screen
 * with the game running was a camera somewhere absurd, so "every frame's
 * camera is near the body" is the invariant, along with the picture itself.
 */

/* Per-frame recorder of the player's render position against its body,
 * and a per-tick one of the body alone. Frames under software GL can be
 * 100 ms apart on a fresh page, so trajectories are read from ticks and the
 * camera from frames. */
const startFrames = (page) => page.evaluate(() => {
  const { noa } = window
  const scene = noa.rendering.getScene()
  const p0 = noa.ents.getPosition(noa.playerEntity)
  const rec = window.__frames = { rows: [], ticks: [[p0[0], p0[1], p0[2]]], obs: null, tick: null }
  rec.obs = scene.onAfterRenderObservable.add(() => {
    const pd = noa.ents.getPositionData(noa.playerEntity)
    const o = noa.worldOriginOffset
    const r = pd._renderPosition, p = pd.position
    rec.rows.push([r[0] + o[0], r[1] + o[1], r[2] + o[2], p[0], p[1], p[2], window.game.travel.busy ? 1 : 0, performance.now()])
  })
  rec.tick = () => {
    const p = noa.ents.getPosition(noa.playerEntity); rec.ticks.push([p[0], p[1], p[2]])
    if (noa.ents.getPhysics(noa.playerEntity).body.velocity[1] < 0) rec.fell = true
  }
  noa.on('tick', rec.tick)
})
const stopFrames = async (page, { ticks = false } = {}) => {
  const out = await page.evaluate(() => {
    const rec = window.__frames
    window.noa.rendering.getScene().onAfterRenderObservable.remove(rec.obs)
    window.noa.off('tick', rec.tick)
    return { rows: rec.rows, ticks: rec.ticks }
  })
  return ticks ? out : out.rows
}

/* Largest frame-to-frame camera step outside a trip, the fastest the camera
 * moved between two frames (frames under software GL are uneven, so a step
 * alone says little), and the largest gap between the camera and the body. */
function frameStats(rows) {
  let maxStep = 0, maxSpeed = 0, maxLag = 0, maxStepAt = -1
  for (let i = 0; i < rows.length; i++) {
    const [rx, ry, rz, px, py, pz, busy, t] = rows[i]
    if (busy) continue
    maxLag = Math.max(maxLag, Math.hypot(rx - px, ry - py, rz - pz))
    if (i && !rows[i - 1][6]) {
      const [ax, ay, az, , , , , ta] = rows[i - 1]
      const s = Math.hypot(rx - ax, ry - ay, rz - az)
      if (s > maxStep) { maxStep = s; maxStepAt = i }
      if (t > ta) maxSpeed = Math.max(maxSpeed, s / ((t - ta) / 1000))
    }
  }
  return { maxStep, maxSpeed, maxLag, maxStepAt, frames: rows.length }
}

async function expectClean(page, label, since) {
  const inv = await readInvariants(page, { since })
  expect(inv.bad, `${label}: ${JSON.stringify(inv)}`).toEqual([])
  expect(inv.repairs, `${label}: watchdog repairs`).toEqual([])
  await expectNotStuckBlack(page, label)
}

const doubleTap = async (page) => {
  for (let i = 0; i < 2; i++) {
    await page.keyboard.down('Space'); await page.waitForTimeout(60); await page.keyboard.up('Space')
    await page.waitForTimeout(40)
  }
  await waitTicks(page, 2)
}

test.describe('1. the first jump after spawn', () => {
  /*
   * A FRESH page, not the shared one: the claim is about the first jump a
   * new visitor makes. Jumps in place, three times; the first must rise and
   * land like the others and the camera must never leave the body.
   */
  test('a fresh page: the first jump matches the next ones and the camera stays on the body', async ({ browser }) => {
    test.setTimeout(120_000)
    const page = await browser.newPage()
    const errors = watchErrors(page)
    try {
      await bootWorld(page)
      await installPlayWatch(page)
      const since = await pageNow(page)
      const jumps = []
      for (let i = 0; i < 3; i++) {
        await startFrames(page)
        await page.keyboard.down('Space'); await page.waitForTimeout(80); await page.keyboard.up('Space')
        /* Falling is seen by the tick recorder, not sampled once a frame: with
         * the suite's shared page also drawing (after 176, chromium), this
         * page ran at 8 fps and the whole descent could fall between two
         * frames, so a per-frame poll never saw it. */
        await page.waitForFunction(() => window.__frames.fell, null, { timeout: 5000, polling: 50 })
        await page.waitForFunction(() =>
          window.noa.ents.getPhysics(window.noa.playerEntity).body.atRestY() < 0, null, { timeout: 5000 })
        await waitTicks(page, 3)
        const { rows, ticks } = await stopFrames(page, { ticks: true })
        const ys = ticks.map(t => t[1])
        const xz = ticks.map(t => [t[0], t[2]])
        jumps.push({
          apex: Math.max(...ys) - ys[0],
          drift: Math.hypot(xz.at(-1)[0] - xz[0][0], xz.at(-1)[1] - xz[0][1]),
          end: ys.at(-1) - ys[0],
          ...frameStats(rows),
        })
      }
      const why = JSON.stringify(jumps)
      for (const j of jumps) {
        expect(j.apex, why).toBeGreaterThan(1.1)
        expect(j.drift, `a jump in place moved sideways ${why}`).toBeLessThan(0.02)
        expect(Math.abs(j.end), `did not land where it took off ${why}`).toBeLessThan(0.01)
        /* A jump leaves the ground at 0.42 blocks a tick, 8.4 a second, and
         * never goes faster; a camera moving faster than that skipped. */
        expect(j.maxSpeed, `the camera jumped between frames ${why}`).toBeLessThan(11)
        expect(j.maxLag, `the camera left the body ${why}`).toBeLessThan(0.6)
      }
      expect(Math.abs(jumps[0].apex - jumps[1].apex), `the first jump differs ${why}`).toBeLessThan(0.05)
      await expectClean(page, 'after the jumps', since)
      expect(errors.list()).toEqual([])
    } finally {
      await page.close()
    }
  })
})

test.describe('2. sign trips in motion', () => {
  test.beforeEach(async ({ page }) => { await installPlayWatch(page) })
  test.afterEach(async ({ page }) => {
    for (const k of ['KeyW', 'ControlLeft', 'Space']) await page.keyboard.up(k)
    await page.evaluate(() => window.game.authority.requestGamemode?.('survival')).catch(() => {})
  })

  for (const [id, how] of [['bilibili', 'sprinting'], ['bilibili', 'jumping'], ['harvard', 'flying'], ['omaha', 'clicked twice']]) {
    test(`the ${id} sign while ${how}`, async ({ page, errors }) => {
      test.setTimeout(60_000)
      const mark = errors.mark()
      const since = await pageNow(page)
      if (how === 'flying') {
        await page.evaluate((pass) => window.game.authority.requestOp(pass), OP_PASSPHRASE)
        await page.evaluate(() => window.game.authority.requestGamemode('creative'))
        await doubleTap(page)
      }
      if (how === 'sprinting') { await page.keyboard.down('ControlLeft'); await page.keyboard.down('KeyW') }
      if (how === 'jumping') { await page.keyboard.down('KeyW'); await page.keyboard.down('Space') }
      await page.waitForTimeout(250)
      /* clickSign stands the player in front of the sign itself (a teleport
       * the harness makes, not the visitor), so frames are recorded from the
       * click on. */
      /* Moving, the harness cannot hold the crosshair on the sign, so the
       * trip is started through the seam the right-click calls; the double
       * click is two real right-clicks. */
      await clickSign(page, id, { mouse: how === 'clicked twice' })
      await startFrames(page)
      if (how === 'clicked twice') {
        await page.waitForTimeout(40)
        await page.mouse.down({ button: 'right' }); await page.mouse.up({ button: 'right' })
      }
      await page.waitForTimeout(200)
      for (const k of ['KeyW', 'ControlLeft', 'Space']) await page.keyboard.up(k)
      await arrivedAt(page, id)
      await page.waitForTimeout(600)
      const st = frameStats(await stopFrames(page))
      await expectClean(page, `${id} while ${how}`, since)
      /* Walking out of the arrival is ~0.1 a frame; 1.5 is a camera that
       * jumped, not a player who moved. */
      expect(st.maxLag, JSON.stringify(st)).toBeLessThan(1.5)
      expect(errors.since(mark)).toEqual([])
    })
  }
})

test.describe('3. a flight ended with a double tap, landing from different heights', () => {
  test.beforeEach(async ({ page }) => {
    await installPlayWatch(page)
    await page.evaluate((pass) => window.game.authority.requestOp(pass), OP_PASSPHRASE)
    await page.evaluate(() => window.game.authority.requestGamemode('creative'))
  })
  test.afterEach(async ({ page }) => {
    for (const k of ['KeyW', 'Space']) await page.keyboard.up(k)
    await page.evaluate(() => window.game.authority.requestGamemode('survival'))
  })

  for (const rise of [2, 8, 30, 70]) {
    test(`up ${rise} blocks, double tap, land`, async ({ page, errors }) => {
      test.setTimeout(60_000)
      const mark = errors.mark()
      const since = await pageNow(page)
      await doubleTap(page)
      expect(await page.evaluate(() => window.game.flight.flying)).toBe(true)
      const y0 = await page.evaluate(() => window.noa.ents.getPosition(window.noa.playerEntity)[1])
      await page.keyboard.down('Space')
      await page.waitForFunction((y) => window.noa.ents.getPosition(window.noa.playerEntity)[1] > y, y0 + rise,
        { timeout: 30_000, polling: 20 })
      await page.keyboard.up('Space')
      await page.keyboard.down('KeyW')
      await page.waitForTimeout(150)
      await startFrames(page)
      await doubleTap(page)
      await page.waitForFunction(() => !window.game.flight.flying
        && window.noa.ents.getPhysics(window.noa.playerEntity).body.atRestY() < 0, null, { timeout: 30_000, polling: 20 })
      await page.keyboard.up('KeyW')
      await waitTicks(page, 4)
      const rows = await stopFrames(page)
      const st = frameStats(rows)
      const floor = rows.at(-1)[4]
      const lowest = Math.min(...rows.map(r => r[1]))
      await expectClean(page, `landing from ${rise}`, since)
      /* Terminal fall is 3.92 blocks a tick at 20 Hz, 78.4 a second; the
       * camera may follow at that speed and no faster, and never trail the
       * body by more than one 30 Hz tick of it. */
      expect(st.maxSpeed, JSON.stringify(st)).toBeLessThan(85)
      expect(st.maxLag, JSON.stringify(st)).toBeLessThan(2.8)
      expect(lowest, `the camera went under the floor (${lowest} < ${floor})`).toBeGreaterThan(floor - 0.05)
      expect(errors.since(mark)).toEqual([])
    })
  }
})

test.describe('4. the tab or the window changes while the fade is up', () => {
  test.beforeEach(async ({ page }) => { await installPlayWatch(page) })
  test.afterEach(async ({ page }) => {
    await restoreVisibility(page)
    await page.setViewportSize({ width: 1280, height: 720 })
  })

  test('hidden as a /tp starts, visible after it would have ended', async ({ page, errors }) => {
    const mark = errors.mark()
    const since = await pageNow(page)
    await typeCommand(page, '/tp bilibili')
    await emulateHidden(page, true)
    await page.waitForTimeout(2500)
    await restoreVisibility(page)
    await arrivedAt(page, 'bilibili')
    await expectClean(page, 'after the hidden trip', since)
    expect(errors.since(mark)).toEqual([])
  })

  test('hidden and shown again mid-fade, twice, then a second trip', async ({ page, errors }) => {
    const mark = errors.mark()
    const since = await pageNow(page)
    await typeCommand(page, '/tp harvard')
    for (let i = 0; i < 2; i++) {
      await page.waitForTimeout(100)
      await emulateHidden(page, true); await page.waitForTimeout(150); await restoreVisibility(page)
    }
    await arrivedAt(page, 'harvard')
    await typeCommand(page, '/hub')
    await arrivedAt(page, 'hub')
    await expectClean(page, 'after the trips', since)
    expect(errors.since(mark)).toEqual([])
  })

  test('the window resized while the fade is up', async ({ page, errors }) => {
    const mark = errors.mark()
    const since = await pageNow(page)
    await typeCommand(page, '/tp omaha')
    await page.setViewportSize({ width: 800, height: 500 })
    await page.waitForTimeout(120)
    await page.setViewportSize({ width: 1280, height: 720 })
    await arrivedAt(page, 'omaha')
    await expectClean(page, 'after resizing mid-trip', since)
    const canvas = await page.evaluate(() => window.game.renderState().canvas)
    const css = await page.evaluate(() => { const c = document.getElementById('game').querySelector('canvas') ?? document.querySelector('canvas'); return [c.clientWidth, c.clientHeight] })
    expect(canvas[0] / canvas[1], `the canvas did not follow the window ${canvas} vs ${css}`).toBeCloseTo(css[0] / css[1], 1)
    expect(errors.since(mark)).toEqual([])
  })

  test('a real background freeze of the page during the fade (Chromium)', async ({ page, browserName, errors }) => {
    test.skip(browserName !== 'chromium', 'Page.setWebLifecycleState is a Chromium CDP call')
    const mark = errors.mark()
    const since = await pageNow(page)
    const cdp = await page.context().newCDPSession(page)
    await typeCommand(page, '/tp the-climb')
    await page.waitForTimeout(60)
    /* Frozen is what Chrome does to a background tab: timers and rAF stop. */
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' })
    await new Promise(r => setTimeout(r, 2000))
    await cdp.send('Page.setWebLifecycleState', { state: 'active' })
    await page.evaluate(() => { const w = window.__playWatch; w.maxGap = 0; w.lastFrame = performance.now() })
    await arrivedAt(page, 'the-climb')
    await page.waitForTimeout(1200)
    await expectClean(page, 'after the freeze', since)
    expect(errors.since(mark)).toEqual([])
    await cdp.detach()
  })
})
