import { test, expect } from './fixtures.js'
import { waitTicks, waitOrFail } from './helpers/world.js'
import { installFakePointerLock, fakeLocked } from './helpers/pointerLock.js'

// One Escape out of the inventory behaves like E: screen closed, pointer relocked, no pause menu. The browser drops lock requests for about 1.25 s after a user Escape, so inventory.js retries.
// Pointer lock is faked (33-death-cursor's pattern) since headless Chromium never holds it; the fake adds the Escape release and the cooldown.
const ESC_COOLDOWN_MS = 1250

const menuOpen = (page) => page.evaluate(() => window.game.menu.isOpen)

test.describe('Escape out of the inventory', () => {
  test('one Escape closes the inventory and re-locks; the second opens the menu',
    async ({ page }) => {
      await installFakePointerLock(page, { cooldownMs: ESC_COOLDOWN_MS, escapeKey: 'swallow' })
      try {
        await page.evaluate(() => window.noa.container.setPointerLock(true))
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })

        await page.keyboard.press('KeyE')
        await expect(page.locator('#inventory')).toBeVisible()
        expect(await fakeLocked(page), 'inventory open with the mouse still captured')
          .toBe(false)

        await page.keyboard.press('Escape')
        await expect(page.locator('#inventory')).toBeHidden()
        expect(await menuOpen(page),
          'Escape closed the inventory AND opened the pause menu behind it')
          .toBe(false)

        await waitOrFail(page, 'inventory closed but the pointer never re-locked', () => window.__fakePL.locked, { timeout: 4000 })
        await waitTicks(page, 2)
        expect(await menuOpen(page), 'the pause menu opened while re-locking')
          .toBe(false)
        expect(await fakeLocked(page),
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
