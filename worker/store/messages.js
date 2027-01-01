// D1 log of every AI Evan exchange and /bug report (schema in worker/migrations/). Read via `npm run messages`.
// Never slows a turn (waitUntil, errors swallowed and counted), idempotent upserts, and no IP or raw visitor id
// (`visitor` is HMAC(SESSION_SECRET, id)).

export const RETENTION_DAYS = 365
const DAY_MS = 86_400_000

const counters = { writeErrors: 0, lastError: null }
export const writeStats = () => ({ ...counters })

const enc = new TextEncoder()
const keyCache = new Map()

export async function visitorHash(env, visitorId) {
  const secret = typeof env?.SESSION_SECRET === 'string' && env.SESSION_SECRET ? env.SESSION_SECRET : 'unset-session-secret'
  let key = keyCache.get(secret)
  if (!key) {
    key = await crypto.subtle.importKey('raw', enc.encode(`messages|${secret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    if (keyCache.size > 4) keyCache.clear()
    keyCache.set(secret, key)
  }
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(String(visitorId ?? ''))))
  return b64url(mac).slice(0, 22)
}

export async function stableId(...parts) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(parts.map(String).join('|'))))
  return b64url(h).slice(0, 24)
}

function b64url(bytes) {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const clip = (s, n) => (typeof s === 'string' ? s.slice(0, n) : s == null ? null : String(s).slice(0, n))
const num = (v) => (Number.isFinite(v) ? v : null)

function fail(e) {
  counters.writeErrors++
  counters.lastError = String(e?.message ?? e).slice(0, 200)
  try { console.error(JSON.stringify({ evt: 'messages_write_error', error: counters.lastError })) } catch { /* never throw */ }
}

const EXCHANGE_COLS = ['id', 'at', 'visitor', 'who', 'conversation', 'channel', 'message', 'reply', 'model',
  'route', 'flags', 'blocked', 'capped', 'status', 'cost_usd', 'input_tokens', 'output_tokens', 'poi']
const UPSERT_EXCHANGE = `INSERT INTO messages (${EXCHANGE_COLS.join(', ')}) VALUES (${EXCHANGE_COLS.map(() => '?').join(', ')})
  ON CONFLICT(id) DO UPDATE SET ${EXCHANGE_COLS.filter((c) => c !== 'id' && c !== 'at').map((c) => `${c} = excluded.${c}`).join(', ')}`

// Never rejects. `r` is the raw record from worker/guard/brain.js.
export function recordExchange(env, ctx, r) {
  if (!env?.DB) return null
  const p = (async () => {
    const visitor = await visitorHash(env, r.visitorId)
    /* A committed turn has a place in its visit that no other turn can have;
     * anything else (an error before commit) gets a one-off id. */
    const id = r.key ?? (r.turn?.visitId != null && r.turn?.position != null
      ? await stableId('turn', visitor, r.channel ?? 'world', r.turn.visitId, r.turn.position)
      : await stableId('once', visitor, r.at ?? Date.now(), crypto.randomUUID()))
    const row = {
      id, at: r.at ?? Date.now(), visitor, who: clip(r.who ?? 'guest', 40),
      // World visit ids count from 1 per visitor, so they are prefixed with it.
      conversation: clip(r.visit != null ? `w_${visitor.slice(0, 10)}_${r.visit}` : r.conversation, 80), channel: clip(r.channel ?? 'world', 10),
      message: clip(r.message ?? '', 4000), reply: clip(r.reply ?? '', 8000), model: clip(r.model, 80),
      route: r.route?.length ? JSON.stringify(r.route).slice(0, 400) : null,
      flags: r.flags?.length ? r.flags.join(',').slice(0, 200) : null,
      blocked: clip(r.blocked, 40), capped: clip(r.capped, 40), status: num(r.status),
      cost_usd: num(r.costUsd), input_tokens: num(r.usage?.input_tokens), output_tokens: num(r.usage?.output_tokens),
      poi: clip(r.poi, 40),
    }
    await env.DB.prepare(UPSERT_EXCHANGE).bind(...EXCHANGE_COLS.map((c) => row[c] ?? null)).run()
    return id
  })().catch((e) => { fail(e); return null })
  ctx?.waitUntil?.(p)
  return p
}

const BUG_COLS = ['id', 'at', 'visitor', 'who', 'text', 'position', 'dimension', 'poi', 'gamemode', 'device', 'build', 'errors', 'chat', 'perf']

// Awaited by the route, so this one throws.
export async function insertBug(env, b) {
  const visitor = await visitorHash(env, b.visitorId)
  const at = b.at ?? Date.now()
  const id = b.key ?? await stableId('bug', visitor, at, crypto.randomUUID())
  const row = { ...b, id, at, visitor }
  await env.DB.prepare(`INSERT OR IGNORE INTO bug_reports (${BUG_COLS.join(', ')}) VALUES (${BUG_COLS.map(() => '?').join(', ')})`)
    .bind(...BUG_COLS.map((c) => row[c] ?? null)).run()
  return id
}

export async function prune(env, now = Date.now(), days = RETENTION_DAYS) {
  if (!env?.DB) return { messages: 0, bugs: 0 }
  const cutoff = now - days * DAY_MS
  const a = await env.DB.prepare('DELETE FROM messages WHERE at < ?').bind(cutoff).run()
  const b = await env.DB.prepare('DELETE FROM bug_reports WHERE at < ?').bind(cutoff).run()
  return { messages: a?.meta?.changes ?? 0, bugs: b?.meta?.changes ?? 0, cutoff }
}

/** `since` is ms since epoch or a span like 2d, 6h, 30m. */
export function parseSince(v, now = Date.now()) {
  if (v == null || v === '') return 0
  const m = /^(\d+(?:\.\d+)?)([smhdw])$/.exec(String(v).trim())
  if (m) return now - Number(m[1]) * { s: 1e3, m: 6e4, h: 36e5, d: DAY_MS, w: 7 * DAY_MS }[m[2]]
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : 0
}

const limitOf = (v, d = 100) => Math.max(1, Math.min(1000, Number(v) || d))

export async function queryMessages(env, { visitor, conversation, q, since, limit, now } = {}) {
  const where = ['at >= ?']
  const args = [parseSince(since, now)]
  if (visitor) { where.push('visitor = ?'); args.push(String(visitor)) }
  if (conversation) { where.push('conversation = ?'); args.push(String(conversation)) }
  if (q) { where.push('(message LIKE ? OR reply LIKE ?)'); args.push(`%${q}%`, `%${q}%`) }
  const { results } = await env.DB.prepare(`SELECT * FROM messages WHERE ${where.join(' AND ')} ORDER BY at DESC LIMIT ?`)
    .bind(...args, limitOf(limit)).all()
  return results.map((r) => ({ ...r, route: r.route ? JSON.parse(r.route) : [] }))
}

export async function queryConversations(env, { since, limit, now } = {}) {
  const { results } = await env.DB.prepare(`SELECT conversation, visitor, who, channel, COUNT(*) AS turns,
      MIN(at) AS first_at, MAX(at) AS last_at, SUM(cost_usd) AS cost_usd,
      SUM(CASE WHEN blocked IS NOT NULL THEN 1 ELSE 0 END) AS blocked,
      SUM(CASE WHEN flags IS NOT NULL THEN 1 ELSE 0 END) AS flagged
    FROM messages WHERE at >= ? GROUP BY visitor, conversation ORDER BY last_at DESC LIMIT ?`)
    .bind(parseSince(since, now), limitOf(limit, 50)).all()
  return results
}

export async function queryBugs(env, { since, q, limit, now } = {}) {
  const where = ['at >= ?']
  const args = [parseSince(since, now)]
  if (q) { where.push('text LIKE ?'); args.push(`%${q}%`) }
  const { results } = await env.DB.prepare(`SELECT * FROM bug_reports WHERE ${where.join(' AND ')} ORDER BY at DESC LIMIT ?`)
    .bind(...args, limitOf(limit)).all()
  const parse = (s) => { try { return s ? JSON.parse(s) : null } catch { return s } }
  return results.map((r) => ({ ...r, position: parse(r.position), device: parse(r.device), errors: parse(r.errors), chat: parse(r.chat), perf: parse(r.perf) }))
}
