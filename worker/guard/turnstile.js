/*
 * TURNSTILE, server half. Verifies the token the browser's invisible widget
 * produced, with Siteverify.
 *
 * Cloudflare's documented test keys, for dev and specs (they need no account):
 *   site keys   1x00000000000000000000BB  invisible, always passes
 *               2x00000000000000000000BB  invisible, always blocks
 *               1x00000000000000000000AA  visible, always passes
 *   secrets     1x0000000000000000000000000000000AA  always passes
 *               2x0000000000000000000000000000000AA  always fails
 *               3x0000000000000000000000000000000AA  "token already spent"
 * With a test secret, Siteverify accepts the dummy token
 * XXXX.DUMMY.TOKEN.XXXX. Production keys reject it, so a test pair cannot
 * leak into production unnoticed.
 *
 * Tokens are single use and expire after 300 s; Siteverify enforces both.
 * We additionally check the action ("evan") so a token minted for some other
 * widget on the same site key cannot be spent here, and the hostname when
 * TURNSTILE_HOSTNAMES is set.
 */
export const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
export const TURNSTILE_ACTION = 'evan'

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
  /* Test secrets answer with no action and hostname "example.com"; only
   * enforce what was actually returned or configured. */
  if (out.action && out.action !== TURNSTILE_ACTION) return { ok: false, codes: ['wrong-action'] }
  if (hostnames.length && out.hostname && !hostnames.includes(out.hostname)) return { ok: false, codes: ['wrong-hostname'] }
  return { ok: true }
}
