import http from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { test, expect } from './fixtures.js'

import { handleEvan } from '../worker/agent/route.js'
import { MemoryStore, nodeSql } from '../worker/agent/memory.js'
import { mockUpstream } from '../worker/agent/mock.js'

/*
 * AI EVAN'S REPLY STREAMS INTO CHAT.
 *
 * The browser asks /api/evan with `stream: true` and shows the words as they
 * arrive, as one chat line that grows, instead of waiting for the whole
 * reply. Measured here against the mock model served over REAL HTTP (a node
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

test('a streamed reply shows its first words long before the reply is done, as one growing line', async ({ page }) => {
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
    }, url)
    await watchChat(page)
    const timing = await page.evaluate(async () => {
      const g = window.game
      const t0 = window.__evanT0
      g.aiEvan.hear('my name is Remy')
      const start = performance.now() - t0
      while (g.aiEvan.session.busy) await new Promise((r) => setTimeout(r, 20))
      return { start, done: performance.now() - t0 }
    })
    const lines = await page.evaluate(() => window.__evanLines.map((r) => ({ firstAt: r.firstAt, texts: r.texts })))
    expect(bodies[0].stream).toBe(true)
    expect(lines.length).toBeGreaterThan(0)
    const ttft = lines[0].firstAt - timing.start
    const total = timing.done - timing.start
    console.log(JSON.stringify(await page.evaluate(() => window.__evanLog)))
    console.log(`AI Evan stream: first visible text ${Math.round(ttft)} ms, whole reply ${Math.round(total)} ms`)
    /* First words on screen well before the turn finishes... */
    expect(ttft).toBeLessThan(total - 300)
    expect(ttft).toBeLessThan(FIRST_TOKEN_MS + 1500)
    /* ...and the first line grew in place rather than arriving whole. */
    expect(lines[0].texts.length).toBeGreaterThan(1)
    const final = lines[0].texts.at(-1)
    for (const t of lines[0].texts) expect(final.startsWith(t.replace(/\s+$/, ''))).toBe(true)
  } finally {
    await page.evaluate(() => {
      if (window.__realFetch) { window.fetch = window.__realFetch; delete window.__realFetch }
      window.__evanObs?.disconnect(); window.game.aiEvan._setTalking(false); window.game.useBrain('stub')
    })
    server.close()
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
