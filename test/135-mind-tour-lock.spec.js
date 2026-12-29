import { test, expect } from './fixtures.js'
import { teleport, settleOnGround, SURFACE_Y } from './helpers/world.js'
import { createEvanMind } from '../src/evanMind/index.js'
import { HUB } from '../src/poi.js'

/*
 * THE MIND YIELDS TO THE TOOLS. take_to_place (src/tour.js) walks AI Evan
 * leg by leg and pauses between legs; before the hold, his mind took the
 * legs back in those pauses, read the trip as "player_teleported" and walked
 * him off. Pure checks of the hold on a fake body, then the real tour with
 * the mind running.
 */

/* ------------------------------------------------------------------ *
 * Pure: a fake body on a flat floor
 * ------------------------------------------------------------------ */

function rig() {
  let now = 0
  let drive = null
  const npc = {
    position: [0.5, 1, 0.5],
    setDrive: (fn) => { drive = fn },
    lookAt() {}, swing() {},
    relocate(p) { npc.position = [...p] },
  }
  const visitor = [5.5, 1, 0.5]
  const mind = createEvanMind({
    npc,
    playerPos: () => visitor,
    solidAt: (x, y) => y <= 0,
    pois: { list: () => [], poiAt: () => null, get: () => null },
    planner: 'local',
    clock: () => now,
    random: () => 0.5,
  })
  const tick = (secs = 0.05) => { now += secs * 1000; return drive?.(secs) }
  return { mind, npc, visitor, tick, advance: (ms) => { now += ms } }
}

test('hold: the mind stops driving, thinking and adopting until released', () => {
  const { mind, tick, visitor } = rig()
  mind.start()
  tick()
  expect(mind.goal?.status).toBe('running')
  const decisions = mind.state.decisions.length

  const release = mind.hold('take_to_place')
  expect(mind.held).toBe(true)
  expect(mind.goal.status).toBe('yielded')
  /* Things that would normally make him react: a far trip, a crowd. */
  visitor[0] = 400
  for (let i = 0; i < 200; i++) expect(tick()).toBeNull()
  visitor[0] = 0.6
  for (let i = 0; i < 40; i++) expect(tick()).toBeNull()
  expect(mind.state.decisions.length).toBe(decisions)
  expect(mind.setGoal({ goal: 'wander_near' })).toBe(false)

  release()
  release() // idempotent
  expect(mind.held).toBe(false)
  /* The first tick back picks a fresh goal, and the trip is not news. */
  tick()
  expect(mind.state.decisions.length).toBe(decisions + 1)
  expect(mind.goal.status).toBe('running')
  expect(mind.state.decisions.at(-1).goal).not.toBe('teleport_with_player')
})

test('hold: holds stack, and during() releases on a throw', async () => {
  const { mind } = rig()
  mind.start()
  const a = mind.hold('take_to_place')
  const b = mind.hold('walk_to')
  a()
  expect(mind.held).toBe(true)
  b()
  expect(mind.held).toBe(false)
  await expect(mind.during('walk_to', async () => {
    expect(mind.held).toBe(true)
    throw new Error('stuck')
  })).rejects.toThrow('stuck')
  expect(mind.held).toBe(false)
  /* A linger keeps the hold a little longer. */
  await mind.during('take_to_place', async () => 1, { linger: 150 })
  expect(mind.held).toBe(true)
  await new Promise((r) => setTimeout(r, 250))
  expect(mind.held).toBe(false)
})

/* ------------------------------------------------------------------ *
 * In the engine: the offline brain's tour, with his mind running
 * ------------------------------------------------------------------ */

const NEAR_EVAN = [HUB.spawnX + 0.5 + 1, SURFACE_Y, HUB.spawnZ + 0.5 - 3]

async function chat(page, text) {
  await page.keyboard.press('KeyT')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })
}

