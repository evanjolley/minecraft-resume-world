/*
 * WHICH SITE A PASSKEY BELONGS TO, AND WHICH PAGES MAY USE IT.
 *
 * A passkey is bound to its relying party id (rpId) for life. The world is
 * served from world.evanjolley.com today and is meant to move to the apex
 * later, so the rpId is the REGISTRABLE DOMAIN, evanjolley.com, not the
 * subdomain: a passkey made on world.evanjolley.com then keeps working on
 * evanjolley.com, because WebAuthn lets any page whose host is the rpId or a
 * subdomain of it use that rpId.
 *
 * Rejected: rpId = the request host (what this used to do). It is the safe
 * default for a site that never moves, and it is exactly the setting that
 * strands every existing passkey on the day the site moves.
 *
 *   PASSKEY_RP_ID    default "evanjolley.com"
 *   PASSKEY_ORIGINS  comma list, default
 *                    "https://world.evanjolley.com,https://evanjolley.com"
 *   PASSKEY_ORIGIN   older single-origin var, still honoured (added to the list)
 *
 * Any other host (localhost under `wrangler dev`, a *.workers.dev preview)
 * cannot use evanjolley.com as its rpId; the browser refuses. Those fall back
 * to their own hostname as rpId and their own origin, so dev and previews
 * still work, with passkeys that are honestly local to them.
 *
 * An origin is accepted only if BOTH hold: it is on the allow-list (or is
 * http://localhost:<port>, or is the request's own origin on a fallback host),
 * and its host is the rpId or under it. The second check is what the
 * authenticator enforces too; doing it here means a mistyped allow-list entry
 * cannot open a hole.
 */

export const DEFAULT_RP_ID = 'evanjolley.com'
export const DEFAULT_ORIGINS = ['https://world.evanjolley.com', 'https://evanjolley.com']
const LOCALHOST = /^http:\/\/localhost(:\d{1,5})?$/

const under = (host, rpId) => host === rpId || host.endsWith(`.${rpId}`)

const list = (s) => String(s ?? '').split(',').map((x) => x.trim().replace(/\/+$/, '')).filter(Boolean)

export function allowedOrigins(env) {
  const configured = env?.PASSKEY_ORIGINS ? list(env.PASSKEY_ORIGINS) : DEFAULT_ORIGINS
  return [...new Set([...configured, ...list(env?.PASSKEY_ORIGIN)])]
}

/**
 * @returns {{ rpId: string, origins: string[], originOk: (origin: string) => boolean }}
 */
export function rpFor(request, env) {
  const url = new URL(request.url)
  const configured = (env?.PASSKEY_RP_ID || DEFAULT_RP_ID).toLowerCase()
  const rpId = under(url.hostname, configured) ? configured : url.hostname
  const origins = allowedOrigins(env)
  const fallback = rpId !== configured
  const originOk = (origin) => {
    let host
    try { host = new URL(origin).hostname } catch { return false }
    if (!under(host, rpId)) return false
    if (origins.includes(origin)) return true
    if (LOCALHOST.test(origin)) return true
    return fallback && origin === url.origin
  }
  return { rpId, origins, originOk }
}

/**
 * For the same-origin check on state-changing routes: the page's own origin,
 * or any origin a passkey ceremony would accept.
 */
export function requestOriginOk(request, env, origin) {
  if (!origin) return true
  const url = new URL(request.url)
  if (origin === url.origin) return true
  return allowedOrigins(env).includes(origin)
}
