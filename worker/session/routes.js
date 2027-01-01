import { handleSession, json } from './session.js'
import { handleForget } from './forget.js'

const ROUTES = {
  '/api/session': { POST: handleSession },
  '/api/forget': { POST: handleForget },
  // The pre-cut path, so a page loaded before the cut deploy can still forget.
  '/api/account/forget': { POST: handleForget },
}

// The site's own origins, so the move to the apex needs no change here.
const SITE_ORIGINS = new Set(['https://world.evanjolley.com', 'https://evanjolley.com'])

export function requestOriginOk(request, origin) {
  return !origin || origin === new URL(request.url).origin || SITE_ORIGINS.has(origin)
}

export async function routeSession(request, env) {
  const url = new URL(request.url)
  const route = ROUTES[url.pathname]
  if (!route) return null
  const handler = route[request.method]
  if (!handler) return json({ error: `${Object.keys(route).join(' or ')} only` }, 405)

  // Same-origin check, a second lock after SameSite=Strict. No Origin (curl, tests) passes, since it cannot carry a
  // victim's cookie.
  if (!requestOriginOk(request, request.headers.get('origin'))) return json({ error: 'cross-origin' }, 403)

  try {
    return await handler(request, env)
  } catch (e) {
    console.error('session route', url.pathname, e?.stack ?? e)
    return json({ error: 'internal error' }, 500)
  }
}
