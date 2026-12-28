import { rpc } from './objects.js'
import { counterHit } from './cores.js'
import { logEvent } from './abuse.js'

/*
 * THE LAYERED LIMITER.
 *
 *   await enforce(env, ctx, [
 *     { scope: 'session', key: sid },
 *     { scope: 'visitor', key: visitorId },
 *     { scope: 'ipRange', key: '203.0.113.0/24' },
 *   ], cfg)
 *   -> { ok: true } or { ok: false, scope, retryAfter }
 *
 * Every layer is checked, in parallel, each in its own GuardCounter Durable
 * Object. The first denial (by layer order) is reported, with the longest
 * Retry-After among the denials so a client that honours it does not walk
 * straight into the next wall.
 *
 * FAILURE MODE: if the counter namespace is unbound or a Durable Object call
 * throws, the limiter falls back to an in-isolate Map. That is per-isolate
 * and approximate, but it is never "unlimited", and it is not the money
 * boundary: the spend ledger is, and the ledger FAILS CLOSED (meter.js).
 */

const local = new Map()
const memStorage = (key) => ({
  get: async (k) => local.get(`${key}|${k}`),
  put: async (k, v) => { local.set(`${key}|${k}`, v) },
})

/** For specs: forget the in-isolate fallback counters. */
export const resetLocalCounters = () => local.clear()

async function hitOne(env, layer, windows, now) {
  const name = `${layer.scope}:${layer.key}`
  const args = { windows, now, cost: layer.cost ?? 1, sticky: layer.scope === 'attack' }
  if (env?.GUARD_COUNTER) {
    try { return await rpc(env.GUARD_COUNTER, name, 'hit', args) } catch (e) {
      console.error('guard counter', e?.message)
    }
  }
  return counterHit(memStorage(name), args)
}

export async function enforce(env, ctx, layers, cfg, { now = Date.now(), meta = {}, sequential = false } = {}) {
  const active = layers.filter((l) => l.key && (l.windows ?? cfg.limits[l.scope]))
  /* Sequential stops at the first denial, so a caller already over its own
   * quota cannot burn a SHARED counter (the anonymous global cap) for
   * everyone else. Parallel is faster and fine when every layer is the
   * caller's own. */
  let results
  if (sequential) {
    results = []
    for (const l of active) {
      const r = await hitOne(env, l, l.windows ?? cfg.limits[l.scope], now)
      results.push(r)
      if (!r.ok) break
    }
    active.length = results.length
  } else {
    results = await Promise.all(active.map((l) => hitOne(env, l, l.windows ?? cfg.limits[l.scope], now)))
  }
  const denied = results.map((r, i) => ({ r, l: active[i] })).filter((x) => !x.r.ok)
  if (!denied.length) {
    const remaining = Math.min(...results.map((r) => r.remaining ?? Infinity))
    return { ok: true, remaining: Number.isFinite(remaining) ? remaining : null }
  }
  const first = denied[0]
  const retryAfter = Math.max(...denied.map((d) => d.r.retryAfter))
  logEvent(env, ctx, {
    type: 'limit', scope: first.l.scope, window: first.r.window, limit: first.r.limit,
    key: shortKey(first.l.key), ...meta,
  })
  return { ok: false, scope: first.l.scope, retryAfter }
}

/* Keys in the log are truncated: enough to correlate, not a full visitor id. */
const shortKey = (k) => (String(k).length > 16 ? `${String(k).slice(0, 12)}...` : String(k))
