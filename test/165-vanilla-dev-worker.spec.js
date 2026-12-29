import { test, expect } from '@playwright/test'

import { routeDev, mintUnlockToken, mintDevCookie } from '../worker/dev/vanilla.js'
import { resetLocalCounters } from '../worker/guard/limits.js'

/*
 * THE VANILLA GATE (worker/dev/vanilla.js), no browser. GUARD_COUNTER is left
 * unbound, so the guard's in-isolate fallback counts; that is the same
 * enforce() call production makes, over a Map instead of a Durable Object.
 */

const ORIGIN = 'https://world.example'
const ADMIN = 'admin-token-that-is-at-least-32-characters'
const SECRET = 'session-secret-that-is-at-least-32-chars'
const ctx = { waitUntil() {} }

const served = []
const env = (extra = {}) => ({
  ADMIN_TOKEN: ADMIN,
  SESSION_SECRET: SECRET,
  ASSETS: {
    fetch: async (req) => {
      served.push(new URL(req.url).pathname)
      return new URL(req.url).pathname.endsWith('missing.png')
        ? new Response('nope', { status: 404 })
        : new Response('PNG', { headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=31536000, immutable' } })
    },
  },
  ...extra,
})

const get = (path, headers = {}) => new Request(ORIGIN + path, { headers: { 'cf-connecting-ip': '203.0.113.9', ...headers } })
const post = (path, t, headers = {}) => new Request(ORIGIN + path, {
  method: 'POST', body: new URLSearchParams({ t }),
  headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': '203.0.113.9', ...headers },
})
const cookieHeader = (res) => res.headers.getSetCookie()

test.beforeEach(() => { resetLocalCounters(); served.length = 0 })

test('paths it does not own fall through', async () => {
  expect(await routeDev(get('/'), env(), ctx)).toBeNull()
  expect(await routeDev(get('/h/abc/textures/x.png'), env(), ctx)).toBeNull()
  expect(await routeDev(get('/api/evan'), env(), ctx)).toBeNull()
})

test('/v/ without a cookie, with a forged one, or an expired one is a bare 404', async () => {
  const forged = await mintDevCookie('some-other-secret-that-is-32-chars-long!')
  const expired = await mintDevCookie(SECRET, Date.now() - 91 * 24 * 3600 * 1000)
  for (const cookie of [null, `wv=${forged}`, `wv=${expired}`, 'wv=garbage', 'wv_on=1']) {
    const res = await routeDev(get('/v/abc/textures/stone.png', cookie ? { cookie } : {}), env(), ctx)
    expect(res.status, String(cookie)).toBe(404)
    expect(await res.text()).toBe('')
  }
  expect(served).toEqual([])
})

test('/v/ with a valid cookie is served private and immutable; a missing file stays 404', async () => {
  const cookie = `foo=1; wv=${await mintDevCookie(SECRET)}`
  const res = await routeDev(get('/v/abc/textures/stone.png', { cookie }), env(), ctx)
  expect(res.status).toBe(200)
  expect(await res.text()).toBe('PNG')
  expect(res.headers.get('cache-control')).toBe('private, max-age=31536000, immutable')
  const manifest = await routeDev(get('/v/vanilla-dirs.json', { cookie }), env(), ctx)
  expect(manifest.headers.get('cache-control')).toBe('private, no-store')
  expect((await routeDev(get('/v/abc/textures/missing.png', { cookie }), env(), ctx)).status).toBe(404)
})

test('the feature is off without strong secrets', async () => {
  const cookie = `wv=${await mintDevCookie(SECRET)}`
  expect((await routeDev(get('/v/a/textures/x.png', { cookie }), env({ SESSION_SECRET: 'short' }), ctx)).status).toBe(404)
  const t = await mintUnlockToken(ADMIN)
  expect((await routeDev(post('/api/dev/unlock', t), env({ ADMIN_TOKEN: undefined }), ctx)).status).toBe(404)
})

test('unlock: GET shows a button and spends nothing; POST sets the cookies once', async () => {
  const t = await mintUnlockToken(ADMIN)
  const page = await routeDev(get(`/api/dev/unlock?t=${t}`), env(), ctx)
  expect(page.status).toBe(200)
  expect(cookieHeader(page)).toEqual([])
  expect(await page.text()).toContain('method="post"')

  const res = await routeDev(post('/api/dev/unlock', t), env(), ctx)
  expect(res.status).toBe(303)
  expect(res.headers.get('location')).toBe('/')
  const set = cookieHeader(res)
  const wv = set.find((c) => c.startsWith('wv='))
  expect(wv).toMatch(/HttpOnly/)
  expect(wv).toMatch(/Secure/)
  expect(wv).toMatch(/SameSite=Lax/)
  expect(wv).toMatch(/Max-Age=7776000/)
  expect(set.find((c) => c.startsWith('wv_on='))).not.toMatch(/HttpOnly/)

  // The cookie it set opens /v/.
  const cookie = wv.split(';')[0]
  expect((await routeDev(get('/v/a/textures/x.png', { cookie }), env(), ctx)).status).toBe(200)

  // One time only.
  expect((await routeDev(post('/api/dev/unlock', t), env(), ctx)).status).toBe(404)
})

test('unlock refuses expired, too-far-future, wrong-key and malformed tokens', async () => {
  const expired = await mintUnlockToken(ADMIN, Date.now() - 16 * 60 * 1000)
  const future = await mintUnlockToken(ADMIN, Date.now() + 60 * 60 * 1000)
  const wrongKey = await mintUnlockToken('not-the-admin-token-but-32-chars-long!!')
  // A cookie value is signed with a different key and label, so it is not a token.
  const cookieAsToken = await mintDevCookie(SECRET)
  for (const t of [expired, future, wrongKey, cookieAsToken, '', '123.abc', '<script>']) {
    const res = await routeDev(post('/api/dev/unlock', t), env(), ctx)
    expect(res.status, t).toBe(404)
    expect(cookieHeader(res)).toEqual([])
  }
})

test('unlock attempts are rate limited per network', async () => {
  for (let i = 0; i < 20; i++) await routeDev(post('/api/dev/unlock', 'bad'), env(), ctx)
  const t = await mintUnlockToken(ADMIN)
  expect((await routeDev(post('/api/dev/unlock', t), env(), ctx)).status).toBe(404)
  // Another network is unaffected.
  expect((await routeDev(post('/api/dev/unlock', t, { 'cf-connecting-ip': '198.51.100.7' }), env(), ctx)).status).toBe(303)
})

test('lock clears both cookies', async () => {
  const res = await routeDev(get('/api/dev/lock'), env(), ctx)
  expect(res.status).toBe(303)
  const set = cookieHeader(res)
  expect(set).toHaveLength(2)
  for (const c of set) expect(c).toMatch(/Max-Age=0/)
})
