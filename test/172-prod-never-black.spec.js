// The shipped build (npm run build:deploy, helpers/deployServer.js) must never leave the screen black after a sign trip, /tp or a landing, and must not depend on focus, hide or resize events. Also checks the fail-safes in src/renderWatchdog.js and src/travel.js.
// DEPLOY_BUILT=1 reuses dist/.
import { test, expect, chromium, webkit } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { startDeployServer } from './helpers/deployServer.js'
import { GL_FLAGS } from './helpers/launch.js'
import { POIS } from '../src/poi.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const PORT = (Number(process.env.WORLD_PORT) || 5173) + 6
const SHOWN_WITHIN_MS = 4000

async function picture(page) {
  const { data, info } = await sharp(await page.screenshot()).greyscale().raw()
    .toBuffer({ resolveWithObject: true })
  let sum = 0, dark = 0
  for (let i = 0; i < data.length; i += info.channels) { sum += data[i]; if (data[i] < 12) dark++ }
  const n = data.length / info.channels
  return { mean: sum / n, dark: dark / n }
}

async function expectShown(page, label) {
  const t0 = Date.now()
  let p
  while (Date.now() - t0 < SHOWN_WITHIN_MS) {
    p = await picture(page)
    if (p.mean > 30 && p.dark < 0.5) break
    await page.waitForTimeout(200)
  }
  const state = await page.evaluate(() => window.game.renderState())
  expect(p.mean > 30 && p.dark < 0.5,
    `${label}: screen still black ${SHOWN_WITHIN_MS} ms after arrival ` +
    `(mean ${p.mean.toFixed(1)}, ${(p.dark * 100).toFixed(0)}% dark) ${JSON.stringify(state)}`).toBe(true)
  await page.waitForFunction(() => {
    const el = document.getElementById('travel-fade')
    return !el || getComputedStyle(el).opacity === '0'
  }, null, { timeout: 1000, polling: 50 }).catch(async (error) => {
    const fade = JSON.stringify(await page.evaluate(() => window.game.renderState().fade ?? null))
    throw new Error(`${label}: fade overlay still up 1000 ms after the picture showed: ${fade}`, { cause: error })
  })
  expect(await page.evaluate(() => window.game.renderState().fade?.computed ?? '0'),
    `${label}: fade overlay still up`).toBe('0')
  const lifecycle = await page.evaluate(() => window.__lifecycle.splice(0))
  expect(lifecycle, `${label}: the picture must come back with no tab switch, focus change or resize`).toEqual([])
}

async function command(page, line) {
  await page.keyboard.press('Slash')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  await page.keyboard.type(line.replace(/^\//, ''))
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })
}

const arrivedAt = (page, id) => page.waitForFunction(
  (id) => window.game.travel.currentPlace() === id && !window.game.travel.busy, id, { timeout: 15_000, polling: 100 })

async function clickSign(page, id) {
  const aimed = await page.evaluate(async (id) => {
    const { noa, game } = window
    const s = game.travel.signs().find(s => s.id === id)
    const [sx, sy, sz] = s.at
    const ticks = (n) => new Promise(r => setTimeout(r, n * 60))
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      if (noa.getBlock(sx + dx, sy, sz + dz) !== 0) continue
      const x = sx + dx * 2.5, z = sz + dz * 2.5
      let y = sy + 1
      while (y > sy - 4 && noa.getBlock(Math.floor(x), y - 1, Math.floor(z)) === 0) y--
      noa.ents.setPosition(noa.playerEntity, x + 0.5, y, z + 0.5)
      await ticks(3)
      const eye = noa.ents.getPositionData(noa.camera.cameraTarget).position
      const d = [sx + 0.5 - eye[0], sy + 0.5 - eye[1], sz + 0.5 - eye[2]]
      for (const sign of [-1, 1]) {
        noa.inputs.pointerState.dx = noa.inputs.pointerState.dy = 0
        noa.camera.heading = Math.atan2(d[0], d[2])
        noa.camera.pitch = sign * Math.atan2(d[1], Math.hypot(d[0], d[2]))
        await ticks(4)
        const t = noa.targetedBlock?.position
        if (t && t[0] === sx && t[1] === sy && t[2] === sz) return true
      }
    }
    return false
  }, id)
  if (!aimed) {
    /* noa's ray misses some thin wall signs headless; fall back to interact.js -> useTravelSign. TODO: real aim for every sign. */
    const used = await page.evaluate((id) => {
      const s = window.game.travel.signs().find(s => s.id === id)
      return window.game.travel.useTravelSign(s.at)
    }, id)
    expect(used, `the ${id} sign did not start a trip`).toBe(true)
    return
  }
  const { width, height } = page.viewportSize()
  await page.mouse.move(width / 2, height / 2)
  await page.mouse.down({ button: 'right' })
  await page.mouse.up({ button: 'right' })
}

