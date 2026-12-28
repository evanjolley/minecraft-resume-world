import { requestVisitorId } from '../account/session.js'
import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { verifyTurnstile } from './turnstile.js'
import { mintTicket } from './ticket.js'
import { logEvent } from './abuse.js'
import { json, retryHeaders, readCapped } from './http.js'

/*
 * BOT PROTECTION ON CHAT TICKETS. Not a session module: sessions (who you
 * are, and revoking that) live in worker/account/session.js and nowhere else.
 * A ticket is a short-lived proof that a browser passed Turnstile, bound to
 * the visitor id that session resolves to.
 *
 *   GET  /api/guard/config   { turnstile: { siteKey, required } }  public, cacheable
 *   POST /api/guard/ticket   { turnstileToken, visitorId? } -> { ticket, exp }
 *
 * The site key is public by design (it is in every page that renders the
 * widget). The secret never leaves the Worker.
 *
 * Minting is itself rate limited per IP range, so a farm of challenge
 * solvers still cannot mint unbounded sessions from one network.
 */

export function guardClientConfig(request, env) {
  const cfg = guardConfig(env)
  return json({ turnstile: { siteKey: cfg.turnstileSiteKey || null, required: cfg.requireTicket, action: 'evan' } }, 200,
    { 'cache-control': 'public, max-age=300' })
}

export async function handleTicket(request, env, ctx, deps = {}) {
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405)
  const cfg = guardConfig(env)
  const raw = await readCapped(request, 8 * 1024)
  if (raw.tooLarge) return json({ error: 'too large' }, 413)
  let body
  try { body = JSON.parse(raw.text || '{}') } catch { return json({ error: 'bad json' }, 400) }

  const ip = clientIp(request)
  const range = ipRange(ip)
  const { id: visitorId } = await requestVisitorId(request, env, body?.visitorId)
  if (!visitorId) return json({ error: 'bad visitorId' }, 400)

  const verdict = await enforce(env, ctx, [{ scope: 'ticketMint', key: range }], cfg, { meta: { ip: range, channel: 'ticket' } })
  if (!verdict.ok) return json({ error: 'rate_limited' }, 429, retryHeaders(verdict.retryAfter))

  if (cfg.turnstileSecret) {
    const v = await verifyTurnstile({
      token: body?.turnstileToken, secret: cfg.turnstileSecret, ip,
      hostnames: cfg.turnstileHostnames, fetchImpl: deps.fetch ?? fetch,
    })
    if (!v.ok) {
      logEvent(env, ctx, { type: 'turnstile_fail', codes: (v.codes ?? []).join(','), ip: range })
      return json({ error: 'challenge_failed', codes: v.codes }, 403)
    }
  } else if (cfg.requireTicket) {
    /* Tickets forced on with no Turnstile secret: a misconfiguration. Refuse
     * rather than hand out tickets for free. */
    return json({ error: 'turnstile not configured' }, 503)
  }

  const t = await mintTicket(env, visitorId, cfg.ticketTtlMs)
  if (!t) return json({ error: 'sessions not configured' }, 503)
  return json({ ticket: t.ticket, exp: t.exp })
}
