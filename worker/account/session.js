import { sign, verify, secretConfigured } from './token.js'
import { randomB64url } from './b64.js'

// getVisitor(request, env) -> null or { id, account, exp }. `id` is an opaque key that follows the person across devices
// and the guest-to-account upgrade; never show it to the visitor or the model. Read from the Bearer header, then the HttpOnly
// world_session cookie. Null without SESSION_SECRET means anonymous, never a 500.

const COOKIE = 'world_session'
const DAY = 24 * 60 * 60 * 1000
const GUEST_TTL = 365 * DAY
const ACCOUNT_TTL = 90 * DAY

// 128 random bits; short enough for a WebAuthn user handle (64 bytes) and a DO name.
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

// Revocation: account tokens carry generation `g`; sign out and Forget me bump it in the DO (store.js sessionGen), so sign
// out is everywhere. Guest tokens are not revocable (guests have no DO). One DO read per account request, memoised per Request.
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

// Fails closed: an account request that cannot be checked is refused.
async function currentGen(env, id) {
  try { return Number(await visitorStub(env, id).sessionGen()) || 0 } catch { return null }
}

// The signed session wins. Without one, only a browser-minted body id is accepted; `v_` ids name accounts and need a token.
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

export async function issueSession(env, id, account, gen = null) {
  let g = 0
  if (account) g = gen ?? (env.VISITOR ? (await currentGen(env, id)) ?? 0 : 0)
  return sign({ v: id, a: account ? 1 : 0, ...(account ? { g } : {}) }, env.SESSION_SECRET,
    { purpose: 'session', ttlMs: account ? ACCOUNT_TTL : GUEST_TTL })
}

async function revokeSessions(env, id) {
  if (!env.VISITOR) return null
  return visitorStub(env, id).bumpSessionGen()
}

// Secure works on http://localhost, which browsers treat as a secure context.
function sessionCookie(token, account) {
  const maxAge = Math.floor((account ? ACCOUNT_TTL : GUEST_TTL) / 1000)
  return `${COOKIE}=${token}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`
}

export const loginEnabled = (env) =>
  secretConfigured(env) && !!env?.VISITOR && env?.LOGIN !== 'off'

export const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers },
})

export async function sessionResponse(env, id, account, extra = {}) {
  const token = await issueSession(env, id, account)
  return json({ visitor: id, account, token, login: loginEnabled(env), ...extra }, 200,
    { 'set-cookie': sessionCookie(token, account) })
}

// POST /api/session: refreshes a valid token, else mints a guest. Stateless for guests, so arrivals cost no storage writes.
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

// POST /api/session/logout: revokes an account's tokens on every device, then issues a new guest.
export async function handleLogout(request, env) {
  if (!secretConfigured(env)) return json({ error: 'sessions not configured' }, 503)
  const current = await getVisitor(request, env)
  if (current?.account) await revokeSessions(env, current.id)
  return sessionResponse(env, newVisitorId(), false)
}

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
