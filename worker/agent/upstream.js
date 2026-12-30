/*
 * THE MODEL CALLS, for the memory-backed endpoint.
 *
 * Raw fetch to /v1/messages, the same as worker/index.js, for the same
 * reason: the Worker is a few hundred lines with no npm dependencies, and the
 * SDK would be the largest thing in the bundle to make two POSTs. The local
 * interview tool (scripts/interview.mjs) uses the SDK, where none of that
 * applies.
 */

import { buildBody, chat } from './models.js'

const API = 'https://api.anthropic.com/v1/messages'

/*
 * THE CHAT MODEL. Haiku 5.5: Evan asked for the cheapest model that does the
 * job. At $0.10/$0.50 per million (prompts up to 100K tokens, which every
 * request here is), it is a twentieth of Sonnet 5.5's price, and a persona
 * answering questions about a career is the case 02-operations.md section 8
 * already argued does not need the bigger models. AGENT_MODEL overrides it
 * without a code change, so trying Sonnet 5.5 again is a secret, not a deploy.
 *
 * EFFORT LOW. Latency is the design problem (FUTURE.md section 2: "a
 * character that pauses three seconds before replying reads as broken"), and
 * low effort is the documented setting for chat. Haiku 5.5 thinks adaptively
 * by default at MEDIUM effort, so `low` is set, not assumed. Thinking itself
 * is chosen per model in models.js thinkingFor(): off on Haiku 5.5, between
 * tools only on Sonnet 5.5.
 *
 * Checked against docs/ai-evan/research-human-voice.md (2026-12-29). The
 * Haiku 5.5 guide says reasoning-like text can leak into replies at low
 * effort or with thinking off, and that adaptive thinking at medium fixes
 * it. Not adopted: it would put thinking tokens in front of the first text
 * (p50 first text is about 0.45 s), and the leak it fixes is already caught
 * by the voice filter's 'meta' category (declaude.js) and by the empty-reply
 * recovery in turn.js. Revisit if the eval's meta or tell counts rise.
 *
 * THE CACHE MINIMUM. Haiku 5.5 caches a prefix of 512 tokens or more. The
 * static prefix (tools, the built prompt, TOUR_RULES, CONDUCT_RULES) is well
 * past that: test/55 holds the built prompt alone above ~1,024.
 */
export const CHAT_MODEL = 'claude-haiku-5-5'

/* Summaries are one call per ended visit, filling a JSON schema. Same model:
 * Haiku 5.5 takes structured outputs (output_config.format), and a summary
 * is the extraction work it is built for. */
export const MEMORY_MODEL = 'claude-haiku-5-5'

/*
 * WHO GETS THE REFUSAL FALLBACK. The server-side fallback (a policy decline
 * re-run on another model inside the same call) exists only on these models.
 * Haiku 5.5 has none, and `fallbacks` or its beta header sent to a model
 * without it is a request error, not a no-op. So it is decided per model,
 * and AGENT_MODEL=claude-sonnet-5-5 still gets it.
 */
const FALLBACK_MODELS = new Set(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-1'])
const hasFallback = (model) => FALLBACK_MODELS.has(model)

const MAX_TOKENS = 800

function headers(env, model) {
  return {
    'content-type': 'application/json',
    'x-api-key': env.ANTHROPIC_API_KEY,
    'anthropic-version': '2023-06-01',
    /* Server-side refusal fallback: on a policy decline the API re-runs the
     * same request on a fallback model inside the same call, instead of the
     * visitor getting nothing. Only for a model that has it (hasFallback). */
    ...(hasFallback(model) ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
  }
}

const chatModel = (env) => env?.AGENT_MODEL || CHAT_MODEL

/**
 * The chat call.
 *
 * TWO SYSTEM BLOCKS, ONE BREAKPOINT BETWEEN THEM. The first is the built
 * prompt plus the tour rules: identical for every visitor, so with the tools
 * in front of it it is the shared cached prefix (1h TTL, because visitors
 * arrive in clusters when Evan posts a link). The second is this visitor's
 * memory, which differs per visitor and so sits AFTER the breakpoint, where
 * it cannot invalidate anyone else's cache.
 */
export function chatBody({ env, staticSystem, memoryBlock, messages, tools, model = null }) {
  return buildBody({
    model: model ?? chatModel(env),
    maxTokens: MAX_TOKENS,
    effort: 'low',
    system: [
      { type: 'text', text: staticSystem, cache_control: { type: 'ephemeral', ttl: '1h' } },
      ...(memoryBlock ? [{ type: 'text', text: memoryBlock }] : [{ type: 'text', text: '(no memory of this visitor yet)' }]),
    ],
    /* The turn's retrieval note is already in `messages`, stored like every
     * other message (turn.js), so nothing is appended here. */
    messages: withTailBreakpoint(messages),
    tools,
  })
}

/*
 * THE SECOND BREAKPOINT, on the newest user or assistant message.
 *
 * History is resent every turn, which is the quadratic term in the bill
 * (02-operations.md 3.1). With a breakpoint at the tail, turn n reads turns
 * 1..n-1 from cache at a tenth of the price and only writes what is new, so
 * a 15-turn visit costs roughly linear instead of quadratic. 5-minute TTL:
 * the next turn of the same visit is seconds away, and nobody else can use
 * this visitor's history anyway.
 *
 * A trailing system message (the turn note) is skipped: its content is
 * text only, so the marker goes on the message before it. The note is still
 * in the prefix the next turn sends, so it is read from cache from then on.
 *
 * A COPY of the marked message. The stored transcript is never touched, so
 * the history stays byte-identical turn to turn (a string and a single text
 * block render the same; cache_control does not change the bytes the cache
 * keys on).
 */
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

/**
 * One chat call. Streams when `onText` is given (models.js readStream) and
 * returns the assembled reply either way. Falls back to OpenRouter on an
 * Anthropic outage when OPENROUTER_API_KEY is set (models.js chat).
 */
export async function callChat(args) {
  const body = chatBody(args)
  return chat({
    env: args.env, model: body.model, system: body.system, messages: body.messages,
    tools: body.tools, maxTokens: body.max_tokens, onText: args.onText ?? null,
  })
}

/**
 * One summary call, raw: { content, usage, model } like a chat reply, so the
 * spend meter can price it (worker/guard/meter.js).
 */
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

/**
 * The summariser, for consolidation. Returns the JSON text.
 *
 * `wrap` takes the raw call and returns another with the same shape. The
 * Durable Object passes the spend meter here (agent/visitorMemory.js), so a
 * summary reserves and settles like every chat call does.
 */
export function summariserFor(env, wrap = (call) => call, call = summaryCall(env)) {
  const run = wrap(call)
  return async (args) => {
    const r = await run(args)
    if (r?.error) throw new Error(String(r.error))
    return (r.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('')
  }
}
