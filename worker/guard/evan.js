import { requestVisitorId } from '../account/session.js'
import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { readTicket } from './ticket.js'
import { classifyInput } from './injection.js'
import { logEvent } from './abuse.js'
import { openTurn } from './brain.js'
import { CAP_LINES } from './meter.js'
import { say, json, retryHeaders, readCapped } from './http.js'

/*
 * POST /api/evan, GUARDED. The in-world chat route, with every layer in
 * front of worker/agent/route.js in this order (cheapest first, and nothing
 * that costs money before everything that is free):
 *
 *   1. kill switch                    var, no I/O
 *   2. body byte cap                  before JSON.parse
 *   3. shape and size caps            message chars, tool result count
 *   4. chat ticket                    HMAC verify, bound to the visitor id
 *   5. layered limits                 session, visitor, IP range, attack budget
 *   6. the brain, metered             the ledger reserves before every model call
 *   7. the output filter              on every model reply and on the final one
 *
 * Every refusal is a sentence in Evan's voice with a machine-readable status
 * and Retry-After. None is a 500: an exception anywhere below becomes a 503
 * sentence in router.js.
 */

const LIMIT_LINES = {
  session: 'Give me a second, I am still catching up.',
  visitor: 'Let me catch my breath. Try me again in a bit?',
  ipRange: 'A lot of people are talking to me from your network. Try again in a bit?',
  attack: 'I think we are done with that game for today. The world is still yours to explore.',
}

export async function guardedEvan(request, env, ctx, deps = {}) {
  const cfg = guardConfig(env)
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405)

  const body = await readCapped(request, cfg.caps.maxBodyBytes)
  if (body.tooLarge) return say('That is a lot of text. Give me the short version?', 413)
  let parsed
  try { parsed = JSON.parse(body.text) } catch { return json({ error: 'bad json' }, 400) }
  if (!parsed || typeof parsed !== 'object') return json({ error: 'bad json' }, 400)

  const isTurn = typeof parsed.message === 'string' || Array.isArray(parsed.toolResults)

  /* The kill switch. A status probe hears "no brain", so the client falls
   * back to the offline Evan and the world keeps working. */
  if (cfg.killSwitch) {
    if (parsed.status === true) return json({ evan: 'present', brain: 'none' })
    if (isTurn) {
      logEvent(env, ctx, { type: 'kill', channel: 'world' })
      return say(CAP_LINES.kill, 503, { capped: 'kill' }, retryHeaders(3600))
    }
  }

  if (typeof parsed.message === 'string' && parsed.message.length > cfg.caps.maxUserChars) {
    return say('That is a lot of text. Give me the short version?', 413)
  }
  if (Array.isArray(parsed.toolResults) && parsed.toolResults.length > cfg.caps.maxToolResults) {
    parsed.toolResults = parsed.toolResults.slice(0, cfg.caps.maxToolResults)
  }

  const { id: visitorId, session } = await requestVisitorId(request, env, parsed.visitorId)
  const range = ipRange(clientIp(request))
  const meta = { channel: 'world', ip: range }

  let sid = null
  if (isTurn) {
    const ticket = await readTicket(request, env)
    if (ticket && ticket.v !== visitorId) {
      logEvent(env, ctx, { type: 'ticket_fail', why: 'visitor_mismatch', ...meta })
    }
    const valid = ticket && ticket.v === visitorId
    if (cfg.requireTicket && !valid) {
      if (!ticket) logEvent(env, ctx, { type: 'ticket_fail', why: 'missing_or_invalid', ...meta })
      return say('Hang on, reconnecting.', 401, { ticket: 'required' })
    }
    sid = valid ? ticket.s : null

    let attackLayer = null
    if (typeof parsed.message === 'string') {
      const c = classifyInput(parsed.message)
      if (c.flagged || c.tags.length) logEvent(env, ctx, { type: 'attack_input', tags: c.tags.join(','), flagged: c.flagged, ...meta })
      if (c.flagged && visitorId) attackLayer = { scope: 'attack', key: visitorId }
    }

    const verdict = await enforce(env, ctx, [
      { scope: 'session', key: sid },
      { scope: 'visitor', key: visitorId },
      { scope: 'ipRange', key: range },
      attackLayer ?? { scope: 'attack', key: visitorId, cost: 0 },
    ], cfg, { meta })
    if (!verdict.ok) {
      return say(LIMIT_LINES[verdict.scope] ?? LIMIT_LINES.visitor, 429, { limited: verdict.scope }, retryHeaders(verdict.retryAfter))
    }
  }

  const fwd = new Headers(request.headers)
  fwd.delete('content-length')
  const inner = new Request(request.url, { method: 'POST', headers: fwd, body: JSON.stringify(parsed) })
  const t = await openTurn({ env, ctx, request: inner, cfg, channel: 'world', meta, deps, session })
  if (t.response) return t.response

  const wantsStream = parsed.stream === true || (request.headers.get('accept') ?? '').includes('text/event-stream')
  if (!wantsStream) {
    const out = await t.run(() => {}, { stream: false })
    return json(out.reply, out.status, out.capped ? retryHeaders(out.capped.retryAfter) : {})
  }
  return worldStream(t, ctx)
}

/*
 * WORLD CHAT, STREAMED. Server-sent events, the same names as the brain's
 * own stream (worker/agent/route.js) plus one:
 *
 *   event: text     { text }   one or more whole sentences, ready to show
 *   event: retract  {}         drop every line shown for this turn
 *   event: reply    { ... }    the whole reply, authoritative; carries
 *                              `capped` when a budget answered
 *
 * filter.stream() releases text in arbitrary pieces (it holds back a window),
 * and the client shows chat a sentence at a time, so the pieces are joined
 * back into whole sentences here before they go out.
 */
function worldStream(t, ctx) {
  const enc = new TextEncoder()
  const { readable, writable } = new TransformStream()
  const w = writable.getWriter()
  const send = (event, data) => w.write(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)).catch(() => {})
  let pending = ''
  const flush = (all) => {
    const cut = all ? pending.length : lastSentenceEnd(pending)
    const text = pending.slice(0, cut).trim()
    pending = pending.slice(cut)
    if (text) send('text', { text })
  }
  const emit = (event, data) => {
    if (event === 'delta') { pending += data.text; flush(false) } else if (event === 'retract') { pending = ''; send('retract', {}) } else if (event === 'reply') { flush(true); send('reply', data) }
  }
  const done = t.run(emit).catch((e) => {
    console.error('guard stream', String(e?.message ?? e).slice(0, 200))
    send('reply', { content: [{ type: 'text', text: 'Something broke on my end. One more time?' }], stop_reason: 'end_turn' })
  }).finally(() => w.close().catch(() => {}))
  ctx?.waitUntil?.(done)
  return new Response(readable, {
    headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' },
  })
}

/** Index just past the last sentence end followed by a space or the end of
 *  what has been released, or 0. The filter releases at sentence ends. */
function lastSentenceEnd(s) {
  let at = 0
  const re = /[.!?]["')\]]*(?:\s+|$)/g
  let m
  while ((m = re.exec(s))) at = m.index + m[0].length
  return at
}
