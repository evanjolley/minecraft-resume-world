import { requestVisitorId } from '../account/session.js'
import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { json, retryHeaders, readCapped } from './http.js'
import { insertBug } from '../store/messages.js'

/*
 * POST /api/bug. The `/bug <text>` chat command (src/bugReport.js) lands
 * here and is stored in the bug_reports table (worker/store/messages.js).
 *
 * Same layers as chat, minus the ones that only protect money: body byte cap
 * before parsing, then per-visitor and per-IP-range limits in GuardCounter
 * objects. No chat ticket: a report is most useful exactly when something is
 * broken, Turnstile included, and nothing here can reach a model.
 *
 * Every field the browser sends is clipped and type-checked; free text is
 * stored as data and never rendered as HTML by anything in this repo.
 */

export const BUG_CAPS = { text: 1000, errors: 20, errorChars: 500, chat: 10, chatChars: 300, field: 200 }

const str = (v, n = BUG_CAPS.field) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null)
const fin = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null)
const list = (v, count, chars) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(-count).map((x) => x.slice(0, chars)) : [])

/*
 * The render state (src/renderWatchdog.js state(), sent as perf.render):
 * camera, fade, the repairs and the per-second rAF/render/tick counters.
 * It is nested, so the shallow rule below used to drop it, and no stored
 * report had it. Kept as data: numbers, short strings, booleans and null,
 * at most 4 levels, 40 keys or items per level, 6 KB in all.
 */
const RENDER_MAX = 6144
function dataOf(v, depth = 0) {
  if (v === null || typeof v === 'boolean') return v
  if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : null
  if (typeof v === 'string') return v.slice(0, 200)
  if (depth >= 4 || typeof v !== 'object') return null
  if (Array.isArray(v)) return v.slice(-40).map((x) => dataOf(x, depth + 1))
  const out = {}
  for (const [k, x] of Object.entries(v).slice(0, 40)) out[String(k).slice(0, 40)] = dataOf(x, depth + 1)
  return out
}

/* The perf snapshot: whatever window.game.perfSummary() returned, or the
 * client's own sample. Kept as data, shallow, small: numbers, short strings
 * and booleans one level deep, 2 KB at most; plus `render`, above. */
function perfOf(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return null
  const out = {}
  for (const [k, v] of Object.entries(p).slice(0, 40)) {
    const key = String(k).slice(0, 40)
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.round(v * 1000) / 1000
    else if (typeof v === 'string') out[key] = v.slice(0, 200)
    else if (typeof v === 'boolean') out[key] = v
    else if (Array.isArray(v)) out[key] = v.filter(Number.isFinite).slice(0, 20)
  }
  const s = JSON.stringify(out)
  if (s.length > 2048) return null
  if (p.render && typeof p.render === 'object' && !Array.isArray(p.render)) {
    const render = JSON.stringify(dataOf(p.render))
    if (render.length <= RENDER_MAX) return JSON.stringify({ ...out, render: JSON.parse(render) })
    return JSON.stringify({ ...out, render: { dropped: `over ${RENDER_MAX} bytes`, bytes: render.length } })
  }
  return s
}

export async function handleBug(request, env, ctx) {
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405)
  if (!env.DB) return json({ error: 'bug reports are not wired up on this deploy' }, 503)
  const cfg = guardConfig(env)

  const raw = await readCapped(request, cfg.caps.maxBodyBytes)
  if (raw.tooLarge) return json({ error: 'too large' }, 413)
  let b
  try { b = JSON.parse(raw.text) } catch { return json({ error: 'bad json' }, 400) }
  if (!b || typeof b !== 'object') return json({ error: 'bad json' }, 400)
  const text = typeof b.text === 'string' ? b.text.trim() : ''
  if (!text) return json({ error: 'empty report' }, 400)
  if (text.length > BUG_CAPS.text) return json({ error: `over ${BUG_CAPS.text} characters` }, 413)

  const { id: visitorId, session } = await requestVisitorId(request, env, b.visitorId)
  if (!visitorId) return json({ error: 'bad visitorId' }, 400)
  const range = ipRange(clientIp(request))
  const verdict = await enforce(env, ctx, [
    { scope: 'bugVisitor', key: visitorId },
    { scope: 'bugIpRange', key: range },
  ], cfg, { meta: { channel: 'bug', ip: range } })
  if (!verdict.ok) return json({ error: 'rate_limited', scope: verdict.scope }, 429, retryHeaders(verdict.retryAfter))

  const pos = Array.isArray(b.position) && b.position.length === 3 && b.position.every(Number.isFinite)
    ? b.position.map(fin) : null
  const d = b.device && typeof b.device === 'object' ? b.device : {}
  const device = {
    ua: str(d.ua, 400), viewport: str(d.viewport, 40), touch: d.touch === true, dpr: fin(d.dpr), gpu: str(d.gpu, 200),
  }
  let id
  try {
    id = await insertBug(env, {
      visitorId, who: session?.account === true ? 'account' : 'guest',
      text, position: pos ? JSON.stringify(pos) : null,
      dimension: str(b.dimension, 60), poi: str(b.poi, 40), gamemode: str(b.gamemode, 20),
      device: JSON.stringify(device), build: str(b.build, 80),
      errors: JSON.stringify(list(b.errors, BUG_CAPS.errors, BUG_CAPS.errorChars)),
      chat: JSON.stringify(list(b.chat, BUG_CAPS.chat, BUG_CAPS.chatChars)),
      perf: perfOf(b.perf),
    })
  } catch (e) {
    console.error('bug insert', String(e?.message ?? e).slice(0, 200))
    return json({ error: 'could not save the report' }, 503, { 'retry-after': '60' })
  }
  return json({ ok: true, id })
}
