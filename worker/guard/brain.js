import * as PROMPT from '../prompt.generated.js'
import { prepareEvan, STATIC_SYSTEM } from '../agent/route.js'
import { runTurnCore, NO_BRAIN_LINE, STUB_LINE } from '../agent/entry.js'
import { callChat, CHAT_MODEL } from '../agent/upstream.js'
import { mockUpstream } from '../agent/mock.js'
import { meteredUpstream, ledgerClient } from './meter.js'
import { createOutputFilter, canaryFor, canaryLine, extraTermsFor } from './filter.js'
import { logEvent } from './abuse.js'
import { classifyInput } from './injection.js'
import { recordExchange } from '../store/messages.js'

// The only road to a model: both channels open a turn here, and the real call (callChat) is built only inside the meter.
// Pipeline: prepareEvan (route.js) -> meter -> runTurnCore (agent/entry.js) -> filter.stream -> final screen.
// An upstream is injected only for a real key with a real prompt, or the local mock.

const IS_STUB = PROMPT.IS_STUB === true

const brainModel = (env) => env?.AGENT_MODEL || CHAT_MODEL

function innerUpstream(env, deps) {
  if (deps.inner) return deps.inner
  if (env.ANTHROPIC_API_KEY && !IS_STUB) return (a) => callChat({ env, ...a })
  if (!env.ANTHROPIC_API_KEY && env.AGENT_MOCK_MODEL === '1') return mockUpstream
  return null
}

const filterCache = new Map()
async function filterFor(env, deps) {
  const canary = await canaryFor(env)
  const system = (deps.system ?? STATIC_SYSTEM) + canaryLine(canary)
  const extraTerms = extraTermsFor(env)
  const key = `${canary}|${system.length}|${extraTerms.join('\u0000')}`
  let f = filterCache.get(key)
  if (!f) {
    f = createOutputFilter({ prompt: deps.prompt ?? PROMPT, canary, system, chunks: deps.chunks ?? PROMPT.CHUNKS ?? [], extraTerms })
    if (filterCache.size > 8) filterCache.clear()
    filterCache.set(key, f)
  }
  return { filter: f, system, canary }
}

// Two steps because a streaming caller picks SSE or a refusal before the turn starts. Events: `delta`, `retract`, then the
// authoritative `reply`. `stream: false` runs without streaming for the JSON routes.
export async function openTurn({ env, ctx, request, cfg, channel, meta = {}, deps = {}, session, conversationId = null }) {
  const inner = innerUpstream(env, deps)
  const prep = await prepareEvan(request, env, { memory: deps.memory, now: deps.now, wired: !!inner, session })
  if (prep.response) return { response: prep.response }
  if (!inner) {
    const text = env.ANTHROPIC_API_KEY && IS_STUB ? STUB_LINE : NO_BRAIN_LINE
    return { response: new Response(JSON.stringify({ content: [{ type: 'text', text }], stop_reason: 'end_turn' }), {
      status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
    }) }
  }
  return { stream: prep.stream, run: (emit, opts) => runGuarded({ env, ctx, cfg, channel, meta, deps, inner, turn: prep.turn, conversationId, emit, ...opts }) }
}

