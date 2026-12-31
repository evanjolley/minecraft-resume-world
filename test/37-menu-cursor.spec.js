import { test, expect } from './fixtures.js'

// Cursor after the Escape menu closes (docs/REPORTED.md #4) must be locked again. Fakes pointer lock: headless never grants it, and Chrome refuses requestPointerLock for about 1.25 s after a user Escape.
const CHROME_ESC_COOLDOWN_MS = 1250

const installFakePointerLock = (page, cooldownMs) => page.evaluate((COOLDOWN) => {
  const el = window.noa.container.element
  let held = null
  let cooldownUntil = 0

  const change = () => document.dispatchEvent(new Event('pointerlockchange'))
  const realExit = document.exitPointerLock

  window.__fakePL = {
    get locked() { return held === el },
    asks: 0,
    refusals: 0,
    /** What the browser does when the USER presses Escape while locked. */
    userEscape() {
      if (held !== el) return
      held = null
      cooldownUntil = Date.now() + COOLDOWN
      change()
    },
    restore() {
      delete document.pointerLockElement
      delete el.requestPointerLock
      document.exitPointerLock = realExit
      delete window.__fakePL
    },
  }

  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true,
    get: () => held,
  })
  el.requestPointerLock = () => {
    window.__fakePL.asks++
    const refused = Date.now() < cooldownUntil
    setTimeout(() => {
      if (refused) {
        window.__fakePL.refusals++
        document.dispatchEvent(new Event('pointerlockerror'))
        return
      }
      held = el
      change()
    }, 20)
  }
  document.exitPointerLock = () => { held = null; change() }
}, cooldownMs)

/** Locked, in the world, which is where a player is when they press Escape. */
const startLocked = async (page) => {
  await page.evaluate(() => window.noa.container.setPointerLock(true))
  await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })
}

test.describe('the cursor goes away again when the Escape menu closes', () => {
  test('Escape closes it and the pointer ends up locked, cooldown or not',
    async ({ page }) => {
      await installFakePointerLock(page, CHROME_ESC_COOLDOWN_MS)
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
      await installFakePointerLock(page, CHROME_ESC_COOLDOWN_MS)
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
