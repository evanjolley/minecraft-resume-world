import { rpc } from './objects.js'
import { guardConfig } from './config.js'
import { json, safeEqual } from './http.js'
import { queryMessages, queryConversations, queryBugs, writeStats } from '../store/messages.js'

/*
 * ADMIN: Evan reads the abuse log and the spend ledger, and can stop spending
 * without a deploy.
 *
 *   GET  /api/admin/abuse?limit=100&type=limit&since=<ms>
 *   GET  /api/admin/spend
 *   POST /api/admin/kill   { "on": true }   runtime kill switch in the ledger
 *   GET  /api/admin/messages?visitor=&conversation=&q=&since=2d&limit=100
 *   GET  /api/admin/conversations?since=&limit=
 *   GET  /api/admin/bugs?q=&since=&limit=
 *
 * The last three read the messages database (worker/store/messages.js).
 * `since` takes ms since epoch or a span: 30m, 6h, 2d, 1w.
 *
 * Authorization: Bearer <ADMIN_TOKEN>. With ADMIN_TOKEN unset (or shorter
 * than 32 characters) every admin path is a 404, so a deploy without the
 * secret has no admin surface at all.
 */
export async function handleAdmin(request, env) {
  const token = env.ADMIN_TOKEN
  if (typeof token !== 'string' || token.length < 32) return json({ error: 'not found' }, 404)
  const auth = request.headers.get('authorization') ?? ''
  const given = auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
  if (!(await safeEqual(given, token))) return json({ error: 'unauthorized' }, 401)

  const url = new URL(request.url)
  const cfg = guardConfig(env)
  if (url.pathname === '/api/admin/abuse' && request.method === 'GET') {
    if (!env.ABUSE_LOG) return json({ error: 'ABUSE_LOG not bound; events are in Workers Logs as guard_event' }, 503)
    const q = url.searchParams
    const out = await rpc(env.ABUSE_LOG, 'global', 'read', {
      limit: Number(q.get('limit')) || 100, type: q.get('type') || undefined, since: Number(q.get('since')) || 0,
    })
    return json(out)
  }
  if (url.pathname === '/api/admin/spend' && request.method === 'GET') {
    if (!env.SPEND_LEDGER) return json({ error: 'SPEND_LEDGER not bound' }, 503)
    const s = await rpc(env.SPEND_LEDGER, 'global', 'status', { dailyUsd: cfg.dailyUsd, monthlyUsd: cfg.monthlyUsd })
    return json({ ...s, killSwitchVar: cfg.killSwitch })
  }
  if (url.pathname === '/api/admin/kill' && request.method === 'POST') {
    if (!env.SPEND_LEDGER) return json({ error: 'SPEND_LEDGER not bound' }, 503)
    let body = {}
    try { body = await request.json() } catch { /* empty means on */ }
    return json(await rpc(env.SPEND_LEDGER, 'global', 'kill', { on: body.on !== false }))
  }
  const reads = { '/api/admin/messages': queryMessages, '/api/admin/conversations': queryConversations, '/api/admin/bugs': queryBugs }
  if (reads[url.pathname] && request.method === 'GET') {
    if (!env.DB) return json({ error: 'DB not bound' }, 503)
    const q = Object.fromEntries(url.searchParams)
    const rows = await reads[url.pathname](env, q)
    return json({ rows, count: rows.length, ...(url.pathname === '/api/admin/messages' ? { writes: writeStats() } : {}) })
  }
  return json({ error: 'not found' }, 404)
}
