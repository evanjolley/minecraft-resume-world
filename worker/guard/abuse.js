import { rpc } from './objects.js'

/*
 * STRUCTURED ABUSE EVENTS.
 *
 * Every event goes two places:
 *   1. console.log as one JSON line tagged "guard_event". wrangler.toml has
 *      observability on, so these are searchable in Workers Logs for free.
 *   2. The AbuseLog Durable Object, when bound, which is what
 *      GET /api/admin/abuse reads. Written in ctx.waitUntil so logging never
 *      adds latency to the visitor's reply.
 *
 * WHAT IS NEVER LOGGED: what the visitor typed, or what the model said. An
 * event carries the kind of thing that happened, which layer, a key, the IP
 * RANGE (never the address) and short tags. Storing visitor words is a
 * storage decision, and this file is not where to make it by accident.
 *
 * Types: limit, budget, kill, ticket_fail, turnstile_fail, output_blocked,
 * attack_input, api_auth_fail, guard_error.
 */
export function logEvent(env, ctx, event) {
  const e = { ...event }
  for (const k of Object.keys(e)) if (typeof e[k] === 'string') e[k] = e[k].slice(0, 200)
  try { console.log(JSON.stringify({ guard_event: e })) } catch { /* never throw from logging */ }
  if (!env?.ABUSE_LOG) return
  const p = rpc(env.ABUSE_LOG, 'global', 'append', { event: e }).catch(() => {})
  if (ctx?.waitUntil) ctx.waitUntil(p)
  return p
}
