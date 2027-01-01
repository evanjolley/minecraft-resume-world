import { requestVisitorId } from '../session/session.js'
import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { json, retryHeaders, readCapped } from './http.js'
import { upsertVisit, DEVICES } from '../store/visits.js'

// POST /api/visit: one row per page load (src/visits.js sends the load, then at most one update per new event).
// Body cap and per-visitor and per-range limits like /api/bug, no ticket, nothing here reaches a model.
// Body: { visitorId?, load, newDevice, device, entered, evan, pois[] }. Everything else is ignored.

const VISIT_BODY_BYTES = 2048
const LOAD_ID = /^[A-Za-z0-9_-]{16,40}$/

/** @returns {Promise<{ error: string, status: number } | { body: any }>} */
async function readVisit(request) {
  const raw = await readCapped(request, VISIT_BODY_BYTES)
  if (raw.tooLarge) return { error: 'too large', status: 413 }
  let b
  try { b = JSON.parse(raw.text) } catch { return { error: 'bad json', status: 400 } }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return { error: 'bad json', status: 400 }
  if (typeof b.load !== 'string' || !LOAD_ID.test(b.load)) return { error: 'bad load id', status: 400 }
  return { body: b }
}

const visitFields = (b) => ({
  load: b.load,
  newDevice: b.newDevice === true,
  device: DEVICES.includes(b.device) ? b.device : null,
  entered: b.entered === true,
  evan: b.evan === true,
  pois: Array.isArray(b.pois) ? b.pois.slice(0, 20) : [],
})

export async function handleVisit(request, env, ctx) {
  if (request.method !== 'POST') return json({ error: 'POST only' }, 405)
  if (!env.DB) return json({ error: 'visits are not wired up on this deploy' }, 503)
  const read = await readVisit(request)
  if ('error' in read) return json({ error: read.error }, read.status)
  const b = read.body

  const { id: visitorId } = await requestVisitorId(request, env, b.visitorId)
  if (!visitorId) return json({ error: 'bad visitorId' }, 400)
  const cfg = guardConfig(env)
  const range = ipRange(clientIp(request))
  const verdict = await enforce(env, ctx, [
    { scope: 'visitVisitor', key: visitorId },
    { scope: 'visitIpRange', key: range },
  ], cfg, { meta: { channel: 'visit', ip: range } })
  if (!verdict.ok) return json({ error: 'rate_limited', scope: verdict.scope }, 429, retryHeaders(verdict.retryAfter))

  try {
    await upsertVisit(env, { visitorId, ...visitFields(b) })
  } catch (error) {
    console.error('visit insert', String(error?.message ?? error).slice(0, 200))
    return json({ error: 'could not save' }, 503, { 'retry-after': '60' })
  }
  return json({ ok: true })
}
