import { sign, verify, secretConfigured } from './token.js'
import { randomB64url } from './b64.js'

/*
 * WHO IS ASKING. The one helper the rest of the Worker needs.
 *
 *   import { getVisitor } from './account/session.js'
 *   const visitor = await getVisitor(request, env)
 *   // null, or { id, account, exp }
 *
 * `id` is an opaque string, stable for the life of the visitor: a guest keeps
 * it when they upgrade to an account, and an account carries it to every
 * device it signs in on. So anything keyed by it (AI Evan's per-visitor
 * memory, the saved world) follows the person without a migration step.
 * Treat it as an opaque key. It is not secret, it is not a name, and it must
 * never be shown to the visitor or to the model.
 *
 * Read from `Authorization: Bearer <token>` first, then from the
 * `world_session` cookie. The cookie is HttpOnly and scoped to /api, so a
 * same-origin fetch from the page carries it with no code at the call site;
 * the header is for tools and tests.
 *
 * Returns null when SESSION_SECRET is not configured. Callers must treat null
 * as "anonymous", never as an error worth a 500: the site has to keep working
 * on a deploy with no secrets at all.
 */

export const COOKIE = 'world_session'
const DAY = 24 * 60 * 60 * 1000
export const GUEST_TTL = 365 * DAY
export const ACCOUNT_TTL = 90 * DAY

/* `v_` plus 128 random bits. Short enough to be a WebAuthn user handle (64
 * bytes max) and a Durable Object name, and unguessable. */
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

/*
 * REVOCATION: THE SESSION GENERATION.
 *
 * A token is a signed claim, so on its own it is good until it expires (90
 * days for an account). To end it early, every account token carries `g`,
 * the generation it was issued at, and the visitor's Durable Object keeps the
 * current generation (worker/world/store.js sessionGen). Sign out and Forget
 * me bump it, and from then on every token issued before is refused here.
 *
 * Sign out is therefore "sign out everywhere". Per-device revocation would
 * need a row per session; one integer per account was the smaller design and
 * a personal site has no use for the difference.
 *
 * ONLY ACCOUNT TOKENS ARE CHECKED. A guest has no Durable Object (that is
 * what lets 1,000 guests arrive with no storage writes), so a guest token is
 * not revocable. A guest's Forget me still wipes the memory and hands the
 * browser a new guest id.
 *
 * The cost is one Durable Object read per account request, memoised per
 * Request so a route that asks twice (the guard, then the brain) pays once.
 */
const seen = new WeakMap()

/**
 * @returns {Promise<null | { id: string, account: boolean, exp: number, gen: number }>}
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

/** The visitor a raw token names, with the same checks as getVisitor. */
export async function visitorFromToken(token, env) {
  if (!secretConfigured(env) || typeof token !== 'string') return null
  const claims = await verify(token, env.SESSION_SECRET, { purpose: 'session' })
  if (!claims || !isVisitorId(claims.v)) return null
  const account = claims.a === 1
  const gen = Number.isInteger(claims.g) ? claims.g : 0
  if (account && env.VISITOR) {
    const current = await currentGen(env, claims.v)
    if (current === null || gen !== current) return null
  }
  return { id: claims.v, account, exp: claims.exp, gen }
}

/* The account's current generation, or null if the object is unreachable.
 * Fails closed: an account request that cannot be checked is refused. */
async function currentGen(env, id) {
  try { return Number(await visitorStub(env, id).sessionGen()) || 0 } catch { return null }
}

/**
 * The visitor id a request may act as, for the routes that also take an id
 * in the body (AI Evan's /api/evan and the chat ticket).
 *
 * The signed session always wins. Without one, the body's id is used only if
 * it is a browser-minted id. An id in the server's own `v_` form is refused
 * on a deploy with sessions: those ids name accounts, are not secret (see the
 * header), and may only be reached with a token. That is also what stops a
 * revoked account token from being swapped for its bare id.
 */
