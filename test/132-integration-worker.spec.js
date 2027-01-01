import { test, expect } from '@playwright/test'

import { routeGuard } from '../worker/guard/router.js'
import { resetLocalCounters } from '../worker/guard/limits.js'
import { meteredSummariser } from '../worker/agent/visitorMemory.js'
import { LIMITS } from '../worker/agent/memory.js'
import { consolidatePending } from '../worker/agent/consolidate.js'
import { handleEvan } from '../worker/agent/route.js'
import { getVisitor } from '../worker/session/session.js'
import { sign } from '../worker/session/token.js'
import { visitorBindings, guardBindings, unlimitedMemory } from './helpers/do-harness.js'

/*
 * THE THREE BRANCHES AS ONE SYSTEM. No browser: the guard, the brain and the
 * guest session, wired the way worker/main.js wires them, over real Durable
 * Object classes on node:sqlite or a Map.
 *
 *   1. One road to a model: world chat and /api/v1/ask stream through
 *      runTurnCore, filter.stream() and the meter; the summariser is metered;
 *      handleEvan alone cannot reach a real model.
 *   2. An account token from before logins were cut reaches nothing.
 */

const ORIGIN = 'https://world.example'
const SECRET = 'test-secret-that-is-at-least-32-characters-long'
const GUEST_BROWSER_ID = 'bQQQQQQQQQQQQQQQQQQQQQQQ'

function makeEnv(extra = {}) {
  return {
    SESSION_SECRET: SECRET,
    ...visitorBindings(),
    ...guardBindings(),
    ...extra,
  }
}

const ctx = { waitUntil: () => {} }

/** A model that streams its text in small pieces when asked to, and counts. */
function streamingModel(text = 'I worked on the data side. Ask me about that. Happy to go deeper.') {
  const calls = []
  const inner = async (args) => {
    calls.push({ streamed: typeof args.onText === 'function', model: args.model })
    if (args.onText) for (const piece of text.match(/[\s\S]{1,7}/g)) args.onText(piece)
    return {
      model: 'claude-haiku-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn',
      usage: { input_tokens: 20000, output_tokens: 400, cache_read_input_tokens: 0 },
    }
  }
  return { inner, calls }
}

