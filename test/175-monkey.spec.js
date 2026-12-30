import { test, expect } from './fixtures.js'
import { OP_PASSPHRASE, waitTicks, look, holdMouse } from './helpers/world.js'
import {
  mulberry32, installPlayWatch, readInvariants, expectNotStuckBlack, resetFrameGap,
  typeCommand, tripDone, clickSign, emulateHidden, restoreVisibility, pageNow,
} from './helpers/play.js'
import { POIS } from '../src/poi.js'

/*
 * A SEEDED MONKEY: a long session of mixed real inputs, invariants after
 * every step.
 *
 * Every other spec tests one thing from a reset world in a fixed order. Evan
 * plays for minutes, mixing walking, flying, signs, /tp, chat and menus, and
 * that is where the black screens and the sinking came from. A mulberry32
 * stream picks each step and its parameters, so a seed is a replayable
 * session; after each step readInvariants (helpers/play.js) must come back
 * clean and the screen must not stay black.
 *
 * Replay a failure:
 *   SEED=<seed> WORLD_PORT=5223 npx playwright test -c test/playwright.config.js test/175-monkey.spec.js
 * More sessions locally: SEEDS=1,2,3,4,5 (or SEEDS=20 for seeds 1..20) and
 * MONKEY_STEPS=200; MONKEY_LOG=1 prints the step log of a passing run. Default: one seed, 60 steps, about a minute per browser.
 *
 * The step log prints on failure. Timing is real time, so a replay makes the
 * same choices but not the same frames; a failure that needs the frames
 * should still show up within a few replays.
 *
 * /api is routed to a 503 for the whole page, so talking to AI Evan costs
 * nothing (the boot URL already asks for the stub brain).
 */

/* SEED=<n> replays exactly one seed. SEEDS=<n> alone means seeds 1..n, so
 * `SEEDS=203` is 203 sessions, not seed 203. */
const parseSeeds = (s) => {
  if (process.env.SEED) return [Number(process.env.SEED)]
  if (!s) return [1]
  if (/^\d+$/.test(s) && !s.includes(',') && Number(s) > 1) return Array.from({ length: Number(s) }, (_, i) => i + 1)
  return s.split(',').map(Number).filter(Number.isFinite)
}
const SEEDS = parseSeeds(process.env.SEEDS)
const STEPS = Number(process.env.MONKEY_STEPS) || 60

const KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ControlLeft']
const PLACES = [...POIS.map(p => p.id), 'hub']
const INCOMPLETE = ['/tp', '/tp nowhere', '/gamemode', '/time set', '/give', '/xyzzy', '/tp ha', '/', '/help', '/pois']

/* Hold keys for a while, then let go. */
async function hold(page, keys, ms) {
  for (const k of keys) await page.keyboard.down(k)
  await page.waitForTimeout(ms)
  for (const k of [...keys].reverse()) await page.keyboard.up(k)
}

async function doubleTap(page) {
  await page.keyboard.down('Space'); await page.waitForTimeout(60); await page.keyboard.up('Space')
  await page.waitForTimeout(40)
  await page.keyboard.down('Space'); await page.waitForTimeout(60); await page.keyboard.up('Space')
  await waitTicks(page, 2)
}

/* Close whatever is open, the way a player does: Escape, then E for the
 * inventory. Ends with no screen up unless dead. */
async function closeAll(page) {
  for (let i = 0; i < 3; i++) {
    const open = await page.evaluate(() => {
      const g = window.game
      return { chat: g.chat.isOpen, menu: g.menu.isOpen, inv: !!g.inventory.open, sign: !!g.signScreen?.isOpen, dead: g.survival.dead }
    })
    if (open.dead) {
      await page.locator('#respawn-btn').click()
      await page.waitForFunction(() => !window.game.survival.dead, null, { timeout: 5000 })
      continue
    }
    if (!open.chat && !open.menu && !open.inv && !open.sign) return
    await page.keyboard.press('Escape')
    await waitTicks(page, 2)
  }
}

