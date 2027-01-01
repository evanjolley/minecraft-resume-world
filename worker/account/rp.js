// rpId is the registrable domain evanjolley.com, not the host, so passkeys survive the move from world. to the apex.
// Vars: PASSKEY_RP_ID, PASSKEY_ORIGINS (comma list), legacy PASSKEY_ORIGIN. Other hosts (localhost, workers.dev) fall back to
// their own host. An origin must be allow-listed AND under the rpId, so a mistyped entry cannot open a hole.

const DEFAULT_RP_ID = 'evanjolley.com'
const DEFAULT_ORIGINS = ['https://world.evanjolley.com', 'https://evanjolley.com']
const LOCALHOST = /^http:\/\/localhost(:\d{1,5})?$/

const under = (host, rpId) => host === rpId || host.endsWith(`.${rpId}`)

const list = (s) => String(s ?? '').split(',').map((x) => x.trim().replace(/\/+$/, '')).filter(Boolean)

function allowedOrigins(env) {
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

export function requestOriginOk(request, env, origin) {
  if (!origin) return true
  const url = new URL(request.url)
  if (origin === url.origin) return true
  return allowedOrigins(env).includes(origin)
}