export async function requestVisitorId(request, env, bodyId) {
  const session = await getVisitor(request, env)
  if (session) return { id: session.id, session }
  return { id: bodyVisitorId(env, bodyId), session: null }
}

/** The body's id when there is no session, or null. See requestVisitorId. */
export function bodyVisitorId(env, bodyId) {
  const id = String(bodyId ?? '')
  if (!/^[A-Za-z0-9_-]{22,64}$/.test(id)) return null
  if (secretConfigured(env) && /^v_/.test(id)) return null
  return id
}

/** A fresh session token for this visitor id. An account token carries the
 *  account's current generation. */
export async function issueSession(env, id, account, gen = null) {
  let g = 0
  if (account) g = gen ?? (env.VISITOR ? (await currentGen(env, id)) ?? 0 : 0)
  return sign({ v: id, a: account ? 1 : 0, ...(account ? { g } : {}) }, env.SESSION_SECRET,
    { purpose: 'session', ttlMs: account ? ACCOUNT_TTL : GUEST_TTL })
}

/** Ends every token issued so far for this account. Returns the new generation. */
export async function revokeSessions(env, id) {
  if (!env.VISITOR) return null
  return visitorStub(env, id).bumpSessionGen()
}

/** Set-Cookie for a token. Secure is fine on http://localhost: browsers
 *  treat localhost as a secure context. */
export function sessionCookie(token, account) {
  const maxAge = Math.floor((account ? ACCOUNT_TTL : GUEST_TTL) / 1000)
  return `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`
}

export const clearCookie = () =>
  `${COOKIE}=; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=0`

/** Login needs the session secret and somewhere to keep credentials. */
export const loginEnabled = (env) =>
  secretConfigured(env) && !!env?.VISITOR && env?.LOGIN !== 'off'

export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
})

/** Response carrying a session: JSON body plus the cookie. */
export async function sessionResponse(env, id, account, extra = {}) {
  const token = await issueSession(env, id, account)
  return json({ visitor: id, account, token, login: loginEnabled(env), ...extra }, 200,
    { 'set-cookie': sessionCookie(token, account) })
}

/**
 * POST /api/session. Idempotent "who am I": a valid token is refreshed (so an
 * active visitor never expires), anything else mints a new guest. Stateless
 * for guests, which is the property that lets 1,000 of them arrive at once
 * without a single storage write.
 */
export async function handleSession(request, env) {
  if (!secretConfigured(env)) return json({ error: 'sessions not configured', login: false }, 503)
  const current = await getVisitor(request, env)
  if (!current) return sessionResponse(env, newVisitorId(), false)
  let nickname = null
  if (current.account && env.VISITOR) {
    nickname = (await visitorStub(env, current.id).getProfile())?.nickname ?? null
  }
  return sessionResponse(env, current.id, current.account, { nickname })
}

/** POST /api/session/logout: back to a NEW guest, cookie replaced. An
 *  account's tokens are revoked first (every device: see REVOCATION). */
export async function handleLogout(request, env) {
  if (!secretConfigured(env)) return json({ error: 'sessions not configured' }, 503)
  const current = await getVisitor(request, env)
  if (current?.account) await revokeSessions(env, current.id)
  return sessionResponse(env, newVisitorId(), false)
}

/**
 * The visitor's Durable Object, one per visitor id, created on first use.
 * Returned as an object whose methods are the store's (see VISITOR_METHODS in
 * worker/world/visitor.js), each a JSON call over the stub's fetch.
 */
export function visitorStub(env, id) {
  const stub = env.VISITOR.get(env.VISITOR.idFromName(id))
  return new Proxy({}, {
    get: (_, method) => (method === 'then' ? undefined : async (...args) => {
      const res = await stub.fetch('https://visitor.internal/rpc', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ method, args }),
      })
      if (!res.ok) throw new Error(`visitor.${String(method)}: ${res.status}`)
      return (await res.json()).result
    }),
  })
}
