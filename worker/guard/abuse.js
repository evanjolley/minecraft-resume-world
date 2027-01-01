import { rpc } from './objects.js'

// Abuse events go to console.log (Workers Logs) and the AbuseLog DO under waitUntil. Never logged: visitor text,
// model text, or a full IP address (range only).
export function logEvent(env, ctx, event) {
  const e = { ...event }
  for (const k of Object.keys(e)) if (typeof e[k] === 'string') e[k] = e[k].slice(0, 200)
  try { console.log(JSON.stringify({ guard_event: e })) } catch { /* never throw from logging */ }
  if (!env?.ABUSE_LOG) return
  const p = rpc(env.ABUSE_LOG, 'global', 'append', { event: e }).catch(() => {})
  if (ctx?.waitUntil) ctx.waitUntil(p)
  return p
}
