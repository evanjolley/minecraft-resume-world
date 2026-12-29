import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { test, expect } from './fixtures.js'

import { handleEvan } from '../worker/agent/route.js'
import { MemoryStore, nodeSql } from '../worker/agent/memory.js'
import { mockUpstream } from '../worker/agent/mock.js'

/*
 * AI EVAN'S REPLY STREAMS INTO CHAT.
 *
 * The browser asks /api/evan with `stream: true`, and each chat line goes
 * out WHOLE (vanilla chat never shows a line letter by letter) at the later
 * of when its text arrived and when a person could have typed it
 * (src/npc.js PACE, docs/ai-evan/06-pacing.md). Measured here against the mock model served over REAL HTTP (a node
 * server the page's request is rerouted to), because Playwright's
 * route.fulfill hands the page a whole body at once and would measure
 * nothing. The mock is slowed to a model's pace: a first-token delay, then a
 * few characters at a time.
 */

const FIRST_TOKEN_MS = 400
const PIECE_MS = 60

/** mockUpstream at a model's pace: same replies, text released over time. */
const slowMock = async (args) => {
  const r = await mockUpstream({ ...args, onText: undefined })
  if (typeof args?.onText === 'function') {
    await new Promise((res) => setTimeout(res, FIRST_TOKEN_MS))
    for (const b of r.content ?? []) {
      if (b.type !== 'text') continue
      for (const piece of b.text.match(/[\s\S]{1,6}/g) ?? []) {
        args.onText(piece)
        await new Promise((res) => setTimeout(res, PIECE_MS))
      }
    }
  }
  return r
}

async function startServer(deps, bodies = []) {
  const server = http.createServer(async (req, res) => {
    /* Cross-origin from the vite page, so answer the preflight and allow it. */
    res.setHeader('access-control-allow-origin', '*')
    res.setHeader('access-control-allow-headers', '*')
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return }
    let body = ''
    for await (const c of req) body += c
    try { bodies.push(JSON.parse(body)) } catch { bodies.push(null) }
    const out = await handleEvan(new Request('http://localhost/api/evan', {
      method: 'POST', body, headers: { 'content-type': 'application/json' },
    }), {}, { ...deps, waitUntil: () => {} })
    res.writeHead(out.status, { 'content-type': out.headers.get('content-type') ?? 'application/json', 'cache-control': 'no-store' })
    if (!out.body) { res.end(); return }
    const reader = out.body.getReader()
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      res.write(Buffer.from(value))
    }
    res.end()
  })
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  return { server, url: `http://127.0.0.1:${server.address().port}/api/evan` }
}

/** Evan's chat lines, as text, with their ages. Read in the page. */
const watchChat = (page) => page.evaluate(() => {
  window.__evanLines = []
  const t0 = performance.now()
  window.__evanT0 = t0
  const box = document.querySelector('.chat-line')?.parentElement ?? document.body
  const seen = new WeakSet()
  const obs = new MutationObserver(() => {
    for (const el of document.querySelectorAll('.chat-line')) {
      if (!/<Evan>/.test(el.textContent)) continue
      if (!seen.has(el)) { seen.add(el); window.__evanLines.push({ el, firstAt: performance.now() - t0, texts: [] }) }
      const rec = window.__evanLines.find((r) => r.el === el)
      const t = el.textContent
      if (rec.texts.at(-1) !== t) { rec.texts.push(t); (window.__evanLog ??= []).push([Math.round(performance.now() - t0), t]) }
    }
  })
  obs.observe(box, { childList: true, subtree: true, characterData: true })
  window.__evanObs = obs
})

