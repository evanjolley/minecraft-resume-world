import { test, expect } from './fixtures.js'
import { emulateHidden, restoreVisibility } from './helpers/play.js'
import { waitGameMs } from './helpers/world.js'

// src/tickProfile.js: a hidden tab does not simulate, and coming back after a long gap drops the tick backlog
// instead of replaying it. The profile names tick parts for auto /bug reports.

test.afterEach(async ({ page }) => {
  await restoreVisibility(page)
  await page.keyboard.press('Escape')
})

test('hidden tab: no ticks while hidden, backlog dropped on return, no long task', async ({ page }) => {
  test.setTimeout(60_000)
  await page.evaluate(() => {
    const s = { ticks: 0, long: [] }
    Object.defineProperty(window, '__hiddenTick', { value: s, configurable: true })
    s.on = () => { s.ticks++ }
    window.noa.on('tick', s.on)
    s.obs = new PerformanceObserver((l) => { for (const e of l.getEntries()) s.long.push(Math.round(e.duration)) })
    try { s.obs.observe({ entryTypes: ['longtask'] }) } catch { /* WebKit has no longtask entries */ }
  })
  await emulateHidden(page, true)
  // Count from the moment the tab is hidden. A tick that ran between installing the counter and hiding the tab
  // (one did on a loaded CI runner) is a visible tick, not a hidden one.
  await page.evaluate(() => { window.__hiddenTick.ticks = 0 })
  // Wall time, not game time: no ticks run while hidden.
  await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 2000) }))
  // A 60 s gap as the shell sees it, as after Chrome froze the tab.
  const hidden = await page.evaluate(() => {
    window.noa.container._shell._data.lastTickStarted -= 60_000
    return window.__hiddenTick.ticks
  })
  expect(hidden, 'ticks while hidden').toBe(0)
  await page.evaluate(() => {
    delete document.hidden
    delete document.visibilityState
    document.dispatchEvent(new Event('visibilitychange'))
  })
  const back = await page.evaluate(() => performance.now() - window.noa.container._shell._data.lastTickStarted)
  expect(back, 'tick backlog after return (ms)').toBeLessThan(500)
  await waitGameMs(page, 1000)
  const after = await page.evaluate(() => {
    const s = window.__hiddenTick
    window.noa.off('tick', s.on)
    s.obs.disconnect()
    delete window.__hiddenTick
    return { ticks: s.ticks, long: s.long, slowest: window.game.tickProfile.slowest(100).map((e) => e.name),
      render: window.game.renderWatchdog.state().slowTicks }
  })
  expect(after.ticks, 'ticks resume after return').toBeGreaterThan(10)
  expect(Math.max(0, ...after.long), 'longest task (ms)').toBeLessThan(300)
  expect(after.slowest).toEqual(expect.arrayContaining(['world', 'physics', 'entities']))
  expect(after.render?.length).toBeGreaterThan(0)
})
