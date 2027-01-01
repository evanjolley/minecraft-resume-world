// Turnstile Siteverify. Cloudflare test keys (1x/2x/3x...AA secrets) accept XXXX.DUMMY.TOKEN.XXXX and production keys
// reject it. Also checks the action so a token minted for another widget cannot be spent here.
const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const TURNSTILE_ACTION = 'evan'

/**
 * @returns {Promise<{ ok: boolean, codes?: string[] }>}
 */
export async function verifyTurnstile({ token, secret, ip, hostnames = [], fetchImpl = fetch }) {
  if (typeof token !== 'string' || !token || token.length > 2048) return { ok: false, codes: ['missing-input-response'] }
  const form = new FormData()
  form.append('secret', secret)
  form.append('response', token)
  if (ip) form.append('remoteip', ip)
  form.append('idempotency_key', crypto.randomUUID())
  let out
  try {
    const res = await fetchImpl(SITEVERIFY, { method: 'POST', body: form })
    out = await res.json()
  } catch {
    return { ok: false, codes: ['siteverify-unreachable'] }
  }
  if (!out?.success) return { ok: false, codes: out?.['error-codes'] ?? ['failed'] }
  // Test secrets return no action; only enforce what was returned or configured.
  if (out.action && out.action !== TURNSTILE_ACTION) return { ok: false, codes: ['wrong-action'] }
  if (hostnames.length && out.hostname && !hostnames.includes(out.hostname)) return { ok: false, codes: ['wrong-hostname'] }
  return { ok: true }
}
