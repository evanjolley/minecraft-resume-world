// Every guard knob, read from env. Unparseable values fall back to the default, never to unlimited.
// Windows are { w: seconds, n: requests }; a request must fit all of them.

const DEFAULT_LIMITS = {
  session: [{ w: 60, n: 12 }, { w: 3600, n: 120 }],
  visitor: [{ w: 60, n: 15 }, { w: 86400, n: 300 }],
  // Loose on purpose: offices share a range. Backstop for id rotation.
  ipRange: [{ w: 60, n: 40 }, { w: 86400, n: 1500 }],
  // Ticket minting per IP range, to stop a solver farm minting sessions.
  ticketMint: [{ w: 600, n: 20 }, { w: 86400, n: 200 }],
  attack: [{ w: 86400, n: 12 }],
  apiKey: [{ w: 60, n: 20 }, { w: 86400, n: 1000 }],
  apiAnon: [{ w: 60, n: 3 }, { w: 86400, n: 30 }],
  apiAnonGlobal: [{ w: 86400, n: 500 }],
  // Goal planner is called every few seconds near Evan; dollars are capped separately (goalDailyUsd).
  goalVisitor: [{ w: 60, n: 30 }, { w: 86400, n: 3000 }],
  goalIpRange: [{ w: 60, n: 90 }, { w: 86400, n: 15000 }],
  bugVisitor: [{ w: 600, n: 5 }, { w: 86400, n: 20 }],
  bugIpRange: [{ w: 3600, n: 30 }, { w: 86400, n: 100 }],
  // Visit counts (worker/guard/visit.js): a load is one post plus one per new event (entered, Evan, each POI).
  visitVisitor: [{ w: 600, n: 60 }, { w: 86400, n: 400 }],
  visitIpRange: [{ w: 3600, n: 600 }, { w: 86400, n: 5000 }],
}

const HARD_CAPS = {
  maxBodyBytes: 16 * 1024,
  // Matches worker/agent/route.js ROUTE_CAPS.
  maxUserChars: 1000,
  // upstream.js sends 800; reserving against more is safer.
  maxOutputTokens: 1024,
  maxToolResults: 8,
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
    // Strictly below the chat caps so walking around can never eat the chat budget.
    goalDailyUsd: Math.min(num('AI_GOAL_DAILY_BUDGET_USD', 0.5), num('AI_DAILY_BUDGET_USD', 5)),
    goalMonthlyUsd: Math.min(num('AI_GOAL_MONTHLY_BUDGET_USD', 5), num('AI_MONTHLY_BUDGET_USD', 60)),
    turnstileSecret,
    turnstileSiteKey: typeof env.TURNSTILE_SITE_KEY === 'string' ? env.TURNSTILE_SITE_KEY : '',
    requireTicket: turnstileSecret ? env.GUARD_REQUIRE_TICKET !== '0' : truthy(env.GUARD_REQUIRE_TICKET),
    turnstileHostnames: String(env.TURNSTILE_HOSTNAMES ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    ticketTtlMs: num('GUARD_TICKET_TTL_S', 30 * 60) * 1000,
    apiAnon: env.API_ANON !== 'off',
    limits,
    caps: HARD_CAPS,
  }
}
