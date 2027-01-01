import { test, expect } from '@playwright/test'

import { routeSession } from '../worker/session/routes.js'
import { getVisitor } from '../worker/session/session.js'
import { sign } from '../worker/session/token.js'
import { bytesToB64url, b64urlToBytes, utf8 } from '../worker/session/b64.js'
import { checkNickname } from '../src/nickname.js'

// The guest session without a browser. Logins were cut on 2026-12-31 (docs/CUT-FEATURES.md); what is left is a signed
// guest id for AI Evan's memory, Forget Me, and a clean answer for a browser still holding an old account token.
const ORIGIN = 'https://world.example'
const SECRET = 'test-secret-that-is-at-least-32-characters-long'

const makeEnv = (extra = {}) => ({ SESSION_SECRET: SECRET, ...extra })

function req(path, { method = 'POST', token, body, origin, base = ORIGIN } = {}) {
  const headers = { 'content-type': 'application/json' }
  if (token) headers.authorization = `Bearer ${token}`
  if (origin) headers.origin = origin
  return new Request(`${base}${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function call(env, path, opts) {
  const res = await routeSession(req(path, opts), env)
  if (!res) return null
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie') }
}

const recordingMemory = () => {
  const forgotten = []
  return { forgotten, ns: {
    idFromName: (name) => name,
    get: (id) => ({ fetch: async (url) => {
      forgotten.push([id, new URL(url).pathname])
      return new Response('{}', { headers: { 'content-type': 'application/json' } })
    } }),
  } }
}

test.describe('sessions', () => {
  test('a first visit mints a guest visitor id, and a refresh keeps it', async () => {
    const env = makeEnv()
    const first = await call(env, '/api/session')
    expect(first.status).toBe(200)
    expect(first.body.visitor).toMatch(/^v_[A-Za-z0-9_-]{22}$/)
    expect(first.body).not.toHaveProperty('account')
    expect(first.body).not.toHaveProperty('login')
    expect(first.cookie).toContain('HttpOnly')
    expect(first.cookie).toContain('SameSite=Strict')

    const again = await call(env, '/api/session', { token: first.body.token })
    expect(again.body.visitor).toBe(first.body.visitor)
  })

  test('getVisitor reads the bearer header and the cookie, and is null without either', async () => {
    const env = makeEnv()
    const { body } = await call(env, '/api/session')
    const byHeader = await getVisitor(req('/api/agent', { token: body.token }), env)
    expect(byHeader?.id).toBe(body.visitor)
    const byCookie = await getVisitor(new Request(`${ORIGIN}/api/agent`,
      { headers: { cookie: `other=1; world_session=${body.token}` } }), env)
    expect(byCookie?.id).toBe(body.visitor)
    expect(await getVisitor(req('/api/agent'), env)).toBeNull()
  })

  test('a tampered token is rejected, every way it can be tampered with', async () => {
    const env = makeEnv()
    const { body } = await call(env, '/api/session')
    const [v, payload, mac] = body.token.split('.')
    const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)))

    const forged = (c) => `${v}.${bytesToB64url(utf8(JSON.stringify(c)))}.${mac}`
    const flipped = mac.slice(0, -2) + (mac.at(-2) === 'A' ? 'B' : 'A') + mac.at(-1)
    const cases = {
      'payload pointed at another visitor': forged({ ...claims, v: 'v_AAAAAAAAAAAAAAAAAAAAAA' }),
      'expiry pushed out': forged({ ...claims, exp: claims.exp + 1e9 }),
      'signature flipped': `${v}.${payload}.${flipped}`,
      'signature dropped': `${v}.${payload}.`,
      'wrong version': `v2.${payload}.${mac}`,
      'garbage': 'not-a-token',
      'signed with another secret': await sign({ v: claims.v }, 'x'.repeat(40),
        { purpose: 'session', ttlMs: 60_000 }),
      'expired': await sign({ v: claims.v }, SECRET, { purpose: 'session', ttlMs: -1 }),
      'another purpose': await sign({ v: claims.v }, SECRET, { purpose: 'ticket', ttlMs: 60_000 }),
    }
    for (const [name, token] of Object.entries(cases)) {
      expect(await getVisitor(req('/api/agent', { token }), env), name).toBeNull()
    }
    // A tampered token on /api/session is treated as no token: a NEW guest, never the forged id.
    const res = await call(env, '/api/session', { token: cases['payload pointed at another visitor'] })
    expect(res.status).toBe(200)
    expect(res.body.visitor).not.toBe('v_AAAAAAAAAAAAAAAAAAAAAA')
  })

  test('with no SESSION_SECRET nothing breaks: 503 and everyone anonymous', async () => {
    const env = makeEnv({ SESSION_SECRET: undefined })
    expect((await call(env, '/api/session')).status).toBe(503)
    expect(await getVisitor(req('/api/agent', { token: 'v1.x.y' }), env)).toBeNull()
    expect((await call(makeEnv({ SESSION_SECRET: 'too-short' }), '/api/session')).status).toBe(503)
  })

  test('state-changing routes accept the site and its sibling origin, and refuse others', async () => {
    const env = makeEnv()
    expect((await call(env, '/api/session', { origin: 'https://evil.example' })).status).toBe(403)
    expect((await call(env, '/api/session', { origin: ORIGIN })).status).toBe(200)
    const WORLD = 'https://world.evanjolley.com'
    expect((await call(env, '/api/session', { base: WORLD, origin: 'https://evanjolley.com' })).status).toBe(200)
    expect((await call(env, '/api/session', { base: WORLD, origin: 'https://evil.example' })).status).toBe(403)
  })
})

test.describe('a browser still holding an account token from before the cut', () => {
  // The exact shape the account code signed: a: 1 plus a session generation.
  const legacyAccountToken = () => sign({ v: 'v_OLDACCOUNTxxxxxxxxxxxx', a: 1, g: 0 }, SECRET,
    { purpose: 'session', ttlMs: 60_000 })

  test('is no session: /api/session hands it a fresh guest, not a 500 and not the old id', async () => {
    const env = makeEnv()
    const token = await legacyAccountToken()
    expect(await getVisitor(req('/api/agent', { token }), env)).toBeNull()
    const res = await call(env, '/api/session', { token })
    expect(res.status).toBe(200)
    expect(res.body.visitor).toMatch(/^v_/)
    expect(res.body.visitor).not.toBe('v_OLDACCOUNTxxxxxxxxxxxx')
    const cookie = new Request(`${ORIGIN}/api/session`, { method: 'POST', headers: { cookie: `world_session=${token}` } })
    expect((await routeSession(cookie, env)).status).toBe(200)
  })

  test('the removed account routes are not ours any more, so they fall through to a 404', async () => {
    const env = makeEnv()
    const token = await legacyAccountToken()
    for (const [path, method] of [['/api/world', 'GET'], ['/api/world', 'PUT'], ['/api/profile', 'PUT'],
      ['/api/session/logout', 'POST'], ['/api/account/memory/adopt', 'POST'],
      ['/api/auth/passkey/login/options', 'POST'], ['/api/auth/passkey/register/verify', 'POST']]) {
      expect(await call(env, path, { method, token }), `${method} ${path}`).toBeNull()
    }
    const { default: worker } = await import('../worker/main.js')
    const res = await worker.fetch(req('/api/world', { method: 'GET', token }), env, { waitUntil() {} })
    expect(res.status).toBe(404)
  })

  test('Forget Me with it is a clean 401, so the browser wipes itself locally', async () => {
    const env = makeEnv()
    expect((await call(env, '/api/forget', { token: await legacyAccountToken() })).status).toBe(401)
  })
})

test.describe('nicknames', () => {
  test('the filter: shape, Evan, staff and slurs, without eating ordinary names', () => {
    for (const ok of ['Casey', 'Al', 'EvanK', 'Nazir', 'raccoon', 'Peacock', 'x_1', 'Dickens']) {
      expect(checkNickname(ok), ok).toMatchObject({ ok: true })
    }
    const refused = { Evan: 'evan', ev4n: 'evan', Evan_Jolley: 'evan', JOLLEY: 'evan',
      evan123: 'evan', Admin: 'staff', Moderator2: 'staff', '': 'empty', 'a b': 'shape',
      ['x'.repeat(17)]: 'shape', 'h‮ey': 'shape', Hitler99: 'blocked', Steve_1488: 'blocked' }
    for (const [name, reason] of Object.entries(refused)) {
      expect(checkNickname(name), name).toMatchObject({ ok: false, reason })
    }
  })
})

test.describe('forget me', () => {
  for (const path of ['/api/forget', '/api/account/forget']) {
    test(`${path} wipes AI Evan's memory of the caller, then starts a stranger`, async () => {
      const mem = recordingMemory()
      const env = makeEnv({ VISITOR_MEMORY: mem.ns })
      const guest = (await call(env, '/api/session')).body
      const gone = await call(env, path, { token: guest.token })
      expect(gone.status).toBe(200)
      expect(gone.body).toMatchObject({ forgot: { memory: true } })
      expect(gone.body.visitor).not.toBe(guest.visitor)
      expect(mem.forgotten).toEqual([[guest.visitor, '/forget']])
      // It can only ever forget the caller: no session, no forgetting.
      expect((await call(env, path)).status).toBe(401)
    })
  }
})