test('with the mind on, a tour holds it for the whole trip and walk, then hands back', async ({ page }) => {
  test.setTimeout(150_000)
  try {
    await page.evaluate(() => {
      const g = window.game
      g.aiEvan._setTalking(false)
      g.aiEvan.relocate(g.EVAN_DROP)
      g.roster.setName(g.LOCAL_ID, 'Guest')
      g.roster.forget()
    })
    await teleport(page, ...NEAR_EVAN)
    await settleOnGround(page)
    await page.waitForFunction(() => window.game.aiEvan.session
      && [...document.querySelectorAll('#chat-lines .chat-line')].at(-1)?.textContent.includes('What should I call you'), null, { timeout: 15_000 })
    await chat(page, 'my name is Tess')
    await page.waitForFunction(() => !window.game.aiEvan.session.busy, null, { timeout: 15_000 })
    await page.waitForTimeout(1000)

    /* The mind on, wandering: left alone it walks him around. Record every
     * tick whether the mind was held and whether it changed goal. */
    await page.evaluate(() => {
      const { game, noa } = window
      game.evanMind.usePlanner('local')
      game.evanMind.start()
      game.evanMind.setGoal({ goal: 'wander_near' })
      window.__lock = { heldSeen: false, decisionsWhileHeld: 0 }
      let n = game.evanMind.state.decisions.length
      window.__lockTimer = setInterval(() => {
        const m = game.evanMind
        if (m.held) {
          window.__lock.heldSeen = true
          if (m.state.decisions.length !== n) window.__lock.decisionsWhileHeld++
        }
        n = m.state.decisions.length
        /* Follow two blocks behind him, the way the tour spec does. */
        const [x, y, z] = game.EVAN_POS
        const [px, , pz] = noa.ents.getPosition(noa.playerEntity)
        if (Math.hypot(px - x, pz - z) <= 40) noa.ents.setPosition(noa.playerEntity, [x + 1.5, y + 0.2, z + 1.5])
      }, 100)
    })

    /* Count, not presence: the chat log outlives a test in the same worker,
     * so after 112's tour an old "Here we are" is already on screen and the
     * wait used to pass before this tour had left the hub. */
    const arrivals = () => [...document.querySelectorAll('#chat-lines .chat-line')]
      .filter((el) => /Here we are/.test(el.textContent)).length
    const before = await page.evaluate(arrivals)
    await chat(page, 'give me a tour')
    await page.waitForFunction((n) => [...document.querySelectorAll('#chat-lines .chat-line')]
      .filter((el) => /Here we are/.test(el.textContent)).length > n, before, { timeout: 90_000 })

    const r = await page.evaluate(() => {
      const { game } = window
      const t = game.aiEvan.session.transcript.flatMap((m) => (Array.isArray(m.content) ? m.content : []))
      const res = t.filter((b) => b.type === 'tool_result').at(-1)
      const trip = res ? JSON.parse(res.content) : null
      const f = trip && game.evanPois.get(trip.place)?.features.find((x) => x.id === trip.feature)
      return { trip, feature: f, evan: [...game.EVAN_POS], held: game.evanMind.held, lock: window.__lock }
    })
    expect(r.trip).toMatchObject({ arrived: true, place: 'omaha', walked: true })
    expect(r.lock.heldSeen).toBe(true)
    expect(r.lock.decisionsWhileHeld).toBe(0)
    /* Still at the stop: the hold lingers while he talks about it. */
    expect(r.held).toBe(true)
    expect(Math.hypot(r.evan[0] - r.feature.x, r.evan[2] - r.feature.z)).toBeLessThan(2.5)

    /* And then the mind has him again, with a fresh goal. */
    await page.waitForFunction(() => !window.game.evanMind.held, null, { timeout: 15_000 })
    await page.waitForFunction(() => window.game.evanMind.goal?.status === 'running', null, { timeout: 5000 })
  } finally {
    await page.evaluate(() => {
      clearInterval(window.__lockTimer)
      window.game.evanMind.stop()
    })
    await page.evaluate(() => window.game.travel.teleportToHub())
    await page.waitForFunction(() => window.game.dimensions.active === 'overworld', null, { timeout: 15_000 })
    await page.evaluate(() => {
      const g = window.game
      g.aiEvan._setTalking(false)
      g.aiEvan.relocate(g.EVAN_DROP)
      g.useBrain('stub')
      g.roster.setName(g.LOCAL_ID, 'Guest')
      g.roster.forget()
    })
  }
})
