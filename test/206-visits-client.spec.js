import { test, expect } from '@playwright/test'

/*
 * The client half of visit counts (src/visits.js, wired in src/main.js). Under
 * automation every post goes to the in-page mock (window.game.visits.sent),
 * never the network. The server half is test/205-visits-worker.spec.js.
 * A fresh context per test, since new-device detection reads localStorage.
 */

const URL = '/?brain=stub&typing=off'
const byText = (a, b) => a.localeCompare(b)

async function boot(page) {
  await page.routeWebSocket(/^wss?:\/\/localhost:\d+\//, (ws) => { ws.close() })
  await page.goto(URL, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.game?.title && window.game.visits
    && document.querySelector('#loading')?.classList.contains('hidden'), null, { timeout: 90_000, polling: 100 })
}
const sent = (page) => page.evaluate(() => window.game.visits.sent)
async function sentCount(page) {
  const all = await sent(page)
  return all.length
}
async function lastSent(page) {
  const all = await sent(page)
  return all.at(-1)
}

test('one post per load, then one per new event, each carrying the whole state; nothing on the network', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  const network = []
  page.on('request', (r) => { if (r.url().includes('/api/visit')) network.push(r.url()) })
  await boot(page)

  await expect.poll(() => sentCount(page)).toBe(1)
  const first = await lastSent(page)
  expect(first).toMatchObject({ newDevice: true, device: 'desktop', entered: false, evan: false, pois: [] })
  expect(first.load).toMatch(/^[0-9a-f]{32}$/)
  expect(typeof first.visitorId).toBe('string')
  // Nothing else: no user agent, no position, no text.
  expect(Object.keys(first).toSorted(byText)).toEqual(['device', 'entered', 'evan', 'load', 'newDevice', 'pois', 'visitorId'])

  // Past the title.
  await page.evaluate(() => window.game.title.play())
  await expect.poll(() => sentCount(page)).toBe(2)
  expect(await lastSent(page)).toMatchObject({ entered: true, evan: false })

  // Back to the title and Play again: already counted.
  await page.evaluate(() => { window.game.title.show(); window.game.title.play() })

  // Talking to AI Evan, twice: counted once.
  for (const text of ['hello there', 'and again']) {
    await page.keyboard.press('KeyT')
    await page.waitForFunction(() => window.game.chat.isOpen)
    await page.keyboard.type(text)
    await page.keyboard.press('Enter')
    await page.waitForFunction(() => !window.game.chat.isOpen)
  }
  await expect.poll(() => sentCount(page)).toBe(3)
  expect(await lastSent(page)).toMatchObject({ entered: true, evan: true })

  // POIs: the hub and repeats are not counted.
  const more = await page.evaluate(() => {
    const v = window.game.visits
    return Promise.all([v.poi('hub'), v.poi('omaha'), v.poi('omaha'), v.poi('harvard')])
  })
  expect(more.filter(Boolean)).toHaveLength(2)
  const all = await sent(page)
  expect(all).toHaveLength(5)
  expect(all.at(-1)).toMatchObject({ entered: true, evan: true, pois: ['omaha', 'harvard'] })
  // Every post is the same load and the same visitor.
  expect(new Set(all.map((b) => b.load)).size).toBe(1)
  expect(new Set(all.map((b) => b.visitorId)).size).toBe(1)

  // A second load in the same browser is a returning device with a new load id.
  await boot(page)
  await expect.poll(() => sentCount(page)).toBe(1)
  const again = await lastSent(page)
  expect(again.newDevice).toBe(false)
  expect(again.load).not.toBe(first.load)
  expect(again.visitorId).toBe(first.visitorId)

  expect(network).toEqual([])
  await context.close()
})

test('a real travel to a POI is counted through travel.onTravel', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await boot(page)
  await page.evaluate(() => window.game.title.play())
  const res = await page.evaluate(() => window.game.travel.teleportToPoi('omaha'))
  expect(res.ok, `the trip failed: ${res.error}`).toBe(true)
  await expect.poll(async () => {
    const last = await lastSent(page)
    return last?.pois
  }).toEqual(['omaha'])
  await context.close()
})

test('the privacy text says visits are counted, kept 90 days, and deleted by Forget Me', async ({ browser }) => {
  const context = await browser.newContext()
  const page = await context.newPage()
  await boot(page)
  const lines = await page.evaluate(async () => {
    const m = await window.__src('privacy.js')
    return m.PRIVACY_LINES
  })
  const text = lines.join(' ')
  expect(text).toMatch(/Visits are counted/)
  expect(text).toMatch(/90 days/)
  expect(text).toMatch(/Forget Me deletes yours/)
  await context.close()
})
