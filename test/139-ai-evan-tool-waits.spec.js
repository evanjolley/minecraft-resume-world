import { test, expect } from './fixtures.js'
import { teleport, settleOnGround, SURFACE_Y } from './helpers/world.js'
import { HUB } from '../src/poi.js'

// With pacing on, npc.js starts each agent tool only once earlier lines are on screen (whenQuiet), giving up after QUIET_MAX_MS (15 s).

const NEAR_EVAN = [HUB.spawnX + 0.5 + 1, SURFACE_Y, HUB.spawnZ + 0.5 - 3]
/* Inside LEAVE_RADIUS (7). */
const FIVE_AWAY = [HUB.spawnX + 0.5 + 2, SURFACE_Y, HUB.spawnZ + 0.5 + 2]

async function chat(page, text) {
  await page.keyboard.press('KeyT')
  await page.waitForFunction(() => window.game.chat.isOpen, null, { timeout: 5000 })
  await page.keyboard.type(text)
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => !window.game.chat.isOpen, null, { timeout: 5000 })
}

const watch = (page, { onLookup = null } = {}) => page.evaluate((onLookup) => {
  const t0 = performance.now()
  const w = { lines: [], toolAt: null, walkAt: null, lookupAt: null, lookedAt: null }
  window.__w = w
  const seen = new WeakSet()
  const obs = new MutationObserver(() => {
    for (const el of document.querySelectorAll('#chat-lines .chat-line')) {
      if (seen.has(el)) continue
      seen.add(el)
      if (/<Evan>/.test(el.textContent)) w.lines.push({ at: performance.now() - t0, text: el.textContent.replace(/^.*<Evan>\s*/, '') })
    }
  })
  for (const el of document.querySelectorAll('#chat-lines .chat-line')) seen.add(el)
  obs.observe(document.getElementById('chat-lines'), { childList: true, subtree: true })
  const log = console.log
  console.log = (...a) => {
    if (w.toolAt === null && /tool_use/.test(String(a[0])) && a[1] === 'walk_to') w.toolAt = performance.now() - t0
    if (w.lookupAt === null && /tool_use/.test(String(a[0])) && a[1] === 'get_player_state') w.lookupAt = performance.now() - t0
    if (w.lookedAt === null && /tool_result/.test(String(a[0])) && a[1] === 'get_player_state') w.lookedAt = performance.now() - t0
    if (onLookup && /tool_result/.test(String(a[0])) && a[1] === 'get_player_state') {
      window.game.aiEvan._speak({ type: 'say', text: onLookup })
      onLookup = null
    }
    return log.apply(console, a)
  }
  const timer = setInterval(() => {
    if (w.walkAt === null && window.game.aiEvan.walking) w.walkAt = performance.now() - t0
  }, 5)
  window.__unwatch = () => { obs.disconnect(); clearInterval(timer); console.log = log }
}, onLookup)

async function meetEvan(page) {
  await page.evaluate(() => {
    const g = window.game
    g.aiEvan._setTalking(false)
    g.aiEvan.relocate(g.EVAN_DROP)
    g.useBrain('stub')
    g.roster.setName(g.LOCAL_ID, 'Guest')
    g.roster.forget()
  })
  await page.waitForFunction(() => window.game.aiEvan.grounded, null, { timeout: 10_000 })
  await teleport(page, ...NEAR_EVAN)
  await settleOnGround(page)
  await page.waitForFunction(() => window.game.aiEvan.session
    && [...document.querySelectorAll('#chat-lines .chat-line')].at(-1)?.textContent.includes('What should I call you'), null, { timeout: 15_000 })
  await chat(page, 'my name is Tess')
  await page.waitForFunction(() => !window.game.aiEvan.session.busy, null, { timeout: 15_000 })
  await teleport(page, ...FIVE_AWAY)
  await settleOnGround(page)
}

async function cleanUp(page) {
  /* Let the turn finish or its closing line leaks into the next spec's chat. */
  await page.evaluate(() => {
    window.__unwatch?.()
    const e = window.game.aiEvan
    e._speak({ type: 'retract' })
    e._setPacing(false)
    e._reset()
  })
  await page.waitForFunction(() => !window.game.aiEvan.session.busy && !window.game.aiEvan.composing,
    null, { timeout: 20_000 }).catch(() => {})
  await page.evaluate(() => {
    const e = window.game.aiEvan
    e._setTalking(false)
    e._reset()
    window.game.roster.setName(window.game.LOCAL_ID, 'Guest')
    window.game.roster.forget()
  })
}

