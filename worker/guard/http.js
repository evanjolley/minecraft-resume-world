/* Small response helpers shared by the guard's routes. */

export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
})

/** An in-character reply that is still a valid /v1/messages-shaped body, so
 *  the in-world client shows a sentence instead of an error. */
export const say = (text, status = 200, extra = {}, headers = {}) =>
  json({ content: [{ type: 'text', text }], stop_reason: 'end_turn', ...extra }, status, headers)

export const retryHeaders = (secs) => (secs ? { 'retry-after': String(Math.max(1, Math.ceil(secs))) } : {})

/** Read a body with a hard byte cap, before anything parses it. */
export async function readCapped(request, maxBytes) {
  const declared = Number(request.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true }
  const reader = request.body?.getReader()
  if (!reader) return { text: '' }
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > maxBytes) { reader.cancel().catch(() => {}); return { tooLarge: true } }
    chunks.push(value)
  }
  const all = new Uint8Array(size)
  let o = 0
  for (const c of chunks) { all.set(c, o); o += c.byteLength }
  return { text: new TextDecoder().decode(all) }
}

/** Constant-time string comparison, via SHA-256 so lengths do not leak. */
export async function safeEqual(a, b) {
  const enc = new TextEncoder()
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ])
  const u = new Uint8Array(x); const v = new Uint8Array(y)
  let d = 0
  for (let i = 0; i < u.length; i++) d |= u[i] ^ v[i]
  return d === 0
}

export async function sha256Hex(s) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('')
}
