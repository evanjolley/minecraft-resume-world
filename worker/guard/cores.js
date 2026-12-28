/*
 * THE THREE STATEFUL CORES: rate counters, the spend ledger, the abuse log.
 *
 * Pure logic over a storage object with the Durable Object KV surface
 * (get, put, delete, list). objects.js wraps each in a Durable Object; the
 * specs hand them a Map. Keeping the logic out of the class is what lets a
 * test prove a limit fires without a Cloudflare runtime.
 *
 * WHY A DURABLE OBJECT AND NOT THE RATE LIMITING BINDING ALONE. The binding
 * is approximate and counts per Cloudflare location, which is the right
 * cheap first layer but cannot be "provably enforced". A Durable Object is a
 * single thread with transactional storage: two requests cannot both read
 * count=11 and both write 12. That is the property a cap needs.
 */

/* ---------------- rate counters ---------------- */

/**
 * Fixed windows, all-or-nothing: a request is counted only if it fits in
 * every window, so a denied request does not push the reset further away.
 *
 * Rejected: sliding logs (a timestamp per request). Exact, but storage grows
 * with traffic, which is the one thing a limiter under attack must not do.
 */
/* `sticky`: count the request even when denied. Used for the attack budget,
 * where going over is itself the signal and must keep the visitor over. */
export async function counterHit(storage, { windows, now = Date.now(), cost = 1, peek = false, sticky = false }) {
  const state = (await storage.get('w')) ?? {}
  let deny = null
  let remaining = Infinity
  const next = {}
  for (const { w, n } of windows) {
    const bucket = Math.floor(now / (w * 1000))
    const key = String(w)
    const cur = state[key]?.b === bucket ? state[key].c : 0
    if (cur + cost > n) {
      const retryAfter = Math.max(1, Math.ceil(((bucket + 1) * w * 1000 - now) / 1000))
      if (!deny || retryAfter > deny.retryAfter) deny = { window: w, limit: n, retryAfter }
    }
    next[key] = { b: bucket, c: cur + cost }
    remaining = Math.min(remaining, n - cur - cost)
  }
  if (deny) {
    if (sticky && cost > 0) await storage.put('w', next)
    return { ok: false, ...deny }
  }
  if (!peek) await storage.put('w', next)
  return { ok: true, remaining: Math.max(0, remaining) }
}

/* ---------------- the spend ledger ---------------- */

const dayKey = (now) => new Date(now).toISOString().slice(0, 10)
const monthKey = (now) => new Date(now).toISOString().slice(0, 7)
const secsToNextDay = (now) => {
  const d = new Date(now); d.setUTCHours(24, 0, 0, 0)
  return Math.ceil((d.getTime() - now) / 1000)
}
const secsToNextMonth = (now) => {
  const d = new Date(now); d.setUTCMonth(d.getUTCMonth() + 1, 1); d.setUTCHours(0, 0, 0, 0)
  return Math.ceil((d.getTime() - now) / 1000)
}

function freshLedger(now) {
  return { day: dayKey(now), daySpent: 0, month: monthKey(now), monthSpent: 0, res: {}, done: {}, seq: 0, killed: false }
}

/*
 * Roll the periods over, and turn expired reservations into spend.
 *
 * AN EXPIRED RESERVATION COUNTS AS SPENT, at its estimate. It expires because
 * the Worker died between the model call and the settle, and in that case
 * the call may well have been billed. Assuming it was is the safe direction.
 */
function normalise(s, now) {
  if (s.day !== dayKey(now)) { s.day = dayKey(now); s.daySpent = 0 }
  if (s.month !== monthKey(now)) { s.month = monthKey(now); s.monthSpent = 0 }
  s.done = s.done ?? {}
  for (const [id, r] of Object.entries(s.res)) {
    if (r.exp <= now) {
      if (r.day === s.day) s.daySpent += r.usd
      if (r.month === s.month) s.monthSpent += r.usd
      delete s.res[id]
      s.done[id] = { usd: r.usd, day: r.day, month: r.month, key: r.key ?? null, t: now, expired: true }
    }
  }
  pruneDone(s, now)
  return s
}

/*
 * SETTLED AND EXPIRED IDS ARE REMEMBERED FOR A DAY (test/140-concurrency).
 *
 * Without this, settle was not idempotent: a settle retried after its
 * response was lost found no reservation, took the "unknown id, the cost
 * still lands" branch, and booked the same call twice. And a settle that
 * arrived after its reservation expired booked the actual cost ON TOP of the
 * estimate the expiry had already counted. Now a repeat settle is a no-op,
 * and a late one replaces the estimate with the actual cost.
 */
const DONE_MS = 24 * 60 * 60 * 1000
const DONE_MAX = 2000
function pruneDone(s, now) {
  const ids = Object.keys(s.done)
  for (const id of ids) if (now - s.done[id].t > DONE_MS) delete s.done[id]
  const left = Object.keys(s.done)
  if (left.length > DONE_MAX) for (const id of left.slice(0, left.length - DONE_MAX)) delete s.done[id]
}

const reservedSum = (s) => Object.values(s.res).reduce((a, r) => a + r.usd, 0)