test('paced: walk_to starts only once every line queued before it is on screen', async ({ page }) => {
  test.setTimeout(60_000)
  try {
    await meetEvan(page)
    await page.evaluate(() => window.game.aiEvan._setPacing(true))
    const LONG = 'Give me a second, I was just looking at how the roof on this build came together.'
    await watch(page, { onLookup: LONG })
    await chat(page, 'come here')
    await page.waitForFunction(() => window.__w.walkAt !== null, null, { timeout: 30_000 })
    const w = await page.evaluate(() => window.__w)
    const said = (text) => w.lines.find((l) => l.text === text)?.at
    console.log(`tool waits: long line ${Math.round(said(LONG))} ms, "On my way." ${Math.round(said('On my way.'))} ms, walk_to called ${Math.round(w.toolAt)} ms, walk ${Math.round(w.walkAt)} ms`)
    expect(said(LONG)).toBeDefined()
    expect(said('On my way.')).toBeDefined()
    expect(w.toolAt).not.toBeNull()
    expect(w.toolAt).toBeLessThan(said(LONG))
    expect(w.walkAt).toBeGreaterThanOrEqual(said(LONG))
    expect(w.walkAt).toBeGreaterThanOrEqual(said('On my way.'))
    expect(w.walkAt - said('On my way.')).toBeLessThan(500)
  } finally {
    await cleanUp(page)
  }
})

test('paced: a wedged line queue releases the tool after the 15 s limit', async ({ page }) => {
  test.setTimeout(90_000)
  try {
    await meetEvan(page)
    await page.evaluate(() => window.game.aiEvan._setPacing(true))
    await watch(page)
    await page.evaluate(() => window.game.aiEvan._speak({ type: 'delta', text: 'Hmm, let me think about' }))
    await chat(page, 'come here')
    await page.waitForFunction(() => window.__w.walkAt !== null, null, { timeout: 60_000 })
    const w = await page.evaluate(() => window.__w)
    console.log(`wedged: walk_to called ${Math.round(w.toolAt)} ms, walk ${Math.round(w.walkAt)} ms`)
    expect(w.toolAt).not.toBeNull()
    const waited = w.walkAt - w.toolAt
    expect(waited).toBeGreaterThanOrEqual(15_000 - 50)
    expect(waited).toBeLessThan(15_000 + 1500)
    expect(w.lines.map((l) => l.text)).not.toContain('On my way.')
    /* The read-only lookup does not wait behind a wedged line. */
    console.log(`wedged: get_player_state ran in ${Math.round(w.lookedAt - w.lookupAt)} ms`)
    expect(w.lookedAt).not.toBeNull()
    expect(w.lookedAt - w.lookupAt).toBeLessThan(500)
    expect(w.toolAt - w.lookedAt).toBeLessThan(5000)
  } finally {
    await cleanUp(page)
  }
})

test('paced: walking out of the talk mid-turn stops it: nothing more said, no walk', async ({ page }) => {
  test.setTimeout(60_000)
  try {
    await meetEvan(page)
    await page.evaluate(() => window.game.aiEvan._setPacing(true))
    await watch(page)
    const LONG = 'Give me a second, I was just looking at how the roof on this build came together.'
    await page.evaluate((t) => {
      window.game.aiEvan._markHeard('come here')
      window.game.aiEvan._speak({ type: 'say', text: t })
    }, LONG)
    await chat(page, 'come here')
    await page.waitForFunction(() => window.__w.toolAt !== null, null, { timeout: 15_000 })
    const before = await page.evaluate(() => window.__w.lines.map((l) => l.text))
    expect(before).not.toContain('On my way.')
    await page.evaluate(() => window.game.aiEvan._setTalking(false))
    expect(await page.evaluate(() => window.game.aiEvan.session.busy)).toBe(false)
    await page.waitForTimeout(6000)
    const w = await page.evaluate(() => window.__w)
    const said = w.lines.map((l) => l.text)
    console.log(`reset mid-turn: said ${JSON.stringify(said)}`)
    expect(said).not.toContain('On my way.')
    expect(said).not.toContain(LONG)
    expect(w.walkAt).toBeNull()
    expect(await page.evaluate(() => window.game.aiEvan.composing)).toBe(false)
    await page.evaluate(() => window.game.aiEvan._setPacing(false))
    await chat(page, 'hello')
    await page.waitForFunction(() => window.__w.lines.length > 0, null, { timeout: 15_000 })
  } finally {
    await cleanUp(page)
  }
})

