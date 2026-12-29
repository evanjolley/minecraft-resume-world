import { test, expect } from './fixtures.js'
import { chatCommand, visibleCommands } from './helpers/world.js'

/*
 * /bug, /privacy and the pause menu's Privacy screen (src/bugReport.js,
 * src/privacy.js, src/menu.js). /api/bug is mocked with page.route: the
 * server half is test/160-messages-worker.spec.js.
 */

const systemIn = (lines) => lines.filter((l) => l.kind === 'system').map((l) => l.text)
const errorsIn = (lines) => lines.filter((l) => l.kind === 'error').map((l) => l.text)

async function mockBug(page, status = 200) {
  const posts = []
  await page.route('**/api/bug', async (route) => {
    posts.push(route.request().postDataJSON())
    await route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(status === 200 ? { ok: true, id: 'x' } : { error: 'rate_limited' }) })
  })
  return posts
}

test.afterEach(async ({ page }) => { await page.unroute('**/api/bug') })

test('/bug and /privacy are in /help and Tab-complete', async ({ page }) => {
  const listed = await visibleCommands(page)
  expect(listed).toContain('bug')
  expect(listed).toContain('privacy')
  const help = systemIn(await chatCommand(page, '/help'))
  expect(help.some((l) => l.startsWith('/bug - '))).toBe(true)
  expect(help.some((l) => l.startsWith('/privacy - '))).toBe(true)

  await page.keyboard.press('Slash')
  await page.waitForFunction(() => window.game.chat.isOpen)
  await page.keyboard.type('bu')
  await page.waitForFunction(() => window.game.chat.suggestions.includes('bug'))
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !window.game.chat.isOpen)
})

test('/bug posts the report with where, device, build, console errors and chat, and confirms', async ({ page }) => {
  const posts = await mockBug(page)
  await page.evaluate(() => {
    window.game.chat.addMessage({ text: 'a line before the report', kind: 'system' })
    console.warn('bug-spec-warning-marker')
  })
  await chatCommand(page, '/bug the sign at harvard is upside down')
  await expect.poll(() => posts.length).toBe(1)
  const b = posts[0]
  expect(b.text).toBe('the sign at harvard is upside down')
  expect(typeof b.visitorId).toBe('string')
  expect(b.position).toHaveLength(3)
  expect(b.position.every(Number.isFinite)).toBe(true)
  expect(typeof b.dimension).toBe('string')
  expect(typeof b.gamemode).toBe('string')
  expect(b.device.viewport).toMatch(/^\d+x\d+$/)
  expect(typeof b.device.ua).toBe('string')
  expect(typeof b.device.touch).toBe('boolean')
  expect(b.device.dpr).toBeGreaterThan(0)
  expect(typeof b.build).toBe('string')
  expect(b.errors.some((e) => e.includes('bug-spec-warning-marker'))).toBe(true)
  expect(b.errors.length).toBeLessThanOrEqual(20)
  expect(b.chat).toContain('a line before the report')
  expect(b.chat.length).toBeLessThanOrEqual(10)
  expect(b.perf && typeof b.perf).toBe('object')

  await expect.poll(() => page.evaluate(() =>
    [...document.querySelectorAll('#chat-lines .chat-line[data-kind="system"]')].map((el) => el.textContent).at(-1)))
    .toBe('Bug report sent. Thanks!')
})

test('/bug with no text is a parse error and sends nothing; a 429 says so', async ({ page }) => {
  const posts = await mockBug(page, 429)
  expect(errorsIn(await chatCommand(page, '/bug'))[0]).toMatch(/Unknown or incomplete command/)
  expect(posts.length).toBe(0)
  await chatCommand(page, '/bug something broke')
  await expect.poll(() => posts.length).toBe(1)
  await expect.poll(() => page.evaluate(() =>
    [...document.querySelectorAll('#chat-lines .chat-line[data-kind="error"]')].map((el) => el.textContent).at(-1)))
    .toBe('Too many bug reports for now. Try again later.')
})

test('/bug through the touch Send path: chat opened by tap, Enter from the button', async ({ page }) => {
  const posts = await mockBug(page)
  await page.evaluate(() => window.game.chat.open(''))
  await page.waitForFunction(() => window.game.chat.isOpen)
  await page.evaluate(() => {
    const input = document.getElementById('chat-input')
    input.value = '/bug sent from a phone'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    /* Exactly what src/mobileUi.js's Send button does on a tap. */
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }))
  })
  await expect.poll(() => posts.length).toBe(1)
  expect(posts[0].text).toBe('sent from a phone')
})

test('/privacy prints the policy, and the pause menu Privacy screen shows the same lines', async ({ page }) => {
  const printed = systemIn(await chatCommand(page, '/privacy'))
  expect(printed.length).toBeGreaterThanOrEqual(3)
  expect(printed.join(' ')).toMatch(/Evan can read/)
  expect(printed.join(' ')).toMatch(/365 days/)
  expect(printed.join(' ')).toMatch(/not saved/)

  await page.evaluate(() => window.game.menu.open())
  await page.locator('#pause-buttons .mc-button', { hasText: 'Privacy' }).click()
  await expect(page.locator('#options h1')).toHaveText('Privacy')
  const shown = await page.locator('#options .opt-text').allTextContents()
  expect(shown).toEqual(printed)
  await page.locator('#options .mc-button', { hasText: 'Done' }).click()
  expect(await page.evaluate(() => window.game.menu.screen)).toBe('pause')
  await page.evaluate(() => window.game.menu.close())
})
