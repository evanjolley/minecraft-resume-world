import { test, expect } from './fixtures.js'
import { installFakePointerLock } from './helpers/pointerLock.js'

// Cursor after the Escape menu closes (docs/REPORTED.md #4) must be locked again. Fakes pointer lock: headless never grants it, and Chrome refuses requestPointerLock for about 1.25 s after a user Escape.
const CHROME_ESC_COOLDOWN_MS = 1250

/** Locked, in the world, which is where a player is when they press Escape. */
const startLocked = async (page) => {
  await page.evaluate(() => window.noa.container.setPointerLock(true))
  await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })
}

test.describe('the cursor goes away again when the Escape menu closes', () => {
  test('Escape closes it and the pointer ends up locked, cooldown or not',
    async ({ page }) => {
      await installFakePointerLock(page, { cooldownMs: CHROME_ESC_COOLDOWN_MS, refusal: 'error' })
      try {
        await startLocked(page)

        // The menu opens from losing the lock, not from a key.
        await page.evaluate(() => window.__fakePL.userEscape())
        await expect(page.locator('#pause')).toBeVisible()
        expect(await page.evaluate(() => window.__fakePL.locked),
          'still locked with the pause menu up').toBe(false)

        // Pressed during the cooldown, the case the retry loop exists for.
        await page.keyboard.press('Escape')
        await expect(page.locator('#pause')).toBeHidden()

        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })
        expect(await page.evaluate(() => window.__fakePL.refusals),
          'the cooldown never refused anything, so this test proved nothing')
          .toBeGreaterThan(0)
      } finally {
        await page.evaluate(() => window.__fakePL.restore())
      }
    })

  test('Back to Game does the same, and the lock stays put afterwards',
    async ({ page }) => {
      await installFakePointerLock(page, { cooldownMs: CHROME_ESC_COOLDOWN_MS, refusal: 'error' })
      try {
        await startLocked(page)
        await page.evaluate(() => window.__fakePL.userEscape())
        await expect(page.locator('#pause')).toBeVisible()

        await page.getByRole('button', { name: 'Back to Game' }).click()
        await expect(page.locator('#pause')).toBeHidden()
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })

        // Asserted after a settle, to catch a second actor releasing the lock later.
        await page.waitForTimeout(600)
        expect(await page.evaluate(() => window.__fakePL.locked),
          'the lock was taken away again after the menu closed').toBe(true)
      } finally {
        await page.evaluate(() => window.__fakePL.restore())
      }
    })
})