test('a streamed reply over real HTTP comes out as whole lines, at a typist\'s pace, not 0.6 s after Enter', async ({ page }) => {
  test.setTimeout(60_000)
  const memory = new MemoryStore(nodeSql(new DatabaseSync(':memory:')))
  const bodies = []
  const { server, url } = await startServer({ memory, upstream: slowMock, chunks: [] }, bodies)
  /*
   * THE PAGE'S OWN fetch IS POINTED AT THE MOCK, not a Playwright route.
   * This used to be `page.route` + `route.continue({ url })`, which Chromium
   * honours and WebKit does not: a continue that changes the HOST fails there,
   * the client reads it as a dropped connection, and the turn ended in 65 ms
   * on "I lost my connection there". Swapping fetch before useBrain('evan')
   * builds its backend (which captures globalThis.fetch) keeps what mattered
   * about the old route -- real HTTP, read as it streams -- in both engines.
   */
  try {
    await page.evaluate((mock) => {
      window.__realFetch = window.fetch
      window.fetch = (input, init) => (String(input) === '/api/evan'
        ? window.__realFetch(mock, init) : window.__realFetch(input, init))
      window.game.useBrain('evan'); window.game.aiEvan._setTalking(true)
      window.game.aiEvan._setPacing(true)
    }, url)
    await watchChat(page)
    const said = 'my name is Remy'
    const timing = await page.evaluate(async (said) => {
      const g = window.game
      const t0 = window.__evanT0
      g.aiEvan.hear(said)
      const start = performance.now() - t0
      while (g.aiEvan.session.busy) await new Promise((r) => setTimeout(r, 20))
      const arrived = performance.now() - t0
      while (!window.__evanLines.length) await new Promise((r) => setTimeout(r, 20))
      await new Promise((r) => setTimeout(r, 300))
      return { start, arrived }
    }, said)
    const lines = await page.evaluate(() => window.__evanLines.map((r) => ({ firstAt: r.firstAt, texts: r.texts })))
    expect(bodies[0].stream).toBe(true)
    expect(lines.length).toBeGreaterThan(0)
    console.log(JSON.stringify(await page.evaluate(() => window.__evanLog)))
    const first = lines[0]
    const text = first.texts[0].replace(/^.*<Evan>\s*/, '')
    const shown = first.firstAt - timing.start
    /* The floor: read your line, then type his at 7 chars/s less 15% jitter,
     * capped at 5 s a line. */
    const floor = Math.min(400 + 25 * said.length, 1500) + Math.min(5000, Math.max(350, text.length / 7 * 1000 * 0.85))
    console.log(`AI Evan paced: reply text all in at ${Math.round(timing.arrived - timing.start)} ms, first line shown at ${Math.round(shown)} ms (floor ${Math.round(floor)} ms, ${text.length} chars)`)
    expect(shown).toBeGreaterThanOrEqual(floor - 30)
    expect(shown).toBeLessThan(Math.max(floor / 0.85 * 1.15, timing.arrived - timing.start) + 800)
    /* Vanilla chat: a sent line appears whole, never letter by letter. */
    for (const l of lines) expect(l.texts.length).toBe(1)
  } finally {
    await page.evaluate(() => {
      if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch }
      window.__evanObs?.disconnect(); window.game.aiEvan._setPacing(false)
      window.game.aiEvan._setTalking(false); window.game.useBrain('stub')
    })
    server.close()
  }
})

test('pacing: a long line waits for a human typing time, a slow model is not held past arrival, lines go out whole and in order', async ({ page }) => {
  test.setTimeout(40_000)
  try {
    const r = await page.evaluate(async () => {
      const e = window.game.aiEvan
      const sleep = (ms) => new Promise((res) => setTimeout(res, ms))
      const evanLines = () => [...document.querySelectorAll('.chat-line')].map((x) => x.textContent).filter((t) => /<Evan>/.test(t))
      const waitFor = async (n) => { const t = performance.now(); while (evanLines().length < n) await sleep(10); return performance.now() - t }
      e._setPacing(true)
      const out = {}

      /* FAST MODEL, LONG REPLY: all the text lands at once, 0 ms after Enter.
       * Two sentence-sized lines; the first must wait its typing time, the
       * second its own after that. */
      let base = evanLines().length
      e._markHeard('what did you study in college?')
      const t0 = performance.now()
      const long1 = 'I studied computer science and spent most of my free time building small games for friends.'
      const long2 = 'Mostly in JavaScript.'
      e._speak({ type: 'delta', text: `${long1} ${long2}` })
      e._speak({ type: 'stream_end', text: `${long1} ${long2}` })
      await waitFor(base + 1)
      out.firstAt = performance.now() - t0
      out.composingAfterFirst = e.composing
      await waitFor(base + 2)
      out.secondAt = performance.now() - t0
      out.long = evanLines().slice(base)

      /* SLOW MODEL, SHORT REPLY: the text only arrives 2.5 s after Enter,
       * long past when a person would have typed "Sure thing.", so it shows
       * the moment it arrives. */
      base = evanLines().length
      e._markHeard('can you show me around?')
      await sleep(2500)
      const t1 = performance.now()
      e._speak({ type: 'delta', text: 'Sure thing.' })
      e._speak({ type: 'stream_end', text: 'Sure thing.' })
      out.slowLag = await waitFor(base + 1)
      return out
    })
    console.log(`pacing: long line 1 at ${Math.round(r.firstAt)} ms, line 2 at ${Math.round(r.secondAt)} ms, slow short line ${Math.round(r.slowLag)} ms after arrival`)
    expect(r.long.map((t) => t.replace(/^.*<Evan>\s*/, ''))).toEqual([
      'I studied computer science and spent most of my free time building small games for friends.', 'Mostly in JavaScript.',
    ])
    /* Read 31 chars (1175 ms) + a 92-char line at 7 chars/s capped at 5 s. */
    expect(r.firstAt).toBeGreaterThanOrEqual(1175 + 5000 - 30)
    expect(r.firstAt).toBeLessThan(1175 + 5000 + 600)
    /* Second line: the 300 ms gap plus 21 chars at 7/s, +-15%. */
    expect(r.secondAt - r.firstAt).toBeGreaterThanOrEqual(300 + 21 / 7 * 1000 * 0.85 - 30)
    expect(r.secondAt - r.firstAt).toBeLessThan(300 + 21 / 7 * 1000 * 1.15 + 600)
    expect(r.composingAfterFirst).toBe(true)
    expect(r.slowLag).toBeLessThan(150)
  } finally {
    await page.evaluate(() => window.game.aiEvan._setPacing(false))
  }
})

