import { rpc } from './objects.js'
import { counterHit } from './cores.js'
import { logEvent } from './abuse.js'

// Layered limiter, one GuardCounter DO per layer. Reports the first denial with the longest Retry-After.
// Without the DO it falls back to an approximate per-isolate Map; the spend ledger is the money boundary and fails closed.

const local = new Map()
const memStorage = (key) => ({
  get: async (k) => local.get(`${key}|${k}`),
  put: async (k, v) => { local.set(`${key}|${k}`, v) },
})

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
  // Sequential when a layer is shared, so a caller over its own quota cannot burn the anonymous global cap.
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

const shortKey = (k) => (String(k).length > 16 ? `${String(k).slice(0, 12)}...` : String(k))
