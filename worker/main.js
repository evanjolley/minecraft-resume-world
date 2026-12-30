/*
 * THE WORKER'S ENTRY POINT. Routing and Durable Object classes, nothing else.
 *
 * workerd treats EVERY named export of the main module as an entrypoint and
 * refuses to start if one is not a function, a class or a handler object, so
 * this module exports only the default handler and the Durable Object
 * classes. Helpers and constants live in the modules below.
 *
 * Other routes (accounts, world persistence) belong here too: one line each.
 */
// Security, limits, spend caps and the public agent API (worker/guard).
import { routeGuard } from './guard/router.js'
// /api/evan/goal (worker/agent/goals.js) is routed there too, behind the
// ticket, its own limits and a nested goal budget (worker/guard/goal.js).
// Sessions, passkeys, nicknames and saved worlds (worker/account, worker/world).
import { routeAccount } from './account/routes.js'
// The messages database's retention (worker/store/messages.js).
import { prune } from './store/messages.js'
// Evan-only vanilla assets under /v/ and their unlock link (worker/dev/vanilla.js).
import { routeDev } from './dev/vanilla.js'

export { VisitorMemory } from './agent/visitorMemory.js'
export { Visitor } from './world/visitor.js'
export { GuardCounter, SpendLedger, AbuseLog } from './guard/objects.js'

export default {
  async fetch(request, env, ctx) {
    const dev = await routeDev(request, env, ctx)
    if (dev) return dev
    /* The guard first: /api/evan, /api/v1/*, /api/guard/*, /api/admin/*,
     * and /api/agent (closed). Every path that can spend money is behind it. */
    const guarded = await routeGuard(request, env, ctx)
    if (guarded) return guarded
    const account = await routeAccount(request, env)
    if (account) return account
    /* Everything else is the static site. `run_worker_first` in wrangler.toml
     * keeps this handler off the hot path for assets. */
    if (env.ASSETS) return env.ASSETS.fetch(request)
    return new Response('Not found', { status: 404 })
  },
  /* The daily cron in wrangler.toml: rows past 365 days are deleted. */
  async scheduled(event, env, ctx) {
    ctx.waitUntil(prune(env).then((r) => console.log(JSON.stringify({ evt: 'messages_prune', ...r }))))
  },
}
