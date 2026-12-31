// Chat tickets, browser half (server: worker/guard/ticket.js). A Turnstile challenge is exchanged for a
// 30 minute ticket. The site key is public. No Turnstile configured means no header and no script.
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

// Called when chat opens so minting overlaps typing. Shares the single in-flight mint.
export function warmTicket(visitorId, f = globalThis.fetch) {
  ticketHeaders(visitorId, f).catch(() => {})
}

export function warmTicketConfig(f = globalThis.fetch) {
  loadConfig(f).catch(() => {})
}

export function dropTicket() { ticket = null }

// Never mints: the planner must not pop a challenge for a silent visitor.
export function heldTicketHeaders() {
  return ticket && ticket.exp - Date.now() > 60_000 ? { 'x-evan-ticket': ticket.ticket } : {}
}
