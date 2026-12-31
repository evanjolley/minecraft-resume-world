// No 404s in the shipped build. Other specs run vite dev over public/ (often vanilla assets); production uses the free set under hashed /h/<hash>/ dirs.
// Builds with npm run build:deploy, serves via test/helpers/deployServer.js (/api answers 503), drives a full session, then HEADs every URL the game can build from its tables.
// Chromium only (SPKI pinned for a valid cert). DEPLOY_BUILT=1 reuses dist/.
import { test, expect, chromium, devices } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDeployServer } from './helpers/deployServer.js'
import { GL_FLAGS } from './helpers/launch.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const PORT = (Number(process.env.WORLD_PORT) || 5173) + 2

// Deliberate misses only: the cape (--no-cape, docs/DEPLOYMENT.md) and /api/* (503, read as offline).
const ALLOWED = [
  /\/skins\/evan-cape\.png$/,
  /^https:\/\/127\.0\.0\.1:\d+\/api\//,
]
const allowed = (url) => ALLOWED.some((r) => r.test(url))

const sse = (ev, d) => `event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`

function record(page, bad) {
  page.on('response', (r) => {
    if (r.status() >= 400 && !allowed(r.url())) bad.add(`${r.status()} ${r.url()}`)
  })
  page.on('requestfailed', (r) => {
    if (/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) return
    if (!allowed(r.url())) bad.add(`failed ${r.url()} (${r.failure()?.errorText})`)
  })
}

async function booted(page) {
  await page.waitForFunction(() => !!(window.noa && window.game), null, { timeout: 60_000, polling: 100 })
  await page.waitForFunction(() => {
    const n = window.noa
    return n.getBlock(0, 135, 0) !== 0 && n.ents.getPhysics(n.playerEntity).body.atRestY() < 0
  }, null, { timeout: 60_000, polling: 100 })
}

const idle = (page) => page.waitForFunction(() => {
  const w = window.noa.world
  return ['_chunksToRequest', '_chunksPending', '_chunksToMesh', '_chunksToMeshFirst']
    .every((q) => (w[q]?.count?.() ?? 0) === 0)
}, null, { timeout: 60_000, polling: 100 })

const frames = (page, n) => page.evaluate((c) => new Promise((res) => {
  let left = c
  const step = () => (--left <= 0 ? res() : requestAnimationFrame(step))
  requestAnimationFrame(step)
}), n)

