/*
 * Phone screenshots for a person to look at: Pixel 7 (Chromium) and
 * iPhone 15 (WebKit), landscape, at the device's own pixel ratio, on the real
 * GPU. Written to docs/mobile/<phone>-<scene>.png at CSS pixel size (the
 * device-pixel shots were 31 MB for the set, in a public repo).
 *
 *   SHOTS=1 NO_GL_FLAGS=1 WORLD_PORT=5255 npx playwright test \
 *     -c test/playwright.config.js test/154-mobile-shots.spec.js
 *
 * Scenes: the hub, each POI on arrival, chat open with the keyboard up, the
 * inventory, creative, a chest, pause and the touch settings.
 *
 * THE KEYBOARD. A headless browser has none, so the page's visualViewport
 * is swapped for one the test shrinks (test/151 does the same), and a grey
 * block is painted where the keyboard would sit, so the picture shows what
 * stays visible above it.
 */
import { test, devices } from '@playwright/test'
import { mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { BOOT_URL, OP_PASSPHRASE, waitForWorld, waitTicks, waitFrames } from './helpers/world.js'
import { POIS } from '../src/poi.js'

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'mobile')
const PHONE = { chromium: ['pixel7', devices['Pixel 7 landscape']], webkit: ['iphone15', devices['iPhone 15 landscape']] }

const fakeViewport = () => {
  const vv = new EventTarget()
  let h = null
  Object.defineProperties(vv, {
    width: { get: () => window.innerWidth },
    height: { get: () => h ?? window.innerHeight },
    offsetTop: { get: () => 0 }, offsetLeft: { get: () => 0 }, scale: { get: () => 1 },
  })
  vv.setKeyboard = (px) => { h = px ? window.innerHeight - px : null; vv.dispatchEvent(new Event('resize')) }
  Object.defineProperty(window, 'visualViewport', { get: () => vv, configurable: true })
}

test.setTimeout(300_000)

test('phone screenshots', async ({ browser, browserName }) => {
  const [name, dev] = PHONE[browserName] ?? []
  test.skip(!dev, 'touch emulation is chromium and webkit only')
  mkdirSync(OUT, { recursive: true })
  const ctx = await browser.newContext({ ...dev })
  const page = await ctx.newPage()
  await page.addInitScript(fakeViewport)
  await page.routeWebSocket(/^wss?:\/\/localhost:\d+\//, () => {})
  await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
  await waitForWorld(page)
  await page.waitForFunction(() => !!window.game.touch, null, { timeout: 15_000 })
  await page.waitForFunction(() => window.game.chunkBudget.backlog() === 0, null, { timeout: 60_000, polling: 200 })
  await waitTicks(page, 20)

  const shot = async (scene) => {
    await waitFrames(page, 3)
    await page.screenshot({ path: join(OUT, `${name}-${scene}.png`), scale: 'css' })
  }
  const tap = async (sel) => {
    const b = await page.locator(sel).first().boundingBox()
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    await waitFrames(page, 3)
  }
  const reset = () => page.evaluate(() => {
    const g = window.game
    g.chat.close(); g.inventoryScreen.setOpen(false); g.menu.close()
    document.getElementById('touch-settings')?.remove()
  })

  await shot('hub')
  for (const poi of POIS) {
    await page.evaluate(async (id) => { await window.game.travel.teleportToPoi(id) }, poi.id)
    await page.waitForFunction(() => window.game.chunkBudget.backlog() === 0, null, { timeout: 60_000, polling: 200 })
    await waitTicks(page, 10)
    await shot(`poi-${poi.id}`)
  }
  await page.evaluate(async () => { await window.game.travel.teleportToHub() })
  await waitTicks(page, 10)

  // Chat with the keyboard up: about half a landscape phone.
  await tap('#m-top .m-chat')
  await page.keyboard.type('/he')
  const kb = Math.round(page.viewportSize().height * 0.5)
  await page.evaluate((px) => {
    window.visualViewport.setKeyboard(px)
    const k = document.createElement('div')
    k.id = 'fake-keyboard'
    k.style.cssText = `position:fixed;left:0;right:0;bottom:0;height:${px}px;background:#3a3a3c;z-index:9999;display:grid;place-items:center;color:#aaa;font:14px sans-serif`
    k.textContent = 'keyboard'
    document.body.appendChild(k)
  }, kb)
  await shot('chat-keyboard')
  await page.evaluate(() => { window.visualViewport.setKeyboard(0); document.getElementById('fake-keyboard')?.remove() })
  await reset()

  await tap('#m-inv')
  await shot('inventory')
  await reset()

  await page.evaluate(async (pass) => {
    await window.game.authority.requestOp(pass)
    await window.game.authority.requestGamemode('creative')
  }, OP_PASSPHRASE)
  await tap('#m-inv')
  await shot('creative')
  await reset()

  // A chest straight ahead at eye height, opened by a tap at the screen centre.
  await page.evaluate(async () => { await window.game.authority.requestGamemode('survival') })
  const at = await page.evaluate(() => {
    const noa = window.noa
    noa.camera.pitch = 0
    const p = noa.ents.getPosition(noa.playerEntity), h = noa.camera.heading
    const x = Math.floor(p[0] + Math.sin(h) * 2), y = Math.floor(p[1]) + 1, z = Math.floor(p[2] + Math.cos(h) * 2)
    noa.setBlock(window.game.ids.chest, x, y, z)
    return [x, y, z]
  })
  await waitTicks(page, 3)
  const vp = page.viewportSize()
  await page.touchscreen.tap(vp.width / 2, vp.height / 2)
  await page.waitForFunction(() => window.game.inventoryScreen.current() === 'chest', null, { timeout: 5000 }).catch(() => {})
  await shot('chest')
  await reset()
  await page.evaluate(([x, y, z]) => window.noa.setBlock(0, x, y, z), at)

  await tap('#m-top .m-pause')
  await shot('pause')
  await tap('#touch-settings-open')
  await shot('touch-settings')
  await reset()
  await ctx.close()
})
