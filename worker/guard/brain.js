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

/*
 * THE ADAPTER BETWEEN THE GUARD AND THE BRAIN, AND THE ONLY ROAD TO A MODEL.
 *
 * Both channels (world chat, worker/guard/evan.js, and the public API,
 * worker/guard/api.js) open a turn here. This is the one file that builds a
 * real model call (callChat below), and it builds it only inside the meter:
 *
 *   prepareEvan   who is asking, the delta, memory, forget and status (route.js)
 *   meter         every model call reserves first, settles after (meter.js)
 *   runTurnCore   the brain's turn, streaming sentences (agent/entry.js)
 *   gate          the output filter on every model reply (filter.js)
 *   filter.stream over the released text, with hold-back and retract
 *   screen        the final reply, whole, once more
 *
 * runTurnCore and handleEvan cannot reach a real model on their own: with no
 * upstream they run the local mock or refuse. The visit summariser goes
 * through the same meter from inside VisitorMemory (agent/visitorMemory.js).
 *
 * THE STUB RULE. An upstream is injected only when the brain would have used
 * a real one: a real key with a real prompt, or the local mock.
 */

const IS_STUB = PROMPT.IS_STUB === true

/** The model the brain will call, for the reservation estimate. */
const brainModel = (env) => env?.AGENT_MODEL || CHAT_MODEL

/** Which upstream handleEvan would choose, or null to let it refuse itself. */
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

/**
 * Open one guarded turn. Two steps, because a streaming caller must decide
 * its response (SSE or a plain refusal) before the turn starts:
 *
 *   const t = await openTurn({ env, ctx, request, cfg, channel, meta, deps })
 *   if (t.response) return t.response        forget, status, bad input, no brain
 *   const out = await t.run(emit)            emit(event, data) per SSE event
 *
 * Events: `delta` { text } (released by filter.stream()), `retract` {} (drop
 * everything released so far), and finally `reply` (the whole reply, screened
 * again, authoritative). `out` is { status, reply, capped, blocked, spentUsd }.
 *
 * Pass `stream: false` to run without streaming from the model at all (the
 * JSON routes): no deltas, the same reply.
 */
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

  /* The stream filter over everything the turn releases. It holds back a
   * window of text so a forbidden string is whole before any of it leaves. */
  const fs = filter.stream()
  let streamBlocked = null
  /* Text released to the client since the last retract. */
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
  /* One space between sentences: the voice filter already leads each later
   * sentence with one, so only add it where neither side has it. */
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

  /* Defence in depth: the final reply is checked again, whole, on its way
   * out. runTurn already screened each model reply with the same filter. */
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
  /*
   * A block the stream filter did not see still takes back what it released.
   * runTurn's per-sentence gate stops feeding onText at the first bad
   * sentence, so the stream filter never sees it, and the turn comes back as
   * the gate line with the earlier sentences already on screen. Without this
   * retract the world client kept those lines and dropped the gate line (it
   * resumes a stream at the line count it already sent). The API channel
   * compares streamed against final itself; one retract there is harmless.
   */
  if (state.blocked && shown) { emit('retract', {}); shown = false }
  /* The same for a reply runTurn replaced after streaming part of it (an
   * API refusal mid-stream, retried or swapped for a fallback line). The
   * replacement arrives whole in `reply`. */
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

/*
 * THE MESSAGE LOG (worker/store/messages.js). One row per exchange, written
 * after the reply has gone out, under waitUntil, so it can never slow or
 * break the turn. Turns memory refused before any model call (the lease,
 * the turn gap, a visitor he left) and the name shortcut are not exchanges
 * and are not written.
 */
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
