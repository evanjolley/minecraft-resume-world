import { test, expect } from '@playwright/test'

import { routeGuard } from '../worker/guard/router.js'
import { routeAccount } from '../worker/account/routes.js'
import { GuardCounter, SpendLedger, AbuseLog, rpc } from '../worker/guard/objects.js'
import { resetLocalCounters } from '../worker/guard/limits.js'
import { nestedLedger, ledgerClient, meteredUpstream } from '../worker/guard/meter.js'
import { guardConfig } from '../worker/guard/config.js'
import { Visitor } from '../worker/world/visitor.js'
import { VisitorMemory } from '../worker/agent/visitorMemory.js'
import { issueSession, getVisitor } from '../worker/account/session.js'
import { bytesToB64url, b64urlToBytes, utf8 } from '../worker/account/b64.js'
import { namespace, outside, kvStorage } from './helpers/do-harness.js'

/*
 * EVERY WRITE, TWICE AT ONCE, AND AGAIN AFTER A CRASH. docs/CONCURRENCY.md
 * has the inventory this walks and the table of what it caught.
 *
 * No browser and no real model: the Worker's routes in-process, over the
 * real Durable Object classes, in test/helpers/do-harness.js namespaces that
 * keep Cloudflare's input-gate semantics (one event at a time per object,
 * the gate opening across non-storage awaits, separate objects concurrent)
 * and can throw on the Nth storage write.
 *
 *   1. The harness itself finds a lost update when there is one.
 *   2. Double fire: two identical requests in one Promise.all, per path.
 *   3. Replay: the same request again after the first finished.
 *   4. Crash and retry: a write path killed partway, then run again, must
 *      converge (no leaked budget, no orphaned passkey, no doubled memory,
 *      the turn can be retried).
 */

const ORIGIN = 'https://world.example'
const SECRET = 'test-secret-that-is-at-least-32-characters-long'
const ADMIN = 'admin-token-that-is-at-least-32-characters'
const GUEST = 'bQQQQQQQQQQQQQQQQQQQQQQQ'
const ACCOUNT = 'v_AAAAAAAAAAAAAAAAAAAAAA'
const GUEST_V = 'v_GGGGGGGGGGGGGGGGGGGGGG'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function makeEnv(extra = {}) {
  const env = { SESSION_SECRET: SECRET, AGENT_MOCK_MODEL: '1', ADMIN_TOKEN: ADMIN, ...extra }
  const envOf = () => env
  env.VISITOR = namespace((st, e) => new Visitor(st, e), 'sql', envOf)
  env.VISITOR_MEMORY = namespace((st, e) => new VisitorMemory(st, e), 'sql', envOf)
  env.GUARD_COUNTER = namespace((st, e) => new GuardCounter(st, e), 'kv', envOf)
  env.SPEND_LEDGER = namespace((st, e) => new SpendLedger(st, e), 'kv', envOf)
  env.ABUSE_LOG = namespace((st, e) => new AbuseLog(st, e), 'kv', envOf)
  return env
}

/* waitUntil work (abuse-log appends) is collected so a test can wait for it. */
function makeCtx() {
  const pending = []
  return { waitUntil: (p) => pending.push(p), flush: () => Promise.allSettled(pending) }
}

function req(path, { method = 'POST', body, token, headers = {}, ip = '203.0.113.9' } = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
}

async function read(res) {
  const text = await res.text()
  let body = null
  try { body = JSON.parse(text) } catch { /* SSE */ }
  return { status: res.status, text, body }
}
const guard = async (env, path, opts, deps, ctx = makeCtx()) => read(await routeGuard(req(path, opts), env, ctx, deps))
const account = async (env, path, opts) => read(await routeAccount(req(path, opts), env))
const both = (f) => Promise.all([f(), f()])
const statuses = (rs) => rs.map((r) => r.status).sort()

/** A model that takes a moment (so two calls overlap), and counts. */
function model({ text = 'I worked on the data side. Happy to go deeper.', crash = 0 } = {}) {
  const calls = []
  let crashes = crash
  const inner = async (args) => {
    calls.push(args.model)
    await sleep(5)
    if (args.onText) args.onText(text.slice(0, 12))
    if (crashes > 0) { crashes--; throw new Error('socket hang up mid-stream') }
    return { model: 'claude-haiku-5-5', content: [{ type: 'text', text }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 100 } }
  }
  return { inner, calls }
}

const ledger = (env, name = 'global') => rpc(env.SPEND_LEDGER, name, 'status', {})
const memDb = (env, id) => env.VISITOR_MEMORY.storage(id).db
const memRows = (env, id, q, ...b) => memDb(env, id).prepare(q).all(...b)
const memCall = async (env, id, method, args = {}) =>
  (await env.VISITOR_MEMORY.get(id).fetch(`https://memory/${method}`, { method: 'POST', body: JSON.stringify(args) })).json()
