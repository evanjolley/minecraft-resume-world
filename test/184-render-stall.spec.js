import { test, expect } from './fixtures.js'

/*
 * A STALLED FRAME LOOP HEALS ITSELF AND REPORTS ITSELF (src/renderWatchdog.js,
 * src/bugReport.js installAutoReport).
 *
 * Evan, live, 2026-12-30: about 7 s of black after the-climb hub sign, with
 * ticks, sound and chat input alive. Not reproduced under automation, cause
 * unproven, so this spec makes the symptom by hand: after a trip,
 * requestAnimationFrame stops calling back. Within 2 s a frame must be drawn
 * anyway (the watchdog's timer), an automatic /bug must be queued with the
 * raw counters in it, and once rAF works again the loop must be ONE loop
 * (the restarted chain folded into the old one), not two.
 */

async function mockBug(page) {
  const posts = []
  await page.route('**/api/bug', async (route) => {
    posts.push(route.request().postDataJSON())
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true,"id":"x"}' })
  })
  return posts
}

test.afterEach(async ({ page }) => {
  await page.unroute('**/api/bug')
  await page.evaluate(() => {
    const s = window.__rafStub
    if (s) { window.requestAnimationFrame = s.real; for (const cb of s.held.splice(0)) s.real(cb); delete window.__rafStub }
    window.game.autoReport.enabled = false
    window.game.renderWatchdog.healStalls = false
  })
})

test('rAF stops after a trip: a frame within 2 s, a report queued, one loop after', async ({ page }) => {
  test.setTimeout(90_000)
  const posts = await mockBug(page)
  await page.evaluate(async () => {
    const g = window.game
    g.autoReport.enabled = true
    g.autoReport.delayMs = 200
    g.renderWatchdog.healStalls = true
    await g.travel.teleportToPoi('the-climb')
  })
  await page.waitForFunction(() => !window.game.travel.busy, null, { timeout: 20_000 })
  /* Let a few real frames go by, then stop every rAF callback. */
  await page.waitForTimeout(500)
  const t0 = await page.evaluate(() => {
    const real = window.requestAnimationFrame.bind(window)
    const held = []
    window.__rafStub = { real, held }
    window.requestAnimationFrame = (cb) => { held.push(cb); return 0 }
    window.__scenes = 0
    window.__sceneObs = window.noa.rendering.getScene().onAfterRenderObservable.add(() => { window.__scenes++ })
    return performance.now()
  })
  /* A frame drawn again within 2 s of the last rAF frame. */
  await page.waitForFunction(() => window.__scenes > 0, null, { timeout: 2500, polling: 50 })
  const firstAt = await page.evaluate(() => performance.now())
  expect(firstAt - t0).toBeLessThan(2000)
  /* It keeps drawing while rAF stays dead (more than one frame a second). */
  await page.waitForFunction(() => window.game.renderWatchdog.repairs().some((r) => /canvas layer rebuilt/.test(r.what)),
    null, { timeout: 4000, polling: 100 })
  await page.waitForTimeout(300)
  const st = await page.evaluate(() => ({ scenes: window.__scenes, state: window.game.renderState(), queued: window.game.autoReport.queued }))
  expect(st.scenes).toBeGreaterThanOrEqual(4)
  expect(st.state.stall).not.toBeNull()
  expect(st.state.repairs.some((r) => /canvas kicked/.test(r.what))).toBe(true)
  expect(st.state.repairs.some((r) => /rAF chain restarted/.test(r.what))).toBe(true)
  expect(st.state.repairs.some((r) => /canvas layer rebuilt/.test(r.what))).toBe(true)
  expect(await page.evaluate(() => window.noa.rendering.getScene().getEngine().getRenderingCanvas().style.display)).not.toBe('none')
  expect(st.queued.map((q) => q.kind)).toEqual(['stall'])
  /* The report waits for the stall to end. */
  expect(posts.length).toBe(0)

  /* rAF back: everything it held runs, the stall ends, the report goes. */
  await page.evaluate(() => {
    const s = window.__rafStub
    window.requestAnimationFrame = s.real
    for (const cb of s.held.splice(0)) s.real(cb)
    delete window.__rafStub
  })
  await page.waitForFunction(() => !window.game.renderWatchdog.stalled(), null, { timeout: 3000 })
  await expect.poll(() => posts.length, { timeout: 5000 }).toBe(1)
  const b = posts[0]
  expect(b.text).toMatch(/^\[auto\] watchdog stall: no frame for \d+ ms/)
  const render = b.perf.render
  expect(render.repairs.some((r) => /frames back after/.test(r.what))).toBe(true)
  expect(render.raw.perSecond.some((s) => s.raf === 0 && s.timer > 0)).toBe(true)
  expect(typeof render.raw.rafAgoMs).toBe('number')

  /* One loop: shell renders per raw rAF callback stay about 1, not 2. */
  const ratio = await page.evaluate(async () => {
    const a = window.game.renderState().raw.totals
    await new Promise((r) => setTimeout(r, 1500))
    const z = window.game.renderState().raw.totals
    return (z.onRender - a.onRender) / Math.max(1, z.raf - a.raf)
  })
  expect(ratio).toBeGreaterThan(0.5)
  expect(ratio).toBeLessThan(1.3)
  await page.evaluate(() => window.noa.rendering.getScene().onAfterRenderObservable.remove(window.__sceneObs))
})

test('automatic reports: one per kind per page, three at most, off unless enabled', async ({ page }) => {
  const posts = await mockBug(page)
  const r = await page.evaluate(() => {
    const a = window.game.autoReport
    const off = a.repair('spec-off', 'while disabled')
    a.enabled = true
    a.delayMs = 50
    return {
      off,
      calls: [a.repair('spec-a', 'one'), a.repair('spec-a', 'again'), a.repair('spec-b', 'two'),
        a.repair('spec-c', 'three'), a.repair('spec-d', 'four')],
    }
  })
  expect(r.off).toBe(false)
  /* A stall earlier in this worker may have used a slot of the three. */
  const used = await page.evaluate(() => window.game.autoReport.queued.filter((q) => !q.kind.startsWith('spec-')).length)
  expect(r.calls[0]).toBe(used < 3)
  expect(r.calls[1]).toBe(false)
  expect(r.calls.filter(Boolean).length).toBe(Math.max(0, 3 - used))
  await page.waitForTimeout(800)
  expect(posts.length).toBe(r.calls.filter(Boolean).length)
  for (const p of posts) expect(p.text).toMatch(/^\[auto\] watchdog spec-[abc]: /)
})

test('a throwing beforeRender listener costs no frame, and is reported once', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const { noa, game } = window
    const scene = noa.rendering.getScene()
    let scenes = 0
    const obs = scene.onAfterRenderObservable.add(() => { scenes++ })
    const bad = () => { throw new Error('spec-184 listener') }
    noa.on('beforeRender', bad)
    const once = []
    noa.once('beforeRender', () => once.push(1))
    await new Promise((res) => setTimeout(res, 1000))
    noa.off('beforeRender', bad)
    scene.onAfterRenderObservable.remove(obs)
    const reports = game.renderWatchdog.repairs().filter((x) => /spec-184 listener/.test(x.what))
    return { scenes, reports: reports.length, once: once.length, left: noa.listeners('beforeRender').includes(bad) }
  })
  expect(r.scenes).toBeGreaterThanOrEqual(2)
  expect(r.reports).toBe(1)
  expect(r.once).toBe(1)
  expect(r.left).toBe(false)
})
