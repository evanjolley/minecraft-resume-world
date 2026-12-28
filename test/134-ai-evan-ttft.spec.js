import { test, expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'

import { routeGuard } from '../worker/guard/router.js'
import { GuardCounter, SpendLedger, AbuseLog } from '../worker/guard/objects.js'
import { resetLocalCounters } from '../worker/guard/limits.js'
import { Visitor } from '../worker/world/visitor.js'
import { VisitorMemory } from '../worker/agent/visitorMemory.js'
import { MemoryStore, nodeSql, LIMITS } from '../worker/agent/memory.js'
import { mockUpstream } from '../worker/agent/mock.js'

/*
 * FIRST TOKEN UNDER 2 SECONDS, THROUGH THE WHOLE GUARD (docs/GOAL.md: "First
 * token under 2s (currently ~8s)").
 *
 * No browser. The request goes in at routeGuard, the way worker/main.js
 * routes /api/evan: rate limits on the Durable Object fakes, the spend
 * ledger, worker/guard/brain.js (meter, filter.stream() hold-back), the
 * brain's turn (agent/entry.js runTurnCore, BM25 before the model, the
 * declauding voice), and the SSE writer that only releases whole sentences.
 * The model is agent/mock.js, the same replies production's mock gives,
 * slowed to a model's pace: a first-token delay, then a few characters at a
 * time. The clock stops at the first `event: text` byte the client could
 * read off the response body.
 *
 * Two numbers, because they fail for different reasons:
 *   - with an instant model, what the guard and the turn cost on their own
 *   - with a model's pace, what a visitor waits for the first words
 *
 * The mock's "a question" path is the slow one on purpose: corpus_lookup is
 * a server tool, so the turn makes TWO model calls before any text, which is
 * the worst first-token case the brain has.
 *
 * WHAT THIS FOUND. filter.stream() (worker/guard/filter.js) holds back at
 * least 96 characters, and the SSE writer (guard/evan.js) only sends whole
 * sentences, so a sentence leaves only once 96 more characters exist behind
 * it. Chat replies are one to three short sentences, usually under that, so
 * for most turns the first words arrive when the WHOLE reply has been
 * generated: TTFT = model first token + generation of the reply. At Haiku's
 * pace that is a couple of hundred ms, which is why the budget still holds,
 * but streaming only buys anything on long replies (the last test).
 */

/* A Haiku-class model with a cached prefix: ~600 ms to the first token, then
 * ~500 characters a second (6 characters every 12 ms). */
const FIRST_TOKEN_MS = 600
const PIECE_MS = 12
const TTFT_BUDGET_MS = 2000

const SECRET = 'test-secret-that-is-at-least-32-characters-long'
const VISITOR_ID = 'bTTTTTTTTTTTTTTTTTTTTTTT'

function sqlAdapter() {
  const db = new DatabaseSync(':memory:')
  return {
    exec(query, ...bindings) {
      if (!bindings.length && !/^\s*select/i.test(query)) { db.exec(query); return { toArray: () => [] } }
      const stmt = db.prepare(query)
      if (/^\s*select/i.test(query)) { const rows = stmt.all(...bindings); return { toArray: () => rows } }
      stmt.run(...bindings)
      return { toArray: () => [] }
    },
  }
}
function mapStorage() {
  const m = new Map()
  return {
    get: async (k) => structuredClone(m.get(k)),
    put: async (k, v) => { m.set(k, structuredClone(v)) },
    delete: async (k) => m.delete(k),
    list: async ({ prefix = '', reverse = false, limit = Infinity } = {}) => {
      let keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort()
      if (reverse) keys.reverse()
      keys = keys.slice(0, limit)
      return new Map(keys.map((k) => [k, structuredClone(m.get(k))]))
    },
  }
}
function namespace(make) {
  const objects = new Map()
  return {
    idFromName: (n) => n,
    get(id) {
      if (!objects.has(id)) objects.set(id, make())
      const o = objects.get(id)
      return { fetch: (url, init) => o.fetch(new Request(url, init)) }
    },
  }
}
const sqlState = () => ({ storage: { sql: sqlAdapter(), setAlarm: async () => {}, deleteAlarm: async () => {}, deleteAll: async () => {} }, waitUntil: () => {} })
const makeEnv = () => ({
  SESSION_SECRET: SECRET,
  VISITOR: namespace(() => new Visitor(sqlState(), {})),
  VISITOR_MEMORY: namespace(() => new VisitorMemory(sqlState(), {})),
  GUARD_COUNTER: namespace(() => new GuardCounter({ storage: mapStorage() }, {})),
  SPEND_LEDGER: namespace(() => new SpendLedger({ storage: mapStorage() }, {})),
  ABUSE_LOG: namespace(() => new AbuseLog({ storage: mapStorage() }, {})),
})
const memory = () => new MemoryStore(nodeSql(new DatabaseSync(':memory:')),
  { ...LIMITS, minTurnGapMs: 0, dailyTokenBudget: 1e12, maxTurnsPerVisit: 1e6 })

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/*
 * A spoken answer long enough to stream: three sentences, so the first one
 * can leave while the rest are still being "generated". Swapped in for the
 * mock's one-line narration; the turn's shape (which tools, how many calls)
 * stays the mock's.
 */
const LONG = 'Good question, and a fair one to start with. Here is what I have on that, from the notes. Ask me more if you want the longer version.'

/** agent/mock.js at a model's pace. `calls` counts model calls per turn. */
function pacedMock({ firstTokenMs, pieceMs, text = LONG }) {
  const calls = []
  const inner = async (args) => {
    calls.push(Date.now())
    const m = await mockUpstream({ ...args, onText: undefined })
    const r = { ...m, content: (m.content ?? []).map((b) => (b.type === 'text' ? { ...b, text } : b)) }
    await sleep(firstTokenMs)
    for (const b of r.content ?? []) {
      if (b.type !== 'text') continue
      for (const piece of b.text.match(/[\s\S]{1,6}/g) ?? []) {
        args.onText?.(piece)
        if (pieceMs) await sleep(pieceMs)
      }
    }
    return { ...r, model: 'claude-haiku-5-5', usage: { input_tokens: 400, output_tokens: 40, cache_read_input_tokens: 1200 } }
  }
  return { inner, calls }
}

/**
 * One streamed /api/evan turn through routeGuard. Reads the body as it
 * arrives and returns when the first text event landed and the whole thing.
 */
async function timedTurn(message, model) {
  const env = makeEnv()
  const t0 = performance.now()
  const res = await routeGuard(new Request('https://world.example/api/evan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.77' },
    body: JSON.stringify({ visitorId: VISITOR_ID, message, stream: true }),
  }), env, { waitUntil: () => {} }, { inner: model.inner, memory: memory() })
  expect(res.headers.get('content-type')).toBe('text/event-stream')
  const reader = res.body.getReader()
  const dec = new TextDecoder()
  let text = ''
  let firstTextAt = null
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    text += dec.decode(value, { stream: true })
    if (firstTextAt === null && /event: text\n/.test(text)) firstTextAt = performance.now() - t0
  }
  const events = text.split('\n\n').filter(Boolean).map((b) => /event: (\w+)/.exec(b)?.[1])
  return { ttft: firstTextAt, total: performance.now() - t0, events, text }
}

