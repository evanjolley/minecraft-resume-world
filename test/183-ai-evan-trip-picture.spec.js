import { DatabaseSync } from 'node:sqlite'
import { test, expect } from './fixtures.js'
import { teleport, settleOnGround, SURFACE_Y } from './helpers/world.js'
import { handleEvan } from '../worker/agent/route.js'
import { MemoryStore, nodeSql } from '../worker/agent/memory.js'
import { mockUpstream } from '../worker/agent/mock.js'
import { HUB } from '../src/poi.js'
import { localPlan } from '../src/evanMind/planner.js'

/*
 * THE LIVE SESSION OF 2026-12-30, as specs. A visitor at Omaha said "hey"
 * and "what can you do?" to AI Evan (Chrome, M4 Pro). What they saw:
 *
 *   - a quick fade to black that stayed black, audio still playing, until a
 *     tab switch brought the picture back (travel.js setFade);
 *   - the reply never shown, and the approach greeting said three times
 *     instead (npc.js: a trip ended the conversation mid-reply);
 *   - trips nobody asked for, Omaha -> Harvard -> Bilibili -> New York,
 *     while climbing stairs (evanMind guideTo / lead_tour_step).
 */

const NEAR_EVAN = [HUB.spawnX + 0.5 + 1, SURFACE_Y, HUB.spawnZ + 0.5 - 3]
const REPLY = 'I can walk you around the places in my life. There is a tour through school, Harvard, a few jobs and a parkour spot.'
const GREETING = /AI version of Evan/

async function chat(page, text) {
  await page.keyboard.press('KeyT')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })
}

const evanLines = (page) => page.evaluate(() => [...document.querySelectorAll('#chat-lines .chat-line')]
  .map((el) => el.textContent).filter((t) => /<Evan>/.test(t)).map((t) => t.replace(/^.*<Evan>\s*/, '')))

/* The fade as drawn: lifted means hidden, or fully transparent. */
const fadeLifted = () => {
  const el = document.getElementById('travel-fade')
  if (!el) return true
  const cs = getComputedStyle(el)
  return cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.02
}

/* Stands the visitor beside Evan, wherever he is. */
const besideEvan = (page) => page.evaluate(() => {
  const [x, y, z] = window.game.EVAN_POS
  window.noa.ents.setPosition(window.noa.playerEntity, [x + 1.5, y + 0.2, z + 1.5])
})

async function stranger(page) {
  await page.evaluate(() => {
    const g = window.game
    g.evanMind.stop?.()
    g.aiEvan._setTalking(false)
    g.aiEvan.relocate(g.EVAN_DROP)
    g.useBrain('stub')
    g.roster.setName(g.LOCAL_ID, 'Guest')
    g.roster.forget()
  })
}

async function home(page) {
  await page.evaluate(() => {
    document.getElementById('stuck-transition')?.remove()
    const e = window.game.aiEvan
    e._setPacing(false)
    e._speak({ type: 'retract' })
  })
  await page.evaluate(() => window.game.travel.teleportToHub())
  await page.waitForFunction(() => window.game.dimensions.active === 'overworld' && !window.game.travel.busy, null, { timeout: 20_000 })
  await stranger(page)
}

/* A CSS transition that never finishes, the way Evan's Chrome left the
 * fade: whatever the inline style says, the opacity animates for minutes. */
const stickTransitions = (page) => page.evaluate(() => {
  const s = document.createElement('style')
  s.id = 'stuck-transition'
  s.textContent = '#travel-fade { transition: opacity 600s linear !important }'
  document.head.appendChild(s)
})

test.afterEach(async ({ page }) => { await home(page) })

