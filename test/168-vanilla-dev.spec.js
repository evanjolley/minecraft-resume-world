/*
 * THE DEPLOYED BUILD, WITH AND WITHOUT EVAN'S DEV COOKIE.
 *
 * Serves dist/ the way production does (test/helpers/deployServer.js) with
 * the real worker/dev/vanilla.js in front of /v/* and /api/dev/*, as
 * wrangler.toml's run_worker_first does. Then:
 *
 *   a visitor     boots on the free set, never touches /v/, and gets a bare
 *                 404 for the vanilla manifest
 *   Evan          opens an unlock link, presses Unlock, and the same page
 *                 boots with every texture/sound directory answered from /v/
 *
 * Which set loaded is read from textures/.source through the page, the same
 * file F3 reads, so the service worker's rewrite is what is being tested.
 *
 * Skips when dist/ has no vanilla set (no local Minecraft install).
 * DEPLOY_BUILT=1 reuses dist/ as 160 does.
 */
import { test, expect, chromium } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, dirname, extname, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDeployServer } from './helpers/deployServer.js'
import { GL_FLAGS } from './helpers/launch.js'
import { routeDev, mintUnlockToken } from '../worker/dev/vanilla.js'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const DIST = join(ROOT, 'dist')
const PORT = (Number(process.env.WORLD_PORT) || 5173) + 3
const ADMIN = 'admin-token-for-the-166-spec-at-least-32-chars'
const TYPES = { '.png': 'image/png', '.ogg': 'audio/ogg', '.json': 'application/json' }

test.describe('vanilla assets only for the dev cookie', () => {
  test.skip(({ browserName }) => browserName !== 'chromium', 'launches its own Chromium')
  test.describe.configure({ mode: 'serial' })

  let server, browser
  const vanillaHits = []
  const env = {
    ADMIN_TOKEN: ADMIN,
    SESSION_SECRET: 'session-secret-for-the-166-spec-32-chars!',
    ASSETS: {
      fetch: async (req) => {
        const path = decodeURIComponent(new URL(req.url).pathname)
        const file = normalize(join(DIST, path))
        if (!file.startsWith(DIST) || !existsSync(file)) return new Response(null, { status: 404 })
        return new Response(readFileSync(file), { headers: { 'content-type': TYPES[extname(file)] ?? 'text/plain' } })
      },
    },
  }

  test.beforeAll(async () => {
    test.setTimeout(240_000)
    if (!process.env.DEPLOY_BUILT || !existsSync(join(DIST, 'asset-dirs.json'))) {
      execFileSync('npm', ['run', 'build:deploy'], { cwd: ROOT, stdio: 'ignore' })
    }
    test.skip(!existsSync(join(DIST, 'v', 'vanilla-dirs.json')), 'no vanilla set in dist/ (no local Minecraft install)')
    server = await startDeployServer(DIST, PORT, {
      intercept: async (request) => {
        const res = await routeDev(request, env, { waitUntil() {} })
        if (res?.status === 200 && new URL(request.url).pathname.startsWith('/v/')) vanillaHits.push(new URL(request.url).pathname)
        return res
      },
    })
    browser = await chromium.launch({ args: [...GL_FLAGS, `--ignore-certificate-errors-spki-list=${server.spki}`] })
  })
  test.afterAll(async () => {
    await browser?.close()
    server?.close()
  })

  const textureSource = (page) => page.evaluate(async () => {
    const dirs = await (await fetch('/asset-dirs.json')).json()
    return (await (await fetch(`${dirs.textures}/.source`)).text()).trim()
  })
  const soundSource = (page) => page.evaluate(async () => {
    const dirs = await (await fetch('/asset-dirs.json')).json()
    return (await (await fetch(`${dirs.sounds}/.source`)).text()).trim()
  })

  test('a visitor gets the free set and a bare 404 from /v/', async () => {
    test.setTimeout(180_000)
    vanillaHits.length = 0
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const page = await context.newPage()
    await page.goto(`https://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => !!(window.noa && window.game), null, { timeout: 120_000, polling: 200 })
    expect(await textureSource(page)).toBe('refi')
    expect(await soundSource(page)).toBe('free')
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false)
    const probe = await page.evaluate(async () => {
      const r = await fetch('/v/vanilla-dirs.json')
      return { status: r.status, body: await r.text() }
    })
    expect(probe).toEqual({ status: 404, body: '' })
    expect(vanillaHits).toEqual([])
    await context.close()
  })

  test('Evan unlocks, boots on vanilla, and locks again', async () => {
    test.setTimeout(240_000)
    vanillaHits.length = 0
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
    const page = await context.newPage()
    await page.goto(`https://127.0.0.1:${PORT}/api/dev/unlock?t=${await mintUnlockToken(ADMIN)}`)
    await page.getByRole('button', { name: 'Unlock' }).click()
    await page.waitForURL(`https://127.0.0.1:${PORT}/`)
    const names = (await context.cookies()).map((c) => c.name).sort()
    expect(names).toEqual(['wv', 'wv_on'])
    expect((await context.cookies()).find((c) => c.name === 'wv').httpOnly).toBe(true)

    // The first load installs the service worker and reloads once under it.
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60_000 })
    await page.waitForFunction(() => !!(window.noa && window.game), null, { timeout: 120_000, polling: 200 })
    expect(await textureSource(page)).toBe('vanilla')
    expect(await soundSource(page)).toBe('vanilla')
    // The engine's own requests went to /v/: the atlas pages and the HUD.
    expect(vanillaHits.some((p) => /^\/v\/[0-9a-f]{12}\/textures\/atlas\d+\.png$/.test(p))).toBe(true)
    expect(vanillaHits.some((p) => /^\/v\/[0-9a-f]{12}\/ui\//.test(p))).toBe(true)

    // Lock: cookies gone, and the next load unregisters the worker.
    await page.goto(`https://127.0.0.1:${PORT}/api/dev/lock`)
    expect((await context.cookies()).filter((c) => c.value)).toEqual([])
    await page.waitForFunction(async () => (await navigator.serviceWorker.getRegistrations()).length === 0, null, { timeout: 30_000 })
    await page.reload()
    await page.waitForFunction(() => !!(window.noa && window.game), null, { timeout: 120_000, polling: 200 })
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(false)
    expect(await textureSource(page)).toBe('refi')
    await context.close()
  })
})
