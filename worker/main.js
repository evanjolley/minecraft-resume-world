// workerd treats every named export of the main module as an entrypoint, so export only the handler and DO classes.
import { routeGuard } from './guard/router.js'
import { routeAccount } from './account/routes.js'
import { prune } from './store/messages.js'
import { routeDev } from './dev/vanilla.js'

export { VisitorMemory } from './agent/visitorMemory.js'
export { Visitor } from './world/visitor.js'
export { GuardCounter, SpendLedger, AbuseLog } from './guard/objects.js'

export default {
  async fetch(request, env, ctx) {
    const dev = await routeDev(request, env, ctx)
    if (dev) return dev
    // The guard first: every path that can spend money is behind it.
    const guarded = await routeGuard(request, env, ctx)
    if (guarded) return guarded
    const account = await routeAccount(request, env)
    if (account) return account
    if (env.ASSETS) return env.ASSETS.fetch(request)
    return new Response('Not found', { status: 404 })
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(prune(env).then((r) => console.log(JSON.stringify({ evt: 'messages_prune', ...r }))))
  },
}
