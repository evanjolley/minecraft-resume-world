import { test, expect } from './fixtures.js'
import { waitTicks } from './helpers/world.js'

// One Escape out of the inventory behaves like E: screen closed, pointer relocked, no pause menu. The browser drops lock requests for about 1.25 s after a user Escape, so inventory.js retries.
// Pointer lock is faked (33-death-cursor's pattern) since headless Chromium never holds it; the fake adds the Escape release and the cooldown.
const ESC_COOLDOWN_MS = 1250

const installFakePointerLock = (page) => page.evaluate((cooldown) => {
  const el = window.noa.container.element
  let held = null
  let lastEscape = -Infinity

  window.__fakePL = {
    get locked() { return held === el },
    restore: null,
  }

  const change = () => document.dispatchEvent(new Event('pointerlockchange'))

  const realExit = document.exitPointerLock
  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true,
    get: () => held,
  })
  el.requestPointerLock = () => {
    if (performance.now() - lastEscape < cooldown) return
    setTimeout(() => { held = el; change() }, 20)
  }
  document.exitPointerLock = () => { held = null; change() }

  // Browser Escape handling, capture phase on window: while locked it releases the lock and swallows the key.
  const onEsc = (e) => {
    if (e.code !== 'Escape') return
    lastEscape = performance.now()
    if (held !== el) return
    held = null
    change()
    e.stopImmediatePropagation()
    e.preventDefault()
  }
  window.addEventListener('keydown', onEsc, true)

  window.__fakePL.restore = () => {
    window.removeEventListener('keydown', onEsc, true)
    delete document.pointerLockElement
    delete el.requestPointerLock
    document.exitPointerLock = realExit
    delete window.__fakePL
  }
}, ESC_COOLDOWN_MS)

const locked = (page) => page.evaluate(() => window.__fakePL.locked)
const menuOpen = (page) => page.evaluate(() => window.game.menu.isOpen)

test.describe('Escape out of the inventory', () => {
  test('one Escape closes the inventory and re-locks; the second opens the menu',
    async ({ page }) => {
      await installFakePointerLock(page)
      try {
        await page.evaluate(() => window.noa.container.setPointerLock(true))
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })

        await page.keyboard.press('KeyE')
        await expect(page.locator('#inventory')).toBeVisible()
        expect(await locked(page), 'inventory open with the mouse still captured')
          .toBe(false)

        await page.keyboard.press('Escape')
        await expect(page.locator('#inventory')).toBeHidden()
        expect(await menuOpen(page),
          'Escape closed the inventory AND opened the pause menu behind it')
          .toBe(false)

        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 4000 })
          .catch(() => {})
        await waitTicks(page, 2)
        expect(await menuOpen(page), 'the pause menu opened while re-locking')
          .toBe(false)
        expect(await locked(page),
          'inventory closed but the cursor is still loose: no crosshair')
          .toBe(true)

        await page.keyboard.press('Escape')
        await expect(page.locator('#pause')).toBeVisible()
        expect(await menuOpen(page), 'the second Escape did not open the pause menu')
          .toBe(true)
      } finally {
        await page.evaluate(() => {
          window.game.menu.close()
          window.__fakePL.restore()
        })
      }
    })
})