const visitorDb = (env, id) => env.VISITOR.storage(id).db
const counterTotal = (env, prefix) => [...env.GUARD_COUNTER.slots.keys()].filter((k) => k.startsWith(prefix))
  .map((k) => env.GUARD_COUNTER.storage(k).dump().w ?? {})
  .map((w) => Math.max(0, ...Object.values(w).map((x) => x.c)))
  .reduce((a, b) => a + b, 0)

/** One committed visit in a visitor's memory, ended `agoMs` ago. */
async function seedVisit(env, id, { agoMs = 2 * 60 * 60 * 1000, said = 'I work at a bank and recruit engineers' } = {}) {
  const now = Date.now() - agoMs
  await memCall(env, id, 'commit', { now, visitId: null, incoming: [{ role: 'user', content: said }],
    appended: [{ role: 'assistant', content: [{ type: 'text', text: 'Nice to meet you.' }] }] })
}

test.beforeEach(() => resetLocalCounters())

/* ---- a software passkey (same construction as test/60) ---- */

function cbor(value) {
  const out = []
  const head = (major, n) => {
    if (n < 24) out.push((major << 5) | n)
    else if (n < 256) out.push((major << 5) | 24, n)
    else out.push((major << 5) | 25, n >> 8, n & 255)
  }
  const enc = (v) => {
    if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v)
    if (typeof v === 'string') { const b = utf8(v); head(3, b.length); out.push(...b); return }
    if (v instanceof Uint8Array) { head(2, v.length); out.push(...v); return }
    if (v instanceof Map) { head(5, v.size); for (const [k, x] of v) { enc(k); enc(x) } return }
    throw new Error('cbor: unsupported')
  }
  enc(value)
  return new Uint8Array(out)
}
const sha256 = async (b) => new Uint8Array(await crypto.subtle.digest('SHA-256', b))
const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let i = 0
  for (const p of parts) { out.set(p, i); i += p.length }
  return out
}
function rawToDer(raw) {
  const int = (b) => {
    let v = b
    while (v.length > 1 && v[0] === 0 && !(v[1] & 0x80)) v = v.subarray(1)
    if (v[0] & 0x80) v = concat(new Uint8Array([0]), v)
    return concat(new Uint8Array([0x02, v.length]), v)
  }
  const body = concat(int(raw.subarray(0, 32)), int(raw.subarray(32)))
  return concat(new Uint8Array([0x30, body.length]), body)
}
async function authenticator(rpId = 'world.example') {
  const keys = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', keys.publicKey)
  const credId = crypto.getRandomValues(new Uint8Array(16))
  let userHandle = null
  const clientData = (type, challenge) => utf8(JSON.stringify({ type, challenge, origin: ORIGIN }))
  const fc = (flags) => concat(new Uint8Array([flags]), new Uint8Array([0, 0, 0, 0]))
  return {
    async create(publicKey) {
      userHandle = b64urlToBytes(publicKey.user.id)
      const cose = new Map([[1, 2], [3, -7], [-1, 1], [-2, b64urlToBytes(jwk.x)], [-3, b64urlToBytes(jwk.y)]])
      const authData = concat(await sha256(utf8(rpId)), fc(0x45), new Uint8Array(16),
        new Uint8Array([0, credId.length]), credId, cbor(cose))
      const att = cbor(new Map([['fmt', 'none'], ['attStmt', new Map()], ['authData', authData]]))
      return { id: bytesToB64url(credId), rawId: bytesToB64url(credId), type: 'public-key',
        response: { clientDataJSON: bytesToB64url(clientData('webauthn.create', publicKey.challenge)), attestationObject: bytesToB64url(att) } }
    },
    async get(publicKey) {
      const cd = clientData('webauthn.get', publicKey.challenge)
      const authData = concat(await sha256(utf8(rpId)), fc(0x05))
      const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, concat(authData, await sha256(cd))))
      return { id: bytesToB64url(credId), rawId: bytesToB64url(credId), type: 'public-key',
        response: { clientDataJSON: bytesToB64url(cd), authenticatorData: bytesToB64url(authData),
          signature: bytesToB64url(rawToDer(sig)), userHandle: bytesToB64url(userHandle) } }
    },
  }
}

/** A guest, a registration ceremony started, and the verify body ready to send. */
async function startRegistration(env) {
  const guest = (await account(env, '/api/session')).body
  const opts = (await account(env, '/api/auth/passkey/register/options', { token: guest.token })).body
  const auth = await authenticator()
  const credential = await auth.create(opts.publicKey)
  return { guest, auth, verify: { token: guest.token, body: { challengeToken: opts.challengeToken, credential, nickname: 'Casey' } } }
}

/* ================================================================== */

