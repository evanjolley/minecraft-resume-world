import { test, expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'

import { routeGuard } from '../worker/guard/router.js'
import { routeSession } from '../worker/session/routes.js'
import { resetLocalCounters } from '../worker/guard/limits.js'
import { visitorHash } from '../worker/store/messages.js'
import { pruneVisits, VISIT_RETENTION_DAYS } from '../worker/store/visits.js'
import worker from '../worker/main.js'
import { guardBindings } from './helpers/do-harness.js'

/*
 * VISIT COUNTS (worker/guard/visit.js, worker/store/visits.js). No browser: the
 * real routes with D1 played by node:sqlite and both real migrations applied,
 * so the SQL under test is the SQL that ships. The client half is
 * test/206-visits-client.spec.js.
 */

const ORIGIN = 'https://world.example'
const SECRET = 'test-secret-that-is-at-least-32-characters-long'
const ADMIN = 'admin-token-that-is-at-least-32-characters'
const VISITOR = 'bAAAAAAAAAAAAAAAAAAAAAAA'
const DAY = 86_400_000
const load = (n = 1) => `load${String(n).padStart(12, '0')}`
const byText = (a, b) => a.localeCompare(b)

/* D1's prepare/bind/run/all over a node:sqlite database. */
function d1Over(db) {
  return {
    db,
    prepare(sql) {
      let args = []
      const st = {
        bind: (...a) => { args = a; return st },
        run: () => Promise.resolve({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }),
        all: () => Promise.resolve({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
      }
      return st
    },
  }
}
function fakeD1() {
  const db = new DatabaseSync(':memory:')
  for (const f of ['0001_messages.sql', '0002_visits.sql']) {
    db.exec(readFileSync(new URL(`../worker/migrations/${f}`, import.meta.url), 'utf8'))
  }
  return d1Over(db)
}

const makeEnv = (extra = {}) => ({ SESSION_SECRET: SECRET, ADMIN_TOKEN: ADMIN, DB: fakeD1(), ...guardBindings(), ...extra })
const ctx = { waitUntil: (p) => p }

function req(path, { method = 'POST', body, headers = {}, ip = '203.0.113.7' } = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method, headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}
async function parse(res) {
  const text = await res.text()
  try { return { status: res.status, body: JSON.parse(text) } } catch { return { status: res.status, body: text } }
}
async function visit(env, body, opts = {}) {
  const res = await routeGuard(req('/api/visit', { ...opts, body }), env, ctx)
  return parse(res)
}
async function visitStatus(env, body, opts = {}) {
  const r = await visit(env, body, opts)
  return r.status
}
async function admin(env, path, token = ADMIN) {
  const res = await routeGuard(req(path, { method: 'GET', headers: token ? { authorization: `Bearer ${token}` } : {} }), env, ctx)
  return parse(res)
}
async function session(env, { path = '/api/session', ...opts } = {}) {
  const res = await routeSession(req(path, opts), env)
  return parse(res)
}
const bearer = (token) => ({ headers: { authorization: `Bearer ${token}` } })
const rows = (env) => env.DB.db.prepare('SELECT * FROM visits ORDER BY at').all()

test.beforeEach(() => { resetLocalCounters() })

test.describe('insert', () => {
  test('one row per load: hashed visitor, day, device class, flags that only go up, POIs that only grow', async () => {
    const env = makeEnv()
    const base = { visitorId: VISITOR, load: load(), newDevice: true, device: 'phone' }
    expect(await visitStatus(env, { ...base, entered: false, evan: false, pois: [] })).toBe(200)
    expect(await visitStatus(env, { ...base, entered: true, pois: [] })).toBe(200)
    expect(await visitStatus(env, { ...base, entered: true, evan: true, pois: ['omaha'] })).toBe(200)
    expect(await visitStatus(env, { ...base, entered: true, evan: true, pois: ['omaha', 'harvard', 'hub', 'nowhere'] })).toBe(200)
    // A late, stale post cannot undo anything, and day, device and newness stay as first written.
    expect(await visitStatus(env, { ...base, newDevice: false, device: 'desktop', entered: false, evan: false, pois: [] })).toBe(200)

    const all = rows(env)
    expect(all).toHaveLength(1)
    const r = all[0]
    expect(r.visitor).toBe(await visitorHash(env, VISITOR))
    expect(r.visitor).not.toContain(VISITOR)
    expect(r.day).toBe(new Date(r.at).toISOString().slice(0, 10))
    expect(r).toMatchObject({ new_device: 1, device: 'phone', entered: 1, evan: 1 })
    expect(JSON.parse(r.pois)).toEqual(['omaha', 'harvard'])
    // Nothing that could identify the browser: no IP, no user agent.
    expect(JSON.stringify(r)).not.toContain('203.0.113')
    expect(Object.keys(r).toSorted(byText)).toEqual(['at', 'day', 'device', 'entered', 'evan', 'id', 'new_device', 'pois', 'visitor'])

    await visit(env, { ...base, load: load(2), newDevice: false })
    expect(rows(env)).toHaveLength(2)
  })

  test('the signed session wins over the body id, and junk is refused or dropped', async () => {
    const env = makeEnv()
    const guest = await session(env)
    await visit(env, { visitorId: VISITOR, load: load(), device: 'toaster' }, bearer(guest.body.token))
    const [r] = rows(env)
    expect(r.visitor).toBe(await visitorHash(env, guest.body.visitor))
    expect(r.device).toBeNull()

    expect(await visitStatus(env, { visitorId: VISITOR, load: 'short' })).toBe(400)
    expect(await visitStatus(env, { visitorId: 'bad id', load: load(3) })).toBe(400)
    expect(await visitStatus(env, { visitorId: VISITOR, load: load(4), pois: ['x'.repeat(3000)] })).toBe(413)
    const get = await routeGuard(req('/api/visit', { method: 'GET' }), env, ctx)
    expect(get.status).toBe(405)
    expect(await visitStatus({ ...env, DB: undefined }, { visitorId: VISITOR, load: load(5) })).toBe(503)
    expect(rows(env)).toHaveLength(1)
  })
})

test.describe('rate limit', () => {
  test('per visitor, through the guard counters, and a denied post writes nothing', async () => {
    const env = makeEnv({ GUARD_LIMITS_JSON: JSON.stringify({ visitVisitor: [{ w: 600, n: 3 }] }) })
    for (let i = 0; i < 3; i++) expect(await visitStatus(env, { visitorId: VISITOR, load: load(i) })).toBe(200)
    const denied = await visit(env, { visitorId: VISITOR, load: load(9) })
    expect(denied.status).toBe(429)
    expect(denied.body.scope).toBe('visitVisitor')
    expect(rows(env)).toHaveLength(3)
    // Another visitor is unaffected.
    expect(await visitStatus(env, { visitorId: 'cBBBBBBBBBBBBBBBBBBBBBBB', load: load(9) })).toBe(200)
  })

  test('per IP range', async () => {
    const env = makeEnv({ GUARD_LIMITS_JSON: JSON.stringify({ visitIpRange: [{ w: 3600, n: 2 }] }) })
    expect(await visitStatus(env, { visitorId: 'dAAAAAAAAAAAAAAAAAAAAAAA', load: load(1) })).toBe(200)
    expect(await visitStatus(env, { visitorId: 'eAAAAAAAAAAAAAAAAAAAAAAA', load: load(1) }, { ip: '203.0.113.99' })).toBe(200)
    const denied = await visit(env, { visitorId: 'fAAAAAAAAAAAAAAAAAAAAAAA', load: load(1) }, { ip: '203.0.113.200' })
    expect(denied.status).toBe(429)
    expect(denied.body.scope).toBe('visitIpRange')
  })
})

test.describe('admin read', () => {
  test('per day: unique visitors, new devices, entered, talked, phones, top POIs, plus range totals', async () => {
    const env = makeEnv()
    const insert = env.DB.db.prepare('INSERT INTO visits (id, at, day, visitor, new_device, device, entered, evan, pois) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    const now = Date.now()
    const today = new Date(now).toISOString().slice(0, 10)
    const yesterday = new Date(now - DAY).toISOString().slice(0, 10)
    insert.run('a1', now, today, 'A', 1, 'desktop', 1, 1, '["omaha","harvard"]')
    insert.run('a2', now, today, 'A', 0, 'desktop', 1, 0, '["omaha"]')
    insert.run('b1', now, today, 'B', 1, 'phone', 0, 0, '[]')
    insert.run('c1', now, today, 'C', 0, 'desktop', 1, 0, '["harvard","bilibili"]')
    insert.run('c2', now - DAY, yesterday, 'C', 0, 'desktop', 1, 1, '["the-climb"]')
    insert.run('old', now - 60 * DAY, '2000-01-01', 'Z', 1, 'desktop', 1, 1, '["omaha"]')

    const res = await admin(env, '/api/admin/visits?since=30d')
    expect(res.status).toBe(200)
    const { days, total } = res.body
    expect(days.map((d) => d.day)).toEqual([today, yesterday])
    expect(days[0]).toMatchObject({ loads: 4, visitors: 3, new_devices: 2, entered: 2, talked: 1, phone: 1 })
    expect(days[0].pois).toEqual([
      { poi: 'harvard', visitors: 2 }, { poi: 'bilibili', visitors: 1 }, { poi: 'omaha', visitors: 1 },
    ])
    expect(days[1]).toMatchObject({ visitors: 1, talked: 1, pois: [{ poi: 'the-climb', visitors: 1 }] })
    expect(total).toEqual({ loads: 5, visitors: 3, new_devices: 2 })

    const wide = await admin(env, '/api/admin/visits?since=90d')
    expect(wide.body.total.visitors).toBe(4)
    const fallback = await admin(env, '/api/admin/visits')
    expect(fallback.body.total.visitors).toBe(3)
  })

  test('behind the admin token like every other admin path', async () => {
    const env = makeEnv()
    const none = await admin(env, '/api/admin/visits', null)
    expect(none.status).toBe(401)
    const wrong = await admin(env, '/api/admin/visits', 'x'.repeat(40))
    expect(wrong.status).toBe(401)
    const unset = await admin({ ...env, ADMIN_TOKEN: undefined }, '/api/admin/visits')
    expect(unset.status).toBe(404)
  })
})

test.describe('retention and forget', () => {
  test(`rows older than ${VISIT_RETENTION_DAYS} days go in the daily cron`, async () => {
    const env = makeEnv()
    const now = Date.now()
    const insert = env.DB.db.prepare('INSERT INTO visits (id, at, day, visitor) VALUES (?, ?, ?, ?)')
    insert.run('old', now - (VISIT_RETENTION_DAYS + 1) * DAY, '2000-01-01', 'A')
    insert.run('new', now - (VISIT_RETENTION_DAYS - 1) * DAY, '2000-01-02', 'A')
    expect(await pruneVisits(env, now)).toMatchObject({ visits: 1 })
    expect(rows(env).map((r) => r.id)).toEqual(['new'])

    insert.run('old2', now - (VISIT_RETENTION_DAYS + 5) * DAY, '2000-01-01', 'A')
    const pending = []
    await worker.scheduled({}, env, { waitUntil: (p) => { pending.push(p) } })
    await Promise.all(pending)
    expect(rows(env).map((r) => r.id)).toEqual(['new'])
  })

  test('forget me deletes the caller\'s visit rows and nobody else\'s', async () => {
    const env = makeEnv()
    const guest = await session(env)
    const auth = bearer(guest.body.token)
    await visit(env, { load: load(1) }, auth)
    await visit(env, { load: load(2), entered: true }, auth)
    await visit(env, { visitorId: VISITOR, load: load(1) })
    expect(rows(env)).toHaveLength(3)

    const gone = await session(env, { path: '/api/forget', ...auth })
    expect(gone.status).toBe(200)
    expect(gone.body.forgot).toMatchObject({ visits: true })
    const left = rows(env)
    expect(left).toHaveLength(1)
    expect(left[0].visitor).toBe(await visitorHash(env, VISITOR))
  })

  test('a failed delete is a failed forget; before the migration there is nothing to delete', async () => {
    const env = makeEnv()
    const guest = await session(env)
    const auth = bearer(guest.body.token)
    const broken = { ...env, DB: { prepare() { throw new Error('D1 is down') } } }
    const failed = await session(broken, { path: '/api/forget', ...auth })
    expect(failed.status).toBe(500)

    const noTable = { ...env, DB: d1Over(new DatabaseSync(':memory:')) }
    const ok = await session(noTable, { path: '/api/forget', ...auth })
    expect(ok.status).toBe(200)
  })
})
