import { test, expect } from './fixtures.js'

// Live report 2027-01-01: after the Omaha sign the travel fade stayed navy for minutes. The page's setTimeout and
// setInterval had stopped firing while frames and ticks ran on, and every step of a trip (and its guard, and the
// black-screen detector) waited on a timer. Trips now finish from frames too, and a hard cap drops a stuck trip.

/* Clicks a hub sign and reports how long until the fade is down and the trip is over. With stopTimers, the
   page's setTimeout and setInterval do nothing for the whole trip. */
function signTrip(page, id, budgetMs, { stopTimers = false } = {}) {
  return page.evaluate(async ({ id, budgetMs, stopTimers }) => {
    const t = window.game.travel
    const sign = t.signs().find((s) => s.id === id)
    const keep = { setTimeout: window.setTimeout.bind(window), setInterval: window.setInterval.bind(window) }
    if (stopTimers) Object.assign(window, { setTimeout: () => 0, setInterval: () => 0 })
    try {
      if (!t.useTravelSign(sign.at)) return { ok: false, why: 'sign not used' }
      const t0 = performance.now()
      const el = document.querySelector('#travel-fade')
      while (performance.now() - t0 < budgetMs) {
        await new Promise((r) => { requestAnimationFrame(() => { r() }) })
        if (!t.busy && el.style.opacity === '0') {
          return { ok: true, ms: Math.round(performance.now() - t0), place: t.currentPlace() }
        }
      }
      return { ok: false, why: 'fade still up', busy: t.busy, opacity: el.style.opacity, place: t.currentPlace() }
    } finally { Object.assign(window, keep) }
  }, { id, budgetMs, stopTimers })
}

const home = (page) => page.evaluate(() => window.game.travel.teleportToHub())

test('every hub sign, twice, lifts the fade within a few seconds', async ({ page }) => {
  test.setTimeout(180_000)
  const ids = await page.evaluate(() => window.game.travel.signs().map((s) => s.id))
  expect(ids).toContain('omaha')
  for (let round = 0; round < 2; round++) {
    for (const id of ids) {
      const r = await signTrip(page, id, 9000)
      expect(r, `${id} round ${round}`).toMatchObject({ ok: true, place: id })
      await home(page)
    }
  }
})

test('with the page timers stopped, the Omaha sign still lands and lifts the fade', async ({ page }) => {
  test.setTimeout(60_000)
  expect(await signTrip(page, 'omaha', 6000, { stopTimers: true })).toMatchObject({ ok: true, place: 'omaha' })
})

test('a trip stuck past the cap lifts the fade, ends, and files one auto report', async ({ page }) => {
  test.setTimeout(60_000)
  const posts = []
  await page.route('**/api/bug', async (route) => {
    posts.push(route.request().postDataJSON())
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"id":"x"}' })
  })
  /* dimensions.enter never settles; the original is kept on the game object for the restore. */
  await page.evaluate(() => {
    const { travel, dimensions, autoReport } = window.game
    window.game.stuckSpec = { enter: dimensions.enter, cap: travel.tripMaxMs, auto: autoReport.enabled }
    dimensions.enter = () => new Promise(() => { /* never */ })
    travel.tripMaxMs = 2000
    autoReport.enabled = true
  })
  try {
    const r = await signTrip(page, 'omaha', 3500)
    expect(r).toMatchObject({ ok: true, place: 'hub' })
    await expect.poll(() => posts.filter((p) => p.text.startsWith('[auto] travel stuck')).length).toBe(1)
    expect(posts.find((p) => p.text.startsWith('[auto] travel stuck')).text).toContain('poi:omaha')
  } finally {
    await page.evaluate(() => {
      const { travel, dimensions, autoReport } = window.game
      const keep = window.game.stuckSpec
      dimensions.enter = keep.enter
      travel.tripMaxMs = keep.cap
      autoReport.enabled = keep.auto
      delete window.game.stuckSpec
    })
    await page.unroute('**/api/bug')
  }
  /* The next trip is not blocked by the dropped one. */
  expect(await signTrip(page, 'omaha', 9000)).toMatchObject({ ok: true, place: 'omaha' })
})

test('the canvas and the fade fill the viewport after resizes', async ({ page }) => {
  test.setTimeout(60_000)
  /* The fade is made on the first trip. */
  expect(await signTrip(page, 'omaha', 9000)).toMatchObject({ ok: true })
  const sizes = [[520, 740], [1280, 720], [900, 500], [1280, 720]]
  for (const [w, h] of sizes) {
    await page.setViewportSize({ width: w, height: h })
    await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => { requestAnimationFrame(() => { r() }) }) }))
    const box = await page.evaluate(() => {
      const c = window.noa.rendering.getScene().getEngine().getRenderingCanvas()
      const fade = document.querySelector('#travel-fade')
      const b = c.getBoundingClientRect()
      const f = fade.getBoundingClientRect()
      return { canvas: [Math.round(b.width), Math.round(b.height)], fade: [Math.round(f.width), Math.round(f.height)],
        buffer: [c.width, c.height] }
    })
    expect(box.canvas, `${w}x${h}`).toEqual([w, h])
    expect(box.fade, `${w}x${h}`).toEqual([w, h])
    expect(box.buffer[0]).toBeGreaterThan(w * 0.4)
  }
})
