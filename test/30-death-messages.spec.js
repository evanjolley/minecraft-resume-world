import { test, expect } from './fixtures.js'
import {
  PAD_X0, PAD_Y, PAD_Z, teleport, waitTicks, settleOnGround,
  chatCommand, playerName,
  markChat, chatLinesSince,
} from './helpers/world.js'
import { shot } from './helpers/shots.js'

// Death messages. An unwired system still prints the generic 'Evan died', so every assertion pins the whole string.
// Strings are from minecraft.wiki/w/Death_messages (en_us.json), spelled out rather than imported from src/deathMessages.js so this is not a tautology.

const VOID_Y = -70

// Read off the DOM since rendering is under test.
const mark = markChat
const linesSince = chatLinesSince

const waitForDeath = (page) =>
  page.waitForFunction(() => window.game.survival.dead, null, { timeout: 15_000, polling: 20 })

const deathLine = async (page, from) =>
  (await linesSince(page, from)).find((l) => l.kind === 'system')

// Die via survival.js's damage path with its real cause literals, for causes too slow to reach in a test (drowning, burning).
async function dieOf(page, cause) {
  const from = await mark(page)
  await page.evaluate((c) => window.game.survival.damage(20, c), cause)
  await waitTicks(page, 2)
  return deathLine(page, from)
}

test.describe('death messages', () => {
  test('falling out of the world says so, in plain white system chat',
    async ({ page }) => {
      const who = await playerName(page)
      const from = await mark(page)

      await teleport(page, 0.5, VOID_Y + 4, 0.5)
      await waitForDeath(page)
      await waitTicks(page, 2)

      const line = await deathLine(page, from)
      expect(line?.text).toBe(`${who} fell out of the world`)

      // Deaths carry no formatting code, so 'system' (white), not 'join' (yellow).
      expect(line?.kind).toBe('system')
    })

  test('a long fall is a high place and a short one is the ground, and they differ',
    async ({ page, flatGround }) => {
      // On a fixture pad: specs share one page, so terrain height under a fixed column is unknown.
      await flatGround.build()
      const who = await playerName(page)

      // Vanilla splits at five blocks fallen. The peak is sampled on the first airborne tick and only loses height, so 4.9 stays under 5 and above 4.
      // Alive before the drop is asserted: a stale death would return a pre-mark line.
      expect(await page.evaluate(() => window.game.survival.dead),
        'the player was already dead before the drop').toBe(false)
      let from = await mark(page)
      // Fall damage is floor(d - 3), so 23 blocks kills from full health; the fall must be real to carry a distance.
      await teleport(page, PAD_X0 + 0.5, PAD_Y + 30, PAD_Z + 0.5)
      await waitForDeath(page)
      await waitTicks(page, 2)
      const since = await linesSince(page, from)
      expect(since.find((l) => l.kind === 'system')?.text,
        `chat since the mark: ${JSON.stringify(since)}`).toBe(`${who} fell from a high place`)

      // A 4.9-block drop costs one half-heart, fatal at 1 health. reset() first: respawn.js zeroes a corpse's gravity.
      await page.evaluate(() => window.game.survival.reset())
      await teleport(page, PAD_X0 + 0.5, PAD_Y, PAD_Z + 0.5)
      await settleOnGround(page)
      await page.evaluate(() => {
        window.game.survival.clearFallTracking()
        window.game.survival.damage(19, 'generic')
      })

      from = await mark(page)
      await teleport(page, PAD_X0 + 0.5, PAD_Y + 4.9, PAD_Z + 0.5)
      await waitForDeath(page)
      await waitTicks(page, 2)

      expect((await deathLine(page, from))?.text).toBe(`${who} hit the ground too hard`)
    })

  test('drowning, lava, burning and starving each get their own line',
    async ({ page }) => {
      const who = await playerName(page)

      expect((await dieOf(page, 'drown'))?.text).toBe(`${who} drowned`)
      await page.evaluate(() => window.game.survival.reset())

      expect((await dieOf(page, 'lava'))?.text).toBe(`${who} tried to swim in lava`)
      await page.evaluate(() => window.game.survival.reset())

      // death.attack.onFire (carried fire after lava). inFire needs a fire block, which this world lacks.
      expect((await dieOf(page, 'onFire'))?.text).toBe(`${who} burned to death`)
      await page.evaluate(() => window.game.survival.reset())

      // HUNGER_DRAIN_ENABLED is false, but the starve row is asserted for the day it flips.
      expect((await dieOf(page, 'starve'))?.text).toBe(`${who} starved to death`)
    })

  test('/kill reports being killed, not falling out of the world',
    async ({ page }) => {
      const who = await playerName(page)
      const from = await mark(page)

      await chatCommand(page, '/kill')
      await waitForDeath(page)
      await waitTicks(page, 2)

      // /kill is death.attack.genericKill since 1.16, not the out-of-world string. Both bypass damage(), so they are easy to collapse.
      expect((await deathLine(page, from))?.text).toBe(`${who} was killed`)
    })

  test('the death screen shows the same sentence under You Died!',
    async ({ page }) => {
      const who = await playerName(page)

      // The void, a different cause from the tests above, so a hardcoded screen would show.
      await teleport(page, 0.5, VOID_Y + 4, 0.5)
      await waitForDeath(page)
      await waitTicks(page, 2)

      await expect(page.locator('#death')).toBeVisible()
      await expect(page.locator('#death-message'))
        .toHaveText(`${who} fell out of the world`)

      await shot(page, 'death-message')
    })

  test('the message uses the bare name -- no rank, no chat brackets',
    async ({ page }) => {
      // Tested against Evan, the roster entry with an [Admin] prefix: a death line uses the bare name, not the chat format or rank.
      const evan = await page.evaluate(
        () => window.game.roster.displayNameOf(window.game.EVAN_ID))
      const prefix = await page.evaluate(
        () => window.game.roster.get(window.game.EVAN_ID)?.prefix?.text ?? null)
      expect(prefix, 'Evan lost his rank, so this test can no longer catch the bug')
        .toBeTruthy()

      const from = await mark(page)
      await page.evaluate((id) => {
        const { game } = window
        game.chat.announceDeath(game.roster.displayNameOf(id), { cause: 'lava' })
      }, 'npc:evan')
      await waitTicks(page, 1)

      const line = (await linesSince(page, from))[0]
      expect(line.text).toBe(`${evan} tried to swim in lava`)
      expect(line.text).not.toContain('<')
      expect(line.text).not.toContain(prefix)
    })
})