test('a trip whose fade transition never finishes still gives the picture back, with no tab switch', async ({ page }) => {
  test.setTimeout(60_000)
  await stickTransitions(page)
  const hidden = await page.evaluate(() => {
    window.__vis = 0
    document.addEventListener('visibilitychange', () => window.__vis++)
    return document.hidden
  })
  expect(hidden).toBe(false)
  await page.evaluate(() => window.game.travel.teleportToPoi('harvard'))
  await page.waitForFunction(() => window.game.dimensions.active === 'poi:harvard' && !window.game.travel.busy, null, { timeout: 20_000 })
  /* Within the fade's own length plus a beat, not the watchdog's seconds. */
  await page.waitForFunction(fadeLifted, null, { timeout: 600, polling: 50 })
  expect(await page.evaluate(() => window.__vis)).toBe(0)
  /* And the render loop is drawing. */
  expect(await page.evaluate(() => window.game.renderState().msSinceRender)).toBeLessThan(1000)
})

test('the watchdog lifts a fade that is drawn black though its style says transparent', async ({ page }) => {
  test.setTimeout(30_000)
  await page.evaluate(() => window.game.travel.teleportToHub())
  await page.waitForFunction(() => !window.game.travel.busy, null, { timeout: 20_000 })
  /* The trip's own fade has settled. */
  await page.waitForTimeout(500)
  /* Opaque at once, then asked to lift under a transition that never ends:
   * the style says '0', the screen stays black. */
  await page.evaluate(() => {
    const el = document.getElementById('travel-fade')
    el.style.transition = 'none'
    el.style.visibility = 'visible'
    el.style.opacity = '1'
    getComputedStyle(el).opacity
  })
  await stickTransitions(page)
  await page.evaluate(() => {
    const el = document.getElementById('travel-fade')
    el.style.transition = ''
    el.style.opacity = '0'
  })
  expect(await page.evaluate(() => parseFloat(getComputedStyle(document.getElementById('travel-fade')).opacity))).toBeGreaterThan(0.9)
  await page.waitForFunction(fadeLifted, null, { timeout: 5000, polling: 100 })
  const said = await page.evaluate(() => window.game.renderState().repairs.map((r) => r.what))
  expect(said.some((w) => /travel fade opaque/.test(w))).toBe(true)
})

test('"what can you do?" at Omaha: the reply is shown, the trip to Harvard ends in a picture, one greeting', async ({ page }) => {
  test.setTimeout(150_000)
  const memory = new MemoryStore(nodeSql(new DatabaseSync(':memory:')))
  const upstream = async (args) => {
    const last = args.messages.findLast((m) => m.role !== 'system')
    if (typeof last?.content === 'string' && /what can you do/i.test(last.content)) {
      if (typeof args.onText === 'function') for (const p of REPLY.match(/[\s\S]{1,6}/g)) args.onText(p)
      return {
        content: [{ type: 'text', text: REPLY }, { type: 'tool_use', id: `t_${Date.now()}`, name: 'take_to_place', input: { place: 'harvard' } }],
        stop_reason: 'tool_use', usage: { input_tokens: 400, output_tokens: 40 },
      }
    }
    return mockUpstream(args)
  }
  await page.route('**/api/evan', async (route) => {
    const res = await handleEvan(new Request('http://localhost/api/evan', {
      method: 'POST', body: route.request().postData(), headers: { 'content-type': 'application/json' },
    }), {}, { memory, upstream, chunks: [] })
    await route.fulfill({ status: res.status, contentType: res.headers.get('content-type') ?? 'application/json', body: await res.text() })
  })
  try {
    await stranger(page)
    await page.evaluate(() => window.game.useBrain('evan'))
    await stickTransitions(page)
    await page.evaluate(() => window.game.travel.teleportToPoi('omaha'))
    await page.waitForFunction(() => window.game.dimensions.active === 'poi:omaha' && !window.game.travel.busy, null, { timeout: 20_000 })
    await page.waitForTimeout(800)
    await besideEvan(page)
    await page.waitForFunction(() => [...document.querySelectorAll('#chat-lines .chat-line')].some((el) => /AI version of Evan/.test(el.textContent)), null, { timeout: 10_000 })
    await chat(page, 'hey')
    await page.waitForFunction(() => !window.game.aiEvan.session.busy, null, { timeout: 15_000 })
    await page.waitForTimeout(1200)
    /* Paced, as on the live site. */
    await page.evaluate(() => window.game.aiEvan._setPacing(true))
    await chat(page, 'what can you do?')
    await page.waitForFunction(() => window.game.dimensions.active === 'poi:harvard' && !window.game.travel.busy, null, { timeout: 60_000 })
    await page.waitForFunction(fadeLifted, null, { timeout: 600, polling: 50 })
    /* Keep beside him through the turn's walk, like a visitor would. */
    await page.waitForFunction(() => !window.game.aiEvan.session.busy && !window.game.aiEvan.composing, null, { timeout: 60_000 })

    const lines = await evanLines(page)
    const all = lines.join(' ')
    expect(all).toContain('I can walk you around the places in my life')
    expect(all).toContain('a few jobs and a parkour spot')
    expect(lines.filter((l) => GREETING.test(l))).toHaveLength(1)
    /* The chat line is on top, not under a black overlay. */
    const onTop = await page.evaluate(() => {
      const el = [...document.querySelectorAll('#chat-lines .chat-line')].at(-1)
      const r = el.getBoundingClientRect()
      const hit = document.elementFromPoint(r.left + 4, r.top + r.height / 2)
      return hit?.id !== 'travel-fade'
    })
    expect(onTop).toBe(true)
    expect(await page.evaluate(() => window.game.renderState().msSinceRender)).toBeLessThan(1000)
  } finally {
    await page.unroute('**/api/evan')
  }
})

