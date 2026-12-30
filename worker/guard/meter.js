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
    + 'or email the real Evan at contact@evanjolley.com.',
  monthly: 'I am out of words for this month, honestly. The world is all yours though. '
    + 'The real Evan reads contact@evanjolley.com.',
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
    /* Inner and outer at once: one round trip instead of two. If either
     * refuses or is unreachable, the other's hold is given back at 0 before
     * the refusal or the error goes out, so nothing expires into spend
     * (test/140-concurrency). */
    async reserve(a) {
      const [s1, s2] = await Promise.allSettled([inner.reserve({ ...a, dailyUsd, monthlyUsd }), outer.reserve(a)])
      const r1 = s1.status === 'fulfilled' ? s1.value : null
      const r2 = s2.status === 'fulfilled' ? s2.value : null
      if (r1?.ok && r2?.ok) return { ok: true, id: `${r1.id}|${r2.id}` }
      await Promise.all([
        r1?.ok && inner.settle({ id: r1.id, usd: 0 }).catch(() => {}),
        r2?.ok && outer.settle({ id: r2.id, usd: 0 }).catch(() => {}),
      ])
      if (s1.status === 'rejected') throw s1.reason
      if (s2.status === 'rejected') throw s2.reason
      return r1.ok ? r2 : r1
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
  const estimate = (args, extraChars = 0) => estimateUsd(args.model || model, {
    chars: JSON.stringify([args.staticSystem ?? args.system, args.memoryBlock, args.messages, args.tools]).length + extraChars,
    maxTokens: cfg.caps.maxOutputTokens,
  })
  /* One idempotency key per reservation, so the reserve can be retried once
   * when its response is lost without holding the budget twice. The settle
   * is idempotent by reservation id (cores.js ledgerSettle). */
  const reserve = (usd) => {
    const a = { usd, dailyUsd: cfg.dailyUsd, monthlyUsd: cfg.monthlyUsd, ttlMs: cfg.caps.reservationTtlMs, key: crypto.randomUUID() }
    return ledger.reserve(a).catch(() => ledger.reserve(a))
  }
  const release = (id) => ledger.settle({ id, usd: 0 }).catch(() => {})

  /* An early reservation for the turn's first call (prepare below). */
  let early = null

  const metered = async (args) => {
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
    /* The brain routes per turn (models.js routeTurn), so the model this
     * call will use is the one in its args when there is one. */
    const callModel = args.model || model
    const est = estimate(args)
    let r
    let swapped = null
    try {
      const held = early && await early.p
      early = null
      if (held?.r.ok && held.usd < est) {
        /* The early hold was too small (a long history, or the route picked
         * a dearer model): hold the real estimate, then give the early one
         * back while the model runs, so the hold is never under the
         * estimate. In that order, not at once: a Map-backed ledger has no
         * input gate, and two writes at once would lose one. */
        r = await reserve(est)
        swapped = release(held.r.id)
      } else if (held && !held.r.ok && held.r.scope !== 'kill' && held.usd > est) {
        /* Refused with the allowance in it: ask again with the real
         * estimate, which is all the call would have asked for. */
        r = await reserve(est)
      } else {
        r = held ? held.r : await reserve(est)
      }
    } catch (e) {
      logEvent(env, ctx, { type: 'guard_error', what: 'ledger_unreachable', ...meta })
      return { error: CAP_LINES.ledger, status: 503 }
    }
    if (!r.ok) {
      await swapped
      logEvent(env, ctx, { type: r.scope === 'kill' ? 'kill' : 'budget', scope: r.scope, ...meta })
      return { error: CAP_LINES[r.scope] ?? CAP_LINES.daily, status: 503, capped: r.scope, retryAfter: r.retryAfter }
    }
    let reply
    try {
      reply = await inner(args)
    } catch (e) {
      /* Unknown whether it was billed: settle at the estimate. */
      await swapped
      await ledger.settle({ id: r.id, usd: est }).catch(() => {})
      throw e
    }
    /* An API error is not billed. A reply is billed by its usage, priced at
     * the model the API says actually ran (a fallback can change it). */
    const usd = reply?.error ? 0
      : Number.isFinite(reply?.cost) ? reply.cost : costOf(reply?.model || callModel, reply?.usage)
    await swapped
    await ledger.settle({ id: r.id, usd }).catch(() => ledger.settle({ id: r.id, usd })).catch(() => {})
    onSpend?.(usd)
    return reply
  }

  /*
   * PREPARE: start the first call's reservation while the turn is still
   * reading its memory, so the two Durable Object round trips overlap
   * instead of running in series (worker/agent/turn.js). `args` is what is
   * known before memory answers; `allowanceChars` stands in for the history
   * and memory block it has not read yet. The first metered call uses this
   * hold, or swaps it for a bigger one when its real estimate is larger.
   * A turn that ends without a model call must call discard().
   */
  metered.prepare = (args, allowanceChars = 0) => {
    if (cfg.killSwitch || !ledger || early) return
    const usd = estimate(args, allowanceChars)
    const p = reserve(usd).then((r) => ({ r, usd }))
    p.catch(() => {})
    early = { p }
  }
  metered.discard = async () => {
    if (!early) return
    const { p } = early
    early = null
    const held = await p.catch(() => null)
    if (held?.r.ok) await release(held.r.id)
  }
  return metered
}
