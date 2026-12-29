/*
 * POST /api/evan -- AI Evan with memory.
 *
 * The request is small on purpose:
 *
 *   { visitorId, message: "what they typed" }            a visitor turn
 *   { visitorId, toolResults: [tool_result, ...] }        the browser's tool results
 *   { visitorId, forget: true }                           "forget me", from UI
 *   { visitorId, status: true }                           is Evan here for me
 *   + tools: ["take_to_place", ...]                      names the browser can run
 *
 * The reply is a /v1/messages-shaped object, exactly as /api/agent returns,
 * so src/agent.js's loop is unchanged.
 *
 * /api/agent (worker/index.js) is left as it was: stateless, client-held
 * transcript. This route is its replacement once Evan switches the client
 * over, and the two can run side by side until then.
 */
import { PLACE_IDS } from '../../src/evanToolDefs.js'
import * as PROMPT from '../prompt.generated.js'
import { createGate } from '../allowlist.js'
import { runTurnCore, NO_BRAIN_LINE, STUB_LINE } from './entry.js'
import { TOUR_RULES } from './tools.js'
import { CONDUCT_RULES, STANDING } from './conduct.js'
import { memoryClient } from './visitorMemory.js'
import { mockUpstream } from './mock.js'
import { requestVisitorId, bodyVisitorId } from '../account/session.js'
import { primeIndex } from './knowledge.js'
import { sanitizeWorldContext } from './worldContext.js'

const IS_STUB = PROMPT.IS_STUB === true
const CHUNKS = PROMPT.CHUNKS ?? []
/* The bundled index, when the build made one for exactly these chunks. */
primeIndex(CHUNKS, PROMPT.BM25_INDEX)
const gate = createGate(PROMPT)

/** The cached prefix: the built prompt, then the tour and memory rules, then
 *  when to flag a visitor (conduct.js). */
export const STATIC_SYSTEM = `${PROMPT.SYSTEM_PROMPT}\n\n---\n\n${TOUR_RULES}\n\n---\n\n${CONDUCT_RULES}`

/* Mirrors CAPS in worker/index.js. The turn and token caps live in memory.js
 * now, where they are counted against a record the client cannot edit. */
const ROUTE_CAPS = { maxUserChars: 1000, maxToolResults: 8 }

/* An opaque id the browser mints (or the ACCOUNTS layer issues). It is a
 * capability: whoever holds it can talk to that visitor's memory, so it must
 * be long and random. 22+ characters of base64url is >128 bits. */
const VISITOR_ID = /^[A-Za-z0-9_-]{22,64}$/

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
})
const refuse = (text, status = 200) => json({ content: [{ type: 'text', text }], stop_reason: 'end_turn' }, status)

/**
 * Everything about a /api/evan request that is not the model: who is asking,
 * the one new message, the rate limit, the memory object, and the requests
 * that never reach a model (forget, status). The guard calls this, then runs
 * the turn itself with its meter and filter (worker/guard/brain.js).
 *
 * @param {Request} request
 * @param {object} env
 * @param {object} [deps]  { memory, now, wired, session }
 *   wired    would a message reach a model (for the status probe)
 *   session  the caller's getVisitor result, so it is not read twice
 * @returns {Promise<{ response: Response } | { turn: object, stream: boolean }>}
 */
