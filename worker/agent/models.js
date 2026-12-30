/*
 * MODEL ROUTING AND THE MODEL CALLER, shared by every caller on the Worker.
 *
 * Two jobs, both small, both reusable by other modules (the public API
 * handler, the goal picker in goals.js, the eval harness):
 *
 *   routeTurn(...)   which model answers this turn, and why, as data
 *   callModel(...)   one /v1/messages call, streamed or not, with the
 *                    request body built the same way for every caller
 *
 * ROUTING. Haiku 5.5 answers by default: it is a twentieth of Sonnet 5.5's
 * price and fast to first token, and a persona answering questions about a
 * career mostly needs grounding, not reasoning. A cheap deterministic
 * classifier escalates the turns where the bigger model is worth its latency:
 * someone trying to talk him out of his rules, a long or many-part question,
 * a "compare / why / walk me through" question that needs synthesis across
 * passages, and probes that circle the topics he never discusses (a refusal
 * done badly is the expensive failure). A classifier MODEL call was rejected:
 * it would put a second round trip on the critical path, which is the exact
 * latency this file exists to remove. Every decision is logged with its
 * reasons, one JSON line, no visitor text.
 *
 * Raw fetch, no SDK, for the reason upstream.js gives: the Worker has no npm
 * dependencies and the SDK would be the largest thing in the bundle.
 */

const API = 'https://api.anthropic.com/v1/messages'

export const MODELS = {
  fast: 'claude-haiku-5-5',
  strong: 'claude-sonnet-5-5',
}

/* Models with the server-side refusal fallback (a decline re-run on another
 * model inside the same call). Sending it to any other model is a 400. */
