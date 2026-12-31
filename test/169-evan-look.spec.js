import { test, expect } from './fixtures.js'
import { teleport, waitTicks, settleOnGround, SURFACE_Y } from './helpers/world.js'

/*
 * WHERE AI EVAN'S HEAD POINTS (src/npc.js, stepLook).
 *
 * Evan, from play: "AI Evan is always looking at me, even when he is running
 * away." The head used to aim at the visitor every tick with no clamp, so a
 * walk away from you was a walk with his face turned backwards. Vanilla mobs
 * do three things instead, and these specs hold him to them:
 *
 * - walking, the head leads with the body along the travel heading
 * - standing near you, LookAtPlayerGoal looks now and then, not always
 * - the head never turns more than 75 degrees from the body
 *
 * The look goals roll dice, so every test seeds them (_setLookRandom).
 */

const HEAD_MAX = (75 * Math.PI) / 180
const EPS = 1e-3

/** A small seeded PRNG (mulberry32), so a run is the same run every time. */
const SEEDED = `(seed) => () => {
  seed |= 0; seed = (seed + 0x6D2B79F5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}`

const evanAt = (page) => page.evaluate(() => [...window.game.aiEvan.position])

async function resetEvan(page) {
  await page.evaluate(() => {
    window.game.aiEvan._setTalking(false)
    window.game.aiEvan._setLookRandom(null)
    window.game.aiEvan._reset()
  })
  await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 5000 })
}

test.beforeEach(async ({ page }) => { await resetEvan(page) })
test.afterEach(async ({ page }) => { await resetEvan(page) })

test('walking away from the visitor, his head faces where he is going', async ({ page }) => {
  const start = await evanAt(page)
  // The visitor two blocks behind him; he walks six blocks the other way.
  // West, -x: six east of him the hub's plaques by spawn (x 6 and 7) stand
  // in his way, and the walk round them is not "where he is going".
  await teleport(page, start[0] + 2, SURFACE_Y + 1, start[2])
  await settleOnGround(page)
  const r = await page.evaluate(async ({ target, src }) => {
    const e = window.game.aiEvan
    e._setLookRandom(eval(src)(7))
    const samples = []
    const f = () => {
      const v = e.velocity
      const l = e.look
      samples.push({ speed: Math.hypot(v[0], v[2]), travel: Math.atan2(v[0], v[2]), head: l.worldHeadYaw, rel: l.headYaw })
    }
    window.noa.on('tick', f)
    await e.walkTo(target)
    window.noa.off('tick', f)
    return samples
  }, { target: [start[0] - 6, start[2]], src: SEEDED })

  const delta = (a, b) => {
    let d = (b - a) % (Math.PI * 2)
    if (d > Math.PI) d -= Math.PI * 2
    if (d < -Math.PI) d += Math.PI * 2
    return Math.abs(d)
  }
  const moving = r.filter((s) => s.speed > 1)
  expect(moving.length, 'he never got going').toBeGreaterThan(20)
  /* The turn from facing the visitor to facing the way he goes is a
   * LookControl turn, 10 degrees a vanilla tick: under a second. After it,
   * the head stays within 30 degrees of travel. */
  const firstAhead = moving.findIndex((s) => delta(s.travel, s.head) < Math.PI / 6)
  expect(firstAhead, 'his head never came round to face the way he walks').toBeGreaterThanOrEqual(0)
  expect(firstAhead).toBeLessThan(30)
  const after = moving.slice(firstAhead)
  const ahead = after.filter((s) => delta(s.travel, s.head) < Math.PI / 6).length
  expect(ahead / after.length).toBeGreaterThan(0.9)
  // Never looking back over his shoulder at the visitor behind him.
  for (const s of after) expect(delta(s.travel, s.head)).toBeLessThanOrEqual(HEAD_MAX + 0.2)
  for (const s of r) expect(Math.abs(s.rel)).toBeLessThanOrEqual(HEAD_MAX + EPS)
})

test('standing near the visitor, he looks at them sometimes, not every tick', async ({ page }) => {
  const start = await evanAt(page)
  /* Five blocks off: inside LookAtPlayerGoal's 8, outside the greeting, and
   * marked talking so no greeting opens a conversation and holds his gaze. */
  await page.evaluate(() => window.game.aiEvan._setTalking(true))
  // West: five east of him is the hub's plaque at x 7.
  await teleport(page, start[0] - 5, SURFACE_Y + 1, start[2])
  await settleOnGround(page)
  // A greeting from an earlier test is a conversation; let it go quiet first.
  await page.waitForFunction(() => !window.game.aiEvan.look.engaged, null, { timeout: 15000 })
  await waitTicks(page, 2)
  const r = await page.evaluate(async (src) => {
    const e = window.game.aiEvan
    e._setLookRandom(eval(src)(11))
    const out = []
    await new Promise((res) => {
      const t0 = performance.now()
      const f = () => {
        const l = e.look
        const here = e.position
        const p = window.noa.ents.getPosition(window.noa.playerEntity)
        let d = (Math.atan2(p[0] - here[0], p[2] - here[2]) - l.worldHeadYaw) % (Math.PI * 2)
        if (d > Math.PI) d -= Math.PI * 2
        if (d < -Math.PI) d += Math.PI * 2
        out.push({ atPlayer: Math.abs(d) < 0.15, goal: l.atPlayer, rel: l.headYaw, engaged: l.engaged })
        if (performance.now() - t0 > 10_000) { window.noa.off('tick', f); res() }
      }
      window.noa.on('tick', f)
    })
    return out
  }, SEEDED)

  expect(r.length).toBeGreaterThan(100)
  expect(r.some((s) => s.engaged), 'a conversation held his gaze').toBe(false)
  const looking = r.filter((s) => s.atPlayer).length / r.length
  expect(looking, 'he never looked at the visitor').toBeGreaterThan(0.05)
  expect(looking, 'he stared at the visitor the whole time').toBeLessThan(0.9)
  expect(r.some((s) => s.goal) && r.some((s) => !s.goal)).toBe(true)
  for (const s of r) expect(Math.abs(s.rel)).toBeLessThanOrEqual(HEAD_MAX + EPS)
})

test('when you speak to him he looks at you, and lets go once it is quiet', async ({ page }) => {
  const start = await evanAt(page)
  await page.evaluate(() => window.game.aiEvan._setTalking(true))
  await teleport(page, start[0] + 5, SURFACE_Y + 1, start[2])
  await settleOnGround(page)
  const r = await page.evaluate(async (src) => {
    const e = window.game.aiEvan
    // Dice that never start a goal on their own, so only the conversation acts.
    e._setLookRandom(() => 0.999)
    e._markHeard('hello')
    const ticks = (n) => new Promise((res) => {
      let k = 0
      const f = () => { if (++k >= n) { window.noa.off('tick', f); res() } }
      window.noa.on('tick', f)
    })
    await ticks(30)
    const during = { engaged: e.look.engaged, atPlayer: e.look.atPlayer }
    await new Promise((res) => setTimeout(res, 3000 + 4500))
    const after = { engaged: e.look.engaged, atPlayer: e.look.atPlayer }
    return { during, after }
  }, SEEDED)
  expect(r.during).toEqual({ engaged: true, atPlayer: true })
  expect(r.after).toEqual({ engaged: false, atPlayer: false })
})
