import { test, expect } from './fixtures.js'
import { waitTicks } from './helpers/world.js'

// /kill must leave the pointer unlocked so Respawn is clickable. chat.js re-requests lock on close, the kill releases it while the async grant is in flight, so micro-game-shell sees nothing to release.
// Fakes only the four pointer-lock browser pieces (headless never locks, so a real-browser test passes vacuously). The grant is deferred like a real one; that delay is the bug.
const installFakePointerLock = (page) => page.evaluate(() => {
  const el = window.noa.container.element
  let held = null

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
    // Deferred: the gap between ask and grant is where the bug lives.
    setTimeout(() => { held = el; change() }, 20)
  }
  document.exitPointerLock = () => { held = null; change() }

  window.__fakePL.restore = () => {
    delete document.pointerLockElement
    delete el.requestPointerLock
    document.exitPointerLock = realExit
    delete window.__fakePL
  }
})

test.describe('the cursor comes back when you die', () => {
  test('/kill leaves the pointer unlocked, so Respawn is clickable',
    async ({ page }) => {
      await installFakePointerLock(page)
      try {
        await page.evaluate(() => window.noa.container.setPointerLock(true))
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })

        await page.keyboard.press('Slash')
        await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
        await page.keyboard.type('kill')
        await page.keyboard.press('Enter')
        await page.waitForFunction(() => window.game.survival.dead, null, { timeout: 5000 })

        // Covers the 20 ms grant and several 150 ms menu.js retry passes.
        await page.waitForTimeout(600)
        await waitTicks(page, 2)

        expect(await page.evaluate(() => window.game.survival.dead)).toBe(true)
        await expect(page.locator('#death')).toBeVisible()
        expect(await page.evaluate(() => window.__fakePL.locked),
          'pointer still locked on the death screen: no cursor to click Respawn with')
          .toBe(false)
      } finally {
        await page.evaluate(() => window.__fakePL.restore())
      }
    })
})
