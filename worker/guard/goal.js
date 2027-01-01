import { requestVisitorId } from '../session/session.js'
import { handleGoal, GOAL_MODEL, GOAL_SCHEMA } from '../agent/goals.js'
import { chat } from '../agent/models.js'
import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { readTicket } from './ticket.js'
import { logEvent } from './abuse.js'
import { meteredUpstream, ledgerClient, nestedLedger } from './meter.js'
import { json, retryHeaders, readCapped } from './http.js'

// POST /api/evan/goal. Same doors as chat: kill switch, byte cap, chat ticket, goal limits, and a nested goal
// sub-ledger inside the global one. Every refusal says fallback 'local' so the browser planner keeps walking on its rules.
const local = (status, why, retryAfter) => json({ error: why, fallback: 'local' }, status,
  retryAfter ? retryHeaders(retryAfter) : {})

export async function guardedGoal(request, env, ctx, deps = {}) {
  if (request.method !== 'POST') return json({ error: 'POST only', fallback: 'local' }, 405)
  const cfg = guardConfig(env)
  if (cfg.killSwitch) return local(503, 'off', 3600)

  const raw = await readCapped(request, 8 * 1024)
  if (raw.tooLarge) return local(413, 'too large')
  let parsed = null
  try { parsed = JSON.parse(raw.text) } catch { return local(400, 'bad json') }

  const { id: visitorId } = await requestVisitorId(request, env, parsed?.visitorId)
  const range = ipRange(clientIp(request))
  const meta = { channel: 'goal', ip: range }

  const ticket = await readTicket(request, env)
  const valid = ticket && ticket.v === visitorId
  if (cfg.requireTicket && !valid) return local(401, 'ticket required')

  const verdict = await enforce(env, ctx, [
    { scope: 'goalVisitor', key: visitorId },
    { scope: 'goalIpRange', key: range },
  ], cfg, { meta })
  if (!verdict.ok) return local(429, 'rate_limited', verdict.retryAfter)

  const ledger = nestedLedger(
    ledgerClient(env, deps.ledgerStorage?.goal, 'goal'),
    ledgerClient(env, deps.ledgerStorage?.global),
    { dailyUsd: cfg.goalDailyUsd, monthlyUsd: cfg.goalMonthlyUsd },
  )
  let capped = null
  const metered = meteredUpstream({
    env, ctx, inner: deps.chat ?? chat, ledger, model: env.GOAL_MODEL || GOAL_MODEL,
    cfg: { ...cfg, caps: { ...cfg.caps, maxOutputTokens: 160 } },
    meta,
  })
  const call = async (a) => {
    const r = await metered({ ...a, jsonSchema: a.jsonSchema ?? GOAL_SCHEMA })
    if (r?.capped) capped = r
    return r
  }

  const inner = new Request(request.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw.text })
  const res = await handleGoal(inner, env, { chat: call })
  if (capped) {
    logEvent(env, ctx, { type: 'budget', scope: capped.capped, ...meta })
    return local(503, 'budget', capped.retryAfter ?? 3600)
  }
  return res
}
