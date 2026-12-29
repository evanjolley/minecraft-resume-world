import { test, expect, devices } from '@playwright/test'
import { BOOT_URL, waitForWorld, waitFrames } from './helpers/world.js'

/*
 * The phone HUD's geometry on the small screens that matter: does every
 * control fit, stay clear of every other, and give a thumb at least 44 px?
 *
 * One booted page per engine, resized through the four landscape sizes.
 * The phone test (touchUi.js) is decided once at boot, so resizing keeps the
 * touch layout; what changes is exactly what a different phone changes: the
 * viewport the CSS lays out into and the GUI scale menu.js derives from it.
 * Every size lands on GUI scale 2 (settings.js's touch floor), which is the
 * HUD these sizes have to share room with.
 */

/* [name, width, height, safe-area insets]. The notched iPhone 15 is its real
 * landscape layout viewport under viewport-fit=cover: 852 wide with the
 * notch and the home bar inset, which is what index.html asks for. */
const SIZES = [
  ['iPhone SE', 667, 375, {}],
  ['iPhone 15', 734, 343, {}],
  ['iPhone 15 notch', 852, 393, { left: 59, right: 59, bottom: 21 }],
  ['Pixel 7', 863, 360, {}],
  ['small Android', 640, 360, {}],
]
const DEVICE = { chromium: devices['Pixel 7 landscape'], webkit: devices['iPhone 15 landscape'] }
const MIN = 44

let page, ctx

test.describe('phone HUD layout', () => {
  test.beforeAll(async ({ browser, browserName }) => {
    test.setTimeout(150_000)
    const dev = DEVICE[browserName]
    test.skip(!dev, 'touch emulation is chromium and webkit only')
    ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1 })
    page = await ctx.newPage()
    await page.routeWebSocket(/^wss?:\/\/localhost:\d+\//, () => {})
    await page.goto(BOOT_URL, { waitUntil: 'domcontentloaded' })
    await waitForWorld(page)
    await page.waitForFunction(() => !!window.game.touch, null, { timeout: 15_000 })
  })
  test.afterAll(async () => { await ctx?.close() })

  /** Every control's box, and the HUD's. */
  const measure = () => page.evaluate(() => {
    const box = (e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }
    const shown = (e) => e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'
    const all = (sel) => [...document.querySelectorAll(sel)].filter(shown).map(box)
    return {
      gui: document.documentElement.dataset.guiScale,
      controls: [
        ...all('#touch-ui .tc-dpad .tc-btn').map(r => ({ ...r, k: 'dpad' })),
        ...all('#touch-ui .tc-right .tc-btn').map(r => ({ ...r, k: 'jump' })),
        ...all('#m-top .m-btn').map(r => ({ ...r, k: 'top' })),
        ...all('#m-inv').map(r => ({ ...r, k: 'inv' })),
      ],
      stick: all('#touch-ui .tc-stick')[0] ?? null,
      // The hotbar and the bars above it: hearts and hunger, armour, xp.
      hud: all('#hotbar, #status, #armor-row, #xp-row'),
      hotbar: all('#hotbar')[0],
    }
  })
  const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  const circleHits = (c, r) => {
    const R = c.w / 2, cx = c.x + R, cy = c.y + R
    const nx = Math.max(r.x, Math.min(cx, r.x + r.w)), ny = Math.max(r.y, Math.min(cy, r.y + r.h))
    return Math.hypot(cx - nx, cy - ny) < R
  }

  for (const [name, w, h, inset] of SIZES) {
    test(`${name} ${w}x${h}: controls fit, never overlap, and are thumb-sized`, async () => {
      await page.setViewportSize({ width: w, height: h })
      await page.evaluate((i) => {
        const s = document.documentElement.style
        for (const k of ['top', 'right', 'bottom', 'left']) s.setProperty(`--sa-${k}`, `${i[k] ?? 0}px`)
      }, inset)
      await waitFrames(page, 3)
      const m = await measure()
      if (process.env.LAYOUT_LOG) console.log(name, JSON.stringify(m))
      expect(m.gui).toBe('2')
      const L = inset.left ?? 0, R = inset.right ?? 0, B = inset.bottom ?? 0
      for (const c of m.controls) {
        const tag = `${c.k} at ${Math.round(c.x)},${Math.round(c.y)}`
        // On screen, clear of the notch and the home bar.
        expect.soft(c.x, `${tag} left edge`).toBeGreaterThanOrEqual(L)
        expect.soft(c.y, `${tag} top edge`).toBeGreaterThanOrEqual(0)
        expect.soft(c.x + c.w, `${tag} right edge`).toBeLessThanOrEqual(w - R)
        expect.soft(c.y + c.h, `${tag} bottom edge`).toBeLessThanOrEqual(h - B)
        // Thumb-sized.
        expect.soft(Math.min(c.w, c.h), `${tag} under 44 px`).toBeGreaterThanOrEqual(MIN)
        // Not on the hotbar or the bars (the inventory button belongs there).
        if (c.k !== 'inv') for (const r of m.hud) expect.soft(overlap(c, r), `${tag} covers the HUD`).toBe(false)
      }
      // No two controls of different kinds touch.
      for (const a of m.controls) for (const b of m.controls) {
        if (a.k < b.k) expect.soft(overlap(a, b), `${a.k} overlaps ${b.k}`).toBe(false)
      }
      // Hotbar slots: 9 across; the touch target is the bar's full height.
      expect.soft(m.hotbar.w / 9, 'hotbar slot width').toBeGreaterThanOrEqual(MIN * 0.9)
      expect.soft(m.hotbar.h, 'hotbar height').toBeGreaterThanOrEqual(MIN)
      // Thumb reach: movement in the left 40%, jump in the right 30%.
      const dpadRight = Math.max(...m.controls.filter(c => c.k === 'dpad').map(c => c.x + c.w))
      const jumpLeft = Math.min(...m.controls.filter(c => c.k === 'jump').map(c => c.x))
      expect.soft(dpadRight, 'd-pad within the left thumb').toBeLessThan(w * 0.4)
      expect.soft(jumpLeft, 'jump within the right thumb').toBeGreaterThan(w * 0.7)

      // The joystick layout, same rules; it is round, so test it as a circle.
      await page.evaluate(() => window.game.touch.setOption('layout', 'joystick'))
      try {
        await waitFrames(page, 2)
        const s = (await measure()).stick
        expect(s).not.toBeNull()
        expect.soft(s.x, 'stick left edge').toBeGreaterThanOrEqual(L)
        expect.soft(s.y + s.h, 'stick bottom edge').toBeLessThanOrEqual(h - B)
        for (const r of m.hud) expect.soft(circleHits(s, r), 'stick covers the HUD').toBe(false)
      } finally {
        await page.evaluate(() => window.game.touch.setOption('layout', 'dpad'))
      }
    })
  }
})