async function runGuarded({ env, ctx, cfg, channel, meta, deps, inner, turn, conversationId, emit = () => {}, stream = true }) {
  const state = { capped: null, blocked: null, spentUsd: 0 }
  const { filter, system } = await filterFor(env, deps)
  const model = brainModel(env)
  const metered = meteredUpstream({
    env, ctx, inner, model, cfg,
    ledger: ledgerClient(env, deps.ledgerStorage),
    meta: { channel, ...meta },
    onSpend: (usd) => { state.spentUsd += usd },
  })
  const upstream = async (args) => {
    const r = await metered(args)
    if (r?.capped) state.capped = { scope: r.capped, retryAfter: r.retryAfter }
    return r
  }
  upstream.prepare = metered.prepare
  upstream.discard = metered.discard

  // Holds back a window so a forbidden string is whole before any of it leaves.
  const fs = filter.stream()
  let streamBlocked = null
  let shown = false
  const take = (r) => {
    if (r.retract) { emit('retract', {}); shown = false }
    if (r.blocked) {
      if (!streamBlocked) logEvent(env, ctx, { type: 'output_blocked', kind: r.blocked, where: 'stream', channel, ...meta })
      streamBlocked = r.blocked
      return
    }
    if (r.text) { emit('delta', { text: r.text }); shown = true }
  }
  let lastChar = ''
  const onText = stream ? (text) => {
    if (streamBlocked || !text) return
    const piece = lastChar && !/\s/.test(lastChar) && !/^\s/.test(text) ? ` ${text}` : text
    lastChar = piece.slice(-1)
    take(fs.push(piece))
  } : null

  const trace = {}
  const startedAt = Date.now()
  const { status, reply: raw, usage } = await runTurnCore({
    env, channel, delta: turn.delta, memory: turn.memory, clientTools: turn.clientTools, now: turn.now,
    account: turn.account, worldContext: turn.worldContext, upstream, system,
    chunks: deps.chunks ?? PROMPT.CHUNKS ?? [],
    gate: loggingGate(filter, env, ctx, state, { channel, ...meta }),
    onText, trace,
  })
  if (stream && !streamBlocked) take(fs.end())

  // Defence in depth: the whole final reply is screened again.
  let reply = raw
  if (Array.isArray(reply?.content)) {
    const screened = filter.screen(reply.content)
    const blocked = screened.blocked ?? streamBlocked
    if (blocked) {
      state.blocked = state.blocked ?? blocked
      if (screened.blocked) logEvent(env, ctx, { type: 'output_blocked', kind: screened.blocked, where: 'final', channel, ...meta })
      reply = { ...reply, content: [{ type: 'text', text: filter.gateLine }], stop_reason: 'end_turn', blocked }
    }
  }
  // A block the stream filter did not see still retracts what was released, or the world client keeps those lines.
  if (state.blocked && shown) { emit('retract', {}); shown = false }
  // Same for a reply runTurn replaced mid-stream; the replacement arrives whole in `reply`.
  if (trace.retract && shown) { emit('retract', {}); shown = false }
  if (state.capped) reply = { ...reply, capped: state.capped.scope }
  emit('reply', reply)
  record({ env, ctx, channel, meta, turn, conversationId, trace, status, reply, usage, state, at: startedAt })
  return { status, reply, capped: state.capped, blocked: state.blocked, spentUsd: state.spentUsd, filter }
}

function loggingGate(filter, env, ctx, state, meta) {
  return {
    check: filter.check,
    screen(content) {
      const out = filter.screen(content)
      if (out.blocked) {
        state.blocked = out.blocked
        logEvent(env, ctx, { type: 'output_blocked', kind: out.blocked, where: 'turn', ...meta })
      }
      return out
    },
  }
}

// One message log row per exchange (worker/store/messages.js), under waitUntil so it never slows the turn.
function record({ env, ctx, channel, meta, turn, conversationId, trace, status, reply, usage, state, at }) {
  try {
    if (!env?.DB || trace.refused || reply?.skipped) return
    const message = typeof turn.delta?.content === 'string' ? turn.delta.content : ''
    const blocks = Array.isArray(reply?.content) ? reply.content : []
    const text = blocks.map((b) => (b.type === 'text' ? b.text
      : b.type === 'tool_use' ? `[${b.name} ${JSON.stringify(b.input ?? {})}]` : '')).filter(Boolean).join('\n')
    const who = channel === 'api' ? (meta.principal?.startsWith('key:') ? `api-${meta.principal}` : 'api-anon')
      : turn.account ? 'account' : 'guest'
    recordExchange(env, ctx, {
      at, channel, who, visitorId: turn.visitorId,
      conversation: conversationId, visit: conversationId ? null : trace.visitId ?? null,
      turn: trace.committed ? { visitId: trace.visitId, position: trace.position } : null,
      message, reply: text, model: usage?.models?.join(',') || trace.route?.model || null,
      route: trace.route?.reasons ?? [], flags: message ? classifyInput(message).tags : [],
      blocked: state.blocked ?? reply?.blocked ?? null, capped: state.capped?.scope ?? null, status,
      costUsd: state.spentUsd, usage, poi: turn.poi ?? null,
    })
  } catch (e) {
    console.error('messages record', String(e?.message ?? e).slice(0, 200))
  }
}