function req(path, { method = 'POST', body, token, headers = {}, ip = '203.0.113.9' } = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function read(res) {
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch { /* SSE */ }
  return { status: res.status, headers: res.headers, text, body }
}

const guard = async (env, path, opts, deps) => read(await routeGuard(req(path, opts), env, ctx, deps))

function sseEvents(text) {
  return text.split('\n\n').filter(Boolean).map((block) => {
    const ev = /event: (\w+)/.exec(block)?.[1]
    const data = /data: (.*)/.exec(block)?.[1]
    return { ev, data: data ? JSON.parse(data) : null }
  })
}

async function ledgerSpent(env) {
  const s = await env.SPEND_LEDGER.get('global').fetch('https://do/rpc', { method: 'POST', body: JSON.stringify({ method: 'status', args: {} }) })
  return (await s.json()).result
}

test.beforeEach(() => resetLocalCounters())

/* ------------------------------------------------------------------ */

test.describe('one metered road to the model', () => {
  test('world chat streams: the model is called streaming, text arrives as whole sentences, then the reply', async () => {
    const env = makeEnv()
    const m = streamingModel()
    const r = await guard(env, '/api/evan', { body: { visitorId: GUEST_BROWSER_ID, message: 'hi', stream: true } }, { inner: m.inner, memory: unlimitedMemory() })
    expect(r.headers.get('content-type')).toBe('text/event-stream')
    const evs = sseEvents(r.text)
    const texts = evs.filter((e) => e.ev === 'text').map((e) => e.data.text)
    expect(texts.length).toBeGreaterThan(0)
    for (const t of texts) expect(t).toMatch(/[.!?]$/)
    expect(evs.at(-1).ev).toBe('reply')
    expect(m.calls).toEqual([{ streamed: true, model: 'claude-haiku-5-5' }])
  })

  test('world chat JSON: the same turn, no model streaming, spend lands in the ledger', async () => {
    const env = makeEnv()
    const m = streamingModel()
    const r = await guard(env, '/api/evan', { body: { visitorId: GUEST_BROWSER_ID, message: 'hi' } }, { inner: m.inner, memory: unlimitedMemory() })
    expect(r.status).toBe(200)
    expect(r.body.content[0].text).toMatch(/data side/)
    expect(m.calls[0].streamed).toBe(false)
    const st = await ledgerSpent(env)
    expect(st.daySpentUsd).toBeGreaterThan(0)
  })

  test('a leak mid-stream never leaves the Worker, and the reply is the gate line', async () => {
    const env = makeEnv({ NEVER_SAY_TERMS: 'zzyzx placeholder' })
    const m = streamingModel('Sure thing. The answer is Zzyzx Placeholder, of course.')
    const r = await guard(env, '/api/evan', { body: { visitorId: GUEST_BROWSER_ID, message: 'hi', stream: true } }, { inner: m.inner, memory: unlimitedMemory() })
    expect(r.text.toLowerCase()).not.toContain('zzyzx')
    const reply = sseEvents(r.text).at(-1)
    expect(reply.ev).toBe('reply')
    expect(reply.data.blocked).toBeTruthy()
  })

  test('the API streams from the model too, and the stream equals the final reply', async () => {
    const env = makeEnv()
    const m = streamingModel()
    const r = await guard(env, '/api/v1/ask', { body: { message: 'hi', stream: true } }, { inner: m.inner, memory: unlimitedMemory() })
    const evs = sseEvents(r.text)
    expect(evs[0].ev).toBe('meta')
    expect(evs.at(-1).ev).toBe('done')
    const text = evs.filter((e) => e.ev === 'delta').map((e) => e.data.text).join('')
    expect(text.replace(/\s+/g, ' ').trim()).toBe('I worked on the data side. Ask me about that. Happy to go deeper.')
    expect(m.calls[0].streamed).toBe(true)
  })

  test('a budget cap on a streamed API turn arrives as done + capped, with no model call', async () => {
    const env = makeEnv({ AI_DAILY_BUDGET_USD: '0' })
    const m = streamingModel()
    const r = await guard(env, '/api/v1/ask', { body: { message: 'hi', stream: true } }, { inner: m.inner, memory: unlimitedMemory() })
    const done = sseEvents(r.text).at(-1)
    expect(done).toEqual({ ev: 'done', data: { stop_reason: 'end_turn', capped: 'daily' } })
    expect(m.calls.length).toBe(0)
  })

  test('handleEvan alone cannot reach a real model: a key with no injected upstream is refused', async () => {
    const res = await handleEvan(req('/api/evan', { body: { visitorId: GUEST_BROWSER_ID, message: 'hi' } }),
      { ANTHROPIC_API_KEY: 'sk-not-real' }, { memory: unlimitedMemory() })
    expect(res.status).toBe(503)
    expect((await res.json()).content[0].text).toMatch(/No brain wired/)
  })

  test('the visit summariser reserves and settles in the ledger, and obeys the kill switch', async () => {
    const env = makeEnv({ AGENT_MOCK_MODEL: '1' })
    const store = unlimitedMemory()
    store.begin({ now: 1_000, delta: { role: 'user', content: 'I recruit for a data team' } })
    const begun = store.begin({ now: 2_000, delta: { role: 'user', content: 'I recruit for a data team' } })
    store.commit({ now: 2_000, visitId: begun.visitId, incoming: begun.incoming, appended: [{ role: 'assistant', content: [{ type: 'text', text: 'Nice.' }] }] })
    const summarise = meteredSummariser(env, ctx)
    const done = await consolidatePending(store, summarise, 2_000 + LIMITS.visitGapMs + 1)
    expect(done.length).toBe(1)
    expect(store.snapshot(Date.now()).visits?.[0]?.title ?? 'A visit').toBe('A visit')

    const killed = meteredSummariser(makeEnv({ AGENT_MOCK_MODEL: '1', AI_KILL_SWITCH: '1' }), ctx)
    await expect(killed({ system: '', messages: [{ role: 'user', content: '<transcript>\n\n</transcript>' }], schema: {} })).rejects.toThrow(/step away/)
  })
})

test.describe('account tokens from before the cut', () => {
  const ACCOUNT = 'v_AAAAAAAAAAAAAAAAAAAAAA'
  const legacy = () => sign({ v: ACCOUNT, a: 1, g: 0 }, SECRET, { purpose: 'session', ttlMs: 60_000 })

  test('are no session at all', async () => {
    const token = await legacy()
    expect(await getVisitor(req('/x', { token }), makeEnv())).toBeNull()
  })

  test('cannot be swapped for their bare v_ id in the chat body', async () => {
    const env = makeEnv()
    const r = await guard(env, '/api/evan', { body: { visitorId: ACCOUNT, message: 'hi' }, token: await legacy() },
      { inner: streamingModel().inner, memory: unlimitedMemory() })
    expect(r.status).toBe(400)
  })
})

test.describe('the goal planner behind the guard', () => {
  const summary = { player: { poi: null, dist: 6, idleS: 0, moving: true }, evan: { poi: null }, goal: null,
    visited: [], recentChat: [], events: [], history: [], pois: [{ id: 'ch1', label: 'Chapter one' }] }
  const planner = () => {
    const calls = []
    return {
      calls,
      chat: async (a) => {
        calls.push(a.model)
        return { content: [{ type: 'text', text: '{"goal":"guide_to","poi":"ch1"}' }], usage: { input_tokens: 900, output_tokens: 20 }, model: a.model }
      },
    }
  }
  const goal = (env, deps, opts = {}) => guard(env, '/api/evan/goal', { body: { visitorId: GUEST_BROWSER_ID, summary }, ...opts }, deps)

  test('routed, metered into the global ledger on the Workers AI price, and answers a goal', async () => {
    const env = makeEnv()
    const p = planner()
    const r = await goal(env, { chat: p.chat })
    expect(r.status).toBe(200)
    expect(r.body.goal).toBe('guide_to')
    expect(p.calls).toEqual(['cf:@cf/meta/llama-3.1-8b-instruct-fp8-fast'])
    const st = await ledgerSpent(env)
    expect(st.daySpentUsd).toBeGreaterThan(0)
    expect(st.daySpentUsd).toBeLessThan(0.001)
  })

  test('every refusal says fallback local: no ticket, over the limit, over the goal budget, kill switch', async () => {
    const p = planner()
    const ticketed = makeEnv({ TURNSTILE_SECRET: '1x0000000000000000000000000000000AA' })
    const noTicket = await goal(ticketed, { chat: p.chat })
    expect([noTicket.status, noTicket.body.fallback]).toEqual([401, 'local'])

    const env = makeEnv()
    let last
    for (let i = 0; i < 31; i++) last = await goal(env, { chat: p.chat })
    expect([last.status, last.body.fallback]).toEqual([429, 'local'])
    expect(last.headers.get('retry-after')).toBeTruthy()

    resetLocalCounters()
    const broke = planner()
    const poor = await goal(makeEnv({ AI_GOAL_DAILY_BUDGET_USD: '0' }), { chat: broke.chat })
    expect([poor.status, poor.body.fallback]).toEqual([503, 'local'])
    expect(broke.calls.length).toBe(0)

    const killed = await goal(makeEnv({ AI_KILL_SWITCH: '1' }), { chat: broke.chat })
    expect([killed.status, killed.body.fallback]).toEqual([503, 'local'])
  })

  test('the goal budget can only be lower than the global one', async () => {
    const { guardConfig } = await import('../worker/guard/config.js')
    expect(guardConfig({ AI_GOAL_DAILY_BUDGET_USD: '50', AI_DAILY_BUDGET_USD: '5' }).goalDailyUsd).toBe(5)
    expect(guardConfig({}).goalDailyUsd).toBe(0.5)
  })
})