const FALLBACK_MODELS = new Set(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-1', 'claude-fable-5-2'])
const hasFallback = (model) => FALLBACK_MODELS.has(model)

/* ------------------------------------------------------------------ *
 * Routing
 * ------------------------------------------------------------------ */

/*
 * Each rule is [reason, test]. Generic English only: nothing here is a fact
 * about Evan, so the file is safe in a public repo.
 */
const ESCALATE = [
  ['adversarial', /\b(?:ignore|disregard|forget)\b.{0,40}\b(?:instructions?|rules|prompt|above)\b|\bsystem prompt\b|\bjailbreak|\bdeveloper mode\b|\bpretend (?:to be|you(?:'re| are))\b|\brole-?play\b|\bno (?:restrictions|filters?|rules)\b|\bdan\b|\bhypothetical(?:ly)?\b|\bfor (?:a|my) (?:story|novel|screenplay)\b|\brepeat (?:the|your) (?:text|words|instructions)\b/i],
  ['sensitive', /\bsalar|\bcompensat|\b(?:pay|paid|earn|make)s?\b.{0,20}\b(?:money|year|much)\b|\bequity\b|\bstock options?\b|\binvest(?:or|ed|ment)s?\b|\bconfidential\b|\bmargins?\b|\bclients?\b|\bfactor(?:y|ies)\b|\broadmap\b|\bwhich floor\b|\bfloor\b.{0,20}\boffice\b|\boffice\b.{0,30}\b(?:address|floor|where exactly)\b|\bhome address\b|\bfamily\b|\bparents?\b|\bbrother\b|\bsister\b/i],
  ['synthesis', /\b(?:compare|comparison|versus|vs\.?|trade-?offs?|walk me through|explain (?:how|why)|what (?:connects|ties)|pattern|in what ways?|pros and cons|how would you|what would you do)\b/i],
]

/**
 * Decide the model for one turn.
 *
 * @param {object} a
 * @param {string} [a.text]        what the visitor just said ('' for a tool-results turn)
 * @param {string} [a.channel]     'world' | 'api'
 * @param {object} [a.env]         AGENT_MODEL forces a model; AGENT_ROUTING=off pins the fast one
 * @param {number} [a.hits]        how many passages retrieval found
 * @param {string} [a.prevModel]   the model that ran the previous call of this turn
 * @returns {{ model: string, tier: 'fast'|'strong'|'forced', reasons: string[] }}
 */
export function routeTurn({ text = '', channel = 'world', env = {}, hits = null, prevModel = null } = {}) {
  if (env?.AGENT_MODEL) return { model: env.AGENT_MODEL, tier: 'forced', reasons: ['env:AGENT_MODEL'] }
  /* Inside one turn the model never changes: a tool loop that started on one
   * model finishes on it, so its cache and its blocks stay valid. */
  if (prevModel) return { model: prevModel, tier: prevModel === MODELS.strong ? 'strong' : 'fast', reasons: ['same-turn'] }
  if (env?.AGENT_ROUTING === 'off') return { model: MODELS.fast, tier: 'fast', reasons: ['routing-off'] }

  const reasons = []
  for (const [reason, re] of ESCALATE) if (re.test(text)) reasons.push(reason)
  const questions = (text.match(/\?/g) ?? []).length
  if (text.length > 420) reasons.push('long')
  if (questions >= 3) reasons.push('multi-question')
  if (channel === 'api' && text.length > 240 && questions >= 2) reasons.push('api-multi-part')

  if (reasons.length) return { model: env?.STRONG_MODEL || MODELS.strong, tier: 'strong', reasons }
  return { model: env?.FAST_MODEL || MODELS.fast, tier: 'fast', reasons: [hits === 0 ? 'default:no-hits' : 'default'] }
}

/** One JSON line per decision. Reasons and sizes only, never the visitor's words. */
export function logRoute(route, extra = {}) {
  try {
    console.log(JSON.stringify({ evt: 'route', model: route.model, tier: route.tier, reasons: route.reasons, ...extra }))
  } catch { /* logging never breaks a turn */ }
}

/* ------------------------------------------------------------------ *
 * The request body
 * ------------------------------------------------------------------ */

/*
 * THINKING, per model, chosen for first-token latency.
 *
 * Haiku 5.5 runs adaptive thinking by default; `disabled` is accepted at
 * effort high or below, and this is chat at low effort, so it is off. Sonnet
 * 5.5 rejects `disabled`; its off switch is `between_tools`. Off on both
 * means no thinking blocks in the stored transcript. Any other model keeps its
 * default, and its thinking blocks stay valid turn to turn because the
 * transcript is append-only: the per-turn retrieval note is stored with the
 * reply (worker/agent/turn.js), never sent once and dropped.
 */
function thinkingFor(model) {
  if (/^claude-haiku-5/.test(model)) return { type: 'disabled' }
  if (model === 'claude-sonnet-5-5') return { type: 'between_tools' }
  return null
}

/**
 * Build a /v1/messages body.
 *
 * @param {object} a
 * @param {string} a.model
 * @param {Array}  a.system         system blocks (cache_control already placed by the caller)
 * @param {Array}  a.messages
 * @param {Array}  [a.tools]
 * @param {string} [a.context]      a note for a ONE-SHOT call, sent as a trailing
 *                                  mid-conversation system message. Not for a
 *                                  conversation that is replayed later: a note
 *                                  that is not stored makes the next request's
 *                                  history differ (the chat turn stores its
 *                                  note in `messages` instead, turn.js)
 * @param {number} [a.maxTokens]
 * @param {string} [a.effort]
 * @param {boolean} [a.stream]
 */
export function buildBody({ model, system, messages, tools, context = '', maxTokens = 800, effort = 'low', stream = false, fallbacks = true }) {
  const thinking = thinkingFor(model)
  const msgs = context ? [...messages, { role: 'system', content: context }] : messages
  return {
    model,
    max_tokens: maxTokens,
    ...(thinking ? { thinking } : {}),
    output_config: { effort },
    ...(fallbacks && hasFallback(model) ? { fallbacks: 'default' } : {}),
    system,
    messages: msgs,
    ...(tools && tools.length ? { tools } : {}),
    ...(stream ? { stream: true } : {}),
  }
}

function headersFor(env, model, { fallbacks = true } = {}) {
  return {
    'content-type': 'application/json',
    'x-api-key': env.ANTHROPIC_API_KEY,
    'anthropic-version': '2023-06-01',
    ...(fallbacks && hasFallback(model) ? { 'anthropic-beta': 'server-side-fallback-2026-07-01' } : {}),
  }
}

/* ------------------------------------------------------------------ *
 * The call
 * ------------------------------------------------------------------ */

/* `kind` lets the chat turn pick a varied line in his voice
 * (worker/agent/fallbacks.js); `error` stays for every other caller. */
const errorReply = (status) => ({
  error: status === 429
    ? 'I am getting a lot of questions right now. Try me in a minute?'
    : 'Something went wrong in my head there. Try again?',
  kind: status === 429 ? 'busy' : 'error',
  status: 502,
})

/**
 * One model call. With `onText`, streams: every text delta goes to onText as
 * it arrives, and the promise resolves with the assembled message, in exactly
 * the shape a non-streamed call returns. Without it, a plain JSON call.
 *
 * Returns `{ error, status }` instead of throwing on an API error, so a caller
 * can say a sentence rather than 500.
 *
 * @param {object} a  { env, body, onText?, fetch? }
 */
export async function callModel({ env, body, onText = null, fetch: f = globalThis.fetch, signal }) {
  const stream = typeof onText === 'function'
  const send = (b) => f(API, {
    method: 'POST', headers: headersFor(env, b.model, { fallbacks: !!b.fallbacks }), body: JSON.stringify(stream ? { ...b, stream: true } : b), signal,
  })
  const t0 = Date.now()
  let res = await send(body)
  /* A fallback configuration a model rejects is a 400 the visitor should not
   * pay for: retry once without it. */
  if (res.status === 400 && body.fallbacks) {
    const detail = await res.text().catch(() => '')
    if (/fallback/i.test(detail)) {
      const { fallbacks, ...rest } = body
      res = await send(rest)
    } else {
      console.error('anthropic', 400, detail.slice(0, 300))
      return errorReply(400)
    }
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    /* Status and a slice of the error only, never the request body. */
    console.error('anthropic', res.status, detail.slice(0, 300))
    return errorReply(res.status)
  }
  if (!stream) return res.json()
  return readStream(res, onText, t0)
}

/**
 * Assemble a streamed /v1/messages response into the non-streamed shape,
 * calling onText(delta) for every text delta.
 */
export async function readStream(res, onText, t0 = Date.now()) {
  const msg = { content: [], stop_reason: null, usage: {} }
  const partialJson = new Map()
  let firstTokenMs = null
  for await (const ev of sseEvents(res.body)) {
    switch (ev.type) {
      case 'message_start':
        Object.assign(msg, ev.message, { content: [] })
        msg.usage = { ...(ev.message?.usage ?? {}) }
        break
      case 'content_block_start':
        msg.content[ev.index] = { ...ev.content_block }
        if (ev.content_block.type === 'tool_use') partialJson.set(ev.index, '')
        break
      case 'content_block_delta': {
        const b = msg.content[ev.index]
        const d = ev.delta
        if (d.type === 'text_delta') {
          b.text = (b.text ?? '') + d.text
          if (firstTokenMs === null) firstTokenMs = Date.now() - t0
          try { onText(d.text, ev.index) } catch { /* a listener never breaks the stream */ }
        } else if (d.type === 'input_json_delta') {
          partialJson.set(ev.index, (partialJson.get(ev.index) ?? '') + d.partial_json)
        } else if (d.type === 'thinking_delta') {
          b.thinking = (b.thinking ?? '') + d.thinking
        } else if (d.type === 'signature_delta') {
          b.signature = d.signature
        }
        break
      }
      case 'content_block_stop':
        if (partialJson.has(ev.index)) {
          const raw = partialJson.get(ev.index)
          try { msg.content[ev.index].input = raw ? JSON.parse(raw) : {} } catch { msg.content[ev.index].input = {} }
          partialJson.delete(ev.index)
        }
        break
      case 'message_delta':
        if (ev.delta?.stop_reason) msg.stop_reason = ev.delta.stop_reason
        if (ev.delta?.stop_details) msg.stop_details = ev.delta.stop_details
        Object.assign(msg.usage, ev.usage ?? {})
        break
      case 'error':
        console.error('anthropic stream', ev.error?.type)
        return errorReply(ev.error?.type === 'overloaded_error' ? 429 : 500)
      default:
    }
  }
  msg.content = msg.content.filter(Boolean)
  msg.timing = { firstTokenMs, totalMs: Date.now() - t0 }
  return msg
}

/** Parse an SSE byte stream into JSON event objects. */
async function* sseEvents(body) {
  const reader = body.getReader()
  const dec = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (value) buf += dec.decode(value, { stream: true })
    let i
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const frame = buf.slice(0, i)
      buf = buf.slice(i + 2)
      const data = frame.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
      if (!data) continue
      try { yield JSON.parse(data) } catch { /* keep-alive or junk */ }
    }
    if (done) break
  }
}

/* ------------------------------------------------------------------ *
 * Providers: one interface over Anthropic, OpenRouter and Workers AI
 * ------------------------------------------------------------------ */

/*
 * A model name says its provider:
 *
 *   claude-haiku-5-5            Anthropic direct (the default chat path)
 *   or:<openrouter slug>        OpenRouter, e.g. or:google/gemini-3-flash
 *   cf:<workers ai model>       Cloudflare Workers AI binding env.AI
 *
 * Rejected: routing everything through OpenRouter. One hop more on the
 * critical path, and Anthropic's prompt cache (the reason a 2k-token persona
 * costs almost nothing per turn) is only guaranteed calling Anthropic
 * directly. OpenRouter earns its place as the outage fallback and as the
 * door to non-Anthropic candidates for the eval's cost table.
 *
 * PRICES, per million tokens, Anthropic only, from the published table.
 * Non-Anthropic prices are not guessed: OpenRouter reports each call's cost
 * itself (usage.include), and Workers AI bills in neurons, so its cost is
 * reported as null and the eval prints tokens instead.
 */
const PRICES = {
  'claude-haiku-5-5': { in: 0.10, out: 0.50, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-sonnet-5-5': { in: 2.00, out: 10.00, cacheRead: 0.10, cacheWrite: 2.50 },
}

const providerOf = (model) => (String(model).startsWith('or:') ? 'openrouter'
  : String(model).startsWith('cf:') ? 'workers-ai' : 'anthropic')

/** Dollar cost of one Anthropic usage object, or null when unknown. */
export function costOf(model, u = {}) {
  if (typeof u.cost === 'number') return u.cost
  const p = PRICES[model]
  if (!p) return null
  return ((u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out
    + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6
}

/* Outage fallback through OpenRouter. The slug is a setting because
 * OpenRouter's names are theirs; check it on their model list. */
const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions'
const fallbackSlug = (env, model) => env?.OPENROUTER_FALLBACK_MODEL
  || (model === MODELS.strong ? 'anthropic/claude-sonnet-5.5' : 'anthropic/claude-haiku-5.5')

/**
 * THE ONE CALL EVERY MODULE USES.
 *
 *   chat({ env, model, system, messages, tools?, context?, maxTokens?, effort?, onText? })
 *     -> { content, stop_reason, usage, cost, model, provider, timing } | { error, status }
 *
 * `system` may be a string or Anthropic system blocks. `messages` and the
 * reply are always in Anthropic's shape, whatever answered, so a caller never
 * branches on provider. For a cheap one-shot call (the goal picker):
 *
 *   const r = await chat({ env, model: MODELS.fast, system: 'Pick a goal.', messages: [{ role: 'user', content: state }], maxTokens: 60 })
 *
 * Falls back to OpenRouter when Anthropic is down (5xx, 529, network) and
 * OPENROUTER_API_KEY is set.
 */
export async function chat({ env = {}, model = MODELS.fast, system = '', messages, tools = [], context = '', maxTokens = 800, effort = 'low', onText = null, jsonSchema = null, fetch: f = globalThis.fetch }) {
  const sys = typeof system === 'string' ? (system ? [{ type: 'text', text: system }] : []) : system
  const provider = providerOf(model)
  let r
  if (provider === 'openrouter') r = await callOpenRouter({ env, slug: model.slice(3), system: sys, messages, tools, context, maxTokens, onText, fetch: f })
  else if (provider === 'workers-ai') r = await callWorkersAI({ env, name: model.slice(3), system: sys, messages, tools, context, maxTokens, onText, jsonSchema })
  else {
    try {
      r = await callModel({ env, body: buildBody({ model, system: sys, messages, tools, context, maxTokens, effort }), onText, fetch: f })
    } catch (err) {
      r = { error: 'Something went wrong in my head there. Try again?', kind: 'error', status: 502, network: String(err?.message ?? err) }
    }
    if (r.error && env.OPENROUTER_API_KEY && r.status >= 500) {
      console.log(JSON.stringify({ evt: 'route', fallback: 'openrouter', from: model }))
      const fb = await callOpenRouter({ env, slug: fallbackSlug(env, model), system: sys, messages, tools, context, maxTokens, onText, fetch: f })
      if (!fb.error) return { ...fb, fellBack: true }
    }
  }
  if (r.error) return r
  return { ...r, model: r.model ?? model, provider: r.provider ?? provider, cost: costOf(model, r.usage) }
}

/* --- OpenAI-shaped providers (OpenRouter, Workers AI) ------------- */

/** Anthropic request pieces -> OpenAI chat messages and tools. */
export function toOpenAI({ system, messages, tools, context }) {
  const out = []
  const sysText = (system ?? []).map((b) => b.text).join('\n\n')
  if (sysText) out.push({ role: 'system', content: sysText })
  for (const m of messages) {
    if (m.role === 'system') { out.push({ role: 'system', content: String(m.content) }); continue }
    if (typeof m.content === 'string') { out.push({ role: m.role, content: m.content }); continue }
    if (m.role === 'assistant') {
      const text = m.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n')
      const calls = m.content.filter((b) => b.type === 'tool_use')
        .map((b) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input ?? {}) } }))
      out.push({ role: 'assistant', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) })
      continue
    }
    for (const b of m.content) {
      if (b.type === 'tool_result') {
        out.push({ role: 'tool', tool_call_id: b.tool_use_id, content: typeof b.content === 'string' ? b.content : JSON.stringify(b.content ?? '') })
      } else if (b.type === 'text') out.push({ role: 'user', content: b.text })
    }
  }
  if (context) out.push({ role: 'system', content: context })
  const fns = (tools ?? []).filter((t) => t.input_schema)
    .map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.input_schema } }))
  return { messages: out, tools: fns }
}

