import { test, expect } from './fixtures.js'
import { BOOT_URL } from './helpers/world.js'

// Black screen diagnosis (src/blackScreen.js): forcing each condition names its layer in the corner panel and
// files exactly one auto-black /bug (mocked). The layer colors come from LAYER_COLORS.

/* src/freezeLog.js: a heartbeat left by a visible page that never reached pagehide is a freeze. */
async function loadAfter(browser, record) {
  const page = await browser.newPage()
  const posts = await mockBug(page)
  await page.addInitScript((r) => {
    if (sessionStorage.getItem('world.freezeSeeded')) return
    sessionStorage.setItem('world.freezeSeeded', '1')
    sessionStorage.setItem('world.freezeLog', JSON.stringify(r))
  }, record)
  await page.goto(`${BOOT_URL}&freeze=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => !!window.game?.freezeLog, null, { timeout: 30_000 })
  return { page, posts }
}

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
    const b = window.game.blackScreen
    b.undo?.()
    delete b.undo
    b.enabled = false
    b.reported.clear()
    document.querySelector('#black-diag')?.remove()
  })
})

const FORCE = {
  /* The sun, dome and hand re-enable themselves each frame, so the camera's layer mask hides every mesh. */
  clearColor: () => {
    const cam = window.noa.rendering.getScene().activeCamera
    const was = cam.layerMask
    cam.layerMask = 0
    window.game.blackScreen.undo = () => { cam.layerMask = was }
  },
  /* A fade the watchdog leaves alone: it lifts only when no trip is under way, so busy reads true. During a
     trip the fade counts only past TRAVEL_STUCK_MS. */
  travelStuck: () => {
    const el = document.querySelector('#travel-fade')
    const travel = window.game.travel
    const busy = Object.getOwnPropertyDescriptor(travel, 'busy')
    Object.defineProperty(travel, 'busy', { get: () => true, configurable: true })
    Object.assign(el.style, { transition: 'none', opacity: '1', visibility: 'visible' })
    window.game.blackScreen.undo = () => {
      Object.defineProperty(travel, 'busy', busy)
      Object.assign(el.style, { opacity: '0', visibility: 'hidden' })
    }
  },
  /* The drawn position pinned far from the body (renderFeet is local to noa's rebased origin). */
  renderDrift: () => {
    const pd = window.noa.ents.getPositionData(window.noa.playerEntity)
    const obs = window.noa.rendering.getScene().onAfterRenderObservable
    const o = obs.add(() => { pd._renderPosition[0] = 500; pd._renderPosition[1] = -500; pd._renderPosition[2] = 500 })
    window.game.blackScreen.undo = () => { obs.remove(o) }
  },
  body: () => {
    const c = window.noa.rendering.getScene().getEngine().getRenderingCanvas()
    c.style.display = 'none'
    window.game.blackScreen.undo = () => { c.style.display = '' }
  },
}

/* The fade is made on the first trip. */
async function trip(page) {
  await page.evaluate(() => window.game.travel.teleportToPoi('the-climb'))
  await page.waitForFunction(() => !window.game.travel.busy, null, { timeout: 20_000 })
}
const SETUP = { travelStuck: trip }

// Proving that nothing fires needs a span of time, not a condition.
const idle = (page, ms) => page.evaluate((t) => new Promise((r) => { setTimeout(r, t) }), ms)

for (const [cause, force] of Object.entries(FORCE)) {
  test(`${cause} shows in the panel and files one report`, async ({ page }) => {
    test.setTimeout(60_000)
    const posts = await mockBug(page)
    await (SETUP[cause] ?? (() => null))(page)
    await page.evaluate(() => { window.game.blackScreen.enabled = true })
    await idle(page, 1500)
    expect(await page.evaluate(() => window.game.blackScreen.cause)).toBeNull()
    expect(posts).toHaveLength(0)
    await page.evaluate(`(${force})()`)
    await expect(page.locator('#black-diag')).toBeVisible({ timeout: cause === 'travelStuck' ? 14_000 : 8000 })
    await expect(page.locator('#black-diag')).toHaveAttribute('data-cause', cause)
    await expect(page.locator('#black-diag pre')).toContainText('"feet"')
    await expect(page.locator('#black-diag pre')).toContainText('"msSinceRender"')
    await expect(page.locator('#black-diag pre')).toContainText('"renderFeet"')
    await expect.poll(() => posts.length, { timeout: 5000 }).toBe(1)
    await idle(page, 1500)
    expect(posts).toHaveLength(1)
    expect(posts[0].text.startsWith(`[auto-black] ${cause}: {`)).toBe(true)
    expect(posts[0].perf.render.feet).toHaveLength(3)
    /* Lifting the cause hides the panel. */
    await page.evaluate(() => window.game.blackScreen.undo())
    await expect(page.locator('#black-diag')).toBeHidden({ timeout: 3000 })
  })
}

test('healthy play is not flagged and the layers carry their colors', async ({ page }) => {
  test.setTimeout(60_000)
  await trip(page)
  await page.evaluate(() => { window.game.blackScreen.enabled = true })
  await idle(page, 3000)
  const s = await page.evaluate(() => ({
    cause: window.game.blackScreen.cause,
    body: getComputedStyle(document.body).backgroundColor,
    canvas: getComputedStyle(window.noa.rendering.getScene().getEngine().getRenderingCanvas()).backgroundColor,
    fade: getComputedStyle(document.querySelector('#travel-fade')).backgroundColor,
  }))
  expect(s).toEqual({ cause: null, body: 'rgb(0, 192, 0)', canvas: 'rgb(255, 128, 0)', fade: 'rgb(0, 0, 128)' })
  await expect(page.locator('#black-diag')).toHaveCount(0)
})

const STALE = { at: 1, visible: true, clean: false, state: { world: 'poi:the-climb', backlog: 212 },
  crumbs: ['100 travel start poi:the-climb', '120 fade on', '500 world enter poi:the-climb'] }

test('a stale heartbeat with no clean flag files one auto-freeze report with the breadcrumbs', async ({ browser }) => {
  test.setTimeout(90_000)
  const { page, posts } = await loadAfter(browser, STALE)
  await expect.poll(() => posts.filter((p) => p.text.startsWith('[auto-freeze]')).length, { timeout: 10_000 }).toBe(1)
  const text = posts.find((p) => p.text.startsWith('[auto-freeze]')).text
  expect(text).toContain('world enter poi:the-climb')
  expect(text).toContain('"backlog":212')
  /* This page's own heartbeat is live and breadcrumbs keep coming. */
  const rec = await page.evaluate(() => JSON.parse(sessionStorage.getItem('world.freezeLog')))
  expect(rec).toMatchObject({ clean: false, visible: true })
  expect(Date.now() - rec.at).toBeLessThan(5000)
  await page.close()
})

test('a clean unload or a hidden page files nothing', async ({ browser }) => {
  test.setTimeout(90_000)
  for (const record of [{ ...STALE, clean: true }, { ...STALE, visible: false }]) {
    const { page, posts } = await loadAfter(browser, record)
    await idle(page, 3500)
    expect(posts.filter((p) => p.text.startsWith('[auto-freeze]'))).toHaveLength(0)
    await page.close()
  }
})