export async function ledgerReserve(storage, { usd, dailyUsd, monthlyUsd, now = Date.now(), ttlMs = 300000, key = null }) {
  const s = normalise((await storage.get('ledger')) ?? freshLedger(now), now)
  /* Idempotency key: a reserve retried after a lost response gets the same
   * reservation back instead of holding the budget twice. */
  if (key) {
    const open = Object.entries(s.res).find(([, r]) => r.key === key)
    if (open) return { ok: true, id: open[0], replay: true }
    const done = Object.entries(s.done).find(([, r]) => r.key === key)
    if (done) return { ok: true, id: done[0], replay: true }
  }
  const held = reservedSum(s)
  let deny = null
  if (s.killed) deny = { scope: 'kill', retryAfter: 3600 }
  else if (s.daySpent + held + usd > dailyUsd) deny = { scope: 'daily', retryAfter: secsToNextDay(now) }
  else if (s.monthSpent + held + usd > monthlyUsd) deny = { scope: 'monthly', retryAfter: secsToNextMonth(now) }
  if (deny) {
    await storage.put('ledger', s)
    return { ok: false, ...deny }
  }
  const id = `r${++s.seq}`
  s.res[id] = { usd, exp: now + ttlMs, day: s.day, month: s.month, ...(key ? { key: String(key).slice(0, 64) } : {}) }
  await storage.put('ledger', s)
  return { ok: true, id }
}

/** Replace a reservation with what the call actually cost. Unknown id: the
 *  cost still lands (it was spent; the reservation merely expired first). */
export async function ledgerSettle(storage, { id, usd, now = Date.now() }) {
  const s = normalise((await storage.get('ledger')) ?? freshLedger(now), now)
  const r = s.res[id]
  const spent = Number.isFinite(usd) && usd > 0 ? usd : 0
  const done = s.done[id]
  if (!r && done) {
    if (done.expired) {
      /* Late settle: the expiry counted the estimate; swap in the actual. */
      const diff = spent - done.usd
      if (done.day === s.day) s.daySpent = Math.max(0, s.daySpent + diff)
      if (done.month === s.month) s.monthSpent = Math.max(0, s.monthSpent + diff)
      s.done[id] = { ...done, usd: spent, expired: false, t: now }
      await storage.put('ledger', s)
    }
    return { ok: true, daySpent: s.daySpent, monthSpent: s.monthSpent, replay: true }
  }
  if (r) {
    delete s.res[id]
    s.done[id] = { usd: spent, day: r.day, month: r.month, key: r.key ?? null, t: now, expired: false }
  }
  /* A reservation made before midnight settles into the period it was made
   * in, as long as that period is still the current one. */
  if (!r || r.day === s.day) s.daySpent += spent
  if (!r || r.month === s.month) s.monthSpent += spent
  await storage.put('ledger', s)
  return { ok: true, daySpent: s.daySpent, monthSpent: s.monthSpent }
}

export async function ledgerStatus(storage, { now = Date.now(), dailyUsd, monthlyUsd } = {}) {
  const s = normalise((await storage.get('ledger')) ?? freshLedger(now), now)
  return {
    day: s.day, daySpentUsd: s.daySpent, month: s.month, monthSpentUsd: s.monthSpent,
    reservedUsd: reservedSum(s), openReservations: Object.keys(s.res).length,
    killed: s.killed, dailyUsd, monthlyUsd,
  }
}

export async function ledgerKill(storage, { on, now = Date.now() }) {
  const s = normalise((await storage.get('ledger')) ?? freshLedger(now), now)
  s.killed = !!on
  await storage.put('ledger', s)
  return { ok: true, killed: s.killed }
}

/* ---------------- the abuse log ---------------- */

export const LOG_CAP = 5000
const pad = (n) => String(n).padStart(12, '0')

/** Append one event; the oldest falls off past LOG_CAP. Daily counts by type
 *  are kept separately so a summary survives the ring rolling over. */
export async function logAppend(storage, { event, now = Date.now() }) {
  /* One transaction when the storage has them (a Durable Object does), so a
   * crash between the writes cannot leave seq bumped with no event, or an
   * event with no count (test/140-concurrency). */
  const run = typeof storage.transaction === 'function' ? (fn) => storage.transaction(fn) : (fn) => fn(storage)
  return run(async (tx) => {
    const seq = ((await tx.get('seq')) ?? 0) + 1
    const e = { seq, t: now, ...event }
    const ck = `c:${dayKey(now)}`
    const counts = (await tx.get(ck)) ?? {}
    counts[e.type] = (counts[e.type] ?? 0) + 1
    await tx.put('seq', seq)
    await tx.put(`e:${pad(seq)}`, e)
    await tx.put(ck, counts)
    if (seq > LOG_CAP) await tx.delete(`e:${pad(seq - LOG_CAP)}`)
    return { ok: true, seq }
  })
}

export async function logRead(storage, { limit = 100, type, since = 0, now = Date.now() } = {}) {
  const lim = Math.min(Math.max(1, Number(limit) || 100), 1000)
  const all = await storage.list({ prefix: 'e:', reverse: true, limit: type ? LOG_CAP : lim })
  const events = []
  for (const e of all.values()) {
    if (e.t < since) continue
    if (type && e.type !== type) continue
    events.push(e)
    if (events.length >= lim) break
  }
  const today = (await storage.get(`c:${dayKey(now)}`)) ?? {}
  return { events, today }
}
