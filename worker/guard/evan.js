import { getVisitor } from '../account/session.js'
import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { readTicket } from './ticket.js'
import { classifyInput } from './injection.js'
import { logEvent } from './abuse.js'
import { askBrain } from './brain.js'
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

const VISITOR_ID = /^[A-Za-z0-9_-]{22,64}$/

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

  const session = await getVisitor(request, env)
  const visitorId = session?.id ?? (VISITOR_ID.test(String(parsed.visitorId ?? '')) ? String(parsed.visitorId) : null)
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
  const out = await askBrain({ env, ctx, request: inner, cfg, channel: 'world', meta, deps })
  const headers = out.capped ? retryHeaders(out.capped.retryAfter) : {}
  const extra = out.capped ? { capped: out.capped.scope } : {}
  return json({ ...out.reply, ...extra }, out.status, headers)
}
