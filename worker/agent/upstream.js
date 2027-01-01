
import { buildBody, chat } from './models.js'

const API = 'https://api.anthropic.com/v1/messages'

// Haiku caches prefixes of 512+ tokens; the static prefix is well past that (test/55).
export const CHAT_MODEL = 'claude-haiku-5-5'

export const MEMORY_MODEL = 'claude-haiku-5-5'

// Only these models have the server-side refusal fallback; sending it to others is a request error.
const FALLBACK_MODELS = new Set(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-1'])
const hasFallback = (model) => FALLBACK_MODELS.has(model)

const MAX_TOKENS = 800

function headers(env, model) {
  return {
    'content-type': 'application/json',
    'x-api-key': env.ANTHROPIC_API_KEY,
    'anthropic-version': '2023-06-01',
    ...(hasFallback(model) ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
  }
}

const chatModel = (env) => env?.AGENT_MODEL || CHAT_MODEL

// Two system blocks, one breakpoint: the shared prompt (1h TTL cached prefix), then this visitor's memory after it.
export function chatBody({ env, staticSystem, memoryBlock, messages, tools, model = null }) {
  return buildBody({
    model: model ?? chatModel(env),
    maxTokens: MAX_TOKENS,
    effort: 'low',
    system: [
      { type: 'text', text: staticSystem, cache_control: { type: 'ephemeral', ttl: '1h' } },
      ...(memoryBlock ? [{ type: 'text', text: memoryBlock }] : [{ type: 'text', text: '(no memory of this visitor yet)' }]),
    ],
    messages: withTailBreakpoint(messages),
    tools,
  })
}

// Second breakpoint on the newest message so history reads from cache (5-minute TTL). A trailing system note is skipped.
// Marks a copy; the stored transcript stays byte-identical.
function withTailBreakpoint(messages) {
  let i = messages.length - 1
  while (i >= 0 && messages[i].role === 'system') i--
  if (i < 0) return messages
  const m = messages[i]
  const blocks = typeof m.content === 'string'
    ? [{ type: 'text', text: m.content }]
    : m.content.map((b) => ({ ...b }))
  if (!blocks.length) return messages
  blocks[blocks.length - 1] = { ...blocks[blocks.length - 1], cache_control: { type: 'ephemeral' } }
  return [...messages.slice(0, i), { ...m, content: blocks }, ...messages.slice(i + 1)]
}

export async function callChat(args) {
  const body = chatBody(args)
  return chat({
    env: args.env, model: body.model, system: body.system, messages: body.messages,
    tools: body.tools, maxTokens: body.max_tokens, onText: args.onText ?? null,
  })
}

// Raw so the spend meter can price it (worker/guard/meter.js).
function summaryCall(env) {
  return async ({ system, messages, schema }) => {
    const model = env?.MEMORY_MODEL || MEMORY_MODEL
    const res = await fetch(API, {
      method: 'POST',
      headers: headers(env, model),
      body: JSON.stringify({
        model,
        max_tokens: 1200,
        output_config: { effort: 'low', format: { type: 'json_schema', schema } },
        system,
        messages,
      }),
    })
    if (!res.ok) return { error: `summarise ${res.status}`, status: res.status }
    const j = await res.json()
    return { content: j.content ?? [], usage: j.usage, model: j.model ?? model }
  }
}

export function summariserFor(env, wrap = (call) => call, call = summaryCall(env)) {
  const run = wrap(call)
  return async (args) => {
    const r = await run(args)
    if (r?.error) throw new Error(String(r.error))
    return (r.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('')
  }
}
