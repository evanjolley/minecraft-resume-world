/*
 * EVERY GUARD KNOB, READ FROM env IN ONE PLACE.
 *
 * Numbers are Worker vars (wrangler.toml [vars] or the dashboard), so a cap
 * changes without a deploy of code. Anything unparseable falls back to the
 * default rather than to "unlimited": a typo in a var must never open a door.
 *
 * Windows are { w: seconds, n: requests }. Every layer can have several, and a
 * request must fit in all of them.
 */

const DEFAULT_LIMITS = {
  /* One chat ticket (one tab, one Turnstile pass). */
  session: [{ w: 60, n: 12 }, { w: 3600, n: 120 }],
  /* One visitor id, across tabs and tickets. */
  visitor: [{ w: 60, n: 15 }, { w: 86400, n: 300 }],
  /* One /24 (IPv4) or /56 (IPv6). Loose on purpose: an office or a campus
   * shares one, so this is the backstop for id-rotation, not the main gate. */
  ipRange: [{ w: 60, n: 40 }, { w: 86400, n: 1500 }],
  /* Ticket minting per IP range. Each ticket needs a Turnstile pass, so this
   * mostly stops a solver farm from minting thousands of fresh sessions. */
  ticketMint: [{ w: 600, n: 20 }, { w: 86400, n: 200 }],
  /* Inputs the injection classifier flagged, per visitor per day. Past this
   * he stops engaging for the day. */
  attack: [{ w: 86400, n: 12 }],
  /* Public agent API, with a key. Per-key overrides live in API_KEYS. */
  apiKey: [{ w: 60, n: 20 }, { w: 86400, n: 1000 }],
  /* Public agent API, no key: per IP range, then across everyone. */
  apiAnon: [{ w: 60, n: 3 }, { w: 86400, n: 30 }],
  apiAnonGlobal: [{ w: 86400, n: 500 }],
  /* AI Evan's goal planner (/api/evan/goal), which the browser calls every
   * few seconds while a visitor is near him. Looser per minute than chat,
   * because the calls are frequent and tiny; the dollars are capped
   * separately and much lower (goalDailyUsd below). */
  goalVisitor: [{ w: 60, n: 30 }, { w: 86400, n: 3000 }],
  goalIpRange: [{ w: 60, n: 90 }, { w: 86400, n: 15000 }],
  /* /bug reports (worker/guard/bug.js). A person filing bugs files a few;
   * anything past this is a script. */
  bugVisitor: [{ w: 600, n: 5 }, { w: 86400, n: 20 }],
  bugIpRange: [{ w: 3600, n: 30 }, { w: 86400, n: 100 }],
}

const HARD_CAPS = {
  /* Raw request body, checked before JSON.parse touches it. */
  maxBodyBytes: 16 * 1024,
  /* One visitor message. Matches worker/agent/route.js ROUTE_CAPS. */
  maxUserChars: 1000,
  /* Output ceiling the meter assumes when reserving. upstream.js sends 800;
   * reserving against a larger number only makes the estimate safer. */
  maxOutputTokens: 1024,
  /* Tool results the browser may post in one request. */
  maxToolResults: 8,
  /* How long a reservation lives if the Worker dies before settling it. */
  reservationTtlMs: 5 * 60 * 1000,
}

const truthy = (v) => ['1', 'true', 'on', 'yes'].includes(String(v ?? '').trim().toLowerCase())

function parseJson(s) {
  if (!s) return null
  try { return typeof s === 'string' ? JSON.parse(s) : s } catch { return null }
}

function validWindows(ws) {
  return Array.isArray(ws) && ws.length > 0 && ws.every((x) =>
    x && Number.isFinite(x.w) && x.w > 0 && Number.isFinite(x.n) && x.n >= 0)
}

export function guardConfig(env = {}) {
  const num = (k, d) => {
    const raw = env[k]
    if (raw === undefined || raw === null || raw === '') return d
    const v = Number(raw)
    return Number.isFinite(v) && v >= 0 ? v : d
  }
  const overrides = parseJson(env.GUARD_LIMITS_JSON) ?? {}
  const limits = { ...DEFAULT_LIMITS }
  for (const [k, v] of Object.entries(overrides)) if (k in limits && validWindows(v)) limits[k] = v

  const turnstileSecret = typeof env.TURNSTILE_SECRET === 'string' ? env.TURNSTILE_SECRET : ''
  return {
    killSwitch: truthy(env.AI_KILL_SWITCH),
    dailyUsd: num('AI_DAILY_BUDGET_USD', 5),
    monthlyUsd: num('AI_MONTHLY_BUDGET_USD', 60),
    /* The goal planner's own caps, inside the global ones: a goal call must
     * fit both. Strictly lower so walking around can never eat the chat budget. */
    goalDailyUsd: Math.min(num('AI_GOAL_DAILY_BUDGET_USD', 0.5), num('AI_DAILY_BUDGET_USD', 5)),
    goalMonthlyUsd: Math.min(num('AI_GOAL_MONTHLY_BUDGET_USD', 5), num('AI_MONTHLY_BUDGET_USD', 60)),
    turnstileSecret,
    turnstileSiteKey: typeof env.TURNSTILE_SITE_KEY === 'string' ? env.TURNSTILE_SITE_KEY : '',
    /* A Turnstile secret means tickets are required, unless explicitly
     * switched off. Without one they can still be forced on (tests). */
    requireTicket: turnstileSecret ? env.GUARD_REQUIRE_TICKET !== '0' : truthy(env.GUARD_REQUIRE_TICKET),
    turnstileHostnames: String(env.TURNSTILE_HOSTNAMES ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    ticketTtlMs: num('GUARD_TICKET_TTL_S', 30 * 60) * 1000,
    apiAnon: env.API_ANON !== 'off',
    limits,
    caps: HARD_CAPS,
  }
}
