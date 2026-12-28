import { requestVisitorId } from '../account/session.js'
import { handleGoal, GOAL_MODEL, GOAL_SCHEMA } from '../agent/goals.js'
import { chat } from '../agent/models.js'
import { guardConfig } from './config.js'
import { clientIp, ipRange } from './ip.js'
import { enforce } from './limits.js'
import { readTicket } from './ticket.js'
import { logEvent } from './abuse.js'
import { meteredUpstream, ledgerClient, nestedLedger } from './meter.js'
import { json, retryHeaders, readCapped } from './http.js'

/*
 * POST /api/evan/goal, GUARDED. AI Evan's goal planner (worker/agent/goals.js)
 * picks where he walks next from a small model, every few seconds while a
 * visitor is near him. It never speaks and reads no corpus, but it does call
 * a model, so it gets the same doors as chat:
 *
 *   1. kill switch                    var, no I/O
 *   2. body byte cap                  goals.js caps the summary at 4 KB too
 *   3. chat ticket                    same ticket as chat, same visitor binding
 *   4. limits                         goalVisitor, goalIpRange: looser per
 *                                     minute than chat, since calls are frequent
 *   5. the meter, nested              a goal sub-ledger with its own small caps
 *                                     (AI_GOAL_DAILY_BUDGET_USD, default $0.50)
 *                                     inside the global ledger
 *
 * EVERY REFUSAL SAYS fallback: 'local'. The browser's planner
 * (src/evanMind/planner.js) treats any non-2xx as "use your own rules" and
 * backs off by Retry-After, so a refusal costs the visitor nothing: Evan
 * keeps walking on local rules.
 */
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
    /* The planner asks for 120 output tokens; reserve for that, not chat's 1,024. */
    cfg: { ...cfg, caps: { ...cfg.caps, maxOutputTokens: 160 } },
    meta,
  })
  const call = async (a) => {
    /* The planner's schema rides along so Workers AI decodes to it. */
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
