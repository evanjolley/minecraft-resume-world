// Model routing (routeTurn) and the one model caller (chat). Haiku by default; a deterministic classifier escalates
// to Sonnet, since a classifier model call would add a round trip. Raw fetch, no SDK, to keep the bundle small.

const API = 'https://api.anthropic.com/v1/messages'

export const MODELS = {
  fast: 'claude-haiku-5-5',
  strong: 'claude-sonnet-5-5',
}

// Models with the server-side refusal fallback; sending it to any other model is a 400.
const FALLBACK_MODELS = new Set(['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-opus-5', 'claude-fable-5-1', 'claude-fable-5-2'])
const hasFallback = (model) => FALLBACK_MODELS.has(model)

// Generic English only, safe for a public repo.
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
  // A tool loop finishes on the model it started on so its cache and blocks stay valid.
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

// Reasons and sizes only, never the visitor's words.
export function logRoute(route, extra = {}) {
  try {
    console.log(JSON.stringify({ evt: 'route', model: route.model, tier: route.tier, reasons: route.reasons, ...extra }))
  } catch { /* logging never breaks a turn */ }
}

// Thinking off where possible for first-token latency: Haiku accepts `disabled`, Sonnet 5.5's off switch is `between_tools`.
function thinkingFor(model) {
  if (/^claude-haiku-5/.test(model)) return { type: 'disabled' }
  if (model === 'claude-sonnet-5-5') return { type: 'between_tools' }
  return null
}

/**
 * @param {object} a
 * @param {string} a.model
 * @param {Array}  a.system         cache_control already placed by the caller
 * @param {Array}  a.messages
 * @param {Array}  [a.tools]
 * @param {string} [a.context]      one-shot calls only; an unstored note would break the replayed history's cache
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

const errorReply = (status) => ({
  error: status === 429
    ? 'I am getting a lot of questions right now. Try me in a minute?'
    : 'Something went wrong in my head there. Try again?',
  kind: status === 429 ? 'busy' : 'error',
  status: 502,
})

/**
 * With onText, streams deltas and resolves with the non-streamed shape. Returns { error, status } rather than throwing.
 * @param {object} a  { env, body, onText?, fetch? }
 */
export async function callModel({ env, body, onText = null, fetch: f = globalThis.fetch, signal }) {
  const stream = typeof onText === 'function'
  const send = (b) => f(API, {
    method: 'POST', headers: headersFor(env, b.model, { fallbacks: !!b.fallbacks }), body: JSON.stringify(stream ? { ...b, stream: true } : b), signal,
  })
  const t0 = Date.now()
  let res = await send(body)
  // A rejected fallback config is a 400 the visitor should not pay for: retry once without it.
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
    // Never log the request body.
    console.error('anthropic', res.status, detail.slice(0, 300))
    return errorReply(res.status)
  }
  if (!stream) return res.json()
  return readStream(res, onText, t0)
}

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

// Model name prefix picks the provider: plain = Anthropic direct, or: = OpenRouter, cf: = Workers AI (env.AI).
// Anthropic direct keeps the prompt cache. Prices per million tokens, Anthropic only; others report their own cost or null.
const PRICES = {
  'claude-haiku-5-5': { in: 0.10, out: 0.50, cacheRead: 0.01, cacheWrite: 0.125 },
  'claude-sonnet-5-5': { in: 2.00, out: 10.00, cacheRead: 0.10, cacheWrite: 2.50 },
}

const providerOf = (model) => (String(model).startsWith('or:') ? 'openrouter'
  : String(model).startsWith('cf:') ? 'workers-ai' : 'anthropic')

export function costOf(model, u = {}) {
  if (typeof u.cost === 'number') return u.cost
  const p = PRICES[model]
  if (!p) return null
  return ((u.input_tokens ?? 0) * p.in + (u.output_tokens ?? 0) * p.out
    + (u.cache_read_input_tokens ?? 0) * p.cacheRead + (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) / 1e6
}

// OpenRouter is the outage fallback; the slug is a setting because the names are theirs.
const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions'
const fallbackSlug = (env, model) => env?.OPENROUTER_FALLBACK_MODEL
  || (model === MODELS.strong ? 'anthropic/claude-sonnet-5.5' : 'anthropic/claude-haiku-5.5')

// The one call every module uses. Messages and replies are always Anthropic-shaped whatever answered.
// Falls back to OpenRouter on Anthropic 5xx/529/network errors when OPENROUTER_API_KEY is set.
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

// Workers AI is not streamed: its stream format differs per model. onText gets the whole text once.
async function callWorkersAI({ env, name, system, messages, tools, context, maxTokens, onText, jsonSchema = null }) {
  if (!env.AI?.run) return { error: 'No Workers AI binding on this deploy.', status: 503 }
  const conv = toOpenAI({ system, messages, tools, context })
  const t0 = Date.now()
  let j
  try {
    // JSON mode when given a schema; small models otherwise copy schema keys into answers.
    j = await env.AI.run(name, {
      messages: conv.messages, max_tokens: maxTokens,
      ...(conv.tools.length ? { tools: conv.tools } : {}),
      ...(jsonSchema ? { response_format: { type: 'json_schema', json_schema: jsonSchema } } : {}),
    })
  } catch (err) {
    console.error('workers-ai', String(err?.message ?? err).slice(0, 300))
    return errorReply(502)
  }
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
