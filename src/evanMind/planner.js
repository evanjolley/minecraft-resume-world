import { validateGoal } from './goalMenu.js'

// Goal layer: localPlan (rules, also the fallback) and remotePlanner (/api/evan/goal, worker/agent/goals.js).
// shouldThink skips calls while the summary's coarse signature is unchanged.

export const THINK_EVERY_MS = 5000
const MAX_QUIET_MS = 25_000

export function signature(s) {
  const band = (d) => (d < 3 ? 'close' : d < 8 ? 'near' : d < 20 ? 'mid' : 'far')
  const idle = s.player.idleS > 20 ? 'idle' : s.player.idleS > 6 ? 'still' : 'moving'
  return [
    s.player.poi ?? '-', band(s.player.dist), idle, s.recentChat.at(-1) ?? '',
    s.events.join(','), s.goal?.goal ?? '-', s.goal?.status ?? '-',
  ].join('|')
}

/* Goals he commits to: only the visitor speaking or vanishing interrupts them. */
const COMMITTED = new Set(['guide_to', 'lead_tour_step', 'teleport_with_player', 'inspect', 'emote', 'react'])
const INTERRUPTS = new Set(['player_spoke', 'player_teleported'])

export function shouldThink({ now, lastAt, lastSig, sig, events, goalStatus, goal = null }) {
  if (goalStatus === 'running' && COMMITTED.has(goal)) return events.some((e) => INTERRUPTS.has(e))
  if (events.length) return true
  if (goalStatus === 'done' || goalStatus === 'failed') return true
  if (now - lastAt < THINK_EVERY_MS) return false
  if (sig !== lastSig) return true
  return now - lastAt >= MAX_QUIET_MS
}

function poiMentioned(text, pois) {
  const t = String(text ?? '').toLowerCase()
  if (!t) return null
  for (const p of pois) {
    const words = [p.id, p.label, ...(p.aliases ?? [])].filter(Boolean).map((w) => String(w).toLowerCase())
    if (words.some((w) => w.length > 2 && t.includes(w))) return p.id
  }
  return null
}

/**
 * Rule-based planner. Refuses follow_loosely three times running.
 * @param {object} s summary from summarize() in index.js
 * @param {() => number} [random]
 */
export function localPlan(s, random = Math.random) {
  const ev = new Set(s.events)
  const recent = s.history ?? []
  const pois = s.pois ?? []
  const mentioned = ev.has('player_spoke') ? poiMentioned(s.recentChat.at(-1), pois) : null

  if (ev.has('player_teleported') && s.player.dist > 24) {
    return { goal: 'teleport_with_player', args: {}, reason: 'visitor jumped away' }
  }
  if (mentioned && mentioned !== s.player.poi) {
    return { goal: 'guide_to', args: { poi: mentioned }, reason: 'they asked about it' }
  }
  if (ev.has('player_spoke')) {
    return { goal: 'wait', args: {}, reason: 'they are talking to me' }
  }
  if (ev.has('player_arrived')) {
    return s.player.poi
      ? { goal: 'inspect', args: { poi: s.player.poi }, reason: 'show them the build' }
      : { goal: 'react', args: { event: 'arrived' }, reason: 'they arrived' }
  }
  if (ev.has('first_meeting')) return { goal: 'emote', args: { emote: 'wave' }, reason: 'hello' }
  if (s.player.dist > 28) return { goal: 'follow_loosely', args: {}, reason: 'catch up' }
  if (ev.has('player_too_close')) return { goal: 'give_space', args: {}, reason: 'personal space' }

  const followedTwice = recent.slice(-2).every((g) => g === 'follow_loosely') && recent.length >= 2
  if (s.player.idleS > 8) {
    return random() < 0.5
      ? { goal: 'inspect', args: { poi: s.player.poi ?? s.evan.poi ?? undefined }, reason: 'something to look at' }
      : { goal: 'wander_near', args: { poi: s.player.poi ?? undefined }, reason: 'pottering' }
  }
  if (s.player.dist > 12 && !followedTwice) return { goal: 'follow_loosely', args: {}, reason: 'keep in sight' }
  if (s.player.dist < 4) return { goal: 'give_space', args: {}, reason: 'let them explore' }
  return random() < 0.6
    ? { goal: 'wander_near', args: { poi: s.player.poi ?? undefined }, reason: 'nearby, doing my own thing' }
    : { goal: 'inspect', args: { poi: s.player.poi ?? undefined }, reason: 'looking at the build' }
}

// Resolves to a validated goal or null (caller falls back to localPlan). Never throws.
export function remotePlanner({
  url = '/api/evan/goal', fetch: f = globalThis.fetch, timeoutMs = 4000, clock = () => Date.now(),
  visitorId = null, headers = () => ({}),
} = {}) {
  let backoffUntil = 0
  let failures = 0
  let heldAt401 = null
  // Chat minted a ticket since the 401, so retry before the backoff ends.
  const ticketArrived = () => heldAt401 !== null && JSON.stringify(headers() ?? {}) !== heldAt401
  return {
    get available() { return clock() >= backoffUntil || ticketArrived() },
    async plan(summary) {
      if (clock() < backoffUntil && !ticketArrived()) return null
      const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null
      const timer = setTimeout(() => ctl?.abort(), timeoutMs)
      try {
        // worker/guard/goal.js wants the same visitor and chat ticket as /api/evan.
        const h = headers() ?? {}
        const res = await f(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...h },
          body: JSON.stringify({ summary, ...(visitorId ? { visitorId: visitorId() } : {}) }),
          signal: ctl?.signal,
        })
        heldAt401 = res.status === 401 ? JSON.stringify(h) : null
        if (!res.ok) {
          failures++
          const retry = Number(res.headers?.get?.('retry-after')) || 0
          backoffUntil = clock() + Math.max(retry * 1000, Math.min(120_000, 5000 * 2 ** failures))
          return null
        }
        const j = await res.json()
        failures = 0
        backoffUntil = 0
        return validateGoal(j, { poiIds: (summary.pois ?? []).map((p) => p.id) })
      } catch {
        heldAt401 = null
        failures++
        backoffUntil = clock() + Math.min(120_000, 5000 * 2 ** failures)
        return null
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
