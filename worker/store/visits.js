// First-party visit counts: one D1 row per page load (schema in worker/migrations/0002_visits.sql). Read via
// `npm run visits`. Same visitor HMAC as the message log, no IP, no user agent, kept VISIT_RETENTION_DAYS.
import { TOUR_PLACES } from '../../src/evanToolDefs.js'
import { visitorHash, stableId, parseSince } from './messages.js'

export const VISIT_RETENTION_DAYS = 90
const DAY_MS = 86_400_000
const POI_IDS = new Set(TOUR_PLACES.map((p) => p.id))
export const DEVICES = ['desktop', 'phone']

export const utcDay = (ms) => new Date(ms).toISOString().slice(0, 10)

/** Keeps only known POI ids, deduped, in first-seen order. */
export const cleanPois = (v) => (Array.isArray(v) ? [...new Set(v.filter((p) => POI_IDS.has(p)))] : [])

// Flags only ever go from 0 to 1, and POIs only grow, so a late or repeated event never undoes an earlier one.
// day, new_device and device are fixed by the first event of the load.
const UPSERT = `INSERT INTO visits (id, at, day, visitor, new_device, device, entered, evan, pois)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    entered = MAX(entered, excluded.entered),
    evan = MAX(evan, excluded.evan),
    pois = CASE WHEN json_array_length(excluded.pois) > json_array_length(pois) THEN excluded.pois ELSE pois END`

/** Awaited by the route, so this one throws. `v` is already validated by worker/guard/visit.js. */
export async function upsertVisit(env, v) {
  const visitor = await visitorHash(env, v.visitorId)
  const at = v.at ?? Date.now()
  const id = await stableId('visit', visitor, v.load)
  await env.DB.prepare(UPSERT).bind(
    id, at, utcDay(at), visitor, v.newDevice ? 1 : 0, v.device ?? null,
    v.entered ? 1 : 0, v.evan ? 1 : 0, JSON.stringify(cleanPois(v.pois)),
  ).run()
  return id
}

// Before migration 0002 is applied there is no table and so nothing to delete; any other failure throws.
export async function forgetVisits(env, visitorId) {
  if (!env?.DB) return 0
  try {
    const r = await env.DB.prepare('DELETE FROM visits WHERE visitor = ?').bind(await visitorHash(env, visitorId)).run()
    return r?.meta?.changes ?? 0
  } catch (error) {
    if (String(error?.message).includes('no such table: visits')) return 0
    throw error
  }
}

export async function pruneVisits(env, now = Date.now(), days = VISIT_RETENTION_DAYS) {
  if (!env?.DB) return { visits: 0 }
  const cutoff = now - days * DAY_MS
  const r = await env.DB.prepare('DELETE FROM visits WHERE at < ?').bind(cutoff).run()
  return { visits: r?.meta?.changes ?? 0, cutoff }
}

/** Per UTC day, plus the whole range: page loads, unique visitors, new devices, and unique visitors who entered, talked to Evan, saw each POI. */
export async function queryVisits(env, { since = '30d', now } = {}) {
  const from = parseSince(since, now)
  const { results: days } = await env.DB.prepare(`SELECT day, COUNT(*) AS loads,
      COUNT(DISTINCT visitor) AS visitors,
      COUNT(DISTINCT CASE WHEN new_device = 1 THEN visitor END) AS new_devices,
      COUNT(DISTINCT CASE WHEN entered = 1 THEN visitor END) AS entered,
      COUNT(DISTINCT CASE WHEN evan = 1 THEN visitor END) AS talked,
      COUNT(DISTINCT CASE WHEN device = 'phone' THEN visitor END) AS phone
    FROM visits WHERE at >= ? GROUP BY day ORDER BY day DESC`).bind(from).all()
  const { results: pois } = await env.DB.prepare(`SELECT v.day AS day, j.value AS poi, COUNT(DISTINCT v.visitor) AS visitors
    FROM visits v, json_each(v.pois) j WHERE v.at >= ? GROUP BY v.day, j.value`).bind(from).all()
  const byDay = new Map()
  for (const p of pois) {
    if (!byDay.has(p.day)) byDay.set(p.day, [])
    byDay.get(p.day).push({ poi: p.poi, visitors: p.visitors })
  }
  const totals = await env.DB.prepare(`SELECT COUNT(*) AS loads, COUNT(DISTINCT visitor) AS visitors,
      COUNT(DISTINCT CASE WHEN new_device = 1 THEN visitor END) AS new_devices FROM visits WHERE at >= ?`).bind(from).all()
  return {
    since: from,
    total: totals.results[0],
    days: days.map((d) => ({
      ...d,
      pois: (byDay.get(d.day) ?? []).toSorted((a, b) => b.visitors - a.visitors || (a.poi < b.poi ? -1 : 1)),
    })),
  }
}