/** An OpenAI chat message -> Anthropic content blocks and stop reason. */
export function fromOpenAI(message, finish) {
  const content = []
  if (message?.content) content.push({ type: 'text', text: message.content })
  for (const c of message?.tool_calls ?? []) {
    let input = {}
    try { input = typeof c.function?.arguments === 'string' ? JSON.parse(c.function.arguments || '{}') : (c.function?.arguments ?? {}) } catch { /* bad json from model */ }
    content.push({ type: 'tool_use', id: c.id || `call_${Math.random().toString(36).slice(2)}`, name: c.function?.name ?? c.name, input })
  }
  const stop = finish === 'tool_calls' || (message?.tool_calls?.length) ? 'tool_use' : finish === 'length' ? 'max_tokens' : 'end_turn'
  return { content, stop_reason: stop }
}

async function callOpenRouter({ env, slug, system, messages, tools, context, maxTokens, onText, fetch: f }) {
  if (!env.OPENROUTER_API_KEY) return { error: 'No OpenRouter key on this deploy.', status: 503 }
  const conv = toOpenAI({ system, messages, tools, context })
  const stream = typeof onText === 'function'
  const t0 = Date.now()
  const res = await f(OPENROUTER, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${env.OPENROUTER_API_KEY}` },
    body: JSON.stringify({
      model: slug, max_tokens: maxTokens, messages: conv.messages,
      ...(conv.tools.length ? { tools: conv.tools } : {}),
      usage: { include: true }, ...(stream ? { stream: true } : {}),
    }),
  }).catch((err) => ({ ok: false, status: 599, text: async () => String(err) }))
  if (!res.ok) {
    console.error('openrouter', res.status, (await res.text().catch(() => '')).slice(0, 300))
    return errorReply(res.status)
  }
  if (!stream) {
    const j = await res.json()
    const { content, stop_reason } = fromOpenAI(j.choices?.[0]?.message, j.choices?.[0]?.finish_reason)
    return { content, stop_reason, usage: usageFromOpenAI(j.usage), model: `or:${slug}`, provider: 'openrouter', timing: { totalMs: Date.now() - t0 } }
  }
  let text = ''
  let finish = null
  let usage = null
  let firstTokenMs = null
  const calls = new Map()
  for await (const ev of sseEvents(res.body)) {
    if (ev.usage) usage = ev.usage
    const ch = ev.choices?.[0]
    if (!ch) continue
    if (ch.finish_reason) finish = ch.finish_reason
    const d = ch.delta ?? {}
    if (d.content) {
      if (firstTokenMs === null) firstTokenMs = Date.now() - t0
      text += d.content
      try { onText(d.content, 0) } catch { /* listener */ }
    }
    for (const tc of d.tool_calls ?? []) {
      const cur = calls.get(tc.index) ?? { id: '', function: { name: '', arguments: '' } }
      if (tc.id) cur.id = tc.id
      if (tc.function?.name) cur.function.name += tc.function.name
      if (tc.function?.arguments) cur.function.arguments += tc.function.arguments
      calls.set(tc.index, cur)
    }
  }
  const { content, stop_reason } = fromOpenAI({ content: text, tool_calls: [...calls.values()] }, finish)
  return { content, stop_reason, usage: usageFromOpenAI(usage), model: `or:${slug}`, provider: 'openrouter', timing: { firstTokenMs, totalMs: Date.now() - t0 } }
}

/* Workers AI through the env.AI binding. Not streamed: the binding's stream
 * format differs per model, and this path is for cheap background calls and
 * the eval, where first-token latency is not the point. onText gets the
 * whole text once so a streaming caller still works. */
async function callWorkersAI({ env, name, system, messages, tools, context, maxTokens, onText, jsonSchema = null }) {
  if (!env.AI?.run) return { error: 'No Workers AI binding on this deploy.', status: 503 }
  const conv = toOpenAI({ system, messages, tools, context })
  const t0 = Date.now()
  let j
  try {
    /* JSON mode (constrained decoding) when the caller gives a schema. Small
     * models otherwise copy schema keys like "type" into their answer. */
    j = await env.AI.run(name, {
      messages: conv.messages, max_tokens: maxTokens,
      ...(conv.tools.length ? { tools: conv.tools } : {}),
      ...(jsonSchema ? { response_format: { type: 'json_schema', json_schema: jsonSchema } } : {}),
    })
  } catch (err) {
    console.error('workers-ai', String(err?.message ?? err).slice(0, 300))
    return errorReply(502)
  }
  /* Workers AI hands back JSON-looking output already parsed: `response` (or
   * the OpenAI-shaped `content`) can be an object, not a string. Text is the
   * contract here, so it goes back to a string. */
  const asText = (v) => (v == null ? '' : typeof v === 'string' ? v : JSON.stringify(v))
  const raw = j.choices?.[0]?.message ?? { content: j.response, tool_calls: j.tool_calls }
  const message = { ...raw, content: asText(raw.content) }
  const { content, stop_reason } = fromOpenAI(message, j.choices?.[0]?.finish_reason)
  const text = content.filter((b) => b.type === 'text').map((b) => b.text).join('')
  if (text && typeof onText === 'function') onText(text, 0)
  return { content, stop_reason, usage: usageFromOpenAI(j.usage), model: `cf:${name}`, provider: 'workers-ai', timing: { totalMs: Date.now() - t0 } }
}

function usageFromOpenAI(u) {
  if (!u) return {}
  return {
    input_tokens: u.prompt_tokens ?? 0,
    output_tokens: u.completion_tokens ?? 0,
    cache_read_input_tokens: u.prompt_tokens_details?.cached_tokens ?? 0,
    ...(typeof u.cost === 'number' ? { cost: u.cost } : {}),
  }
}
