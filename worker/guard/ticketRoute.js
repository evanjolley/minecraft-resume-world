import { requestVisitorId } from '../session/session.js'
import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { verifyTurnstile } from './turnstile.js'
import { mintTicket } from './ticket.js'
import { logEvent } from './abuse.js'
import { json, retryHeaders, readCapped } from './http.js'

// GET /api/guard/config (public site key) and POST /api/guard/ticket. Minting is rate limited per IP range.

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
    return json({ error: 'turnstile not configured' }, 503)
  }

  const t = await mintTicket(env, visitorId, cfg.ticketTtlMs)
  if (!t) return json({ error: 'sessions not configured' }, 503)
  return json({ ticket: t.ticket, exp: t.exp })
}
