import { test, expect } from './fixtures.js'
import { OP_PASSPHRASE, waitTicks, look, holdMouse } from './helpers/world.js'
import {
  mulberry32, installPlayWatch, readInvariants, expectNotStuckBlack, resetFrameGap,
  typeCommand, tripDone, clickSign, emulateHidden, restoreVisibility, pageNow,
} from './helpers/play.js'
import { POIS } from '../src/poi.js'

// Seeded monkey: mixed real inputs, readInvariants (helpers/play.js) after every step.
// Replay: SEED=<seed> WORLD_PORT=5223 npx playwright test -c test/playwright.config.js test/175-monkey.spec.js. SEEDS=<n> for seeds 1..n, MONKEY_STEPS, MONKEY_LOG=1.
// /api is routed to a 503, so AI Evan costs nothing.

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
    /* menu.js sets sensitivityMultOutsidePointerlock in the harness. */
    const { width, height } = page.viewportSize()
    const n = 2 + Math.floor(r() * 4)
    for (let i = 0; i < n; i++) await page.mouse.move(width * r(), height * r(), { steps: 3 })
    if (r() < 0.3) await look(page, { heading: r() * 6.28, pitch: (r() - 0.5) * 2.8 })
    return `${n} moves`
  }],
  [3, 'fly', async (page, r) => {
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
    if (r() < 0.5) await hold(page, ['KeyW'], 300)
    await tripDone(page)
    return to
  }],
  [2, 'sign', async (page, r) => {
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
    /* Headless never has pointer lock, so call the lost-lock handler's menu.open(). */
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
  /* Appended actions shift every seed's draws; older seed logs replay differently. */
  [2, 'mine', async (page, r) => {
    if (r() < 0.6) await look(page, { pitch: 0.6 + r() * 0.9 })
    const ms = 200 + Math.floor(r() * 1400)
    await holdMouse(page, ms)
    return `${ms}ms`
  }],
  [2, 'use', async (page, r) => {
    await page.keyboard.press(`Digit${1 + Math.floor(r() * 9)}`)
    await holdMouse(page, 60, 'right')
    return 'right click'
  }],
  [1, 'world', async (page, r) => {
    const names = await page.evaluate(() => window.game.dimensions.names)
    const to = r() < 0.5 ? 'overworld' : names[Math.floor(r() * names.length)]
    await typeCommand(page, `/world ${to}`)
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
        /* closeAll is skipped on a fifth of steps, so respawn here. */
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
