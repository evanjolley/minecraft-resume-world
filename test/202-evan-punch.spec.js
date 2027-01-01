import { test, expect } from './fixtures.js'
import { teleport, settleOnGround, look, waitTicks, waitGameMs, useGamemode } from './helpers/world.js'

// Punching AI Evan (src/evanPunch.js): he is knocked back, punches back within a few seconds,
// costs half a heart in adventure and none in creative, and never takes the visitor below one heart.

const PUNCH_BACK_MS = 4000

/** Look at his chest from wherever the visitor stands. */
async function aimAtEvan(page) {
  const [e, p] = await page.evaluate(() => [window.game.aiEvan.position,
    window.noa.ents.getPosition(window.noa.playerEntity)])
  const heading = Math.atan2(e[0] - p[0], e[2] - p[2])
  const pitch = Math.atan2((p[1] + 1.62) - (e[1] + 1.2), Math.hypot(e[0] - p[0], e[2] - p[2]))
  await look(page, { heading, pitch })
}

/** Stand two blocks from him and look at his chest. */
async function faceEvan(page) {
  await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 10_000 })
  const e = await page.evaluate(() => window.game.aiEvan.position)
  await teleport(page, e[0] - 2, e[1], e[2])
  await settleOnGround(page)
  await aimAtEvan(page)
}

/**
 * Swing at him until `key` in his stats passes `n`. He answers at most once every few seconds, and
 * only a swing while no answer is pending: hitting him again mid step-in just knocks him back out of reach.
 */
const swingUntil = (page, key, n) => expect.poll(async () => {
  if (!await page.evaluate(() => window.game.evanPunch.pending)) {
    // A landed hit that starts no answer (inside his few seconds) knocks him away; step back in.
    await faceEvan(page)
    await punch(page)
  }
  await waitTicks(page, 8)
  return stat(page, key)
}, { timeout: 12_000, intervals: [100] }).toBeGreaterThan(n)

const stat = (page, key) => page.evaluate((k) => window.game.evanPunch.stats[k], key)
const punch = (page) => page.evaluate(() => { window.noa.inputs.down.emit('fire') })
const state = (page) => page.evaluate(() => ({
  evan: [...window.game.aiEvan.position],
  health: window.game.survival.health,
  stats: { ...window.game.evanPunch.stats },
  hurt: window.game.evanPunch.hurt,
}))

test.beforeEach(async ({ page }) => {
  await page.evaluate(() => window.game.aiEvan._setTalking(false))
})

// Later specs expect him at home: put him back after the knockbacks and step-ins.
test.afterEach(async ({ page }) => {
  await page.evaluate(() => {
    const e = window.game.aiEvan
    e._setTalking(false)
    e._reset()
  })
  await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 10_000 })
})

test('a punch knocks him back, and he punches back for half a heart in adventure', async ({ page }) => {
  await faceEvan(page)
  expect(await page.evaluate(() => window.game.evanPunch.targeted())).toBe(true)
  const before = await state(page)
  await punch(page)
  const hit = await state(page)
  expect(hit.stats.hits).toBe(before.stats.hits + 1)
  expect(hit.hurt).toBe(true)

  await waitGameMs(page, 400)
  const after = await state(page)
  expect(after.evan[0] - before.evan[0]).toBeGreaterThan(0.8)

  await page.waitForFunction((n) => window.game.evanPunch.stats.punches > n,
    before.stats.punches, { timeout: PUNCH_BACK_MS })
  expect(await page.evaluate(() => window.game.survival.health)).toBe(before.health - 1)
  // The first hit of a session gets a canned line, not a model call.
  await expect.poll(() => page.evaluate(() => [...document.querySelectorAll('#chat-lines .chat-line')]
    .some((el) => el.textContent.includes('Ow! Okay, you asked for it.')))).toBe(true)
})

test('the attack cooldown holds: two clicks in one tick land once', async ({ page }) => {
  await faceEvan(page)
  await waitGameMs(page, 600)
  const before = await state(page)
  await page.evaluate(() => {
    window.noa.inputs.down.emit('fire')
    window.noa.inputs.down.emit('fire')
  })
  expect(await stat(page, 'hits')).toBe(before.stats.hits + 1)
})

test('many punches never take the visitor below one heart', async ({ page }) => {
  // Regeneration heals between punches, so each round starts at the edge and the lowest health is tracked.
  await page.evaluate(() => {
    const g = window.game
    g.punchLowest = Infinity
    g.punchOff = g.survival.onChange((st) => { g.punchLowest = Math.min(g.punchLowest, st.health) })
  })
  for (let i = 0; i < 3; i++) {
    await page.evaluate(() => { window.game.survival.health = 2.5 })
    await faceEvan(page)
    const n = await stat(page, 'punches')
    await swingUntil(page, 'punches', n)
  }
  const lowest = await page.evaluate(() => {
    const g = window.game
    g.punchOff()
    return g.punchLowest
  })
  expect(lowest).toBeGreaterThanOrEqual(2)
  expect(lowest).toBeLessThanOrEqual(3)
  expect(await page.evaluate(() => window.game.survival.dead)).toBe(false)
})

test('in creative he still swings but the visitor takes nothing', async ({ page }) => {
  await useGamemode(page, 'creative')
  await faceEvan(page)
  const before = await state(page)
  await swingUntil(page, 'swings', before.stats.swings)
  const after = await state(page)
  expect(after.stats.punches).toBe(before.stats.punches)
  expect(after.health).toBe(before.health)
})