/*
 * The actions, each `(page, rng, log) => Promise`. Weighted by how often a
 * person does them: mostly moving and looking, now and then a trip.
 */
const ACTIONS = [
  [6, 'walk', async (page, r) => {
    const keys = [['KeyW'], ['KeyA'], ['KeyS'], ['KeyD'], ['KeyW', 'KeyA'], ['KeyW', 'KeyD']][Math.floor(r() * 6)]
    const ms = 150 + Math.floor(r() * 900)
    await hold(page, keys, ms); return `${keys.join('+')} ${ms}ms`
  }],
  [3, 'sprint', async (page, r) => {
    const ms = 300 + Math.floor(r() * 900)
    await hold(page, ['ControlLeft', 'KeyW'], ms); return `${ms}ms`
  }],
  [4, 'jump', async (page, r) => {
    const forward = r() < 0.6
    if (forward) await page.keyboard.down('KeyW')
    await page.keyboard.down('Space'); await page.waitForTimeout(80 + Math.floor(r() * 300)); await page.keyboard.up('Space')
    await page.waitForTimeout(200 + Math.floor(r() * 400))
    if (forward) await page.keyboard.up('KeyW')
    return forward ? 'running jump' : 'standing jump'
  }],
  [2, 'sneak', async (page, r) => {
    const ms = 200 + Math.floor(r() * 700)
    await hold(page, ['ShiftLeft', r() < 0.5 ? 'KeyW' : 'KeyS'], ms); return `${ms}ms`
  }],
  [4, 'look', async (page, r) => {
    /* Real mouse moves: menu.js sets sensitivityMultOutsidePointerlock in
     * the harness, so movement without a lock turns the camera. */
    const { width, height } = page.viewportSize()
    const n = 2 + Math.floor(r() * 4)
    for (let i = 0; i < n; i++) await page.mouse.move(width * r(), height * r(), { steps: 3 })
    if (r() < 0.3) await look(page, { heading: r() * 6.28, pitch: (r() - 0.5) * 2.8 })
    return `${n} moves`
  }],
  [3, 'fly', async (page, r) => {
    /* Double-tap space to take off (creative), climb, drift, double-tap to
     * fall and land. The flight Evan landed from onto a black screen. */
    await page.evaluate(() => window.game.authority.requestGamemode('creative'))
    await waitTicks(page, 2)
    await doubleTap(page)
    const up = 200 + Math.floor(r() * 1500)
    await hold(page, ['Space'], up)
    await hold(page, [['KeyW'], ['KeyA'], ['KeyD']][Math.floor(r() * 3)], 200 + Math.floor(r() * 600))
    await doubleTap(page)
    await page.waitForFunction(() => {
      const n = window.noa
      return !window.game.flight.flying && n.ents.getPhysics(n.playerEntity).body.atRestY() < 0
    }, null, { timeout: 20_000, polling: 50 })
    const survival = r() < 0.5
    if (survival) await page.evaluate(() => window.game.authority.requestGamemode('survival'))
    return `rose ${up}ms, landed, ${survival ? 'survival' : 'still creative'}`
  }],
  [3, 'tp', async (page, r) => {
    const to = PLACES[Math.floor(r() * PLACES.length)]
    await typeCommand(page, to === 'hub' ? '/hub' : `/tp ${to}`)
    /* Half the time keep walking into the fade, as people do. */
    if (r() < 0.5) await hold(page, ['KeyW'], 300)
    await tripDone(page)
    return to
  }],
  [2, 'sign', async (page, r) => {
    /* Back to the hub first, then the sign, mid-walk half the time. */
    if (await page.evaluate(() => window.game.travel.currentPlace()) !== 'hub') {
      await typeCommand(page, '/hub'); await tripDone(page)
    }
    const id = POIS[Math.floor(r() * POIS.length)].id
    const walking = r() < 0.5
    if (walking) await page.keyboard.down('KeyW')
    const how = await clickSign(page, id)
    if (walking) { await page.waitForTimeout(200); await page.keyboard.up('KeyW') }
    await tripDone(page)
    return `${id} by ${how}${walking ? ' while walking' : ''}`
  }],
  [2, 'incomplete command', async (page, r) => {
    const line = INCOMPLETE[Math.floor(r() * INCOMPLETE.length)]
    const submit = r() < 0.7
    await typeCommand(page, line, { submit })
    if (!submit) { if (r() < 0.5) await page.keyboard.press('Tab'); await page.keyboard.press('Escape') }
    return `${line}${submit ? '' : ' (abandoned)'}`
  }],
  [2, 'inventory', async (page, r) => {
    await page.keyboard.press('KeyE')
    await page.waitForFunction(() => !!window.game.inventory.open, null, { timeout: 3000 })
    await page.waitForTimeout(100 + Math.floor(r() * 400))
    await page.keyboard.press(r() < 0.5 ? 'KeyE' : 'Escape')
    await page.waitForFunction(() => !window.game.inventory.open, null, { timeout: 3000 })
    return 'open and closed'
  }],
  [2, 'pause', async (page, r) => {
    /* Escape opens the pause menu through the lost pointer lock, which a
     * headless page never has; menu.open() is that handler's call. */
    await page.evaluate(() => window.game.menu.open())
    await page.waitForTimeout(100 + Math.floor(r() * 500))
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => !window.game.menu.isOpen, null, { timeout: 3000 })
    return 'paused and resumed'
  }],
  [2, 'talk to Evan', async (page, r) => {
    await page.evaluate(() => window.game.aiEvan._setTalking(true))
    const line = ['hi evan', 'what is this place?', 'where should I go', 'ok bye'][Math.floor(r() * 4)]
    await typeCommand(page, line)
    await page.waitForTimeout(300)
    return line
  }],
  [1, 'perspective', async (page) => { await page.keyboard.press('F5'); await waitTicks(page, 2); return 'F5' }],
  [1, 'tab away', async (page, r) => {
    /* Hidden while a trip runs, half the time. */
    const trip = r() < 0.5
    if (trip) await typeCommand(page, `/tp ${PLACES[Math.floor(r() * PLACES.length)]}`)
    await emulateHidden(page, true)
    await page.waitForTimeout(300 + Math.floor(r() * 1200))
    await restoreVisibility(page)
    await resetFrameGap(page)
    await tripDone(page)
    return trip ? 'hidden during a trip' : 'hidden'
  }],
  [1, 'resize', async (page, r) => {
    const sizes = [[1280, 720], [900, 600], [1100, 700]]
    const [w, h] = sizes[Math.floor(r() * sizes.length)]
    await page.setViewportSize({ width: w, height: h })
    await page.waitForTimeout(150)
    await page.setViewportSize({ width: 1280, height: 720 })
    return `${w}x${h} and back`
  }],
  [1, 'void death', async (page) => {
    await page.evaluate(() => {
      const { noa, game } = window
      game.survival.clearFallTracking()
      noa.ents.setPosition(noa.playerEntity, [0.5, -90, 0.5])
    })
    await page.waitForFunction(() => window.game.survival.dead, null, { timeout: 10_000 })
    await page.waitForTimeout(400)
    await page.locator('#respawn-btn').click()
    await page.waitForFunction(() => !window.game.survival.dead, null, { timeout: 5000 })
    return 'died and respawned'
  }],
  /* Appended, not interleaved, and they shift every seed's draws: a seed
   * logged before these existed replays differently now. */
  [2, 'mine', async (page, r) => {
    /* Hold the left button on whatever is under the crosshair, looking
     * down some of the time so there is usually ground to break.
     * resetWorld's voxel recorder puts the holes back. */
    if (r() < 0.6) await look(page, { pitch: 0.6 + r() * 0.9 })
    const ms = 200 + Math.floor(r() * 1400)
    await holdMouse(page, ms)
    return `${ms}ms`
  }],
  [2, 'use', async (page, r) => {
    /* Right click: places the held block, opens a chest or a sign, or
     * does nothing, whichever is under the crosshair. */
    await page.keyboard.press(`Digit${1 + Math.floor(r() * 9)}`)
    await holdMouse(page, 60, 'right')
    return 'right click'
  }],
  [1, 'world', async (page, r) => {
    const names = await page.evaluate(() => window.game.dimensions.names)
    const to = r() < 0.5 ? 'overworld' : names[Math.floor(r() * names.length)]
    await typeCommand(page, `/world ${to}`)
    /* A first visit builds the world, which is seconds under swiftshader. */
    await page.waitForFunction((n) => window.game.dimensions.active === n, to, { timeout: 45_000, polling: 100 })
    await tripDone(page)
    return to
  }],
]
const TOTAL = ACTIONS.reduce((s, [w]) => s + w, 0)
const pick = (r) => {
  let x = r() * TOTAL
  for (const a of ACTIONS) { x -= a[0]; if (x < 0) return a }
  return ACTIONS[0]
}

