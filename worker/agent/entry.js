/*
 * THE ENTRY POINT OTHER MODULES CALL: one AI Evan turn, streamed.
 *
 *   const { stream, usagePromise } = runAgentTurn({
 *     env, visitorId, channel: 'world' | 'api', messages, worldContext, memory,
 *   })
 *   return new Response(stream, { headers: { 'content-type': 'text/event-stream' } })
 *   ctx.waitUntil(usagePromise.then(bookSpend))
 *
 * `messages` is the caller's view of the conversation; only its LAST entry is
 * used (a visitor string, or tool_result blocks), because the transcript is
 * the server's and lives in `memory` (a VisitorMemory client). The public API
 * passes a memory keyed by its API key's visitor id; auth, quotas and spend
 * caps are the guard's job (worker/guard/*) and happen before this is called.
 *
 * The stream is server-sent events, the same protocol as POST /api/evan with
 * stream:true. `text` events carry cleaned sentences as they are ready;
 * the final `reply` event is the whole reply and is authoritative.
 *
 * ONE ROAD TO A MODEL. This file never builds a real model call itself. The
 * caller hands it `upstream`, and in the Worker the only caller that does is
 * worker/guard/brain.js, which wraps callChat in the spend meter. With no
 * upstream it runs the local mock (AGENT_MOCK_MODEL=1, no key) or refuses.
 * So a model call that skips the meter would have to be written on purpose.
 *
 * runTurnCore is the same turn without the SSE framing, for callers that
 * frame it themselves (the guard: world chat and /api/v1/ask) or want the
 * whole reply (the JSON route).
 *
 * usagePromise resolves to { input_tokens, output_tokens, cache_read_input_tokens,
 * cache_creation_input_tokens, cost, models[] } once the turn is done, so a
 * spend cap can book real dollars.
 */
import * as PROMPT from '../prompt.generated.js'
import { createGate } from '../allowlist.js'
import { runTurn } from './turn.js'
import { STATIC_SYSTEM } from './route.js'
import { mockUpstream } from './mock.js'
import { costOf } from './models.js'

const gate = createGate(PROMPT)

export const NO_BRAIN_LINE = 'No brain wired up on this deploy yet. Ask the real Evan at contact@evanjolley.com.'
export const STUB_LINE = 'This build went out without my corpus, so I genuinely know nothing. '
  + 'Email the real Evan at contact@evanjolley.com.'

const say = (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' })

/** Turn the caller's `messages` (only the last one counts) into the one delta. */
function deltaOf(messages = []) {
  const last = messages[messages.length - 1]
  return typeof last?.content === 'string'
    ? { role: 'user', content: last.content.trim().slice(0, 1000) }
    : { role: 'user', content: (Array.isArray(last?.content) ? last.content : []).filter((b) => b?.type === 'tool_result').slice(0, 8) }
}

/**
 * One turn, no framing. `onText` gets cleaned sentences as they are ready
 * (and turns streaming on); the promise resolves when the turn is done.
 *
 * @returns {Promise<{ status:number, reply:object, usage:object }>}
 */
export async function runTurnCore({
  env = {}, channel = 'world', delta, messages, worldContext = null, memory, clientTools = [], now = Date.now(), account = false,
  upstream: inject = null, gate: g = gate, system = STATIC_SYSTEM, chunks = PROMPT.CHUNKS ?? [], onText = null, trace = null,
}) {
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost: 0, models: [] }
  const mock = !env.ANTHROPIC_API_KEY && env.AGENT_MOCK_MODEL === '1'
  const base = inject ?? (mock ? mockUpstream : null)
  if (!base) return { status: 503, reply: say(NO_BRAIN_LINE), usage }
  /* A stub prompt never reaches a real model. An injected upstream is the
   * caller's statement that it already applied this rule (the guard does). */
  if (PROMPT.IS_STUB && !inject && !mock) return { status: 503, reply: say(STUB_LINE), usage }
  if (!memory) throw new Error('runTurnCore needs a memory client')

  const upstream = async (a) => {
    const r = await base(a)
    if (!r.error && r.usage) {
      for (const k of ['input_tokens', 'output_tokens', 'cache_read_input_tokens', 'cache_creation_input_tokens']) usage[k] += r.usage[k] ?? 0
      const c = r.cost ?? costOf(r.model ?? a.model, r.usage)
      if (c != null) usage.cost += c
      if (r.model && !usage.models.includes(r.model)) usage.models.push(r.model)
    }
    return r
  }
  upstream.prepare = base.prepare
  upstream.discard = base.discard

  const { status, reply } = await runTurn({
    memory, delta: delta ?? deltaOf(messages), clientTools, upstream, staticSystem: system, chunks, gate: g,
    now, account, env, channel, worldContext, onText, trace,
  })
  return { status, reply, usage }
}

/** The SSE-framed form. See the header. */
function runAgentTurn({ env = {}, visitorId = null, channel = 'world', messages = [], worldContext = null, memory, clientTools = [], now = Date.now(), account = false, upstream = null, gate: g, system, chunks }) {
  const enc = new TextEncoder()
  const { readable, writable } = new TransformStream()
  const w = writable.getWriter()
  const send = (event, data) => w.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
  let usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost: 0, models: [] }

  const usagePromise = (async () => {
    try {
      const out = await runTurnCore({
        env, channel, messages, worldContext, memory, clientTools, now, account, upstream,
        ...(g ? { gate: g } : {}), ...(system ? { system } : {}), ...(chunks ? { chunks } : {}),
        onText: (text) => { send('text', { text }) },
      })
      usage = { ...out.usage, status: out.status }
      await send('reply', out.reply)
    } catch (err) {
      console.error('agent turn', visitorId ? 'visitor' : '', String(err?.message ?? err).slice(0, 200))
      await send('reply', say('Something broke on my end. One more time?'))
    } finally {
      await w.close().catch(() => {})
    }
    return usage
  })()

  return { stream: readable, usagePromise }
}
