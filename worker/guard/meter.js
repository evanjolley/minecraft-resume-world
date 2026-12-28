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

/** A ledger client over the SpendLedger namespace, or over a Map in specs. */
export function ledgerClient(env, storage) {
  if (storage) {
    return {
      reserve: (a) => ledgerReserve(storage, a),
      settle: (a) => ledgerSettle(storage, a),
    }
  }
  if (!env?.SPEND_LEDGER) return null
  return {
    reserve: (a) => rpc(env.SPEND_LEDGER, 'global', 'reserve', a),
    settle: (a) => rpc(env.SPEND_LEDGER, 'global', 'settle', a),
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
    try {
      r = await ledger.reserve({ usd: est, dailyUsd: cfg.dailyUsd, monthlyUsd: cfg.monthlyUsd, ttlMs: cfg.caps.reservationTtlMs })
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
    await ledger.settle({ id: r.id, usd }).catch(() => {})
    onSpend?.(usd)
    return reply
  }
}