test.describe('AI Evan is keyed by the session, not by what the body claims', () => {
  /* The rate limiter is the first thing handleEvan does with the visitor id,
   * so a limiter that records its key and says no shows which id was used
   * without running a model. */
  const recordingLimit = () => {
    const keys = []
    return { keys, limit: async ({ key }) => { keys.push(key); return { success: false } } }
  }
  const evan = async (env, { token, visitorId }) => {
    const { handleEvan } = await import('../worker/agent/route.js')
    return handleEvan(req('/api/evan', { token, body: { visitorId, message: 'hi' } }), env)
  }
  const FORGED = 'someone_elses_visitor_id_123'

  test('with a session, a forged visitorId in the body is ignored', async () => {
    const env = makeEnv({ AGENT_LIMIT: recordingLimit() })
    const { body } = await call(env, '/api/session')
    await evan(env, { token: body.token, visitorId: FORGED })
    expect(env.AGENT_LIMIT.keys).toEqual([body.visitor])
  })

  test('without a session secret, the body id is all there is', async () => {
    const env = makeEnv({ SESSION_SECRET: undefined, AGENT_LIMIT: recordingLimit() })
    await evan(env, { visitorId: FORGED })
    expect(env.AGENT_LIMIT.keys).toEqual([FORGED])
  })
})