test.describe('the harness races like a Durable Object', () => {
  class Naive {
    constructor(state) { this.storage = state.storage }
    async fetch(request) {
      const { external } = await request.json()
      const n = (await this.storage.get('n')) ?? 0
      if (external) await outside(() => sleep(1))
      await this.storage.put('n', n + 1)
      return Response.json({ n: n + 1 })
    }
  }
  const hit = (ns, external) => ns.get('x').fetch('https://x/', { method: 'POST', body: JSON.stringify({ external }) })

  test('get-then-put with only storage awaits is atomic: 20 at once count 20', async () => {
    const ns = namespace((st) => new Naive(st), 'kv')
    await Promise.all(Array.from({ length: 20 }, () => hit(ns, false)))
    expect(ns.storage('x').dump().n).toBe(20)
  })

  test('a fetch between the get and the put opens the gate: the same code loses updates', async () => {
    const ns = namespace((st) => new Naive(st), 'kv')
    await Promise.all(Array.from({ length: 20 }, () => hit(ns, true)))
    expect(ns.storage('x').dump().n).toBeLessThan(20)
  })

  test('an injected crash resets the object and keeps what was written before it', async () => {
    const ns = namespace((st) => new Naive(st), 'kv')
    await hit(ns, false)
    ns.faults.arm((op) => op.kind === 'put', 'put n')
    await expect(hit(ns, false)).rejects.toThrow(/injected crash/)
    expect(ns.crashes).toBe(1)
    expect((await (await hit(ns, false)).json()).n).toBe(2)
  })
})

/* ================================================================== */

