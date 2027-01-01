// POST /api/evan, AI Evan with memory. Body: { visitorId, message } | { toolResults } | { forget: true } | { status: true },
// plus `tools` the browser can run. Replies are /v1/messages-shaped so src/agent.js is unchanged.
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
primeIndex(CHUNKS, PROMPT.BM25_INDEX)
const gate = createGate(PROMPT)

export const STATIC_SYSTEM = `${PROMPT.SYSTEM_PROMPT}\n\n---\n\n${TOUR_RULES}\n\n---\n\n${CONDUCT_RULES}`

const ROUTE_CAPS = { maxUserChars: 1000, maxToolResults: 8 }

// The id is a capability over that visitor's memory, so it must be long and random (>128 bits).
const VISITOR_ID = /^[A-Za-z0-9_-]{22,64}$/

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
})
const refuse = (text, status = 200) => json({ content: [{ type: 'text', text }], stop_reason: 'end_turn' }, status)

/**
 * Everything about a request except the model; the guard then runs the turn (worker/guard/brain.js).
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

  // The signed session wins (session.js requestVisitorId), so nobody reaches another visitor's memory by sending their id.
  const who = deps.session !== undefined
    ? { session: deps.session, id: deps.session?.id ?? bodyVisitorId(env, body?.visitorId) }
    : await requestVisitorId(request, env, body?.visitorId)
  const session = who.session
  const visitorId = who.id ?? ''
  if (!VISITOR_ID.test(visitorId)) return { response: json({ error: 'bad visitorId' }, 400) }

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

  // Rate limit before anything that costs, keyed on the visitor.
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

  // Signed in comes from the signed session, never the body, so nobody can claim guest standing.
  const account = session?.account === true

  // `brain: 'none'` makes src/main.js run the offline stub.
  if (body.status === true) {
    const st = await memory.standing({ now: deps.now ?? Date.now(), account })
    return { response: json({ evan: st.state === STANDING.left ? STANDING.left : 'present', brain: deps.wired ? 'ready' : 'none' }) }
  }

  return {
    stream: body.stream === true,
    turn: {
      visitorId, memory, delta, account,
      clientTools: Array.isArray(body.tools) ? body.tools.map(String).slice(0, 12) : [],
      worldContext: sanitizeWorldContext(body.worldContext).world,
      poi: PLACE_IDS.includes(body.poi) ? body.poi : null,
      now: deps.now ?? Date.now(),
    },
  }
}

/**
 * Unguarded /api/evan for specs and local tools; never routed in the Worker. Cannot reach a real model: the metered
 * upstream is built only in worker/guard/brain.js.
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
