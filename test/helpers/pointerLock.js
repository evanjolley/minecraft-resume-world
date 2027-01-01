/**
 * Fake pointer lock: headless engines never grant the real one, so a test against it passes vacuously.
 * Fakes document.pointerLockElement, element.requestPointerLock and document.exitPointerLock, with the grant
 * deferred 20 ms like a real browser. window.__fakePL exposes locked, asks, refusals, userEscape() and restore().
 *
 * cooldownMs: requests within this long of a user Escape are refused (Chrome's ~1.25 s).
 * refusal: 'drop' ignores a refused request; 'error' fires pointerlockerror after the 20 ms.
 * escapeKey: what a real Escape keydown does while locked.
 *   'none'     nothing; tests call __fakePL.userEscape() instead.
 *   'swallow'  Chrome: releases the lock and the page never sees the key.
 *   'deliver'  Firefox: page handlers get the key, then the lock change as its own task.
 */
export const installFakePointerLock = (page, { cooldownMs = 0, refusal = 'drop', escapeKey = 'none' } = {}) =>
  page.evaluate(([cooldown, refusalMode, escMode]) => {
    const el = window.noa.container.element
    let held = null
    let lastEscape = -Infinity

    const change = () => document.dispatchEvent(new Event('pointerlockchange'))

    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => held,
    })
    el.requestPointerLock = () => {
      window.__fakePL.asks++
      const refused = performance.now() - lastEscape < cooldown
      if (refused && refusalMode === 'drop') return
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

    // Window capture phase, so it runs before every document listener.
    const onEsc = (e) => {
      if (e.code !== 'Escape') return
      lastEscape = performance.now()
      if (held !== el) return
      held = null
      if (escMode === 'deliver') { setTimeout(change, 0); return }
      change()
      e.stopImmediatePropagation()
      e.preventDefault()
    }
    if (escMode !== 'none') window.addEventListener('keydown', onEsc, { capture: true })

    Object.defineProperty(window, '__fakePL', { configurable: true, value: {
      get locked() { return held === el },
      asks: 0,
      refusals: 0,
      /** What the browser does when the user presses Escape while locked. */
      userEscape() {
        if (held !== el) return
        held = null
        lastEscape = performance.now()
        change()
      },
      restore() {
        window.removeEventListener('keydown', onEsc, { capture: true })
        delete document.pointerLockElement
        delete el.requestPointerLock
        delete document.exitPointerLock // back to Document.prototype's
        delete window.__fakePL
      },
    } })
  }, [cooldownMs, refusal, escapeKey])

export const fakeLocked = (page) => page.evaluate(() => window.__fakePL.locked)