test.describe('double fire: two identical requests in the same millisecond', () => {
  test('POST /api/session as a stranger: two guests, no storage written', async () => {
    const env = makeEnv()
    const [a, b] = await both(() => account(env, '/api/session'))
    expect([a.status, b.status]).toEqual([200, 200])
    expect(env.VISITOR.slots.size).toBe(0)
  })

  test('POST /api/session with a token: the same visitor both times', async () => {
    const env = makeEnv()
    const token = await issueSession(env, GUEST_V, false)
    const [a, b] = await both(() => account(env, '/api/session', { token }))
    expect(a.body.visitor).toBe(GUEST_V)
    expect(b.body.visitor).toBe(GUEST_V)
  })

  test('POST /api/guard/ticket with one Turnstile token: one ticket, one refusal, both counted', async () => {
    const env = makeEnv({ TURNSTILE_SECRET: '1x0000000000000000000000000000000AA' })
    const used = new Set()
    /* siteverify is single-use per token, as Cloudflare's is. */
    const fetch = async (url, init) => {
      await sleep(2)
      const tok = init.body.get('response')
      if (used.has(tok)) return Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] })
      used.add(tok)
      return Response.json({ success: true, hostname: 'example.com', action: 'evan' })
    }
    const rs = await both(() => guard(env, '/api/guard/ticket', { body: { visitorId: GUEST, turnstileToken: 'tok-1' } }, { fetch }))
    expect(statuses(rs)).toEqual([200, 403])
    expect(counterTotal(env, 'ticketMint:')).toBe(2)
  })

  test('POST /api/evan, the same message twice: one answer, one "still answering", one model call, one charge', async () => {
    const env = makeEnv()
    const m = model()
    const ctx = makeCtx()
    const rs = await both(() => guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'what did you build?' } }, { inner: m.inner }, ctx))
    await ctx.flush()
    expect(statuses(rs)).toEqual([200, 429])
    expect(m.calls.length).toBe(1)
    const l = await ledger(env)
    expect(l.openReservations).toBe(0)
    expect(l.daySpentUsd).toBeGreaterThan(0)
    expect(memRows(env, GUEST, "SELECT * FROM messages WHERE role = 'user'").length).toBe(1)
    expect(memRows(env, GUEST, 'SELECT turns FROM visits')).toEqual([{ turns: 1 }])
    expect(memRows(env, GUEST, "SELECT v FROM meta WHERE k = 'lease_until'")).toEqual([])
  })

  test('POST /api/evan streamed, twice: one stream answers, the other is refused, one charge', async () => {
    const env = makeEnv()
    const m = model()
    const rs = await both(() => guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'hello there', stream: true } }, { inner: m.inner }))
    const refused = rs.filter((r) => /still answering|catching up/.test(r.text))
    expect(refused.length).toBe(1)
    expect(m.calls.length).toBe(1)
    expect((await ledger(env)).openReservations).toBe(0)
  })

  test('POST /api/v1/ask on one conversation, twice: one answer, one rate_limited, one charge', async () => {
    const env = makeEnv()
    const m = model()
    const rs = await both(() => guard(env, '/api/v1/ask', { body: { message: 'hi', conversation_id: 'conv_double_1' } }, { inner: m.inner }))
    expect(statuses(rs)).toEqual([200, 429])
    expect(m.calls.length).toBe(1)
    expect((await ledger(env)).openReservations).toBe(0)
  })

  test('POST /api/evan/goal twice: two planner calls (by design), both ledgers settled and equal', async () => {
    const env = makeEnv()
    const m = model({ text: '{"goal":"wander"}' })
    await both(() => guard(env, '/api/evan/goal', { body: { visitorId: GUEST, summary: { near: 'spawn' } } }, { chat: m.inner }))
    const [g, all] = [await ledger(env, 'goal'), await ledger(env)]
    expect(g.openReservations).toBe(0)
    expect(all.openReservations).toBe(0)
    expect(g.daySpentUsd).toBeCloseTo(all.daySpentUsd, 9)
  })

  test('POST /api/admin/kill twice: idempotent, killed once', async () => {
    const env = makeEnv()
    const rs = await both(() => guard(env, '/api/admin/kill', { body: { on: true }, headers: { authorization: `Bearer ${ADMIN}` } }))
    expect(rs.map((r) => r.body.killed)).toEqual([true, true])
    expect((await ledger(env)).killed).toBe(true)
  })

  test('passkey register/verify twice: one account, one passkey, one refusal', async () => {
    const env = makeEnv()
    const { guest, verify } = await startRegistration(env)
    const rs = await both(() => account(env, '/api/auth/passkey/register/verify', verify))
    expect(statuses(rs)).toEqual([200, 400])
    const db = visitorDb(env, guest.visitor)
    expect(db.prepare('SELECT COUNT(*) AS n FROM credentials').get().n).toBe(1)
    expect(JSON.parse(db.prepare("SELECT v FROM kv WHERE k = 'profile'").get().v).nickname).toBe('Casey')
  })

  test('passkey login/verify with one assertion, twice: one session, one "already used"', async () => {
    const env = makeEnv()
    const { auth, verify } = await startRegistration(env)
    await account(env, '/api/auth/passkey/register/verify', verify)
    const opts = (await account(env, '/api/auth/passkey/login/options')).body
    const credential = await auth.get(opts.publicKey)
    const rs = await both(() => account(env, '/api/auth/passkey/login/verify', { body: { challengeToken: opts.challengeToken, credential } }))
    expect(statuses(rs)).toEqual([200, 401])
  })

  test('logout twice with one account token: both answer with a fresh guest; the token is dead', async () => {
    const env = makeEnv()
    const token = await issueSession(env, ACCOUNT, true)
    const rs = await both(() => account(env, '/api/session/logout', { token }))
    expect(statuses(rs)).toEqual([200, 200])
    expect(rs[0].body.visitor).not.toBe(rs[1].body.visitor)
    expect(await getVisitor(req('/x', { token }), env)).toBeNull()
  })

  test('Forget me twice: everything gone, and nothing comes back', async () => {
    const env = makeEnv()
    const token = await issueSession(env, ACCOUNT, true)
    await memCall(env, ACCOUNT, 'remember', { kind: 'about', text: 'Plays the cello' })
    await seedVisit(env, ACCOUNT)
    const rs = await both(() => account(env, '/api/account/forget', { token }))
    expect(rs.some((r) => r.status === 200)).toBe(true)
    for (const r of rs) expect([200, 401]).toContain(r.status)
    expect(memRows(env, ACCOUNT, 'SELECT * FROM facts')).toEqual([])
    expect(memRows(env, ACCOUNT, 'SELECT * FROM visits')).toEqual([])
  })

  test('adopt guest memory twice: the visit, the visit count and the facts land once', async () => {
    const env = makeEnv()
    await seedVisit(env, GUEST_V, { said: 'Hello from the guest' })
    await memCall(env, GUEST_V, 'remember', { kind: 'about', text: 'Plays the cello' })
    const accountToken = await issueSession(env, ACCOUNT, true)
    const guestToken = await issueSession(env, GUEST_V, false)
    /* The import is slow on the wire, so both requests export the guest
     * before either deletes it: the double click that actually happens. */
    env.VISITOR_MEMORY.latency = (id, url) => (url.endsWith('/import') ? 15 : 0)
    const rs = await both(() => account(env, '/api/account/memory/adopt', { token: accountToken, body: { guestToken } }))
    expect(statuses(rs)).toEqual([200, 200])
    expect(memRows(env, ACCOUNT, 'SELECT * FROM visits').length).toBe(1)
    expect(memRows(env, ACCOUNT, "SELECT v FROM meta WHERE k = 'visits'")).toEqual([{ v: '1' }])
    expect(memRows(env, ACCOUNT, 'SELECT text FROM facts')).toEqual([{ text: 'Plays the cello' }])
    expect(memRows(env, GUEST_V, 'SELECT * FROM visits')).toEqual([])
  })

  test('PUT /api/profile twice: one nickname', async () => {
    const env = makeEnv()
    const token = await issueSession(env, ACCOUNT, true)
    const rs = await both(() => account(env, '/api/profile', { method: 'PUT', token, body: { nickname: 'Casey' } }))
    expect(statuses(rs)).toEqual([200, 200])
    expect((await account(env, '/api/profile', { method: 'GET', token })).body.nickname).toBe('Casey')
  })

  const SAVE = (edits = [[1, 136, 2, 'stone', 'air']]) => ({
    v: 1, updatedAt: 1767225600000,
    state: { dimension: 'overworld', position: [1.5, 137, 2.5], gamemode: 'adventure', time: 6000,
      inventory: { slots: [{ key: 'dirt', count: 3 }, null], armor: [], offhand: [], selected: 0 } },
    worlds: { overworld: { gen: 'g1-abc', edits } },
  })

  test('PUT /api/world twice with one baseRev: one revision; the duplicate is answered ok, not 409', async () => {
    const env = makeEnv()
    const token = await issueSession(env, ACCOUNT, true)
    const put = () => account(env, '/api/world', { method: 'PUT', token, body: { baseRev: 0, save: SAVE() } })
    const rs = await both(put)
    expect(statuses(rs)).toEqual([200, 200])
    expect(rs.map((r) => r.body.rev)).toEqual([1, 1])
    expect((await account(env, '/api/world', { method: 'GET', token })).body.rev).toBe(1)
    // A replay later is still the same revision; a DIFFERENT save on the old base is a conflict.
    expect((await put()).body).toMatchObject({ ok: true, rev: 1 })
    const other = await account(env, '/api/world', { method: 'PUT', token, body: { baseRev: 0, save: SAVE([[9, 9, 9, 'dirt', 'air']]) } })
    expect(other.status).toBe(409)
  })

  test('memory remember, the same fact twice: one fact', async () => {
    const env = makeEnv()
    await both(() => memCall(env, GUEST, 'remember', { kind: 'about', text: 'Runs a bakery' }))
    expect(memRows(env, GUEST, 'SELECT text FROM facts')).toEqual([{ text: 'Runs a bakery' }])
  })

  test('GuardCounter: 50 hits at once count exactly 50', async () => {
    const env = makeEnv()
    const windows = [{ w: 3600, n: 1000 }]
    await Promise.all(Array.from({ length: 50 }, () => rpc(env.GUARD_COUNTER, 'visitor:x', 'hit', { windows })))
    expect(counterTotal(env, 'visitor:x')).toBe(50)
  })

  test('AbuseLog: 20 appends at once, 20 events with distinct seq, counted 20', async () => {
    const env = makeEnv()
    await Promise.all(Array.from({ length: 20 }, () => rpc(env.ABUSE_LOG, 'global', 'append', { event: { type: 'limit' } })))
    const out = await rpc(env.ABUSE_LOG, 'global', 'read', { limit: 100 })
    expect(new Set(out.events.map((e) => e.seq)).size).toBe(20)
    expect(out.today.limit).toBe(20)
  })

  test('SpendLedger: one reserve key twice holds once; one settle twice books once', async () => {
    const env = makeEnv()
    const args = { usd: 0.01, dailyUsd: 5, monthlyUsd: 60, key: 'call-1' }
    const [a, b] = await both(() => rpc(env.SPEND_LEDGER, 'global', 'reserve', args))
    expect(a.id).toBe(b.id)
    expect((await ledger(env)).openReservations).toBe(1)
    await both(() => rpc(env.SPEND_LEDGER, 'global', 'settle', { id: a.id, usd: 0.004 }))
    await rpc(env.SPEND_LEDGER, 'global', 'settle', { id: a.id, usd: 0.004 })
    const l = await ledger(env)
    expect(l.openReservations).toBe(0)
    expect(l.daySpentUsd).toBeCloseTo(0.004, 9)
  })

  test('the visit summariser and Forget me at once: what was forgotten stays forgotten', async () => {
    const env = makeEnv()
    await seedVisit(env, GUEST)
    /* The alarm awaits the ledger (held 20 ms on the wire) and the model;
     * the input gate is open meanwhile; the forget lands in between. */
    env.SPEND_LEDGER.latency = () => 20
    let summarising = false
    await Promise.all([
      env.VISITOR_MEMORY.alarm(GUEST),
      (async () => {
        await sleep(8)
        summarising = env.SPEND_LEDGER.slots.size === 0
        await memCall(env, GUEST, 'forget')
      })(),
    ])
    expect(summarising).toBe(true)
    expect((await ledger(env)).daySpentUsd).toBe(0)
    expect(memRows(env, GUEST, 'SELECT * FROM facts')).toEqual([])
    expect(memRows(env, GUEST, 'SELECT * FROM visits')).toEqual([])
  })

  test('the summariser run twice at once (an alarm retry): the visit is summarised once', async () => {
    const env = makeEnv()
    await seedVisit(env, GUEST)
    await Promise.all([env.VISITOR_MEMORY.alarm(GUEST), env.VISITOR_MEMORY.alarm(GUEST)])
    const v = memRows(env, GUEST, 'SELECT consolidated, title FROM visits')
    expect(v).toEqual([{ consolidated: 1, title: 'A visit' }])
    expect(memRows(env, GUEST, 'SELECT text FROM facts').length).toBe(1)
    expect((await ledger(env)).openReservations).toBe(0)
  })
})

