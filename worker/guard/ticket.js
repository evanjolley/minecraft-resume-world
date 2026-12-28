import { sign, verify, secretConfigured } from '../account/token.js'
import { randomB64url } from '../account/b64.js'

/*
 * CHAT TICKETS: the short-lived, Turnstile-earned permission to spend money.
 *
 * The account session (worker/account/session.js) says WHO a visitor is and
 * lives a year. A ticket says this visitor recently PROVED THEY ARE A BROWSER
 * and lives 30 minutes. They are different claims, so they are different
 * tokens: the same HMAC format and secret, with purpose 'evan-ticket' inside
 * the signed payload, so neither can be replayed as the other.
 *
 * BOUND TO THE VISITOR ID. A ticket minted for one id is refused for any
 * other, so a solved challenge cannot be shared across a botnet's ids.
 * `s` is a random session id: the per-session limit's key.
 *
 * Rejected: binding to the IP range too. Phones change networks mid-visit,
 * and the per-range limit already bounds what one network can do.
 */
export const TICKET_PURPOSE = 'evan-ticket'
export const TICKET_HEADER = 'x-evan-ticket'

export async function mintTicket(env, visitorId, ttlMs) {
  if (!secretConfigured(env)) return null
  const s = randomB64url(12)
  const token = await sign({ v: visitorId, s }, env.SESSION_SECRET, { purpose: TICKET_PURPOSE, ttlMs })
  return { ticket: token, sid: s, exp: Date.now() + ttlMs }
}

/** { v, s } or null. */
export async function readTicket(request, env) {
  if (!secretConfigured(env)) return null
  const token = request.headers.get(TICKET_HEADER)
  if (!token) return null
  const claims = await verify(token, env.SESSION_SECRET, { purpose: TICKET_PURPOSE })
  if (!claims || typeof claims.v !== 'string' || typeof claims.s !== 'string') return null
  return claims
}
