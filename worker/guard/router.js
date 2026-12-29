import { guardedEvan } from './evan.js'
import { guardedGoal } from './goal.js'
import { handleApi } from './api.js'
import { handleAdmin } from './admin.js'
import { guardClientConfig, handleTicket } from './ticketRoute.js'
import { handleBug } from './bug.js'
import { logEvent } from './abuse.js'
import { say, json } from './http.js'

/*
 * EVERY ROUTE THE GUARD OWNS (including /api/bug, worker/guard/bug.js). worker/main.js calls this first:
 *
 *   const guarded = await routeGuard(request, env, ctx); if (guarded) return guarded
 *
 * Returns null for paths it does not own. NOTHING HERE RETURNS A 500: an
 * exception becomes a 503 with a sentence (chat) or a typed error (API), and
 * a guard_error event, so the visitor sees Evan step away rather than a
 * broken page.
 */
export async function routeGuard(request, env, ctx, deps = {}) {
  const { pathname } = new URL(request.url)
  try {
    if (pathname === '/api/evan') return await guardedEvan(request, env, ctx, deps)
    if (pathname === '/api/evan/goal') return await guardedGoal(request, env, ctx, deps)
    if (pathname === '/api/v1' || pathname.startsWith('/api/v1/')) return await handleApi(request, env, ctx, deps)
    if (pathname === '/api/guard/config') return guardClientConfig(request, env)
    if (pathname === '/api/guard/ticket') return await handleTicket(request, env, ctx, deps)
    if (pathname === '/api/bug') return await handleBug(request, env, ctx)
    if (pathname.startsWith('/api/admin/')) return await handleAdmin(request, env)
    /* The stateless predecessor of /api/evan. Nothing calls it, and it would
     * be an unmetered path to the model, so it is closed. */
    if (pathname === '/api/agent') return json({ error: 'gone; use /api/evan' }, 410)
  } catch (e) {
    console.error('guard', pathname, e?.stack ?? e)
    logEvent(env, ctx, { type: 'guard_error', what: String(e?.message ?? e).slice(0, 120), path: pathname })
    if (pathname === '/api/evan/goal') return json({ error: 'unavailable', fallback: 'local' }, 503, { 'retry-after': '30' })
    if (pathname.startsWith('/api/v1')) {
      return new Response(JSON.stringify({ error: { type: 'unavailable', message: 'Temporarily unavailable.', retry_after: 30 } }), {
        status: 503, headers: { 'content-type': 'application/json', 'retry-after': '30', 'access-control-allow-origin': '*' },
      })
    }
    return say('Something went sideways in my head. Give me a second and try again?', 503, {}, { 'retry-after': '30' })
  }
  return null
}
