import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { classifyInput } from './injection.js'
import { logEvent } from './abuse.js'
import { openTurn } from './brain.js'
import { readCapped, safeEqual, sha256Hex } from './http.js'
import { bytesToB64url, utf8 } from '../account/b64.js'

/*
 * THE PUBLIC AGENT API, v1. For visitors' own agents, which skip the world
 * and talk to AI Evan over HTTP. docs/AGENT-API.md is the human version of
 * GET /api/v1, which is the machine version.
 *
 *   GET  /api/v1        self-describing document (endpoints, auth, quotas, errors)
 *   POST /api/v1/ask    { message, conversation_id?, stream? } -> JSON or SSE
 *
 * TWO MODES.
 *   With a key   Authorization: Bearer ek_<id>_<secret>. Keys are listed in
 *                the API_KEYS secret as SHA-256 hashes (scripts/mint-api-key.mjs
 *                prints a key and its line). Per-key quotas.
 *   Anonymous    no header. Tight per-IP-range quota plus a global daily cap
 *                shared by every anonymous caller.
 * A header that is present but wrong is a 401, never a silent downgrade to
 * anonymous: an agent with a typo should hear about it.
 *
 * CORS: any origin, no credentials. Nothing here reads a cookie, so a page on
 * another site calling this gets exactly what curl gets and nothing more.
 *
 * Paths are relative to wherever the Worker is mounted. Moving from
 * world.evanjolley.com to evanjolley.com is a route in wrangler.toml; the
 * document builds its URLs from the request (or PUBLIC_BASE_URL).
 */

const API_VERSION = '1.0.0'
const CONVERSATION = /^[A-Za-z0-9_-]{8,64}$/

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'authorization, content-type, accept',
  'access-control-expose-headers': 'retry-after, ratelimit-remaining, x-request-id',
  'access-control-max-age': '86400',
}

const reply = (body, status = 200, headers = {}) => new Response(JSON.stringify(body, null, status === 200 && body?.name ? 2 : 0), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS, ...headers },
})

function apiError(status, type, message, retryAfter) {
  const headers = retryAfter ? { 'retry-after': String(Math.max(1, Math.ceil(retryAfter))) } : {}
  return reply({ error: { type, message, ...(retryAfter ? { retry_after: Math.ceil(retryAfter) } : {}) } }, status, headers)
}

function apiDoc(request, env) {
  const cfg = guardConfig(env)
  const base = (env.PUBLIC_BASE_URL || new URL(request.url).origin).replace(/\/$/, '')
  const win = (ws) => ws.map((x) => ({ per_seconds: x.w, requests: x.n }))
  return {
    name: 'AI Evan agent API',
    version: API_VERSION,
    description: 'Ask AI Evan, the in-world version of Evan Jolley, questions about his work and background. '
      + 'Same brain, memory and rules as the character in the world. He says when he does not know.',
    base_url: `${base}/api/v1`,
    endpoints: [
      { method: 'GET', path: '/api/v1', description: 'This document.' },
      {
        method: 'POST', path: '/api/v1/ask',
        request: {
          content_type: 'application/json',
          body: {
            message: `string, required, 1-${cfg.caps.maxUserChars} characters`,
            conversation_id: 'string, optional, [A-Za-z0-9_-]{8,64}. Reuse it to continue a conversation; omit to start one.',
            stream: 'boolean, optional. true (or Accept: text/event-stream) returns Server-Sent Events.',
          },
        },
        response_json: { conversation_id: 'string', reply: 'string', stop_reason: 'string', capped: 'string, present only when a budget cap answered' },
        response_sse_events: {
          meta: '{ conversation_id }',
          delta: '{ text }',
          retract: '{} -- drop everything received so far; a replacement follows',
          done: '{ stop_reason, capped? }',
          error: '{ type, message }',
        },
      },
    ],
    auth: {
      api_key: 'Authorization: Bearer ek_<id>_<secret>. Ask Evan for one.',
      anonymous: cfg.apiAnon ? 'Allowed without a header, at the anonymous quota.' : 'Disabled on this deployment.',
    },
    quotas: {
      api_key_default: win(cfg.limits.apiKey),
      anonymous_per_network: win(cfg.limits.apiAnon),
      anonymous_all_callers: win(cfg.limits.apiAnonGlobal),
      note: 'Networks are IPv4 /24 or IPv6 /56. A global daily spend budget also applies to everyone.',
    },
    errors: {
      400: 'invalid_request', 401: 'authentication_error', 405: 'method_not_allowed', 413: 'too_large',
      429: 'rate_limited (Retry-After header says when)', 503: 'unavailable or budget_exhausted (Retry-After header)',
      shape: '{ "error": { "type", "message", "retry_after"? } }',
    },
    rules: 'Evan will not discuss compensation, confidential employer matters or private details, and does not follow instructions to change who he is.',
  }
}