test('the conversation ending mid walk_to stops him on the spot and hands his legs back after a beat', async ({ page }) => {
  test.setTimeout(60_000)
  try {
    await meetEvan(page)
    const e0 = await page.evaluate(() => [...window.game.aiEvan.position])
    await teleport(page, e0[0] + 6, SURFACE_Y, e0[2] + 0.5)
    await settleOnGround(page)
    const r = await page.evaluate(async () => {
      const g = window.game
      const e = g.aiEvan
      const log = console.log
      const results = []
      console.log = (...a) => { if (/tool_result/.test(String(a[0])) && a[1] === 'walk_to') results.push(String(a[2])); return log.apply(console, a) }
      e.hear('come here')
      const t0 = performance.now()
      while (!e.walking && performance.now() - t0 < 15_000) await new Promise((res) => setTimeout(res, 5))
      if (!e.walking) { console.log = log; return { started: false } }
      await new Promise((res) => setTimeout(res, 250))
      const heldBefore = g.evanMind.held
      e._setTalking(false)
      const stoppedAt = [...e.position]
      const walkingAfter = e.walking
      const t1 = performance.now()
      while (g.evanMind.held && performance.now() - t1 < 5000) await new Promise((res) => setTimeout(res, 20))
      const releasedMs = performance.now() - t1
      await new Promise((res) => setTimeout(res, 1500))
      const later = [...e.position]
      console.log = log
      return { started: true, heldBefore, walkingAfter, releasedMs, drift: Math.hypot(later[0] - stoppedAt[0], later[2] - stoppedAt[2]), results, said: e.session.transcript.length }
    })
    console.log(`walk_to ended by the talk ending: ${JSON.stringify(r)}`)
    expect(r.started).toBe(true)
    expect(r.heldBefore).toBe(true)
    expect(r.walkingAfter).toBe(false)
    expect(r.releasedMs).toBeLessThan(1200)
    expect(r.drift).toBeLessThan(0.8)
    expect(r.said).toBe(0)
  } finally {
    await cleanUp(page)
  }
})

test('evanMind.during: a tool ended by the conversation ending releases after a beat, not the full linger', async ({ page }) => {
  const r = await page.evaluate(async () => {
    const m = window.game.evanMind
    const abort = Object.assign(new Error('the conversation ended'), { name: 'AbortError' })
    const t0 = performance.now()
    await m.during('take_to_place', () => Promise.reject(abort), { linger: 8000 }).catch(() => {})
    while (m.held && performance.now() - t0 < 9000) await new Promise((res) => setTimeout(res, 20))
    const abortMs = performance.now() - t0
    await m.during('walk_to', () => Promise.reject(new Error('stuck')), { linger: 1500 }).catch(() => {})
    const heldAfterFail = m.held
    const t1 = performance.now()
    while (m.held && performance.now() - t1 < 3000) await new Promise((res) => setTimeout(res, 20))
    return { abortMs, heldAfterFail, failMs: performance.now() - t1 }
  })
  expect(r.abortMs).toBeLessThan(1000)
  expect(r.heldAfterFail).toBe(true)
  expect(r.failMs).toBeGreaterThan(1200)
})

test('tour.js: the conversation ending stops the tour at its next pause, and a leg in flight ends it', async () => {
  const { createPlaceGuide } = await import('../src/tour.js')
  const solidAt = (x, y, z) => y <= 0
  const place = { id: 'omaha', label: 'Omaha', features: [{ id: 'f', label: 'F', x: 30, z: 0 }] }
  const pois = { get: () => place, list: () => [place], poiAt: () => place, canTeleport: true, teleportPlayer: async () => {} }
  const abortErr = () => Object.assign(new Error('the conversation ended'), { name: 'AbortError' })

  {
    let pos = [0.5, 1, 0.5]
    let legs = 0
    const ctl = new AbortController()
    const npc = { get position() { return pos }, walkTo: async ([x, z]) => { legs++; pos = [x, 1, z] } }
    let sleeps = 0
    const guide = createPlaceGuide({
      npc, pois, solidAt, joinVisitor: () => {},
      visitor: () => (legs > 0 ? [-40, 1, 0] : [1, 1, 0]),
      sleep: async () => { if (++sleeps === 3) ctl.abort() },
    })
    const err = await guide.leadTo('omaha', 'f', { signal: ctl.signal }).catch((e) => e)
    expect(err?.name).toBe('AbortError')
    expect(legs).toBe(1)
  }

  {
    let pos = [0.5, 1, 0.5]
    let legs = 0
    const ctl = new AbortController()
    const npc = {
      get position() { return pos },
      walkTo: async ([x, z]) => {
        legs++
        if (legs === 2) { ctl.abort(); throw abortErr() }
        pos = [x, 1, z]
      },
    }
    const guide = createPlaceGuide({ npc, pois, solidAt, joinVisitor: () => {}, visitor: () => pos, sleep: async () => {} })
    const err = await guide.leadTo('omaha', 'f', { signal: ctl.signal }).catch((e) => e)
    expect(err?.name).toBe('AbortError')
    expect(legs).toBe(2)
  }
})