/* ================================================================== */

test.describe('replay after the first one finished', () => {
  test('the same chat message again, later, is a new turn (by design) and is charged once more', async () => {
    const env = makeEnv()
    const m = model()
    const body = { visitorId: GUEST, message: 'what did you build?' }
    expect((await guard(env, '/api/evan', { body }, { inner: m.inner })).status).toBe(200)
    expect((await guard(env, '/api/evan', { body }, { inner: m.inner, now: Date.now() + 2000 })).status).toBe(200)
    expect(m.calls.length).toBe(2)
    expect((await ledger(env)).openReservations).toBe(0)
  })

  test('a replayed passkey registration is refused even though the first landed', async () => {
    const env = makeEnv()
    const { verify } = await startRegistration(env)
    expect((await account(env, '/api/auth/passkey/register/verify', verify)).status).toBe(200)
    expect((await account(env, '/api/auth/passkey/register/verify', verify)).status).toBe(400)
  })
})

/* ================================================================== */

test.describe('crash halfway, then retry: every multi-step write converges', () => {
  test('a model call that dies mid-stream: no open reservation, the lease is released, the retry answers', async () => {
    const env = makeEnv()
    const m = model({ crash: 1 })
    const first = await guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'tell me more' } }, { inner: m.inner })
    expect(first.status).toBe(503)
    const l = await ledger(env)
    expect(l.openReservations).toBe(0)
    /* Unknown whether the dead call was billed: settled at the estimate. */
    expect(l.daySpentUsd).toBeGreaterThan(0)
    const retry = await guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'tell me more' } }, { inner: m.inner, now: Date.now() + 1000 })
    expect(retry.status).toBe(200)
  })

  test('the browser aborts a streamed turn mid-stream: the turn finishes whole, settles once, a message meanwhile is "busy"', async () => {
    const env = makeEnv()
    /* A model slow enough to abort under, streaming a piece first. */
    const calls = []
    const inner = async (args) => {
      calls.push(args.model)
      if (args.onText) args.onText('I worked on the data side. ')
      await sleep(60)
      return { model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'I worked on the data side. Happy to go deeper.' }], stop_reason: 'end_turn', usage: { input_tokens: 2000, output_tokens: 100 } }
    }
    const ctx = makeCtx()
    const res = await routeGuard(req('/api/evan', { body: { visitorId: GUEST, message: 'what did you build?', stream: true } }), env, ctx, { inner })
    expect(res.headers.get('content-type')).toMatch(/event-stream/)
    /* What fetch's AbortController does to a body being read: cancel it. */
    const reader = res.body.getReader()
    await reader.read()
    await reader.cancel(new DOMException('aborted', 'AbortError'))
    /* While the server is still finishing it, the visitor's next message is
     * refused as busy (src/aiEvan.js retries those), not answered twice. */
    const meanwhile = await guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'and then?' } }, { inner, now: Date.now() + 1000 })
    expect(meanwhile.status).toBe(429)
    expect(meanwhile.body.busy).toBe(true)
    await ctx.flush()
    expect(calls.length).toBe(1)
    const l = await ledger(env)
    expect(l.openReservations).toBe(0)
    expect(l.daySpentUsd).toBeGreaterThan(0)
    /* Memory holds the whole exchange, once, and the lease is free. */
    expect(memRows(env, GUEST, "SELECT * FROM messages WHERE role = 'user'").length).toBe(1)
    expect(memRows(env, GUEST, "SELECT * FROM messages WHERE role = 'assistant'").length).toBe(1)
    expect(memRows(env, GUEST, "SELECT v FROM meta WHERE k = 'lease_until'")).toEqual([])
    const after = await guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'and then?' } }, { inner, now: Date.now() + 2000 })
    expect(after.status).toBe(200)
  })

  test('the Worker dies after begin() took the lease: the retry is refused until the lease expires, then answers', async () => {
    const env = makeEnv()
    const now = Date.now()
    await memCall(env, GUEST, 'begin', { now, delta: { role: 'user', content: 'hi' } })
    const m = model()
    const soon = await guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'hi' } }, { inner: m.inner, now: now + 5000 })
    expect(soon.status).toBe(429)
    const later = await guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'hi' } }, { inner: m.inner, now: now + 91_000 })
    expect(later.status).toBe(200)
    expect(m.calls.length).toBe(1)
  })

  test('commit() crashes on its second row: nothing half-written, lease released, the retry commits once', async () => {
    const env = makeEnv()
    const m = model()
    env.VISITOR_MEMORY.faults.arm((op) => /INSERT INTO messages/.test(op.query) && op.bindings[1] === 'assistant', 'commit assistant row')
    const first = await guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'first try' } }, { inner: m.inner })
    expect(first.status).toBe(503)
    expect(memRows(env, GUEST, 'SELECT * FROM messages')).toEqual([])
    expect(memRows(env, GUEST, 'SELECT * FROM visits')).toEqual([])
    const retry = await guard(env, '/api/evan', { body: { visitorId: GUEST, message: 'first try' } }, { inner: m.inner, now: Date.now() + 1000 })
    expect(retry.status).toBe(200)
    expect(memRows(env, GUEST, "SELECT * FROM messages WHERE role = 'user'").length).toBe(1)
    expect(memRows(env, GUEST, "SELECT v FROM meta WHERE k = 'visits'")).toEqual([{ v: '1' }])
  })

  test('a reservation whose settle never comes expires into spend; a late settle reconciles instead of double booking', async () => {
    const env = makeEnv()
    const t0 = Date.now()
    const r = await rpc(env.SPEND_LEDGER, 'global', 'reserve', { usd: 0.05, dailyUsd: 5, monthlyUsd: 60, ttlMs: 1000, now: t0 })
    let l = await rpc(env.SPEND_LEDGER, 'global', 'status', { now: t0 + 2000 })
    expect(l.openReservations).toBe(0)
    expect(l.daySpentUsd).toBeCloseTo(0.05, 9)
    await rpc(env.SPEND_LEDGER, 'global', 'settle', { id: r.id, usd: 0.01, now: t0 + 3000 })
    await rpc(env.SPEND_LEDGER, 'global', 'settle', { id: r.id, usd: 0.01, now: t0 + 4000 })
    l = await rpc(env.SPEND_LEDGER, 'global', 'status', { now: t0 + 5000 })
    expect(l.daySpentUsd).toBeCloseTo(0.01, 9)
  })

  test('the goal sub-ledger reserves, then the global ledger is unreachable: the goal hold is given back', async () => {
    const goal = kvStorage({ check: () => {} })
    const inner = ledgerClient(null, goal)
    const outer = { reserve: async () => { throw new Error('ledger unreachable') }, settle: async () => {} }
    const nested = nestedLedger(inner, outer, { dailyUsd: 0.5, monthlyUsd: 5 })
    await expect(nested.reserve({ usd: 0.01, dailyUsd: 5, monthlyUsd: 60 })).rejects.toThrow(/unreachable/)
    const s = goal.dump().ledger
    expect(Object.keys(s.res)).toEqual([])
    expect(s.daySpent).toBe(0)
  })

  test('the goal sub-ledger refuses while the global reserve is in flight: the global hold is given back', async () => {
    const goal = kvStorage({ check: () => {} })
    const all = kvStorage({ check: () => {} })
    const nested = nestedLedger(ledgerClient(null, goal), ledgerClient(null, all), { dailyUsd: 0.001, monthlyUsd: 5 })
    const r = await nested.reserve({ usd: 0.01, dailyUsd: 5, monthlyUsd: 60 })
    expect(r).toMatchObject({ ok: false, scope: 'daily' })
    expect(Object.keys(all.dump().ledger.res)).toEqual([])
    expect(all.dump().ledger.daySpent).toBe(0)
  })

  test('the early reservation: overlaps the memory read, is swapped when the real call needs more, and is given back when no call happens', async () => {
    const storage = kvStorage({ check: () => {} })
    const cfg = guardConfig({})
    const calls = []
    const metered = meteredUpstream({
      env: {}, ctx: null, cfg, model: 'claude-haiku-5-5', ledger: ledgerClient(null, storage),
      inner: async (a) => { calls.push(Object.keys(storage.dump().ledger.res).length); return { model: 'claude-haiku-5-5', content: [], usage: { input_tokens: 10, output_tokens: 1 } } },
    })
    /* Swap: the real history is far past the allowance. */
    metered.prepare({ staticSystem: 'x', messages: [{ role: 'user', content: 'hi' }], tools: [] }, 0)
    await metered({ staticSystem: 'x', messages: [{ role: 'user', content: 'y'.repeat(200_000) }], tools: [] })
    let s = storage.dump().ledger
    /* The real hold is in place before the model runs (the early one may
     * still be on its way back). */
    expect(calls.length).toBe(1)
    expect(calls[0]).toBeGreaterThanOrEqual(1)
    expect(Object.keys(s.res)).toEqual([])
    expect(Object.keys(s.done).length).toBe(2)
    /* Discard: a turn that never calls the model holds nothing. */
    metered.prepare({ staticSystem: 'x', messages: [], tools: [] }, 1000)
    await metered.discard()
    s = storage.dump().ledger
    expect(Object.keys(s.res)).toEqual([])
    expect(s.daySpent).toBeGreaterThan(0)
    const before = s.daySpent
    await metered.discard()
    expect(storage.dump().ledger.daySpent).toBe(before)
  })

  test('an abuse-log append crashes between its writes: no gap, no orphan, the retry is seq 1', async () => {
    const env = makeEnv()
    env.ABUSE_LOG.faults.arm((op) => op.kind === 'put' && String(op.key).startsWith('e:'), 'event row')
    await expect(rpc(env.ABUSE_LOG, 'global', 'append', { event: { type: 'limit' } })).rejects.toThrow()
    await rpc(env.ABUSE_LOG, 'global', 'append', { event: { type: 'limit' } })
    const out = await rpc(env.ABUSE_LOG, 'global', 'read', {})
    expect(out.events.map((e) => e.seq)).toEqual([1])
    expect(out.today.limit).toBe(1)
  })

  test('passkey registration crashes after the challenge is spent: the same ceremony retried succeeds, one passkey', async () => {
    const env = makeEnv()
    const { guest, verify } = await startRegistration(env)
    env.VISITOR.faults.arm((op) => /INSERT INTO credentials/.test(op.query), 'store passkey')
    expect((await account(env, '/api/auth/passkey/register/verify', verify)).status).toBe(500)
    const retry = await account(env, '/api/auth/passkey/register/verify', verify)
    expect(retry.status).toBe(200)
    expect(retry.body.account).toBe(true)
    expect(visitorDb(env, guest.visitor).prepare('SELECT COUNT(*) AS n FROM credentials').get().n).toBe(1)
  })

  for (const [where, arm] of [
    ['in the memory wipe', (env) => env.VISITOR_MEMORY.faults.arm((op) => /DELETE FROM visits/.test(op.query), 'memory forget')],
    ['in the account wipe', (env) => env.VISITOR.faults.arm((op) => /DELETE FROM credentials/.test(op.query), 'account forget')],
  ]) {
    test(`Forget me crashes ${where}: the retry with the same session finishes the job`, async () => {
      const env = makeEnv()
      const { guest, verify } = await startRegistration(env)
      const token = (await account(env, '/api/auth/passkey/register/verify', verify)).body.token
      await memCall(env, guest.visitor, 'remember', { kind: 'about', text: 'Plays the cello' })
      arm(env)
      expect((await account(env, '/api/account/forget', { token })).status).toBe(500)
      const retry = await account(env, '/api/account/forget', { token })
      expect(retry.status).toBe(200)
      expect(memRows(env, guest.visitor, 'SELECT * FROM facts')).toEqual([])
      expect(visitorDb(env, guest.visitor).prepare('SELECT COUNT(*) AS n FROM credentials').get().n).toBe(0)
      expect(await getVisitor(req('/x', { token }), env)).toBeNull()
    })
  }

  test('adopt crashes after the import, before the guest copy is deleted: the retry does not import twice', async () => {
    const env = makeEnv()
    await seedVisit(env, GUEST_V, { said: 'Hello from the guest' })
    const accountToken = await issueSession(env, ACCOUNT, true)
    const guestToken = await issueSession(env, GUEST_V, false)
    env.VISITOR_MEMORY.faults.arm((op) => /DELETE FROM meta/.test(op.query), 'guest forget')
    expect((await account(env, '/api/account/memory/adopt', { token: accountToken, body: { guestToken } })).status).toBe(500)
    expect((await account(env, '/api/account/memory/adopt', { token: accountToken, body: { guestToken } })).status).toBe(200)
    expect(memRows(env, ACCOUNT, 'SELECT * FROM visits').length).toBe(1)
    expect(memRows(env, ACCOUNT, "SELECT v FROM meta WHERE k = 'visits'")).toEqual([{ v: '1' }])
    expect(memRows(env, GUEST_V, 'SELECT * FROM visits')).toEqual([])
  })

  test('a world save crashes after the world rows, before the revision: rolled back, the retry is rev 1', async () => {
    const env = makeEnv()
    const token = await issueSession(env, ACCOUNT, true)
    const save = { v: 1, updatedAt: 1, state: null, worlds: { overworld: { gen: 'g1', edits: [[1, 2, 3, 'stone', 'air']] }, nether: { gen: 'n1', edits: [] } } }
    env.VISITOR.faults.arm((op) => /INSERT INTO kv/.test(op.query) && op.bindings[0] === 'save', 'save meta')
    expect((await account(env, '/api/world', { method: 'PUT', token, body: { baseRev: 0, save } })).status).toBe(500)
    expect(visitorDb(env, ACCOUNT).prepare('SELECT COUNT(*) AS n FROM worlds').get().n).toBe(0)
    const retry = await account(env, '/api/world', { method: 'PUT', token, body: { baseRev: 0, save } })
    expect(retry.body).toMatchObject({ ok: true, rev: 1 })
  })

  test('the summariser crashes while applying: rolled back, the next alarm summarises once', async () => {
    const env = makeEnv()
    await seedVisit(env, GUEST)
    env.VISITOR_MEMORY.faults.arm((op) => /DELETE FROM messages/.test(op.query), 'apply summary')
    await expect(env.VISITOR_MEMORY.alarm(GUEST)).rejects.toThrow(/injected/)
    expect(memRows(env, GUEST, 'SELECT consolidated FROM visits')).toEqual([{ consolidated: 0 }])
    expect(memRows(env, GUEST, 'SELECT * FROM facts')).toEqual([])
    await env.VISITOR_MEMORY.alarm(GUEST)
    expect(memRows(env, GUEST, 'SELECT consolidated FROM visits')).toEqual([{ consolidated: 1 }])
    expect(memRows(env, GUEST, 'SELECT text FROM facts').length).toBe(1)
    expect((await ledger(env)).openReservations).toBe(0)
  })
})
