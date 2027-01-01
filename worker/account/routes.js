import { handleSession, handleLogout, json } from './session.js'
import { registerOptions, registerVerify, loginOptions, loginVerify } from './passkey.js'
import { handleProfile } from './profile.js'
import { handleWorld } from '../world/sync.js'
import { handleForget } from './forget.js'
import { handleAdopt } from './adopt.js'
import { requestOriginOk } from './rp.js'

const ROUTES = {
  '/api/session': { POST: handleSession },
  '/api/session/logout': { POST: handleLogout },
  '/api/account/forget': { POST: handleForget },
  '/api/account/memory/adopt': { POST: handleAdopt },
  '/api/profile': { GET: handleProfile, PUT: handleProfile },
  '/api/world': { GET: handleWorld, PUT: handleWorld },
  '/api/auth/passkey/register/options': { POST: registerOptions },
  '/api/auth/passkey/register/verify': { POST: registerVerify },
  '/api/auth/passkey/login/options': { POST: loginOptions },
  '/api/auth/passkey/login/verify': { POST: loginVerify },
}

export async function routeAccount(request, env) {
  const url = new URL(request.url)
  const route = ROUTES[url.pathname]
  if (!route) return null
  const handler = route[request.method]
  if (!handler) return json({ error: `${Object.keys(route).join(' or ')} only` }, 405)

  // Same-origin check for state changes, a second lock after SameSite=Strict. No Origin (curl, tests) passes, since
  // it cannot carry a victim's cookie.
  if (request.method !== 'GET') {
    if (!requestOriginOk(request, env, request.headers.get('origin'))) {
      return json({ error: 'cross-origin' }, 403)
    }
  }

  try {
    return await handler(request, env)
  } catch (e) {
    console.error('account route', url.pathname, e?.stack ?? e)
    return json({ error: 'internal error' }, 500)
  }
}