test.describe('the production build never leaves the screen black', () => {
  test.describe.configure({ mode: 'serial' })
  let server, browser, page, context

  test.beforeAll(async ({ browserName }) => {
    test.setTimeout(300_000)
    if (!process.env.DEPLOY_BUILT || !existsSync(join(DIST, 'asset-dirs.json'))) {
      execFileSync('npm', ['run', 'build:deploy'], { cwd: ROOT, stdio: 'ignore' })
    }
    server = await startDeployServer(DIST, PORT)
    browser = browserName === 'webkit'
      ? await webkit.launch()
      : await chromium.launch({ args: [...GL_FLAGS, `--ignore-certificate-errors-spki-list=${server.spki}`] })
    context = await browser.newContext({ viewport: { width: 960, height: 540 }, ignoreHTTPSErrors: true })
    await context.route('**/api/**', (r) => r.fulfill({ status: 503, body: '{}' }))
    page = await context.newPage()
    await page.addInitScript(() => {
      const log = window.__lifecycle = []
      document.addEventListener('visibilitychange', () => log.push(`visibility:${document.visibilityState}`))
      for (const ev of ['blur', 'focus', 'resize']) window.addEventListener(ev, () => log.push(ev))
    })
    await page.goto(`https://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' })
    await page.locator('#title [data-title="play"]').click({ timeout: 120_000 })
    await page.waitForFunction(() => {
      const n = window.noa
      return !!window.game?.travel && n.getBlock(0, 135, 0) !== 0
        && n.ents.getPhysics(n.playerEntity).body.atRestY() < 0
    }, null, { timeout: 90_000, polling: 100 })
    await page.evaluate(() => window.__lifecycle.splice(0))
  })
  test.afterAll(async () => {
    await browser?.close()
    server?.close()
  })

  test('every POI by right-clicking its hub sign, straight after boot', async () => {
    test.setTimeout(240_000)
    for (const id of ['bilibili', ...POIS.map(p => p.id).filter(i => i !== 'bilibili'), 'bilibili']) {
      if (await page.evaluate(() => window.game.travel.currentPlace()) !== 'hub') {
        await command(page, '/hub')
        await arrivedAt(page, 'hub')
        await expectShown(page, `back at the hub before ${id}`)
      }
      await clickSign(page, id)
      await arrivedAt(page, id)
      await expectShown(page, `${id} by its sign`)
    }
  })

  test('every POI by /tp, back to back', async () => {
    test.setTimeout(180_000)
    for (const p of POIS) {
      await command(page, `/tp ${p.id}`)
      await arrivedAt(page, p.id)
      await expectShown(page, `/tp ${p.id}`)
    }
    await command(page, '/hub')
    await arrivedAt(page, 'hub')
    await expectShown(page, '/hub')
  })

  test('a creative flight ended with a double tap lands on a picture', async () => {
    test.setTimeout(120_000)
    await page.evaluate(async () => {
      const a = window.game.authority
      await a.requestOp?.('diamond-pickaxe')
      await a.requestGamemode('creative')
    })
    for (const rise of [20, 50]) {
      await page.keyboard.press('Space'); await page.waitForTimeout(80); await page.keyboard.press('Space')
      const y0 = await page.evaluate(() => window.noa.ents.getPosition(window.noa.playerEntity)[1])
      await page.keyboard.down('Space')
      await page.waitForFunction((y) => window.noa.ents.getPosition(window.noa.playerEntity)[1] > y, y0 + rise,
        { timeout: 30_000, polling: 50 })
      await page.keyboard.up('Space')
      await page.keyboard.down('KeyW')
      await page.waitForTimeout(400)
      await page.keyboard.press('Space'); await page.waitForTimeout(80); await page.keyboard.press('Space')
      await page.waitForFunction(() => {
        const n = window.noa
        const f = window.game.flight
        return !f?.flying && n.ents.getPhysics(n.playerEntity).body.atRestY() < 0
      }, null, { timeout: 30_000, polling: 50 }).catch(async (error) => {
        const s = await page.evaluate(() => {
          const n = window.noa
          const f = window.game.flight
          return { flying: f?.flying ?? null, atRestY: n.ents.getPhysics(n.playerEntity).body.atRestY(),
            at: n.ents.getPosition(n.playerEntity).map((v) => +v.toFixed(2)) }
        })
        throw new Error(`the flight from ${rise} blocks up did not end on the ground: ${JSON.stringify(s)}`, { cause: error })
      })
      await page.keyboard.up('KeyW')
      expect(await page.evaluate(() => window.noa.ents.getPhysics(window.noa.playerEntity).body.atRestY()),
        'the flight did not end on the ground').toBeLessThan(0)
      await expectShown(page, `landing from ${rise} blocks up`)
    }
    await page.evaluate(() => window.game.authority.requestGamemode('survival'))
  })

  test('fail-safes: a NaN camera and an orphaned fade are repaired and reported', async () => {
    const before = await page.evaluate(() => window.game.renderWatchdog.repairs().length)
    await page.evaluate(() => {
      const c = window.noa.rendering.camera
      c.fov = NaN
      window.noa.camera.heading = NaN
    })
    await expectShown(page, 'after a NaN camera')
    await page.evaluate(() => { document.getElementById('travel-fade').style.opacity = '1' })
    await page.waitForFunction(() => document.getElementById('travel-fade').style.opacity === '0',
      null, { timeout: 5000 })
    await expectShown(page, 'after an orphaned fade')
    const repairs = await page.evaluate(() => window.game.renderWatchdog.repairs())
    const what = repairs.slice(before).map(r => r.what).join(' | ')
    expect(what).toMatch(/fov/)
    expect(what).toMatch(/heading or pitch/)
    expect(what).toMatch(/travel fade/)
  })
})