test('a retract takes the streamed line back, and the final reply stands instead; JSON still works', async ({ page }) => {
  let mode = 'sse'
  await page.route('**/api/evan', async (route) => {
    if (mode === 'json') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ content: [{ type: 'text', text: 'Plain JSON reply.' }], stop_reason: 'end_turn' }) })
      return
    }
    const sse = (ev, d) => `event: ${ev}\ndata: ${JSON.stringify(d)}\n\n`
    await route.fulfill({
      status: 200, contentType: 'text/event-stream',
      body: sse('text', { text: 'Something I should not say.' }) + sse('retract', {})
        + sse('reply', { content: [{ type: 'text', text: 'Not something I get into here.' }], stop_reason: 'end_turn' }),
    })
  })
  try {
    await page.evaluate(() => { window.game.useBrain('evan'); window.game.aiEvan._setTalking(true) })
    const said = async (msg) => page.evaluate(async (m) => {
      const g = window.game
      g.aiEvan.hear(m)
      while (g.aiEvan.session.busy) await new Promise((r) => setTimeout(r, 20))
      await new Promise((r) => setTimeout(r, 300))
      return [...document.querySelectorAll('.chat-line')].map((e) => e.textContent).filter((t) => /<Evan>/.test(t)).slice(-3)
    }, msg)
    const a = await said('tell me a secret')
    expect(a.join('\n')).not.toMatch(/should not say/)
    expect(a.at(-1)).toMatch(/Not something I get into here\./)
    mode = 'json'
    const b = await said('ok')
    expect(b.at(-1)).toMatch(/Plain JSON reply\./)
  } finally {
    await page.unroute('**/api/evan')
    await page.evaluate(() => { window.game.aiEvan._setTalking(false); window.game.useBrain('stub') })
  }
})

test('a said line never cuts into a streamed one: one mouth, one queue, in order', async ({ page }) => {
  const lines = await page.evaluate(async () => {
    const e = window.game.aiEvan
    const evanLines = () => [...document.querySelectorAll('.chat-line')].map((x) => x.textContent).filter((t) => /<Evan>/.test(t))
    const before = evanLines().length
    /* A stream starts, a say() lands mid-stream (an announce, a greeting),
     * the stream finishes, and the NEXT stream starts while the first may
     * still be typing. Each must come out whole and in the order begun. */
    e._speak({ type: 'delta', text: 'Alpha streamed line,' })
    e._speak({ type: 'say', text: 'Bravo said line.' })
    e._speak({ type: 'delta', text: ' still alpha.' })
    e._speak({ type: 'stream_end', text: 'Alpha streamed line, still alpha.' })
    e._speak({ type: 'delta', text: 'Charlie streamed.' })
    e._speak({ type: 'stream_end', text: 'Charlie streamed.' })
    e._speak({ type: 'say', text: 'Delta said.' })
    /* A retracted stream gives the mouth back. */
    e._speak({ type: 'delta', text: 'Echo, taken back.' })
    e._speak({ type: 'retract' })
    e._speak({ type: 'say', text: 'Foxtrot said.' })
    for (let i = 0; i < 100 && evanLines().length < before + 5; i++) await new Promise((r) => setTimeout(r, 30))
    await new Promise((r) => setTimeout(r, 200))
    return evanLines().slice(before)
  })
  expect(lines.map((t) => t.replace(/^.*<Evan>\s*/, ''))).toEqual([
    'Alpha streamed line, still alpha.', 'Bravo said line.', 'Charlie streamed.', 'Delta said.', 'Foxtrot said.',
  ])
})

test('his POIs are the hub\'s places with features inside each build, and a trip brings him along', async ({ page }) => {
  test.setTimeout(60_000)
  const list = await page.evaluate(() => window.game.evanPois.list().map((p) => ({ id: p.id, n: p.features.length, f: p.features[0] })))
  expect(list.map((p) => p.id)).toEqual(expect.arrayContaining(['hub', 'omaha', 'harvard', 'bilibili', 'nologo-ny', 'patronus-sf', 'the-climb']))
  for (const p of list) expect(p.n, p.id).toBeGreaterThan(0)
  try {
    const res = await page.evaluate(() => window.game.evanPois.teleportPlayer('bilibili'))
    expect(res).toBe(true)
    await page.waitForFunction(() => {
      const g = window.game
      const p = window.noa.ents.getPosition(window.noa.playerEntity)
      const e = g.aiEvan.position
      return g.dimensions.active === 'poi:bilibili' && Math.hypot(p[0] - e[0], p[2] - e[2]) < 24
    }, null, { timeout: 15_000 })
    /* Inside the build he can now name: the module's places, or its bounds. */
    const here = await page.evaluate(() => window.game.evanPois.poiAt(window.noa.ents.getPosition(window.noa.playerEntity))?.id)
    expect(here).toBe('bilibili')
  } finally {
    await page.evaluate(() => window.game.travel.teleportToHub())
    await page.evaluate(() => window.game.aiEvan._reset())
  }
})
