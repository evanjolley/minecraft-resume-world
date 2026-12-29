/*
 * THE WORKER'S ENTRY POINT. Routing and Durable Object classes, nothing else.
 *
 * WHY THIS FILE EXISTS, AND WHY wrangler.toml POINTS HERE AND NOT AT index.js.
 * workerd treats EVERY named export of the main module as an entrypoint and
 * refuses to start if one is not a function, a class or a handler object.
 * worker/index.js exports `PROMPT_IS_STUB` (a boolean) and `CAPS` for its
 * spec, so with index.js as `main` the runtime died at startup:
 *
 *   Uncaught TypeError: Incorrect type for map entry 'PROMPT_IS_STUB':
 *   the provided value is not of type 'function or ExportedHandler'.
 *
 * `wrangler deploy --dry-run` bundles without starting the runtime, so it
 * never saw it; `wrangler dev` does. Keeping the entry module to a default
 * export and the Durable Object classes means index.js and worker/agent/ can
 * export whatever their tests need.
 *
 * Other routes (accounts, world persistence) belong here too: one line each.
 */
import legacy from './index.js'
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
    return legacy.fetch(request, env, ctx)
  },
  /* The daily cron in wrangler.toml: rows past 365 days are deleted. */
  async scheduled(event, env, ctx) {
    ctx.waitUntil(prune(env).then((r) => console.log(JSON.stringify({ evt: 'messages_prune', ...r }))))
  },
}