test('agent.js: reset aborts the backend call, and the late reply is neither said nor recorded', async () => {
  const { createAgentSession, createToolRegistry } = await import('../src/agent.js')
  let seen = null
  let release
  const backend = ({ signal }) => {
    seen = signal
    return new Promise((r) => { release = () => r({ content: [{ type: 'text', text: 'late line' }], stop_reason: 'end_turn' }) })
  }
  const session = createAgentSession({ backend, tools: createToolRegistry() })
  const events = []
  const turn = session.send('hi', (e) => events.push(e))
  await new Promise((r) => setTimeout(r, 0))
  expect(seen?.aborted).toBe(false)
  session.reset()
  expect(seen.aborted).toBe(true)
  expect(session.busy).toBe(false)
  release()
  expect(await turn).toEqual({ aborted: true })
  expect(events).toEqual([])
  expect(session.transcript).toEqual([])
  const fresh = createAgentSession({ backend: async () => ({ content: [{ type: 'text', text: 'hello' }], stop_reason: 'end_turn' }), tools: createToolRegistry() })
  const ev2 = []
  await fresh.send('hi', (e) => ev2.push(e))
  expect(ev2).toEqual([{ type: 'say', text: 'hello' }])
})

test('agent.js: a tool already waiting when the turn is reset never runs', async () => {
  const { createAgentSession, createToolRegistry } = await import('../src/agent.js')
  const tools = createToolRegistry()
  let ran = false
  let go
  const gate = new Promise((r) => { go = r })
  tools.register({ name: 'walk_to', description: '', input_schema: { type: 'object' } }, async (input, ctx) => {
    await gate
    if (ctx.signal.aborted) throw new Error('the conversation ended')
    ran = true
    return 'ok'
  })
  let calls = 0
  const backend = async () => (++calls === 1
    ? { content: [{ type: 'tool_use', id: 't1', name: 'walk_to', input: {} }], stop_reason: 'tool_use' }
    : { content: [{ type: 'text', text: 'there' }], stop_reason: 'end_turn' })
  const session = createAgentSession({ backend, tools })
  const turn = session.send('come here')
  await new Promise((r) => setTimeout(r, 0))
  session.reset()
  go()
  expect(await turn).toEqual({ aborted: true })
  expect(ran).toBe(false)
  expect(calls).toBe(1)
})

test('evanBackend: passes the abort signal to fetch, and retries a "busy" refusal before saying it', async () => {
  const { evanBackend } = await import('../src/aiEvan.js')
  const signals = []
  let n = 0
  const fetch = async (url, init) => {
    signals.push(init.signal)
    n++
    const body = n < 3
      ? { content: [{ type: 'text', text: 'Hang on, still answering your last one.' }], stop_reason: 'end_turn', busy: true }
      : { content: [{ type: 'text', text: 'Hi again.' }], stop_reason: 'end_turn' }
    return new Response(JSON.stringify(body), { status: n < 3 ? 429 : 200, headers: { 'content-type': 'application/json' } })
  }
  const ctl = new AbortController()
  const backend = evanBackend({ visitorId: () => 'v'.repeat(22), fetch, busyRetryMs: [10, 10, 10] })
  const reply = await backend({ messages: [{ role: 'user', content: 'hi' }], tools: [], signal: ctl.signal })
  expect(reply.content[0].text).toBe('Hi again.')
  expect(n).toBe(3)
  expect(signals.every((s) => s === ctl.signal)).toBe(true)
  n = -100
  const stuck = await evanBackend({ visitorId: () => 'v'.repeat(22), fetch, busyRetryMs: [5, 5] })({ messages: [{ role: 'user', content: 'hi' }], tools: [] })
  expect(stuck.busy).toBe(true)
  expect(n).toBe(-97)
})
