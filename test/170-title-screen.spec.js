/*
 * THE TITLE SCREEN (src/titleScreen.js), against Java Edition 1.21's.
 *
 * Every other spec boots with `?play` and never sees it; this one boots the
 * URL a visitor types. The expected rectangles are Java's TitleScreen numbers
 * written out by hand at GUI scale 2, not read back from titleLayout(), so a
 * wrong layout function cannot agree with itself.
 */
import { test, expect, devices } from '@playwright/test'

const URL = '/?brain=stub&typing=off'

async function bootTitle(page) {
  await page.routeWebSocket(/^wss?:\/\/localhost:\d+\//, () => {})
  await page.goto(URL, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.game?.title
    && document.getElementById('loading')?.classList.contains('hidden'), null, { timeout: 90_000, polling: 100 })
  await page.evaluate(() => window.game.title.logoReady)
}

const box = (page, sel) => page.locator(sel).evaluate((e) => {
  const r = e.getBoundingClientRect()
  return [r.left, r.top, r.width, r.height].map(Math.round)
})

/* Java 1.21 TitleScreen at GUI scale 2, in GUI px: [x, y, w, h]. */
function java(w, h) {
  const cx = Math.floor(w / 2), top = Math.floor(h / 4) + 48, last = top + 84
  return {
    play: [cx - 100, top, 200, 20], about: [cx - 100, top + 24, 200, 20], projects: [cx - 100, top + 48, 200, 20],
    contact: [cx - 124, last, 20, 20], options: [cx - 100, last, 98, 20],
    privacy: [cx + 2, last, 98, 20], credits: [cx + 104, last, 20, 20],
  }
}

test.describe('title screen, desktop', () => {
  test.describe.configure({ mode: 'serial' })
  let page
  test.beforeAll(async ({ browser }) => {
    page = await browser.newPage({ viewport: { width: 854, height: 480 } })
    await bootTitle(page)
  })
  test.afterAll(async () => page?.close())

  for (const [W, H] of [[854, 480], [1920, 1080]]) {
    test(`buttons sit in Java's slots at GUI scale 2, ${W}x${H}`, async () => {
      await page.setViewportSize({ width: W, height: H })
      await page.waitForFunction(([w]) => window.innerWidth === w, [W])
      await expect.poll(() => page.evaluate(() => window.game.title.scale)).toBe(2)
      const want = java(W / 2, H / 2)
      for (const [k, r] of Object.entries(want)) {
        await expect.poll(() => box(page, `#title [data-title="${k}"]`), k).toEqual(r.map((v) => v * 2))
      }
      // The wordmark is centred on Java's 256-wide logo box at y 30.
      const [lx, ly, lw] = await box(page, '#title-logo')
      expect(ly).toBe(60)
      expect(Math.abs(lx + lw / 2 - W / 2)).toBeLessThanOrEqual(2)
      // Version bottom-left at (2, h - 10); the other line flush right.
      const [vx, vy] = await box(page, '#title-version')
      expect([vx, vy]).toEqual([4, H - 20])
      const [cx, , cw] = await box(page, '#title-copyright')
      expect(cx + cw).toBe(W - 4)
      // The splash: yellow, tilted, anchored at (w/2 + 123, 69).
      const s = await page.locator('#title-splash').evaluate((e) => ({
        left: parseFloat(e.style.left), top: parseFloat(e.style.top),
        color: getComputedStyle(e.firstChild).color, text: e.textContent,
      }))
      expect([s.left, s.top]).toEqual([(Math.floor(W / 4) + 123) * 2, 138])
      expect(s.color).toBe('rgb(255, 255, 0)')
      expect(s.text.length).toBeGreaterThan(0)
    })
  }

  test('the HUD is hidden and input is locked behind the title', async () => {
    await page.setViewportSize({ width: 854, height: 480 })
    expect(await page.evaluate(() => ({
      open: window.game.title.isOpen, lock: window.game.inputLock.anyScreenOpen(),
      hud: getComputedStyle(document.getElementById('hud')).visibility,
    }))).toEqual({ open: true, lock: true, hud: 'hidden' })
  })

  test('keyboard: Tab walks Java\'s order, arrows step, Enter opens, Escape returns', async () => {
    await page.locator('#title').focus()
    const order = []
    for (let i = 0; i < 7; i++) {
      await page.keyboard.press('Tab')
      order.push(await page.evaluate(() => document.activeElement?.dataset.title))
    }
    expect(order).toEqual(['play', 'about', 'projects', 'contact', 'options', 'privacy', 'credits'])
    await page.keyboard.press('ArrowDown')
    expect(await page.evaluate(() => document.activeElement?.dataset.title)).toBe('play')
    await page.keyboard.press('ArrowDown')
    expect(await page.evaluate(() => document.activeElement?.dataset.title)).toBe('about')
    await page.keyboard.press('Enter')
    await expect(page.locator('#title-panel')).toBeVisible()
    expect(await page.evaluate(() => window.game.title.panel)).toBe('about')
    await page.keyboard.press('Escape')
    await expect(page.locator('#title-panel')).toBeHidden()
    expect(await page.evaluate(() => document.activeElement?.dataset.title)).toBe('about')
  })

  for (const key of ['about', 'projects', 'contact', 'credits']) {
    test(`${key} opens its screen and Done comes back`, async () => {
      await page.click(`#title [data-title="${key}"]`)
      await expect(page.locator('#title-panel')).toBeVisible()
      await expect(page.locator('#title-panel h1')).not.toBeEmpty()
      expect(await page.locator('#title-panel .tp-body p').count()).toBeGreaterThan(0)
      await page.click('#title-panel .mc-button:text("Done")')
      await expect(page.locator('#title-panel')).toBeHidden()
      expect(await page.evaluate(() => window.game.title.isOpen)).toBe(true)
    })
  }

  for (const [key, screen] of [['options', 'options'], ['privacy', 'privacy']]) {
    test(`${key} opens the in-game ${screen} screen and Done comes back to the title`, async () => {
      await page.click(`#title [data-title="${key}"]`)
      await expect(page.locator('#options')).toBeVisible()
      expect(await page.locator('#options').getAttribute('data-screen')).toBe(screen)
      await page.click('#options .opt-footer .mc-button:text("Done")')
      await expect(page.locator('#options')).toBeHidden()
      expect(await page.evaluate(() => ({ title: window.game.title.isOpen, menu: window.game.menu.isOpen })))
        .toEqual({ title: true, menu: false })
    })
  }

  test('Play enters the world, and Save and Quit to Title comes back', async () => {
    await page.click('#title [data-title="play"]')
    await expect(page.locator('#title')).toBeHidden()
    expect(await page.evaluate(() => ({
      lock: window.game.inputLock.anyScreenOpen(), cls: document.body.classList.contains('title-open'),
      hud: getComputedStyle(document.getElementById('hud')).visibility,
    }))).toEqual({ lock: false, cls: false, hud: 'visible' })
    await page.evaluate(() => window.game.menu.open())
    await page.click('#pause-buttons .mc-button:text("Save and Quit to Title")')
    await expect(page.locator('#title')).toBeVisible()
    expect(await page.evaluate(() => window.game.menu.isOpen)).toBe(false)
    await page.click('#title [data-title="play"]')
    await expect(page.locator('#title')).toBeHidden()
  })
})

/* Phones: Pixel 7 on Chromium, iPhone 15 on WebKit, as test/151 pairs them. */
const PHONES = { chromium: 'Pixel 7', webkit: 'iPhone 15' }

test.describe('title screen, phones', () => {
  test.describe.configure({ mode: 'serial' })
  let context, page, name
  test.beforeAll(async ({ browser, browserName }) => {
    name = PHONES[browserName]
    context = await browser.newContext({ ...devices[name], deviceScaleFactor: 1 })
    page = await context.newPage()
    await bootTitle(page)
  })
  test.afterAll(async () => context?.close())

  test('portrait shows the animated rotate prompt', async () => {
    await expect(page.locator('#m-rotate')).toBeVisible()
    await expect(page.locator('#m-rotate svg .m-rot-phone')).toHaveCount(1)
    await expect(page.locator('#m-rotate p')).toHaveText('Rotate your phone to play')
    const anim = await page.locator('#m-rotate .m-rot-phone').evaluate((e) => getComputedStyle(e).animationName)
    expect(anim).toBe('m-turn')
  })

  test('landscape shows the title, whole, at GUI scale 2', async () => {
    const vp = devices[`${name} landscape`].viewport
    await page.setViewportSize(vp)
    await expect(page.locator('#m-rotate')).toBeHidden()
    await expect(page.locator('#title')).toBeVisible()
    await expect.poll(() => page.evaluate(() => window.game.title.scale)).toBe(2)
    for (const k of ['play', 'about', 'projects', 'contact', 'options', 'privacy', 'credits']) {
      const [x, y, w, h] = await box(page, `#title [data-title="${k}"]`)
      expect(x >= 0 && y >= 0 && x + w <= vp.width && y + h <= vp.height, k).toBe(true)
    }
    // The splash must not sit on Play, even a long one.
    await page.evaluate(() => window.game.title.setSplash('Arsenal, Huskers, Chiefs, Warriors!'))
    const s = await page.locator('#title-splash span').boundingBox()
    const p = await page.locator('#title [data-title="play"]').boundingBox()
    expect(s.y + s.height <= p.y + 4 || s.x > p.x + p.width).toBe(true)
    // The bottom row stays above the corner lines.
    const row = await page.locator('#title [data-title="contact"]').boundingBox()
    const ver = await page.locator('#title-version').boundingBox()
    expect(row.y + row.height <= ver.y || ver.x + ver.width <= row.x).toBe(true)
  })

  test('tapping Play enters the world', async () => {
    const b = await page.locator('#title [data-title="play"]').boundingBox()
    await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2)
    await expect(page.locator('#title')).toBeHidden()
    expect(await page.evaluate(() => window.game.inputLock.anyScreenOpen())).toBe(false)
  })
})