test('trips and walking back to him never repeat the greeting, and a paced reply survives a trip', async ({ page }) => {
  test.setTimeout(120_000)
  await stranger(page)
  await teleport(page, ...NEAR_EVAN)
  await settleOnGround(page)
  await page.waitForFunction(() => [...document.querySelectorAll('#chat-lines .chat-line')].at(-1)?.textContent.includes('What should I call you'), null, { timeout: 10_000 })
  await chat(page, 'my name is Tess')
  await page.waitForFunction(() => !window.game.aiEvan.session.busy && !window.game.aiEvan.composing, null, { timeout: 15_000 })

  /* A long paced line in his mouth, then the visitor is carried off. */
  const LONG = 'Give me a second, I was just looking at how the roof on this build came together, it took a while.'
  await page.evaluate((t) => { window.game.aiEvan._setPacing(true); window.game.aiEvan._speak({ type: 'say', text: t }) }, LONG)
  await page.evaluate(() => window.game.travel.teleportToPoi('omaha'))
  await page.waitForFunction(() => window.game.dimensions.active === 'poi:omaha' && !window.game.travel.busy, null, { timeout: 20_000 })
  await page.waitForFunction((t) => [...document.querySelectorAll('#chat-lines .chat-line')].some((el) => el.textContent.includes(t.slice(-20))), LONG, { timeout: 30_000 })

  for (const place of ['harvard', 'bilibili']) {
    await page.evaluate((p) => window.game.travel.teleportToPoi(p), place)
    await page.waitForFunction((p) => window.game.dimensions.active === `poi:${p}` && !window.game.travel.busy, place, { timeout: 20_000 })
    await page.waitForTimeout(600)
    await besideEvan(page)
    await page.waitForTimeout(800)
  }
  /* Walked off for real and back: still not a stranger. */
  await page.evaluate(() => {
    const [x, y, z] = window.game.EVAN_POS
    window.noa.ents.setPosition(window.noa.playerEntity, [x + 12, y + 0.2, z])
  })
  await page.waitForTimeout(800)
  await besideEvan(page)
  await page.waitForTimeout(800)
  const lines = await evanLines(page)
  expect(lines.filter((l) => GREETING.test(l)), lines.join('\n')).toHaveLength(1)
})