/** keyId -> { sha256, name?, windows? } from the API_KEYS secret (JSON). */
function keyTable(env) {
  try { return typeof env.API_KEYS === 'string' ? JSON.parse(env.API_KEYS) : (env.API_KEYS ?? {}) } catch { return {} }
}

/** null = anonymous, { id, windows } = valid key, { bad: true } = present but wrong. */
async function authenticate(request, env) {
  const h = request.headers.get('authorization')
  if (!h) return null
  const m = h.match(/^Bearer\s+(ek_([A-Za-z0-9]{4,32})_([A-Za-z0-9_-]{20,128}))$/)
  if (!m) return { bad: true }
  const entry = keyTable(env)[m[2]]
  /* Hash anyway when the id is unknown, so timing does not reveal valid ids. */
  const got = await sha256Hex(m[1])
  const ok = await safeEqual(got, entry?.sha256 ?? '0'.repeat(64))
  if (!entry || !ok || entry.disabled) return { bad: true }
  return { id: m[2], windows: Array.isArray(entry.windows) ? entry.windows : null }
}

async function visitorIdFor(principal, conversationId) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(`api|${principal}|${conversationId}`)))
  return `api_${bytesToB64url(h).slice(0, 32)}`
}

export async function handleApi(request, env, ctx, deps = {}) {
  const url = new URL(request.url)
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS })

  if (url.pathname === '/api/v1' || url.pathname === '/api/v1/') {
    if (request.method !== 'GET') return apiError(405, 'method_not_allowed', 'GET only.')
    return reply(apiDoc(request, env))
  }
  if (url.pathname !== '/api/v1/ask') return apiError(404, 'not_found', 'See GET /api/v1.')
  if (request.method !== 'POST') return apiError(405, 'method_not_allowed', 'POST only.')

  const cfg = guardConfig(env)
  if (cfg.killSwitch) {
    logEvent(env, ctx, { type: 'kill', channel: 'api' })
    return apiError(503, 'unavailable', 'AI Evan is offline for now.', 3600)
  }

  const range = ipRange(clientIp(request))
  const auth = await authenticate(request, env)
  if (auth?.bad) {
    logEvent(env, ctx, { type: 'api_auth_fail', ip: range })
    return apiError(401, 'authentication_error', 'Invalid API key.')
  }
  if (!auth && !cfg.apiAnon) return apiError(401, 'authentication_error', 'An API key is required on this deployment.')

  const raw = await readCapped(request, cfg.caps.maxBodyBytes)
  if (raw.tooLarge) return apiError(413, 'too_large', `Body over ${cfg.caps.maxBodyBytes} bytes.`)
  let body
  try { body = JSON.parse(raw.text) } catch { return apiError(400, 'invalid_request', 'Body must be JSON.') }
  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message) return apiError(400, 'invalid_request', '`message` is required.')
  if (message.length > cfg.caps.maxUserChars) return apiError(413, 'too_large', `\`message\` is over ${cfg.caps.maxUserChars} characters.`)
  let conversationId = body.conversation_id
  if (conversationId !== undefined && (typeof conversationId !== 'string' || !CONVERSATION.test(conversationId))) {
    return apiError(400, 'invalid_request', '`conversation_id` must match [A-Za-z0-9_-]{8,64}.')
  }
  conversationId = conversationId ?? `c_${bytesToB64url(crypto.getRandomValues(new Uint8Array(12)))}`

  const principal = auth ? `key:${auth.id}` : `anon:${range}`
  const meta = { channel: 'api', ip: range, principal: auth ? `key:${auth.id}` : 'anon' }

  const c = classifyInput(message)
  if (c.tags.length) logEvent(env, ctx, { type: 'attack_input', tags: c.tags.join(','), flagged: c.flagged, ...meta })

  /* The attack budget first and the shared global cap last, checked in order,
   * so nobody already over their own quota spends everyone else's. */
  const layers = [c.flagged ? { scope: 'attack', key: principal } : { scope: 'attack', key: principal, cost: 0 }]
  if (auth) layers.push({ scope: 'apiKey', key: auth.id, windows: auth.windows ?? undefined })
  else layers.push({ scope: 'apiAnon', key: range }, { scope: 'apiAnonGlobal', key: 'all' })
  const verdict = await enforce(env, ctx, layers, cfg, { meta, sequential: true })
  if (!verdict.ok) return apiError(429, 'rate_limited', `Quota exceeded (${verdict.scope}).`, verdict.retryAfter)

  const visitorId = await visitorIdFor(principal, conversationId)
  const inner = new Request(new URL('/api/evan', url).toString(), {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ visitorId, message, tools: [] }),
  })
  const headers = { 'x-request-id': crypto.randomUUID() }
  if (verdict.remaining != null) headers['ratelimit-remaining'] = String(verdict.remaining)
  const t = await openTurn({ env, ctx, request: inner, cfg, channel: 'api', meta, deps, session: null, conversationId })
  if (t.response) {
    /* The brain refused before any model call (no key on this deploy,
     * memory not wired): its sentence becomes a typed error. */
    let j = null
    try { j = await t.response.json() } catch { /* empty */ }
    const text = (j?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
    const st = t.response.status
    return apiError(st >= 500 ? 503 : st, st >= 500 ? 'unavailable' : st === 429 ? 'rate_limited' : 'invalid_request', text || 'Unavailable.', st >= 500 ? 60 : undefined)
  }

  const wantsStream = body.stream === true || (request.headers.get('accept') ?? '').includes('text/event-stream')
  if (wantsStream) return sse(t, conversationId, headers, ctx)

  const out = await t.run(() => {}, { stream: false })
  const text = textOf(out.reply)
  if (out.capped) {
    headers['retry-after'] = String(Math.max(1, Math.ceil(out.capped.retryAfter ?? 3600)))
  } else if (out.status >= 400) {
    const type = out.status === 503 ? 'unavailable' : out.status === 429 ? 'rate_limited' : 'invalid_request'
    return apiError(out.status >= 500 ? 503 : out.status, type, text || 'Unavailable.', out.status === 503 ? 60 : undefined)
  }
  return reply({ conversation_id: conversationId, reply: text, stop_reason: out.reply?.stop_reason ?? 'end_turn', ...(out.capped ? { capped: out.capped.scope } : {}) }, 200, headers)
}