test.describe('the production build serves every file it asks for', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'launches its own Chromium')
  test.describe.configure({ mode: 'serial' })

  let server, browser
  test.beforeAll(async () => {
    test.setTimeout(240_000)
    if (!process.env.DEPLOY_BUILT || !existsSync(join(DIST, 'asset-dirs.json'))) {
      execFileSync('npm', ['run', 'build:deploy'], { cwd: ROOT, stdio: 'ignore' })
    }
    server = await startDeployServer(DIST, PORT)
    browser = await chromium.launch({ args: [...GL_FLAGS, `--ignore-certificate-errors-spki-list=${server.spki}`] })
  })
  test.afterAll(async () => {
    await browser?.close()
    server?.close()
  })

  test('a desktop session: boot, every POI, the archive, every screen and effect, AI Evan', async () => {
    test.setTimeout(420_000)
    const bad = new Set()
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const page = await context.newPage()
    record(page, bad)
    await page.route('**/api/evan', (route) => route.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: sse('text', { text: 'Hey, welcome in.' })
        + sse('reply', { content: [{ type: 'text', text: 'Hey, welcome in.' }], stop_reason: 'end_turn' }),
    }))

    await page.goto(`https://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' })
    await page.locator('#title [data-title="play"]').click({ timeout: 120_000 })
    await booted(page)
    await idle(page)
    await frames(page, 30)

    await page.evaluate(async () => {
      const a = window.game.authority
      await a.requestOp('diamond-pickaxe')
      await a.requestGamemode('survival')
    })


    await page.evaluate(() => {
      const { noa, game } = window
      noa.setBlock(game.ids.chest, 3, 200, 0)
      game.inventory.screen.openChestAt([3, 200, 0])
    })
    await frames(page, 10)
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.game.authority.requestGamemode('creative'))
    await page.keyboard.press('KeyE')
    await frames(page, 10)
    const tabs = await page.locator('.creative-tab, [data-tab]').count()
    for (let i = 0; i < tabs; i++) {
      await page.locator('.creative-tab, [data-tab]').nth(i).click({ force: true }).catch(() => {})
      await frames(page, 4)
    }
    await page.keyboard.press('Escape')

    await page.evaluate(() => {
      const { noa, game } = window
      noa.setBlock(game.ids.oak_sign, 7, 200, 0)
      game.signScreen.open(7, 200, 0)
    })
    await frames(page, 10)
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.game.menu.open())
    await frames(page, 10)
    await page.evaluate(() => window.game.menu.openOptions?.())
    await frames(page, 10)
    await page.evaluate(() => window.game.menu.close())
    await page.keyboard.press('F3')
    await frames(page, 10)
    await page.keyboard.press('F3')

    await page.evaluate(() => {
      const [x, y, z] = window.noa.ents.getPosition(window.noa.playerEntity)
      for (const k of ['cow', 'pig', 'sheep', 'chicken']) window.game.mobs.summon(k, x + 3, y, z + 3)
    })
    await frames(page, 30)

    await page.evaluate(async () => {
      const g = window.game
      g.useBrain('evan')
      g.aiEvan._setTalking(true)
      g.aiEvan.hear('hi Evan')
      const end = Date.now() + 15_000
      while (g.aiEvan.session.busy && Date.now() < end) await new Promise((r) => setTimeout(r, 50))
      g.aiEvan._setTalking(false)
    })

    const pois = await page.evaluate(() => window.game.dimensions.list?.() ?? null)
    const worlds = (pois ?? []).filter((n) => n.startsWith?.('poi:'))
    for (const w of [...new Set([...worlds, 'poi:omaha', 'poi:harvard', 'poi:bilibili', 'poi:nologo-ny',
      'poi:patronus-sf', 'poi:the-climb', 'overworld'])]) {
      const res = await page.evaluate((n) => window.game.dimensions.enter(n), w)
      if (!res.ok && !/^Already in/.test(res.error ?? '')) bad.add(`enter ${w}: ${res.error}`)
      await idle(page)
      await frames(page, 20)
    }

    // HEADs go through the page's fetch so the hashed prefix is the bundle's own.
    const probed = await page.evaluate(async () => {
      const dirs = await (await fetch('/asset-dirs.json')).json()
      const urls = new Set()
      const manifest = await (await fetch(`${dirs.sounds}/manifest.json`)).json()
      const grab = (n) => urls.add(`${dirs.sounds}/${n}.ogg`)
      for (const [group, sets] of Object.entries(manifest.groups)) {
        for (const [set, count] of Object.entries(sets)) for (let i = 1; i <= count; i++) grab(`${set}/${group}${i}`)
      }
      for (const paths of Object.values(manifest.sets ?? {})) paths.forEach(grab)
      const misses = []
      await Promise.all([...urls].map(async (u) => {
        const r = await fetch(u, { method: 'HEAD' })
        if (!r.ok) misses.push(`${r.status} ${u}`)
      }))
      return { count: urls.size, misses }
    })
    for (const m of probed.misses) bad.add(`probe ${m}`)
    expect(probed.count).toBeGreaterThan(0)

    await context.close()
    expect([...bad].sort()).toEqual([])
  })

  test('the touch profile boots and draws its controls with nothing missing', async () => {
    test.setTimeout(180_000)
    const bad = new Set()
    const context = await browser.newContext({ ...devices['Pixel 7 landscape'], deviceScaleFactor: 1 })
    const page = await context.newPage()
    record(page, bad)
    await page.goto(`https://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' })
    await page.locator('#title [data-title="play"]').tap({ timeout: 120_000 })
    await booted(page)
    await page.waitForFunction(() => !!window.game.touch, null, { timeout: 30_000 })
    await idle(page)
    await frames(page, 30)
    await context.close()
    expect([...bad].sort()).toEqual([])
  })
})
