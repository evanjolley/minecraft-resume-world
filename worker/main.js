// workerd treats every named export of the main module as an entrypoint, so export only the handler and DO classes.
import { routeGuard } from './guard/router.js'
import { routeSession } from './session/routes.js'
import { prune } from './store/messages.js'
import { pruneVisits } from './store/visits.js'
import { routeDev } from './dev/vanilla.js'

export { VisitorMemory } from './agent/visitorMemory.js'
export { Visitor } from './world/visitor.js'
export { GuardCounter, SpendLedger, AbuseLog } from './guard/objects.js'

// Visit counts keep 90 days (worker/store/visits.js), on the same daily cron as the message log.
// Never rejects, so a missing table (migration 0002 not applied yet) cannot fail the cron.
async function pruneAndLog(env) {
  try {
    const r = await pruneVisits(env)
    console.log(JSON.stringify({ evt: 'visits_prune', ...r }))
  } catch (error) {
    console.error(JSON.stringify({ evt: 'visits_prune_error', error: String(error?.message ?? error).slice(0, 200) }))
  }
}

export default {
  async fetch(request, env, ctx) {
    const dev = await routeDev(request, env, ctx)
    if (dev) return dev
    // The guard first: every path that can spend money is behind it.
    const guarded = await routeGuard(request, env, ctx)
    if (guarded) return guarded
    const session = await routeSession(request, env)
    if (session) return session
    if (env.ASSETS) return env.ASSETS.fetch(request)
    return new Response('Not found', { status: 404 })
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(prune(env).then((r) => console.log(JSON.stringify({ evt: 'messages_prune', ...r }))))
    ctx.waitUntil(pruneAndLog(env))
  },
}
