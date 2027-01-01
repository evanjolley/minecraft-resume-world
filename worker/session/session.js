import { sign, verify, secretConfigured } from './token.js'
import { randomB64url } from './b64.js'

// getVisitor(request, env) -> null or { id, exp }. A signed guest identity: `id` is an opaque key for AI Evan's memory of
// this browser; never show it to the visitor or the model. Read from the Bearer header, then the HttpOnly world_session
// cookie. Null without SESSION_SECRET means anonymous, never a 500. Logins were cut on 2026-12-31 (docs/CUT-FEATURES.md):
// a leftover account token (`a: 1`) reads as no session, so that browser is handed a fresh guest.

const COOKIE = 'world_session'
const GUEST_TTL = 365 * 24 * 60 * 60 * 1000

// 128 random bits, short enough for a DO name.
export const newVisitorId = () => `v_${randomB64url(16)}`
export const isVisitorId = (s) => typeof s === 'string' && /^v_[A-Za-z0-9_-]{22}$/.test(s)

function readToken(request) {
  const auth = request.headers.get('authorization')
  if (auth?.startsWith('Bearer ')) return auth.slice(7).trim()
  const cookie = request.headers.get('cookie')
  if (!cookie) return null
  for (const part of cookie.split(';')) {
    const [k, ...v] = part.trim().split('=')
    if (k === COOKIE) return v.join('=')
  }
  return null
}

// Memoised per Request, since the guard and the route both ask.
const seen = new WeakMap()

/**
 * @returns {Promise<null | { id: string, exp: number }>}
 */
export function getVisitor(request, env) {
  if (!secretConfigured(env)) return Promise.resolve(null)
  const memo = request && typeof request === 'object'
  if (memo && seen.has(request)) return seen.get(request)
  const token = readToken(request)
  const p = token ? visitorFromToken(token, env) : Promise.resolve(null)
  if (memo) seen.set(request, p)
  return p
}

export async function visitorFromToken(token, env) {
  if (!secretConfigured(env) || typeof token !== 'string') return null
  const claims = await verify(token, env.SESSION_SECRET, { purpose: 'session' })
  if (!claims || !isVisitorId(claims.v) || claims.a === 1) return null
  return { id: claims.v, exp: claims.exp }
}

// The signed session wins. Without one, only a browser-minted body id is accepted; `v_` ids are server-minted and need a token.
export async function requestVisitorId(request, env, bodyId) {
  const session = await getVisitor(request, env)
  if (session) return { id: session.id, session }
  return { id: bodyVisitorId(env, bodyId), session: null }
}

export function bodyVisitorId(env, bodyId) {
  const id = String(bodyId ?? '')
  if (!/^[A-Za-z0-9_-]{22,64}$/.test(id)) return null
  if (secretConfigured(env) && /^v_/.test(id)) return null
  return id
}

export const issueSession = (env, id) =>
  sign({ v: id }, env.SESSION_SECRET, { purpose: 'session', ttlMs: GUEST_TTL })

// Secure works on http://localhost, which browsers treat as a secure context.
const sessionCookie = (token) =>
  `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${Math.floor(GUEST_TTL / 1000)}`

export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
})

export async function sessionResponse(env, id, extra = {}) {
  const token = await issueSession(env, id)
  return json({ visitor: id, token, ...extra }, 200, { 'set-cookie': sessionCookie(token) })
}

// POST /api/session: refreshes a valid token, else mints a guest. Stateless, so arrivals cost no storage writes.
export async function handleSession(request, env) {
  if (!secretConfigured(env)) return json({ error: 'sessions not configured' }, 503)
  const current = await getVisitor(request, env)
  return sessionResponse(env, current?.id ?? newVisitorId())
}
