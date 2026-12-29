/*
 * Phones: the GUI layer (src/mobileUi.js). One emulated device per engine,
 * because each engine is one phone: WebKit is an iPhone, Chromium a Pixel.
 *
 *   npx playwright test -c test/playwright.config.js test/151-mobile-ui.spec.js
 *
 * Its own page, not the shared fixture's: the shared world is a 1280x720
 * desktop, and the whole question here is a different device. Serial in one
 * page per device, because booting under software GL is the expensive part.
 *
 * Two things a headless browser cannot do, and how this stands in for them:
 *   - safe-area insets are always 0 off a real notch, so the layout reads
 *     them through --sa-* variables (defaulting to env()) and these tests
 *     set notch-sized values;
 *   - there is no on-screen keyboard, so window.visualViewport is replaced
 *     before boot by one whose height the test controls, which is the only
 *     thing the page ever learns about a keyboard anyway.
 */
import { test as base, expect, devices } from '@playwright/test'
import { bootWorld, OP_PASSPHRASE } from './helpers/world.js'

const PHONES = {
  webkit: devices['iPhone 15 landscape'],
  chromium: devices['Pixel 7 landscape'],
}
// Notch-sized insets for a landscape phone: the cutout on one side, the
// home indicator along the bottom.
const INSETS = { top: 0, right: 47, bottom: 21, left: 47 }

/* A visualViewport the test can resize, installed before any page script. */
const fakeViewport = () => {
  const vv = new EventTarget()
  let h = null
  Object.defineProperties(vv, {
    width: { get: () => window.innerWidth },
    height: { get: () => h ?? window.innerHeight },
    offsetTop: { get: () => 0 },
    offsetLeft: { get: () => 0 },
    scale: { get: () => 1 },
  })
  vv.setKeyboard = (px) => { h = px ? window.innerHeight - px : null; vv.dispatchEvent(new Event('resize')) }
  Object.defineProperty(window, 'visualViewport', { get: () => vv, configurable: true })
}

/*
 * A finger, dispatched in the page. Playwright's touchscreen only taps, and
 * a held press is the gesture that matters most in an inventory, so touches
 * are built by hand here. These are untrusted events, which is fine for the
 * slot screens (they are the page's own listeners); BUTTONS are tapped with
 * page.touchscreen so their clicks are real.
 */
const touch = (page, sel, { hold = 0, dy = 0, nth = 0 } = {}) => page.evaluate(async ([s, holdMs, dyPx, n]) => {
  const el = [...document.querySelectorAll(s)].filter(e => e.getClientRects().length)[n]
  const r = el.getBoundingClientRect()
  const x = r.left + r.width / 2, y = r.top + r.height / 2
  const mk = (type, yy) => {
    // A plain Event carrying the touch lists: WebKit will not construct a
    // Touch from script, and the page reads nothing else off the event.
    const t = { identifier: 1, target: el, clientX: x, clientY: yy }
    const ev = new Event(type, { bubbles: true, cancelable: true })
    Object.defineProperties(ev, {
      changedTouches: { value: [t] }, touches: { value: type === 'touchend' ? [] : [t] },
    })
    el.dispatchEvent(ev)
  }
  mk('touchstart', y)
  if (dyPx) for (let i = 1; i <= 10; i++) { mk('touchmove', y + (dyPx * i) / 10); await new Promise(r => setTimeout(r, 10)) }
  if (holdMs) await new Promise(r => setTimeout(r, holdMs))
  mk('touchend', y + dyPx)
}, [sel, hold, dy, nth])

const tapEl = async (page, sel) => {
  // Two frames first: the phone layer fits screens in an animation frame
  // after they open, and a box read before that is where the button WAS.
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  const box = await page.locator(sel).first().boundingBox()
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
}

const test = base.extend({})
test.describe.configure({ mode: 'serial' })

let ctx, page
test.beforeAll(async ({ browser, browserName }) => {
  ctx = await browser.newContext({ ...PHONES[browserName], deviceScaleFactor: 1 })
  page = await ctx.newPage()
  await page.addInitScript(fakeViewport)
  await bootWorld(page)
  await page.evaluate((i) => {
    const s = document.documentElement.style
    for (const [k, v] of Object.entries(i)) s.setProperty(`--sa-${k}`, `${v}px`)
  }, INSETS)
})
test.afterAll(async () => { await ctx?.close() })

test.beforeEach(async () => {
  await page.evaluate(() => {
    const g = window.game
    g.chat.close(); g.signScreen.close?.(); g.inventoryScreen.setOpen(false); g.menu.close()
    g.inventory.carried = null; g.inventory.emitChange?.()
  })
})

test('the phone is on the touch layout at GUI scale 2', async () => {
  const s = await page.evaluate(() => ({
    touch: document.documentElement.classList.contains('touch'),
    scale: document.documentElement.dataset.guiScale,
    mobile: !!window.game.mobileUi,
  }))
  expect(s).toEqual({ touch: true, scale: '2', mobile: true })
})

