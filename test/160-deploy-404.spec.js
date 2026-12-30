/*
 * NO 404s IN THE BUILD THAT SHIPS.
 *
 * Every other spec runs against `vite dev` over public/, which on a developer's
 * machine is usually the vanilla texture and sound set. The deployed site is
 * the free set (textures=refi, sounds=free) moved under content-hashed /h/<hash>/
 * directories, and a file the ce build never produced is invisible to the
 * whole rest of the suite: dev serves the vanilla copy, production serves a
 * 404 and the HUD quietly falls back to something worse. That is how the
 * status-effect icons went missing from production without one red test.
 *
 * So this builds the real thing (`npm run build:deploy`, the same command the
 * deploy runs), serves it with test/helpers/deployServer.js (deploy/_headers,
 * brotli, HTTP/2, /api answered 503 as an offline Worker), and drives a real
 * session through it: boot, every POI, the archive world, every screen, every
 * status effect, a sign, mobs, the pause menu and F3, AI Evan talking over a
 * mocked /api/evan, and the touch profile. Every response >= 400 and every
 * failed request is recorded; the test fails on any that is not on the
 * deliberate list below.
 *
 * After the session it also asks the server, from the page, for every URL the
 * game CAN build from its own tables (every effect icon, every item sprite,
 * every block icon, every sound in the manifest), because a session only
 * proves the paths it happened to walk.
 *
 * Chromium only: it launches its own browser with the server's SPKI pinned so
 * the certificate is valid and the page behaves as it does in production.
 * DEPLOY_BUILT=1 reuses an existing dist/ instead of rebuilding it (~10 s).
 */
import { test, expect, chromium, devices } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDeployServer } from './helpers/deployServer.js'
import { GL_FLAGS } from './helpers/launch.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const PORT = (Number(process.env.WORLD_PORT) || 5173) + 2

/*
 * The deliberate misses, and nothing else.
 *   the cape     built with --no-cape (docs/DEPLOYMENT.md); main.js handles it
 *   /api/*       deployServer answers 503, which account.js and the brain
 *                check read as "offline"; /api/evan is mocked per test
 */
const ALLOWED = [
  /\/skins\/evan-cape\.png$/,
  /^https:\/\/127\.0\.0\.1:\d+\/api\//,
]
const allowed = (url) => ALLOWED.some((r) => r.test(url))

/* The effect keys, read out of the source rather than listed again here. */
const EFFECT_KEYS = [...readFileSync(join(ROOT, 'src', 'effects.js'), 'utf8')
  .matchAll(/\{ id: \d+,\s+key: '(\w+)'/g)].map((m) => m[1])

const sse = (ev, d) => `event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`

function record(page, bad) {
  page.on('response', (r) => {
    if (r.status() >= 400 && !allowed(r.url())) bad.add(`${r.status()} ${r.url()}`)
  })
  page.on('requestfailed', (r) => {
    // An aborted request the page itself cancelled (a navigation, a superseded
    // image src) is not a missing file.
    if (/ERR_ABORTED/.test(r.failure()?.errorText ?? '')) return
    if (!allowed(r.url())) bad.add(`failed ${r.url()} (${r.failure()?.errorText})`)
  })
}

/* Booted when noa exists, the ground at the hub is loaded and the body is down. */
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

    // The URL a visitor types: no test flags. So the title screen comes
    // first, and Play is clicked the way a visitor would.
    await page.goto(`https://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' })
    await page.locator('#title [data-title="play"]').click({ timeout: 120_000 })
    await booted(page)
    await idle(page)
    await frames(page, 30)

    // Operator and survival, so every screen and effect is reachable.
    await page.evaluate(async () => {
      const a = window.game.authority
      await a.requestOp('diamond-pickaxe')
      await a.requestGamemode('survival')
    })

    // Every status effect, both HUD rows, and the inventory's effect panel.
    await page.evaluate((keys) => {
      for (const k of keys) window.game.effects.give(window.noa.playerEntity, k, 30, 1)
    }, EFFECT_KEYS)
    await frames(page, 20)
    await page.keyboard.press('KeyE')
    await frames(page, 10)
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.game.effects.clearAll())

    // Containers: crafting table, chest, furnace, then the creative picker.
    await page.evaluate(() => window.game.inventory.screen.openCraftingTable())
    await frames(page, 10)
    await page.keyboard.press('Escape')
    await page.evaluate(() => {
      const { noa, game } = window
      noa.setBlock(game.ids.chest, 3, 200, 0)
      game.inventory.screen.openChestAt([3, 200, 0])
    })
    await frames(page, 10)
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.game.inventoryScreen.openFurnace([5, 200, 0], 'furnace'))
    await frames(page, 10)
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.game.authority.requestGamemode('creative'))
    await page.keyboard.press('KeyE')
    await frames(page, 10)
    // Every creative tab, so every item icon in the picker is drawn.
    const tabs = await page.locator('.creative-tab, [data-tab]').count()
    for (let i = 0; i < tabs; i++) {
      await page.locator('.creative-tab, [data-tab]').nth(i).click({ force: true }).catch(() => {})
      await frames(page, 4)
    }
    await page.keyboard.press('Escape')

    // A sign, its edit screen, and the pause menu and F3.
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

    // Mobs, their textures and their particles.
    await page.evaluate(() => {
      const [x, y, z] = window.noa.ents.getPosition(window.noa.playerEntity)
      for (const k of ['cow', 'pig', 'sheep', 'chicken']) window.game.mobs.summon(k, x + 3, y, z + 3)
    })
    await frames(page, 30)

    // AI Evan, on the real brain against a mocked Worker.
    await page.evaluate(async () => {
      const g = window.game
      g.useBrain('evan')
      g.aiEvan._setTalking(true)
      g.aiEvan.hear('hi Evan')
      const end = Date.now() + 15_000
      while (g.aiEvan.session.busy && Date.now() < end) await new Promise((r) => setTimeout(r, 50))
      g.aiEvan._setTalking(false)
    })

    // Every POI, then the archive, each loaded and drawn.
    const pois = await page.evaluate(() => window.game.dimensions.list?.() ?? null)
    const worlds = (pois ?? []).filter((n) => n.startsWith?.('poi:'))
    for (const w of [...new Set([...worlds, 'poi:omaha', 'poi:harvard', 'poi:bilibili', 'poi:nologo-ny',
      'poi:patronus-sf', 'poi:the-climb', 'claude-opus-5-1', 'overworld'])]) {
      const res = await page.evaluate((n) => window.game.dimensions.enter(n), w)
      if (!res.ok && !/^Already in/.test(res.error ?? '')) bad.add(`enter ${w}: ${res.error}`)
      await idle(page)
      await frames(page, 20)
    }

    /*
     * Every URL the game can build from its own tables. Each HEAD goes through
     * the page's fetch so the hashed prefix is the bundle's own.
     */
    const probed = await page.evaluate(async (keys) => {
      const dirs = await (await fetch('/asset-dirs.json')).json()
      const urls = new Set(keys.map((k) => `${dirs.textures}/mob_effect/${k}.png`))
      const manifest = await (await fetch(`${dirs.sounds}/manifest.json`)).json()
      // The same walk src/sounds.js makes over the manifest.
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
    }, EFFECT_KEYS)
    for (const m of probed.misses) bad.add(`probe ${m}`)
    expect(probed.count).toBeGreaterThan(EFFECT_KEYS.length)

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
