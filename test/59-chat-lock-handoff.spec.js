import { test, expect } from './fixtures.js'

// Screens handing the cursor to each other. Closing one screen must not let menu.js's requestLockPersistently loop (re-asks every 150 ms for ~2.1 s) steal the lock from the next. Headless engines never grant pointer lock (docs/browsers.md 5), so the lock and the ~1.25 s post-Escape cooldown are faked; everything else is shipped code. The discriminating assertion is __fakePL.locked staying false.
const ESC_COOLDOWN_MS = 1250

// Past the cooldown plus two retries: the window where a leaked loop would win.
const PAST_COOLDOWN_MS = ESC_COOLDOWN_MS + 450

// deliverEscape models Firefox from a source comment only; see the third test.
const installFakePointerLock = (page, { deliverEscape = false } = {}) =>
  page.evaluate(([cooldown, deliverEscape]) => {
  const el = window.noa.container.element
  let held = null
  let lastEscape = -Infinity

  window.__fakePL = {
    get locked() { return held === el },
    asks: 0,
    restore: null,
  }

  const change = () => document.dispatchEvent(new Event('pointerlockchange'))

  const realExit = document.exitPointerLock
  Object.defineProperty(document, 'pointerLockElement', {
    configurable: true,
    get: () => held,
  })
  el.requestPointerLock = () => {
    window.__fakePL.asks++
    if (performance.now() - lastEscape < cooldown) return
    setTimeout(() => { held = el; change() }, 20)
  }
  document.exitPointerLock = () => { held = null; change() }

  // Window capture phase, so it runs before every document listener.
  const onEsc = (e) => {
    if (e.code !== 'Escape') return
    lastEscape = performance.now()
    if (held !== el) return
    held = null
    if (!deliverEscape) {
      change()
      e.stopImmediatePropagation()
      e.preventDefault()
      return
    }
    // Firefox delivers the key: page handlers run first, then the lock change as its own task.
    setTimeout(change, 0)
  }
  window.addEventListener('keydown', onEsc, true)

  window.__fakePL.restore = () => {
    window.removeEventListener('keydown', onEsc, true)
    delete document.pointerLockElement
    delete el.requestPointerLock
    document.exitPointerLock = realExit
    delete window.__fakePL
  }
}, [ESC_COOLDOWN_MS, deliverEscape])

const asks = (page) => page.evaluate(() => window.__fakePL.asks)

// Past main.js SCREEN_CLOSE_GRACE_MS (250 ms), within which a lost lock does not open the pause menu.
const pastCloseGrace = (page) => page.waitForTimeout(350)

const lockGetsTaken = (page, ms) =>
  page.waitForFunction(() => window.__fakePL.locked, null, { timeout: ms })
    .then(() => true).catch(() => false)

test.describe('one screen closing, the next one opening', () => {
  test('chat opened inside the inventory\'s re-lock window keeps the cursor',
    async ({ page }) => {
      await installFakePointerLock(page)
      try {
        await page.evaluate(() => window.noa.container.setPointerLock(true))
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })

        await page.keyboard.press('KeyE')
        await expect(page.locator('#inventory')).toBeVisible()

        // Escape, not E: the close starts the browser cooldown.
        await page.keyboard.press('Escape')
        await expect(page.locator('#inventory')).toBeHidden()

        // The loop is live and losing, or this test would pass against any build.
        const asksAtOpen = await asks(page)
        expect(asksAtOpen,
          'the inventory close never asked for the lock back, so there is no '
          + 'loop here to steal it and this test proves nothing')
          .toBeGreaterThan(0)
        expect(await page.evaluate(() => window.__fakePL.locked),
          'the cooldown granted a lock it should have refused').toBe(false)

        await page.keyboard.press('KeyT')
        expect(await page.evaluate(() => window.game.chat.isOpen),
          'T did not open chat').toBe(true)
        await expect(page.locator('#chat-bar')).toBeVisible()
        expect(await page.evaluate(() => document.activeElement?.id))
          .toBe('chat-input')

        const stolen = await lockGetsTaken(page, PAST_COOLDOWN_MS)
        expect(stolen,
          'the inventory\'s retry loop captured the mouse with the chat bar '
          + 'open: the cursor vanishes mid-sentence')
          .toBe(false)
        expect(await asks(page) - asksAtOpen,
          'opening chat did not stop the loop; it is still asking')
          .toBe(0)
        expect(await page.evaluate(() => window.game.chat.isOpen),
          'chat closed on its own').toBe(true)
      } finally {
        await page.evaluate(() => {
          window.game.chat.close()
          window.__fakePL.restore()
        })
      }
    })

  // The guard must ask inputLock, not a list of known screens: a screen locked with an unknown reason keeps the pause menu shut, and unlocking it lets the same release open the menu.
  test('a screen inputLock has never heard of still keeps the pause menu shut',
    async ({ page }) => {
      await installFakePointerLock(page)
      try {
        const relock = async () => {
          await page.evaluate(() => window.noa.container.setPointerLock(true))
          await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })
        }
        const release = () => page.evaluate(() => {
          window.noa.container.setPointerLock(false)
        })

        await relock()
        await page.evaluate(() => window.game.inputLock.lock('signs'))
        await release()
        await expect(page.locator('#pause')).toBeHidden()
        expect(await page.evaluate(() => window.game.menu.isOpen),
          'the pause menu opened on top of a screen it had never been told about')
          .toBe(false)

        await page.evaluate(() => window.game.inputLock.unlock('signs'))
        await pastCloseGrace(page)
        await relock()
        await release()
        await expect(page.locator('#pause')).toBeVisible()
      } finally {
        await page.evaluate(() => {
          window.game.inputLock.unlock('signs')
          window.game.menu.close()
          window.__fakePL.restore()
        })
      }
    })
  // Firefox double-handle. NOT evidence of a fix: Firefox is not in the playwright projects, so the fake is a hypothesis (docs/REPORTED.md #4 stays open). Hypothesis: the screen's keydown closes it, then the lock change finds nothing open and opens the pause menu. The guard must be "did a screen close just now".
  test('a delivered Escape does not land the pause menu on top of the close '
    + '[UNVERIFIED: models Firefox, which is not in the projects]',
    async ({ page }) => {
      await installFakePointerLock(page, { deliverEscape: true })
      try {
        await page.evaluate(() => window.noa.container.setPointerLock(true))
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })

        await page.keyboard.press('KeyE')
        await expect(page.locator('#inventory')).toBeVisible()

        await page.evaluate(() => window.noa.container.setPointerLock(true))
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })

        await page.keyboard.press('Escape')
        await expect(page.locator('#inventory')).toBeHidden()
        await page.waitForTimeout(100)
        expect(await page.evaluate(() => window.game.menu.isOpen),
          'the delivered keydown closed the inventory and the lock change then '
          + 'opened the pause menu behind it')
          .toBe(false)

        await pastCloseGrace(page)
        await page.evaluate(() => window.noa.container.setPointerLock(true))
        await page.waitForFunction(() => window.__fakePL.locked, null, { timeout: 5000 })
        await page.keyboard.press('Escape')
        await expect(page.locator('#pause')).toBeVisible()
      } finally {
        await page.evaluate(() => {
          window.game.menu.close()
          window.__fakePL.restore()
        })
      }
    })
})