export async function prepareEvan(request, env = {}, deps = {}) {
  if (request.method !== 'POST') return { response: json({ error: 'POST only' }, 405) }
  const origin = request.headers.get('origin')
  if (origin && new URL(origin).host !== new URL(request.url).host) {
    return { response: json({ error: 'cross-origin' }, 403) }
  }
  let body
  try { body = await request.json() } catch { return { response: json({ error: 'bad json' }, 400) } }

  /*
   * The signed session wins (worker/account/session.js requestVisitorId).
   * With SESSION_SECRET set, an account's `v_` id is only reachable with its
   * token, so nobody can talk to another visitor's memory by sending their
   * id. A browser-minted id in the body is the guest's capability on a
   * deploy without sessions. Account and guest ids share the same memory
   * key, so signing in keeps the conversation.
   */
  const who = deps.session !== undefined
    ? { session: deps.session, id: deps.session?.id ?? bodyVisitorId(env, body?.visitorId) }
    : await requestVisitorId(request, env, body?.visitorId)
  const session = who.session
  const visitorId = who.id ?? ''
  if (!VISITOR_ID.test(visitorId)) return { response: json({ error: 'bad visitorId' }, 400) }

  /* Build the one new message, and refuse anything else. A `messages` array,
   * a `system` field, a role: all ignored. The transcript is the server's. */
  let delta
  if (typeof body.message === 'string') {
    const msg = body.message.trim()
    if (!msg) return { response: json({ error: 'empty message' }, 400) }
    if (msg.length > ROUTE_CAPS.maxUserChars) return { response: refuse('That is a lot of text. Give me the short version?', 413) }
    delta = { role: 'user', content: msg }
  } else if (Array.isArray(body.toolResults) && body.toolResults.length) {
    delta = {
      role: 'user',
      content: body.toolResults.slice(0, ROUTE_CAPS.maxToolResults)
        .filter((r) => r && r.type === 'tool_result' && typeof r.tool_use_id === 'string')
        .map((r) => ({ type: 'tool_result', tool_use_id: r.tool_use_id, content: r.content, is_error: !!r.is_error })),
    }
  } else if (body.forget !== true && body.status !== true) {
    return { response: json({ error: 'need message, toolResults, forget or status' }, 400) }
  }

  /* Rate limit before anything that costs, keyed on the visitor, not the IP. */
  if (env.AGENT_LIMIT) {
    const { success } = await env.AGENT_LIMIT.limit({ key: visitorId })
    if (!success) return { response: refuse('Give me a second, I am still catching up.', 429) }
  }

  const memory = deps.memory
    ?? (env.VISITOR_MEMORY ? memoryClient(env.VISITOR_MEMORY.get(env.VISITOR_MEMORY.idFromName(visitorId))) : null)
  if (!memory) return { response: refuse('My memory is not wired up on this deploy yet.', 503) }

  if (body.forget === true) {
    await memory.forget()
    return { response: json({ forgotten: true }) }
  }

  /*
   * Signed in is a fact about THIS REQUEST, read off the HMAC-signed session
   * and never off the body, so a visitor cannot claim to be a guest to get
   * the guest's time-limited standing.
   */
  const account = session?.account === true

  /*
   * "Is he here for me?" Asked once at boot. Read-only. `brain: 'none'`
   * means every message would get a 503 sentence, so src/main.js runs the
   * offline stub instead.
   */
  if (body.status === true) {
    const st = await memory.standing({ now: deps.now ?? Date.now(), account })
    return { response: json({ evan: st.state === STANDING.left ? STANDING.left : 'present', brain: deps.wired ? 'ready' : 'none' }) }
  }

  return {
    stream: body.stream === true,
    turn: {
      visitorId, memory, delta, account,
      clientTools: Array.isArray(body.tools) ? body.tools.map(String).slice(0, 12) : [],
      /* An object of allow-listed fields, validated here and again when the
       * note is rendered (worker/agent/worldContext.js). Prose is dropped. */
      worldContext: sanitizeWorldContext(body.worldContext).world,
      /* Where the visitor stands, for the message log only (never the
       * prompt): one of the place ids or nothing. */
      poi: PLACE_IDS.includes(body.poi) ? body.poi : null,
      now: deps.now ?? Date.now(),
    },
  }
}

/**
 * POST /api/evan without the guard, for specs and local tools. In the Worker
 * the guard owns /api/evan (worker/guard/evan.js) and this is never routed.
 *
 * It cannot reach a real model: with no `deps.upstream` it runs the mock
 * (AGENT_MOCK_MODEL=1, no key) or refuses. The metered upstream is built in
 * exactly one place, worker/guard/brain.js.
 *
 * @param {object} [deps]  test seam: { upstream, memory, chunks, system, gate, now, waitUntil }
 */
export async function handleEvan(request, env = {}, deps = {}) {
  const mock = !env.ANTHROPIC_API_KEY && env.AGENT_MOCK_MODEL === '1'
  const upstream = deps.upstream ?? (mock ? mockUpstream : null)
  const wired = !!upstream && !(IS_STUB && !deps.upstream && !mock)
  const prep = await prepareEvan(request, env, { memory: deps.memory, now: deps.now, wired })
  if (prep.response) return prep.response

  if (!upstream) return refuse(NO_BRAIN_LINE, 503)
  if (IS_STUB && !deps.upstream && !mock) return refuse(STUB_LINE, 503)

  const t = prep.turn
  const turnArgs = {
    env, channel: 'world', delta: t.delta, memory: t.memory, clientTools: t.clientTools, now: t.now,
    account: t.account, worldContext: t.worldContext, upstream,
    system: deps.system ?? STATIC_SYSTEM, chunks: deps.chunks ?? CHUNKS, gate: deps.gate ?? gate,
  }

  /*
   * STREAMING, opt in with `stream: true`. Server-sent events:
   *
   *   event: text    data: {"text":"..."}       a cleaned sentence, as it is ready
   *   event: reply   data: {...}                the whole reply; authoritative
   */
  if (prep.stream) {
    const enc = new TextEncoder()
    const { readable, writable } = new TransformStream()
    const w = writable.getWriter()
    const send = (event, data) => w.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
    const done = (async () => {
      try {
        const { reply } = await runTurnCore({ ...turnArgs, onText: (text) => { send('text', { text }) } })
        await send('reply', reply)
      } catch (err) {
        console.error('evan stream', String(err?.message ?? err).slice(0, 200))
        await send('reply', { content: [{ type: 'text', text: 'Something broke on my end. One more time?' }], stop_reason: 'end_turn' })
      } finally {
        await w.close()
      }
    })()
    deps.waitUntil?.(done)
    return new Response(readable, {
      headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
    })
  }

  const { status, reply } = await runTurnCore(turnArgs)
  return json(reply, status)
}