test('his mind never takes the visitor on a trip', async ({ page }) => {
  /* The rules: an idle visitor gets a look around, not a tour stop. */
  const s = {
    player: { poi: 'omaha', dist: 6, idleS: 40 }, evan: { poi: 'omaha' }, events: [], recentChat: [],
    pois: [{ id: 'omaha' }, { id: 'harvard' }], visited: ['omaha'], history: [],
  }
  for (let i = 0; i < 10; i++) expect(['guide_to', 'lead_tour_step']).not.toContain(localPlan(s, () => i / 10).goal)

  test.setTimeout(60_000)
  await page.evaluate(() => window.game.travel.teleportToPoi('omaha'))
  await page.waitForFunction(() => window.game.dimensions.active === 'poi:omaha' && !window.game.travel.busy, null, { timeout: 20_000 })
  await page.evaluate(() => {
    const g = window.game
    window.__trips = 0
    g.travel.onTravel(() => window.__trips++)
    g.evanMind.usePlanner('local')
    g.evanMind.start()
    /* What the remote planner picked on the live site, and a named place. */
    g.evanMind.setGoal({ goal: 'lead_tour_step', args: {} })
  })
  await page.waitForTimeout(2500)
  await page.evaluate(() => window.game.evanMind.setGoal({ goal: 'guide_to', args: { poi: 'nologo-ny' } }))
  await page.waitForTimeout(2500)
  const r = await page.evaluate(() => ({ trips: window.__trips, at: window.game.dimensions.active, busy: window.game.travel.busy }))
  await page.evaluate(() => window.game.evanMind.stop())
  expect(r).toEqual({ trips: 0, at: 'poi:omaha', busy: false })
})

/*
 * SNAPPY TRIPS. The black between places is the fade out, the world switch,
 * the hold for the ground and the fade in. Measured here as the time the
 * overlay is drawn at all (visibility not hidden) per trip, worlds prewarmed
 * the way a hub sign or AI Evan's reply prewarms them. Bounded for the
 * software rasteriser; the numbers are logged for comparison.
 */
test('the black between places is short', async ({ page }) => {
  test.setTimeout(90_000)
  const times = []
  await page.evaluate(() => window.game.travel.teleportToHub())
  for (const place of ['omaha', 'harvard', 'bilibili', 'omaha']) {
    await page.evaluate((p) => window.game.travel.prewarm(p), place)
    await page.waitForTimeout(300)
    const ms = await page.evaluate(async (p) => {
      const el = document.getElementById('travel-fade')
      let from = null, to = null
      const obs = new MutationObserver(() => {
        const shown = el.style.visibility !== 'hidden' && parseFloat(el.style.opacity) > 0
        if (shown && from === null) from = performance.now()
        if (!shown && from !== null && to === null) to = performance.now()
      })
      obs.observe(el, { attributes: true, attributeFilter: ['style'] })
      await window.game.travel.teleportToPoi(p)
      await new Promise((r) => setTimeout(r, 400))
      obs.disconnect()
      return { asked: to - from }
    }, place)
    times.push(Math.round(ms.asked))
  }
  console.log(`black per trip (fade up until lift asked, ms): ${times.join(', ')}`)
  /* Headless swiftshader: ~1100-1235 ms each with the old 180 ms fade and
   * 1000 ms hold, ~430-650 ms now (the first trip of a run is slower). */
  const median = [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)]
  expect(median).toBeLessThan(800)
  for (const t of times) expect(t).toBeLessThan(1500)
})

/* Evan: no dashes in anything he says. The server's replies go through
 * declaude.js; these scripted lines do not, so they are checked here. */
test('no scripted AI Evan line has a dash', async () => {
  const { LINES } = await import('../src/aiEvan.js')
  const sample = { position: [1, 2, 3], distanceToEvan: 4, lookingAt: 'stone' }
  for (const [k, v] of Object.entries(LINES)) {
    const text = typeof v === 'function' ? v(k === 'located' ? sample : 'X') : v
    expect(text, k).not.toMatch(/[\u2014\u2013]| -- |--/)
  }
})