test.describe('a seeded monkey plays for a while', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (r) => r.fulfill({ status: 503, body: '{}' }))
    await installPlayWatch(page)
    await page.evaluate((pass) => window.game.authority.requestOp(pass), OP_PASSPHRASE)
  })
  test.afterEach(async ({ page }) => {
    for (const k of KEYS) await page.keyboard.up(k).catch(() => {})
    await restoreVisibility(page).catch(() => {})
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.evaluate(() => window.game.aiEvan._setTalking(false))
    await page.unroute('**/api/**')
  })

  for (const seed of SEEDS) {
    test(`seed ${seed}, ${STEPS} steps`, async ({ page, errors }) => {
      test.setTimeout(60_000 + STEPS * 4000)
      const r = mulberry32(seed)
      const log = []
      const mark = errors.mark()
      const fail = (step, why) => {
        throw new Error(`monkey seed ${seed} failed at step ${step}: ${why}\n` +
          `replay: SEED=${seed} MONKEY_STEPS=${STEPS} npx playwright test -c test/playwright.config.js test/175-monkey.spec.js\n` +
          `steps:\n  ${log.join('\n  ')}`)
      }
      await resetFrameGap(page)
      const since = await pageNow(page)
      for (let i = 0; i < STEPS; i++) {
        const [, name, act] = pick(r)
        /* A player who died (lava in the Nether, a fall) respawns before
         * anything else; chat and the inventory do not open over the death
         * screen. closeAll is skipped on a fifth of steps, so check here. */
        if (await page.evaluate(() => window.game.survival.dead)) await closeAll(page)
        const t0 = Date.now()
        let what
        try { what = await act(page, r) } catch (e) { log.push(`${i} ${name}: THREW`); fail(i, `${name} threw: ${e.message}`) }
        for (const k of KEYS) await page.keyboard.up(k)
        if (r() < 0.8) await closeAll(page)
        const inv = await readInvariants(page, { since })
        log.push(`${i} ${name}: ${what} (${Date.now() - t0}ms) at ${inv.at} ${inv.place ?? ''}${inv.open.length ? ` open:${inv.open}` : ''}`)
        if (inv.bad.length) fail(i, `${inv.bad.join('; ')} ${JSON.stringify(inv.render)}`)
        if (inv.repairs.length) fail(i, `render watchdog repaired: ${inv.repairs.map(x => x.what).join(' | ')}`)
        const errs = errors.since(mark)
        if (errs.length) fail(i, `page errors: ${errs.join(' | ')}`)
        try { await expectNotStuckBlack(page, `step ${i}`) } catch (e) { fail(i, e.message) }
      }
      await closeAll(page)
      await page.evaluate(() => window.game.authority.requestGamemode('survival'))
      if (process.env.MONKEY_LOG) console.log(`seed ${seed}\n  ${log.join('\n  ')}`)
      expect(log.length).toBe(STEPS)
    })
  }
})