/* The Credits panel's lines come from src/credits.js; test/181 checks every
 * line against the data files. Here: the panel carries them, with links. */
test('the Credits panel credits the free textures, sounds and photos', async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 854, height: 480 } })
  await bootTitle(page)
  await page.click('#title [data-title="credits"]')
  await expect(page.locator('#title-panel')).toBeVisible()
  const body = await page.locator('#title-panel .tp-body').innerText()
  expect(body).toContain('REFI Textures by MysticTempest, CC BY-SA 4.0, modified')
  expect(body).toContain('Pixel Perfection by XSSheep')
  expect(body).toContain('The texture atlas is offered under CC BY-SA 4.0')
  expect(body).not.toContain('TODO')
  const hrefs = await page.locator('#title-panel .tp-body a').evaluateAll((as) => as.map((a) => a.href))
  expect(hrefs).toContain('https://github.com/MysticTempest/REFI_Textures')
  expect(hrefs).toContain('https://github.com/Athemis/PixelPerfectionCE')
  // The building photos hung as paintings (paintings-src/credits.json).
  expect(body).toContain('Harvard Science Center photo by Ajay Suresh, CC BY 4.0')
  expect(hrefs).toContain('https://commons.wikimedia.org/wiki/File:McKesson_Plaza_2021.jpg')
  expect(body).toContain('Millard water tower photo by Dmartin969, public domain')
  expect(hrefs).toContain('https://commons.wikimedia.org/wiki/File:Millard_water_tower_cropped.jpg')
  await page.close()
})
