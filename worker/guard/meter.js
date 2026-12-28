import { rpc } from './objects.js'
import { ledgerReserve, ledgerSettle } from './cores.js'
import { costOf, estimateUsd } from './prices.js'
import { logEvent } from './abuse.js'

/*
 * THE METER: wraps a model call so it cannot happen without a reservation.
 *
 *   reserve(estimate)  -> denied?  the call never happens
 *   call the model
 *   settle(actual)     -> the reservation becomes what usage says it cost
 *
 * It wraps the UPSTREAM function (one /v1/messages call), not the route, so
 * every call inside a turn's server-tool loop is metered separately and a
 * turn that loops four times pays four times.
 *
 * FAILS CLOSED. No ledger bound, or the ledger unreachable, means no model
 * call. This is the one place the guard prefers an outage to a bill.
 */

export const CAP_LINES = {
  daily: 'I have talked myself hoarse today. Wander around and come find me tomorrow, '
    + 'or email the real Evan at evanjjolley@gmail.com.',
  monthly: 'I am out of words for this month, honestly. The world is all yours though. '
    + 'The real Evan reads evanjjolley@gmail.com.',
  kill: 'I need to step away for a bit. Keep exploring, I will be back.',
  ledger: 'My head is not quite working right now. Give me a minute and try again?',
}

/** A ledger client over the SpendLedger namespace, or over a Map in specs.
 *  `name` picks the instance: 'global' is THE ledger; others are sub-ledgers
 *  (the goal planner's) that only ever sit inside it (nestedLedger). */
export function ledgerClient(env, storage, name = 'global') {
  if (storage) {
    return {
      reserve: (a) => ledgerReserve(storage, a),
      settle: (a) => ledgerSettle(storage, a),
    }
  }
  if (!env?.SPEND_LEDGER) return null
  return {
    reserve: (a) => rpc(env.SPEND_LEDGER, name, 'reserve', a),
    settle: (a) => rpc(env.SPEND_LEDGER, name, 'settle', a),
  }
}

/**
 * A sub-ledger with its own smaller caps, inside the global one: a reserve
 * must pass the inner caps AND the global caps, and a settle books both. The
 * global ledger still sees every dollar, so the daily and monthly caps and
 * GET /api/admin/spend stay the whole truth.
 */
export function nestedLedger(inner, outer, { dailyUsd, monthlyUsd }) {
  if (!inner || !outer) return null
  return {
    async reserve(a) {
      const r1 = await inner.reserve({ ...a, dailyUsd, monthlyUsd })
      if (!r1.ok) return r1
      let r2
      try {
        r2 = await outer.reserve(a)
      } catch (e) {
        /* The global ledger unreachable: give the inner hold back now rather
         * than let it expire into spend (test/140-concurrency). */
        await inner.settle({ id: r1.id, usd: 0 }).catch(() => {})
        throw e
      }
      if (!r2.ok) { await inner.settle({ id: r1.id, usd: 0 }).catch(() => {}); return r2 }
      return { ok: true, id: `${r1.id}|${r2.id}` }
    },
    async settle({ id, usd }) {
      const [a, b] = String(id).split('|')
      await Promise.all([inner.settle({ id: a, usd }), outer.settle({ id: b, usd })])
    },
  }
}

/**
 * @param {object} o
 * @param {Function} o.inner   the real upstream: (args) -> /v1/messages reply
 * @param {object|null} o.ledger
 * @param {string} o.model     what `inner` will call, for the estimate
 * @param {object} o.cfg       guardConfig(env)
 */
export function meteredUpstream({ env, ctx, inner, ledger, model, cfg, meta = {}, onSpend }) {
  return async (args) => {
    /* The kill switch var, here as well as at the routes, so a model call
     * that does not come through a route (the visit summariser) obeys it. */
    if (cfg.killSwitch) {
      logEvent(env, ctx, { type: 'kill', ...meta })
      return { error: CAP_LINES.kill, status: 503, capped: 'kill', retryAfter: 3600 }
    }
    if (!ledger) {
      logEvent(env, ctx, { type: 'guard_error', what: 'no_ledger', ...meta })
      return { error: CAP_LINES.ledger, status: 503 }
    }
    const chars = JSON.stringify([args.staticSystem ?? args.system, args.memoryBlock, args.messages, args.tools]).length
    /* The brain routes per turn (models.js routeTurn), so the model this
     * call will use is the one in its args when there is one. */
    const callModel = args.model || model
    const est = estimateUsd(callModel, { chars, maxTokens: cfg.caps.maxOutputTokens })
    let r
    /* One idempotency key per model call, so the reserve can be retried once
     * when its response is lost without holding the budget twice. The
     * settle is idempotent by reservation id (cores.js ledgerSettle). */
    const key = crypto.randomUUID()
    const reserveArgs = { usd: est, dailyUsd: cfg.dailyUsd, monthlyUsd: cfg.monthlyUsd, ttlMs: cfg.caps.reservationTtlMs, key }
    try {
      r = await ledger.reserve(reserveArgs).catch(() => ledger.reserve(reserveArgs))
    } catch (e) {
      logEvent(env, ctx, { type: 'guard_error', what: 'ledger_unreachable', ...meta })
      return { error: CAP_LINES.ledger, status: 503 }
    }
    if (!r.ok) {
      logEvent(env, ctx, { type: r.scope === 'kill' ? 'kill' : 'budget', scope: r.scope, ...meta })
      return { error: CAP_LINES[r.scope] ?? CAP_LINES.daily, status: 503, capped: r.scope, retryAfter: r.retryAfter }
    }
    let reply
    try {
      reply = await inner(args)
    } catch (e) {
      /* Unknown whether it was billed: settle at the estimate. */
      await ledger.settle({ id: r.id, usd: est }).catch(() => {})
      throw e
    }
    /* An API error is not billed. A reply is billed by its usage, priced at
     * the model the API says actually ran (a fallback can change it). */
    const usd = reply?.error ? 0
      : Number.isFinite(reply?.cost) ? reply.cost : costOf(reply?.model || callModel, reply?.usage)
    await ledger.settle({ id: r.id, usd }).catch(() => ledger.settle({ id: r.id, usd })).catch(() => {})
    onSpend?.(usd)
    return reply
  }
}
