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
 * usagePromise resolves to { input_tokens, output_tokens, cache_read_input_tokens,
 * cache_creation_input_tokens, cost, models[] } once the turn is done, so a
 * spend cap can book real dollars.
 */
import * as PROMPT from '../prompt.generated.js'
import { createGate } from '../allowlist.js'
import { runTurn } from './turn.js'
import { STATIC_SYSTEM } from './route.js'
import { callChat } from './upstream.js'
import { mockUpstream } from './mock.js'
import { costOf } from './models.js'

const gate = createGate(PROMPT)

export function runAgentTurn({ env = {}, visitorId = null, channel = 'world', messages = [], worldContext = '', memory, clientTools = [], now = Date.now(), account = false, upstream: inject = null }) {
  const enc = new TextEncoder()
  const { readable, writable } = new TransformStream()
  const w = writable.getWriter()
  const send = (event, data) => w.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost: 0, models: [] }

  const mock = !env.ANTHROPIC_API_KEY && env.AGENT_MOCK_MODEL === '1'
  const base = inject ?? (mock ? mockUpstream : (a) => callChat({ env, ...a }))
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

  const last = messages[messages.length - 1]
  const delta = typeof last?.content === 'string'
    ? { role: 'user', content: last.content.trim().slice(0, 1000) }
    : { role: 'user', content: (Array.isArray(last?.content) ? last.content : []).filter((b) => b?.type === 'tool_result').slice(0, 8) }

  const usagePromise = (async () => {
    try {
      if (!memory) throw new Error('runAgentTurn needs a memory client')
      if (PROMPT.IS_STUB && !inject && !mock) {
        await send('reply', { content: [{ type: 'text', text: 'This build went out without my corpus, so I know nothing yet.' }], stop_reason: 'end_turn' })
        return usage
      }
      const { reply } = await runTurn({
        memory, delta, clientTools, upstream, staticSystem: STATIC_SYSTEM, chunks: PROMPT.CHUNKS ?? [], gate,
        now, account, env, channel, worldContext, onText: (text) => { send('text', { text }) },
      })
      await send('reply', reply)
    } catch (err) {
      console.error('agent turn', visitorId ? 'visitor' : '', String(err?.message ?? err).slice(0, 200))
      await send('reply', { content: [{ type: 'text', text: 'Something broke on my end. One more time?' }], stop_reason: 'end_turn' })
    } finally {
      await w.close().catch(() => {})
    }
    return usage
  })()

  return { stream: readable, usagePromise }
}