test('the HUD and its buttons sit inside the safe area', async () => {
  const vp = page.viewportSize()
  const safe = { left: INSETS.left, right: vp.width - INSETS.right, top: INSETS.top, bottom: vp.height - INSETS.bottom }
  for (const sel of ['#hotbar', '#hearts', '#m-inv', '#m-top', '#chat']) {
    const b = await page.locator(sel).boundingBox()
    expect(b, sel).not.toBeNull()
    expect(b.x, `${sel} left`).toBeGreaterThanOrEqual(safe.left - 0.5)
    expect(b.x + b.width, `${sel} right`).toBeLessThanOrEqual(safe.right + 0.5)
    expect(b.y, `${sel} top`).toBeGreaterThanOrEqual(safe.top - 0.5)
    expect(b.y + b.height, `${sel} bottom`).toBeLessThanOrEqual(safe.bottom + 0.5)
  }
  // Pocket-sized: the hotbar is a real thumb target, not 182 CSS pixels.
  expect((await page.locator('#hotbar').boundingBox()).width).toBeGreaterThanOrEqual(300)
  // Touch targets are at least Apple's 44 points.
  for (const sel of ['#m-inv', '.m-pause', '.m-chat']) {
    const b = await page.locator(sel).boundingBox()
    expect(Math.min(b.width, b.height), sel).toBeGreaterThanOrEqual(44)
  }
})

test('tapping a hotbar slot selects it', async () => {
  const b = await page.locator('#hotbar').boundingBox()
  await page.touchscreen.tap(b.x + b.width * (1 + 20 * 6 + 10) / 182, b.y + b.height / 2)
  expect(await page.evaluate(() => window.game.inventory.selected)).toBe(6)
})

test('the first tap starts audio, and on Android goes fullscreen', async ({ browserName }) => {
  await tapEl(page, '#hotbar')
  await expect.poll(() => page.evaluate(() => window.game.sounds.state)).toBe('running')
  // iOS has no page fullscreen; Add to Home Screen is its version of it.
  if (browserName === 'chromium') {
    await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(true)
    // Out again, or the emulator cannot rotate the window later.
    await page.evaluate(() => document.exitFullscreen())
  }
})

test('chat opens from a tap and its input stays above the keyboard', async () => {
  await tapEl(page, '.m-chat')
  expect(await page.evaluate(() => window.game.chat.isOpen)).toBe(true)
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('chat-input')

  const vp = page.viewportSize()
  const KB = Math.round(vp.height * 0.5)
  await page.evaluate((kb) => window.visualViewport.setKeyboard(kb), KB)
  const bar = await page.locator('#chat-bar').boundingBox()
  expect(bar.y + bar.height).toBeLessThanOrEqual(vp.height - KB + 0.5)
  expect(bar.y).toBeGreaterThan(0)
  const send = await page.locator('#m-send').boundingBox()
  expect(send.y + send.height).toBeLessThanOrEqual(vp.height - KB + 0.5)
  // The log moved up with it.
  const log = await page.locator('#chat').boundingBox()
  expect(log.y + log.height).toBeLessThanOrEqual(bar.y + 0.5)

  // Autocomplete is tappable.
  await page.keyboard.type('/he')
  await expect(page.locator('#chat-suggest .chat-suggestion').first()).toBeVisible()
  await tapEl(page, '#chat-suggest .chat-suggestion')
  expect(await page.locator('#chat-input').inputValue()).toBe('/help ')
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('chat-input')

  await tapEl(page, '#m-send')
  expect(await page.evaluate(() => window.game.chat.isOpen)).toBe(false)
  expect(await page.evaluate(() => window.game.chat.history.at(-1))).toBe('/help')
  await page.evaluate(() => window.visualViewport.setKeyboard(0))
})

test('the close button leaves chat', async () => {
  await tapEl(page, '.m-chat')
  await tapEl(page, '#m-close')
  expect(await page.evaluate(() => window.game.chat.isOpen)).toBe(false)
})

test('the inventory works by tap: pick up, place, split by holding', async () => {
  await page.evaluate(() => {
    const inv = window.game.inventory
    inv.slots.fill(null)
    inv.slots[9] = { id: window.game.ids.dirt, count: 10 }
    inv.emitChange()
  })
  await tapEl(page, '#m-inv')
  await expect(page.locator('#inventory')).toBeVisible()
  // The panel fits the screen, tabs and all.
  const vp = page.viewportSize()
  const p = await page.locator('#inv-panel').boundingBox()
  expect(p.y).toBeGreaterThanOrEqual(0)
  expect(p.y + p.height).toBeLessThanOrEqual(vp.height)

  const slot = (i) => `#inv-panel .slot[data-area="main"][data-index="${i}"]`
  await touch(page, slot(9))
  expect(await page.evaluate(() => window.game.inventory.carried?.count)).toBe(10)
  await touch(page, slot(20))
  expect(await page.evaluate(() => [window.game.inventory.carried, window.game.inventory.slots[20]?.count])).toEqual([null, 10])
  // A held tap is a right click: half the stack.
  await touch(page, slot(20), { hold: 500 })
  expect(await page.evaluate(() => [window.game.inventory.carried?.count, window.game.inventory.slots[20]?.count])).toEqual([5, 5])
  await touch(page, slot(21))
  await tapEl(page, '#m-close')
  await expect(page.locator('#inventory')).toBeHidden()
})