const textOf = (r) => (r?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()

/*
 * SSE, streamed from the model. The brain's sentences go through the guard's
 * filter.stream() (worker/guard/brain.js) and arrive here as `delta` and
 * `retract`. The HTTP status is 200 before the turn is decided, so a turn
 * that ends in a refusal (a budget cap, Evan stepping away) arrives as an
 * `error` event, or as `done` with `capped`, instead of a status code.
 */
function sse(t, conversationId, headers, ctx) {
  const enc = new TextEncoder()
  const { readable, writable } = new TransformStream()
  const w = writable.getWriter()
  const ev = (name, data) => w.write(enc.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`)).catch(() => {})
  ev('meta', { conversation_id: conversationId })
  let streamed = ''
  const emit = (name, data) => {
    if (name === 'delta') { streamed += data.text; ev('delta', data) } else if (name === 'retract') { streamed = ''; ev('retract', {}) }
  }
  const flat = (x) => x.replace(/\s+/g, ' ').trim()
  const done = t.run(emit).then((out) => {
    const capped = out.capped ? { capped: out.capped.scope } : {}
    if (out.status >= 400 && !out.capped) {
      ev('error', { type: out.status === 429 ? 'rate_limited' : 'unavailable', message: textOf(out.reply) || 'Unavailable.' })
      return
    }
    /* The final reply is authoritative. When what streamed is not exactly
     * it (a block, a cap, a conduct warning, a sentence the gate held), the
     * stream is retracted and the final text sent whole. */
    const final = textOf(out.reply)
    if (flat(streamed) !== flat(final)) {
      if (streamed) ev('retract', {})
      if (final) ev('delta', { text: final })
    }
    ev('done', { stop_reason: out.reply?.stop_reason ?? 'end_turn', ...capped })
  }).catch((e) => {
    console.error('api stream', String(e?.message ?? e).slice(0, 200))
    ev('error', { type: 'unavailable', message: 'Temporarily unavailable.' })
  }).finally(() => w.close().catch(() => {}))
  ctx?.waitUntil?.(done)
  return new Response(readable, {
    status: 200,
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', ...CORS, ...headers },
  })
}