test.beforeEach(() => resetLocalCounters())

test('with an instant model, the guard and the turn add little before the first words', async () => {
  const m = pacedMock({ firstTokenMs: 0, pieceMs: 0 })
  const r = await timedTurn('what did you study in college', m)
  console.log(`guard overhead: first text ${Math.round(r.ttft)} ms, whole turn ${Math.round(r.total)} ms, ${m.calls.length} model calls`)
  expect(r.ttft).not.toBeNull()
  expect(r.events.at(-1)).toBe('reply')
  /* Generous for a loaded machine; on a quiet one this is tens of ms. */
  expect(r.ttft).toBeLessThan(750)
})

test('at a model\'s pace, first words reach the client under 2 s through the full guard path', async () => {
  const m = pacedMock({ firstTokenMs: FIRST_TOKEN_MS, pieceMs: PIECE_MS })
  const r = await timedTurn('what did you study in college', m)
  console.log(`AI Evan TTFT through the guard: ${Math.round(r.ttft)} ms (model first token ${FIRST_TOKEN_MS} ms x ${m.calls.length} calls), whole turn ${Math.round(r.total)} ms`)
  expect(r.ttft).not.toBeNull()
  expect(r.ttft).toBeLessThan(TTFT_BUDGET_MS)
  expect(r.events.filter((e) => e === 'text').length).toBeGreaterThan(0)
  expect(r.events.at(-1)).toBe('reply')
})

test('a turn with no tool (one model call) is well under budget too', async () => {
  const m = pacedMock({ firstTokenMs: FIRST_TOKEN_MS, pieceMs: PIECE_MS })
  const r = await timedTurn('do you remember me?', m)
  console.log(`one-call TTFT: ${Math.round(r.ttft)} ms over ${m.calls.length} model call(s), whole turn ${Math.round(r.total)} ms`)
  expect(m.calls).toHaveLength(1)
  expect(r.ttft).not.toBeNull()
  expect(r.ttft).toBeLessThan(FIRST_TOKEN_MS + 800)
})

test('a long reply streams: its first sentence is out well before the model finishes', async () => {
  const long = Array.from({ length: 8 }, (_, i) => `This is sentence number ${i + 1} of a long answer about the place.`).join(' ')
  const m = pacedMock({ firstTokenMs: FIRST_TOKEN_MS, pieceMs: PIECE_MS, text: long })
  const r = await timedTurn('do you remember me?', m)
  console.log(`long reply: first text ${Math.round(r.ttft)} ms, whole turn ${Math.round(r.total)} ms`)
  expect(r.ttft).toBeLessThan(TTFT_BUDGET_MS)
  expect(r.ttft).toBeLessThan(r.total - 300)
  expect(r.events.filter((e) => e === 'text').length).toBeGreaterThan(1)
})
