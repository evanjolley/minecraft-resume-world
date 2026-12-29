import { test, expect } from './fixtures.js'
import { chatCommand, waitTicks, leaveWorld } from './helpers/world.js'
import { POIS } from '../src/poi.js'

/*
 * A command typed without its arguments (src/chat.js `args`). Vanilla's
 * Brigadier answers with the red two-line parse failure; this world adds the
 * usage line from the same argument list autocomplete reads, and for a closed
 * set like /tp's places, every option as a line you can click.
 */

const REFUSED = 'Unknown or incomplete command, see below for error'
const kinds = (lines, k) => lines.filter(l => l.kind === k).map(l => l.text)
const place = (page) => page.evaluate(() => window.game.travel.currentPlace())

test.describe('commands with missing arguments', () => {
  test.afterEach(async ({ page }) => {
    await page.evaluate(() => window.game.chat?.close?.())
    await leaveWorld(page)
  })

  test('bare /tp prints the error, the usage and every place', async ({ page }) => {
    const out = await chatCommand(page, '/tp')
    expect(kinds(out, 'error')).toEqual([REFUSED, '/tp<--[HERE]'])
    expect(kinds(out, 'hint')).toEqual(['/tp <place>'])
    const listed = kinds(out, 'system')
    for (const p of POIS) expect(listed).toContain(`/tp ${p.id} - ${p.name}, ${p.label}`)
    expect(listed).toContain('/tp hub - Spawn hub')
    expect(await page.evaluate(() => window.game.chat.usage('tp'))).toBe('/tp <place>')
  })

  test('an incomplete argument of another command gets its own usage', async ({ page }) => {
    const out = await chatCommand(page, '/time set')
    expect(kinds(out, 'error')).toEqual([REFUSED, '/time set<--[HERE]'])
    expect(kinds(out, 'hint')).toEqual(['/time set <time>'])
    expect(kinds(out, 'system')).toEqual(['/time set day', '/time set noon', '/time set night', '/time set midnight'])

    const bare = await chatCommand(page, '/time')
    expect(kinds(bare, 'hint')).toEqual(['/time (set|add|query)'])

    const bug = await chatCommand(page, '/bug')
    expect(kinds(bug, 'error')).toEqual([REFUSED, '/bug<--[HERE]'])
    expect(kinds(bug, 'hint')).toEqual(['/bug <what happened>'])
  })

  test('an unknown command gets only the two red lines', async ({ page }) => {
    const out = await chatCommand(page, '/notacommand')
    expect(out.map(l => l.kind)).toEqual(['error', 'error'])
    expect(kinds(out, 'error')).toEqual([REFUSED, '/notacommand<--[HERE]'])
  })

  test('"/tp " suggests every place before a letter is typed', async ({ page }) => {
    await page.keyboard.press('Slash')
    await page.keyboard.type('tp ')
    const list = await page.evaluate(() => window.game.chat.suggestions)
    expect(list).toEqual([...POIS.map(p => p.id), 'hub'])
    await expect(page.locator('#chat-suggest')).toBeVisible()
    await page.keyboard.press('Escape')
  })

  test('clicking a listed place teleports there', async ({ page }) => {
    await chatCommand(page, '/tp')
    // The lines take clicks only while chat is open, as vanilla's do.
    const line = page.locator('#chat-lines .chat-line[data-run="/tp omaha"]').last()
    await expect(line).toHaveCSS('pointer-events', 'none')
    await page.keyboard.press('t')
    await page.waitForFunction(() => window.game.chat.isOpen)
    await line.click()
    await expect.poll(() => place(page), { timeout: 8000 }).toBe('omaha')
    expect(await page.evaluate(() => window.game.chat.isOpen)).toBe(false)
    await page.waitForFunction(() => !window.game.travel.busy, null, { timeout: 8000 })
    await waitTicks(page, 5)
  })
})
