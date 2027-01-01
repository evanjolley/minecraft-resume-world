import { sign, verify, secretConfigured } from '../session/token.js'
import { randomB64url } from '../session/b64.js'

// Chat tickets: 30-minute proof of a Turnstile pass, separate from the year-long session (purpose 'evan-ticket').
// Bound to the visitor id so a solved challenge cannot be shared. Not bound to IP range: phones change networks.
const TICKET_PURPOSE = 'evan-ticket'
const TICKET_HEADER = 'x-evan-ticket'

export async function mintTicket(env, visitorId, ttlMs) {
  if (!secretConfigured(env)) return null
  const s = randomB64url(12)
  const token = await sign({ v: visitorId, s }, env.SESSION_SECRET, { purpose: TICKET_PURPOSE, ttlMs })
  return { ticket: token, sid: s, exp: Date.now() + ttlMs }
}

export async function readTicket(request, env) {
  if (!secretConfigured(env)) return null
  const token = request.headers.get(TICKET_HEADER)
  if (!token) return null
  const claims = await verify(token, env.SESSION_SECRET, { purpose: TICKET_PURPOSE })
  if (!claims || typeof claims.v !== 'string' || typeof claims.s !== 'string') return null
  return claims
}
