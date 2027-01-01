import { rpc } from './objects.js'
import { ledgerReserve, ledgerSettle } from './cores.js'
import { costOf, estimateUsd } from './prices.js'
import { logEvent } from './abuse.js'

// The meter: reserve an estimate before every upstream call, settle to actual usage after. Wraps each call, not the route,
// so tool loops pay per call. Fails closed: no ledger means no model call.

export const CAP_LINES = {
  daily: 'I have talked myself hoarse today. Wander around and come find me tomorrow, '
    + 'or email me at contact@evanjolley.com.',
  monthly: 'I am out of words for this month, honestly. The world is all yours though. '
    + 'Email me at contact@evanjolley.com if it can\'t wait.',
  kill: 'I need to step away for a bit. Keep exploring, I will be back.',
  ledger: 'My head is not quite working right now. Give me a minute and try again?',
}

// 'global' is the ledger; other names are sub-ledgers that sit inside it (nestedLedger).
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

/** Sub-ledger inside the global one: a reserve must pass both caps and a settle books both. */
export function nestedLedger(inner, outer, { dailyUsd, monthlyUsd }) {
  if (!inner || !outer) return null
  return {
    // Inner and outer at once; if either refuses or errors, the other's hold is released at 0 (test/140-concurrency).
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
  // Idempotency key per reservation so a lost response can be retried once; settle is idempotent (cores.js ledgerSettle).
  const reserve = (usd) => {
    const a = { usd, dailyUsd: cfg.dailyUsd, monthlyUsd: cfg.monthlyUsd, ttlMs: cfg.caps.reservationTtlMs, key: crypto.randomUUID() }
    return ledger.reserve(a).catch(() => ledger.reserve(a))
  }
  const release = (id) => ledger.settle({ id, usd: 0 }).catch(() => {})

  let early = null

  const metered = async (args) => {
    // Kill switch here too, for calls outside a route (the visit summariser).
    if (cfg.killSwitch) {
      logEvent(env, ctx, { type: 'kill', ...meta })
      return { error: CAP_LINES.kill, status: 503, capped: 'kill', retryAfter: 3600 }
    }
    if (!ledger) {
      logEvent(env, ctx, { type: 'guard_error', what: 'no_ledger', ...meta })
      return { error: CAP_LINES.ledger, status: 503 }
    }
    const callModel = args.model || model
    const est = estimate(args)
    let r
    let swapped = null
    try {
      const held = early && await early.p
      early = null
      if (held?.r.ok && held.usd < est) {
        // Early hold too small: reserve the real estimate, then release the early one. Sequential, since a Map ledger has no input gate.
        r = await reserve(est)
        swapped = release(held.r.id)
      } else if (held && !held.r.ok && held.r.scope !== 'kill' && held.usd > est) {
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
    const usd = reply?.error ? 0
      : Number.isFinite(reply?.cost) ? reply.cost : costOf(reply?.model || callModel, reply?.usage)
    await swapped
    await ledger.settle({ id: r.id, usd }).catch(() => ledger.settle({ id: r.id, usd })).catch(() => {})
    onSpend?.(usd)
    return reply
  }

  // Prepare starts the first reservation while the turn reads memory (two DO round trips overlap). A turn with no model call must discard().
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
