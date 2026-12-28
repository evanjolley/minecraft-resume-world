/*
 * CHAT TICKETS, browser half. See worker/guard/ticket.js for the server half.
 *
 * Before AI Evan spends money on a visitor, the Worker wants proof this is a
 * browser: an invisible Cloudflare Turnstile challenge, exchanged at
 * POST /api/guard/ticket for a 30 minute ticket bound to the visitor id. This
 * module gets one lazily (only when the visitor first talks to him), caches
 * it, and refreshes it when the Worker says it is missing or expired.
 *
 * Nothing secret lives here. The site key is public by design; the Turnstile
 * secret and the HMAC key never leave the Worker.
 *
 * When the deploy has no Turnstile configured (or there is no Worker at all,
 * as under `npm run dev`), /api/guard/config says so or 404s, and this module
 * adds no header and loads no script.
 */
const SCRIPT = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'

let config = null
let ticket = null
let pending = null

async function loadConfig(f) {
  if (config) return config
  try {
    const res = await f('/api/guard/config')
    config = res.ok ? (await res.json()).turnstile ?? {} : {}
  } catch {
    config = {}
  }
  return config
}

function loadScript() {
  if (globalThis.turnstile) return Promise.resolve(globalThis.turnstile)
  return new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = SCRIPT
    s.async = true
    s.onload = () => resolve(globalThis.turnstile)
    s.onerror = () => reject(new Error('turnstile script'))
    document.head.appendChild(s)
  })
}

async function solve(siteKey, action) {
  const ts = await loadScript()
  const box = document.createElement('div')
  box.style.cssText = 'position:fixed;bottom:0;right:0;z-index:2147483647'
  document.body.appendChild(box)
  try {
    return await new Promise((resolve, reject) => {
      ts.render(box, {
        sitekey: siteKey, action,
        callback: resolve,
        'error-callback': () => reject(new Error('turnstile failed')),
        'timeout-callback': () => reject(new Error('turnstile timeout')),
      })
    })
  } finally {
    box.remove()
  }
}

/** Headers to add to a /api/evan turn: {} when tickets are not in use. */
export async function ticketHeaders(visitorId, f = globalThis.fetch) {
  const cfg = await loadConfig(f)
  if (!cfg.required || !cfg.siteKey) return {}
  if (ticket && ticket.exp - Date.now() > 60_000) return { 'x-evan-ticket': ticket.ticket }
  pending ??= (async () => {
    const token = await solve(cfg.siteKey, cfg.action ?? 'evan')
    const res = await f('/api/guard/ticket', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ visitorId, turnstileToken: token }),
    })
    if (!res.ok) throw new Error(`ticket ${res.status}`)
    ticket = await res.json()
  })().finally(() => { pending = null })
  try { await pending } catch { return {} }
  return ticket ? { 'x-evan-ticket': ticket.ticket } : {}
}

/**
 * Start minting a ticket before the visitor sends anything: called when the
 * chat box opens, so the config fetch, the Turnstile script, the challenge and
 * the ticket POST run while they type instead of in series in front of their
 * first turn. Same cache and same single in-flight mint as ticketHeaders, so a
 * send that lands mid-mint waits on this one rather than starting a second.
 * Errors are swallowed: the send path tries again and has the 401 retry.
 */
export function warmTicket(visitorId, f = globalThis.fetch) {
  ticketHeaders(visitorId, f).catch(() => {})
}

/** Fetch only /api/guard/config, on boot idle: one GET, no challenge. */
export function warmTicketConfig(f = globalThis.fetch) {
  loadConfig(f).catch(() => {})
}

/** The Worker said the ticket is missing or stale: drop it so the next call mints one. */
export function dropTicket() { ticket = null }

/**
 * The ticket chat already holds, never a new one: for the goal planner
 * (src/evanMind/planner.js), which runs every few seconds on its own and must
 * not pop a challenge for a visitor who has not said anything. {} when there
 * is no live ticket, and the guard's 401 then sends the planner to its local
 * rules until chat has minted one.
 */
export function heldTicketHeaders() {
  return ticket && ticket.exp - Date.now() > 60_000 ? { 'x-evan-ticket': ticket.ticket } : {}
}
