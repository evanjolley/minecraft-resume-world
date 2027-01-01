// Only the last message is used; the transcript lives in `memory`. Never builds a real model call itself:
// worker/guard/brain.js passes a metered upstream.
import * as PROMPT from '../prompt.generated.js'
import { createGate } from '../allowlist.js'
import { runTurn } from './turn.js'
import { STATIC_SYSTEM } from './route.js'
import { mockUpstream } from './mock.js'
import { costOf } from './models.js'

const gate = createGate(PROMPT)

export const NO_BRAIN_LINE = 'No brain wired up on this deploy yet. Email me at contact@evanjolley.com.'
export const STUB_LINE = 'This build went out without my corpus, so I genuinely know nothing. '
  + 'Email me at contact@evanjolley.com.'

const say = (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' })

function deltaOf(messages = []) {
  const last = messages[messages.length - 1]
  return typeof last?.content === 'string'
    ? { role: 'user', content: last.content.trim().slice(0, 1000) }
    : { role: 'user', content: (Array.isArray(last?.content) ? last.content : []).filter((b) => b?.type === 'tool_result').slice(0, 8) }
}

/** @returns {Promise<{ status:number, reply:object, usage:object }>} */
export async function runTurnCore({
  env = {}, channel = 'world', delta, messages, worldContext = null, memory, clientTools = [], now = Date.now(), account = false,
  upstream: inject = null, gate: g = gate, system = STATIC_SYSTEM, chunks = PROMPT.CHUNKS ?? [], onText = null, trace = null,
}) {
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0, cost: 0, models: [] }
  const mock = !env.ANTHROPIC_API_KEY && env.AGENT_MOCK_MODEL === '1'
  const base = inject ?? (mock ? mockUpstream : null)
  if (!base) return { status: 503, reply: say(NO_BRAIN_LINE), usage }
  // A stub prompt never reaches a real model; an injected upstream means the caller already checked.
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