test('state survives rotating to portrait and back, behind the rotate prompt', async () => {
  const before = await page.evaluate(() => ({
    slots: window.game.inventory.slots.map(s => s && [s.id, s.count]), sel: window.game.inventory.selected,
  }))
  await tapEl(page, '#m-inv')
  const vp = page.viewportSize()
  await page.setViewportSize({ width: vp.height, height: vp.width })
  await expect(page.locator('#m-rotate')).toBeVisible()
  await page.setViewportSize(vp)
  await expect(page.locator('#m-rotate')).toBeHidden()
  await expect(page.locator('#inventory')).toBeVisible()
  expect(await page.evaluate(() => ({
    slots: window.game.inventory.slots.map(s => s && [s.id, s.count]), sel: window.game.inventory.selected,
  }))).toEqual(before)
  await tapEl(page, '#m-close')
})

test('creative: tabs, a swipe through the list, taking an item', async () => {
  await page.evaluate(async (pass) => {
    await window.game.authority.requestOp(pass)
    await window.game.authority.requestGamemode('creative')
  }, OP_PASSPHRASE)
  await tapEl(page, '#m-inv')
  await expect(page.locator('#creative')).toBeVisible()
  const tab = () => page.evaluate(() => window.game.inventoryScreen.creative.currentTab())
  const first = await tab()
  await touch(page, '#creative-panel .gui-tab', { nth: 1 })
  expect(await tab()).not.toBe(first)
  await touch(page, '#creative-panel .gui-tab', { nth: 0 })
  await touch(page, '#creative-panel', { dy: -200 })
  expect(await page.evaluate(() => window.game.inventoryScreen.creative.scrollRow())).toBeGreaterThan(0)
  await touch(page, '#creative-panel .creative-cell:not([data-item=""]):not(.hidden)')
  expect(await page.evaluate(() => window.game.inventory.carried?.id ?? null)).not.toBeNull()
  await tapEl(page, '#m-close')
  await page.evaluate(async () => { await window.game.authority.requestGamemode('adventure') })
})

test('a sign is edited by tap and finished with Done', async () => {
  const at = await page.evaluate(() => {
    const p = window.noa.ents.getPosition(window.noa.playerEntity)
    const x = Math.floor(p[0]) + 2, y = Math.floor(p[1]) + 1, z = Math.floor(p[2])
    window.noa.setBlock(window.game.ids.oak_sign, x, y, z)
    return [x, y, z]
  })
  expect(await page.evaluate(([x, y, z]) => window.game.signScreen.open(x, y, z), at)).toBe(true)
  await tapEl(page, '.sign-edit-line[data-line="1"]')
  await page.keyboard.type('hi')
  await tapEl(page, '#sign-edit-done')
  expect(await page.evaluate(() => window.game.signScreen.isOpen)).toBe(false)
  expect(await page.evaluate(([x, y, z]) => JSON.stringify(window.game.signs.signTextAt(x, y, z) ?? null), at)).toContain('hi')
  await page.evaluate(([x, y, z]) => window.noa.setBlock(0, x, y, z), at)
})

test('pause and options are reachable and closable by tap', async () => {
  await tapEl(page, '.m-pause')
  await expect(page.locator('#pause')).toBeVisible()
  await tapEl(page, '#pause-buttons .mc-button:text("Options...")')
  await expect(page.locator('#options')).toBeVisible()
  await tapEl(page, '#options .opt-footer .mc-button')
  await expect(page.locator('#options')).toBeHidden()
  await tapEl(page, '#pause-buttons .mc-button:text("Back to Game")')
  await expect(page.locator('#pause')).toBeHidden()
})

test('going to the background pauses and silences; coming back resumes', async () => {
  const before = await page.evaluate(() => window.noa.ents.getPosition(window.noa.playerEntity).slice())
  const setHidden = (h) => page.evaluate((hh) => {
    Object.defineProperty(document, 'hidden', { get: () => hh, configurable: true })
    Object.defineProperty(document, 'visibilityState', { get: () => (hh ? 'hidden' : 'visible'), configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  }, h)
  await setHidden(true)
  await expect(page.locator('#pause')).toBeVisible()
  await expect.poll(() => page.evaluate(() => window.game.sounds.state)).toBe('suspended')
  await setHidden(false)
  await expect.poll(() => page.evaluate(() => window.game.sounds.state)).toBe('running')
  const after = await page.evaluate(() => window.noa.ents.getPosition(window.noa.playerEntity).slice())
  for (let i = 0; i < 3; i++) expect(Math.abs(after[i] - before[i])).toBeLessThan(0.5)
  await page.evaluate(() => { delete document.hidden; delete document.visibilityState })
})
