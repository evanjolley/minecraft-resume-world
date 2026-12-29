/*
 * THE MESSAGES DATABASE. Every AI Evan exchange and every /bug report, in
 * D1 (binding DB, database world-messages, schema in worker/migrations/).
 * Evan reads it with `npm run messages` or GET /api/admin/messages.
 *
 * Three rules, each with a reason:
 *
 *   1. NEVER SLOWS OR BREAKS A TURN. recordExchange returns at once; the
 *      write runs under ctx.waitUntil and every error is swallowed and
 *      counted (writeErrors). A down database costs Evan his log, never a
 *      visitor their reply.
 *   2. IDEMPOTENT. A row's id is the turn's idempotency key and the insert
 *      is an upsert, so the same turn written twice (a retried waitUntil, a
 *      double fire) is one row, holding the last outcome.
 *   3. NO IP, NO RAW VISITOR ID. `visitor` is HMAC(SESSION_SECRET, id): the
 *      same visitor gets the same value across rows, so a conversation can be
 *      followed, but the column cannot be turned back into the id their
 *      browser holds.
 *
 * Rejected: a Durable Object like AbuseLog. Evan wants to search and filter
 * by visitor, conversation and text, which is SQL, and D1 is SQL that
 * `wrangler d1 execute` can also reach without any route.
 */

export const RETENTION_DAYS = 365
const DAY_MS = 86_400_000

/* Per isolate. Read back by /api/admin/messages so a quiet failure shows. */
const counters = { writeErrors: 0, lastError: null }
export const writeStats = () => ({ ...counters })

const enc = new TextEncoder()
const keyCache = new Map()

/** HMAC-SHA256(secret, visitorId), base64url, 22 characters. */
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

/** A stable id from parts (the idempotency key), base64url of SHA-256. */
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

/**
 * Write one exchange. Returns the promise (for tests) and hands it to
 * ctx.waitUntil; it never rejects.
 *
 * `r` is the raw record from worker/guard/brain.js: { key, visitorId, who,
 * conversation, channel, message, reply, model, route[], flags[], blocked,
 * capped, status, costUsd, usage, poi, at }.
 */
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
      /* World visit ids count from 1 per visitor, so they are prefixed with
       * the visitor to be unique across the table. */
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

/** Write one bug report. Awaited by the route (the write is the point of the
 *  request), so this one does throw. */
export async function insertBug(env, b) {
  const visitor = await visitorHash(env, b.visitorId)
  const at = b.at ?? Date.now()
  const id = b.key ?? await stableId('bug', visitor, at, crypto.randomUUID())
  const row = { ...b, id, at, visitor }
  await env.DB.prepare(`INSERT OR IGNORE INTO bug_reports (${BUG_COLS.join(', ')}) VALUES (${BUG_COLS.map(() => '?').join(', ')})`)
    .bind(...BUG_COLS.map((c) => row[c] ?? null)).run()
  return id
}

/** The daily cron: drop rows older than the retention window. */
export async function prune(env, now = Date.now(), days = RETENTION_DAYS) {
  if (!env?.DB) return { messages: 0, bugs: 0 }
  const cutoff = now - days * DAY_MS
  const a = await env.DB.prepare('DELETE FROM messages WHERE at < ?').bind(cutoff).run()
  const b = await env.DB.prepare('DELETE FROM bug_reports WHERE at < ?').bind(cutoff).run()
  return { messages: a?.meta?.changes ?? 0, bugs: b?.meta?.changes ?? 0, cutoff }
}

/* ---- reads, for the admin routes ---- */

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
