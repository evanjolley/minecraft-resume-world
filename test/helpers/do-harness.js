import { AsyncLocalStorage } from 'node:async_hooks'
import { DatabaseSync } from 'node:sqlite'

import { GuardCounter, SpendLedger, AbuseLog } from '../../worker/guard/objects.js'
import { Visitor } from '../../worker/world/visitor.js'
import { VisitorMemory } from '../../worker/agent/visitorMemory.js'
import { MemoryStore, nodeSql, LIMITS } from '../../worker/agent/memory.js'

// Worker fakes for the specs that run Worker code in Node.
// sqlAdapter, mapStorage, sqlState and fakeNamespace are the plain fakes: no gate, one instance per id.
// namespace() below models Durable Objects with the input gate, for test/140-concurrency.spec.js.
// One event at a time per object; awaiting its own storage keeps the gate shut, awaiting anything else (any stub call) opens it. Different objects run concurrently. AsyncLocalStorage tracks the current object.
// faults.arm(pred): the next matching storage write throws once; the instance is dropped and rebuilt, storage stays, transactions roll back.

const als = new AsyncLocalStorage()

class Gate {
  constructor() { this.busy = false; this.waiters = [] }
  async enter() {
    while (this.busy) await new Promise((r) => this.waiters.push(r))
    this.busy = true
  }
  leave() {
    this.busy = false
    this.waiters.shift()?.()
  }
}

export async function outside(fn) {
  const g = als.getStore()
  if (!g) return fn()
  g.leave()
  try { return await als.exit(fn) } finally { await g.enter() }
}

class InjectedCrash extends Error {
  constructor(what) { super(`injected crash at ${what}`); this.injected = true }
}

function faultSwitch() {
  const rules = []
  return {
    fired: [],
    arm(pred, label = 'write') { const r = { pred, label, hit: false }; rules.push(r); return r },
    clear() { rules.length = 0 },
    check(op) {
      const r = rules.find((x) => !x.hit && x.pred(op))
      if (!r) return
      r.hit = true
      this.fired.push(r.label)
      throw new InjectedCrash(r.label)
    },
  }
}

const cursor = (rows) => ({ toArray: () => rows, one: () => rows[0] })
const byCodeUnit = (a, b) => (a < b ? -1 : Number(a > b))
const noop = () => undefined
const resolved = () => Promise.resolve()

/** storage.sql over node:sqlite. A non-select without bindings goes through db.exec, so multi-statement DDL works. */
export function sqlAdapter({ db = new DatabaseSync(':memory:'), beforeWrite } = {}) {
  return {
    exec(query, ...bindings) {
      const isSelect = /^\s*select/i.test(query)
      if (isSelect) return cursor(db.prepare(query).all(...bindings))
      beforeWrite?.(query, bindings)
      if (bindings.length) db.prepare(query).run(...bindings)
      else db.exec(query)
      return cursor([])
    },
  }
}

/** KV-style Durable Object storage over a Map, values cloned in and out. `m` is exposed for inspection. */
export function mapStorage() {
  const m = new Map()
  return {
    m,
    get: (k) => Promise.resolve(structuredClone(m.get(k))),
    put: (k, v) => { m.set(k, structuredClone(v)); return Promise.resolve() },
    delete: (k) => Promise.resolve(m.delete(k)),
    list: ({ prefix = '', reverse = false, limit = Infinity } = {}) => {
      let keys = m.keys().filter((k) => k.startsWith(prefix)).toArray().toSorted(byCodeUnit)
      if (reverse) keys.reverse()
      keys = keys.slice(0, limit)
      return Promise.resolve(new Map(keys.map((k) => [k, structuredClone(m.get(k))])))
    },
  }
}

/** DO state for the SQL-backed classes (Visitor, VisitorMemory); alarms are no-ops. */
export const sqlState = () => ({
  storage: { sql: sqlAdapter(), setAlarm: resolved, deleteAlarm: resolved, deleteAll: resolved },
  waitUntil: noop,
})

/** A DO namespace with no input gate: make() builds the instance for a new id. */
export function fakeNamespace(make) {
  const objects = new Map()
  return {
    objects,
    idFromName: (n) => n,
    get(id) {
      if (!objects.has(id)) objects.set(id, make())
      const o = objects.get(id)
      return { fetch: (url, init) => o.fetch(new Request(url, init)) }
    },
  }
}

/** AI Evan's memory over a fresh in-memory node:sqlite; limits default to the shipped LIMITS. */
export const memoryStore = (limits) => new MemoryStore(nodeSql(new DatabaseSync(':memory:')), limits)

/** memoryStore with the rate and budget limits lifted, for specs that are not about them. */
export const unlimitedMemory = () => memoryStore({ ...LIMITS, minTurnGapMs: 0, dailyTokenBudget: 1e12, maxTurnsPerVisit: 1e6 })

/** The guard's three KV objects, as plain fake namespaces. */
export const guardBindings = () => ({
  GUARD_COUNTER: fakeNamespace(() => new GuardCounter({ storage: mapStorage() }, {})),
  SPEND_LEDGER: fakeNamespace(() => new SpendLedger({ storage: mapStorage() }, {})),
  ABUSE_LOG: fakeNamespace(() => new AbuseLog({ storage: mapStorage() }, {})),
})

/** The per-visitor SQL objects, as plain fake namespaces. */
export const visitorBindings = () => ({
  VISITOR: fakeNamespace(() => new Visitor(sqlState(), {})),
  VISITOR_MEMORY: fakeNamespace(() => new VisitorMemory(sqlState(), {})),
})

export function kvStorage(faults) {
  let m = new Map()
  const clone = (v) => (v === undefined ? undefined : structuredClone(v))
  const api = {
    get: async (k) => clone(m.get(k)),
    put: async (k, v) => {
      if (typeof k === 'object') { for (const [kk, vv] of Object.entries(k)) await api.put(kk, vv); return }
      faults.check({ kind: 'put', key: k, value: v })
      m.set(k, clone(v))
    },
    delete: async (k) => { faults.check({ kind: 'delete', key: k }); return m.delete(k) },
    list: async ({ prefix = '', reverse = false, limit = Infinity } = {}) => {
      let keys = [...m.keys()].filter((k) => k.startsWith(prefix)).sort()
      if (reverse) keys.reverse()
      keys = keys.slice(0, limit)
      return new Map(keys.map((k) => [k, clone(m.get(k))]))
    },
    async transaction(fn) {
      const before = new Map([...m].map(([k, v]) => [k, clone(v)]))
      try { return await fn(api) } catch (e) { m = before; throw e }
    },
    dump: () => Object.fromEntries([...m].map(([k, v]) => [k, clone(v)])),
  }
  return api
}

function sqlStorage(faults) {
  const db = new DatabaseSync(':memory:')
  let depth = 0
  const sql = sqlAdapter({
    db,
    beforeWrite: (query, bindings) => {
      if (!/^\s*create/i.test(query)) faults.check({ kind: 'sql', query, bindings })
    },
  })
  return {
    sql,
    db,
    // Savepoints nest.
    transactionSync(fn) {
      const name = `t${depth++}`
      db.exec(`SAVEPOINT ${name}`)
      try {
        const out = fn()
        db.exec(`RELEASE ${name}`)
        return out
      } catch (e) {
        db.exec(`ROLLBACK TO ${name}`); db.exec(`RELEASE ${name}`)
        throw e
      } finally { depth-- }
    },
    alarmAt: null,
    async setAlarm(t) { this.alarmAt = t },
    async deleteAlarm() { this.alarmAt = null },
    async deleteAll() {
      for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all()) {
        db.exec(`DELETE FROM ${name}`)
      }
      this.alarmAt = null
    },
  }
}

/**
 * @param {(state, env) => object} make   builds the object class instance
 * @param {'kv'|'sql'} kind
 * @param {() => object} envOf            the env the objects see (lazy)
 */
export function namespace(make, kind, envOf = () => ({})) {
  const faults = faultSwitch()
  const slots = new Map()
  const ns = {
    faults,
    slots,
    crashes: 0,
    idFromName: (n) => n,
    slot(id) {
      let s = slots.get(id)
      if (!s) {
        const storage = kind === 'sql' ? sqlStorage(faults) : kvStorage(faults)
        s = { gate: new Gate(), state: { storage, waitUntil: () => {} }, inst: null }
        slots.set(id, s)
      }
      if (!s.inst) s.inst = make(s.state, envOf())
      return s
    },
    instance: (id) => ns.slot(id).inst,
    storage: (id) => ns.slot(id).state.storage,
    async deliver(id, method, ...args) {
      const s = ns.slot(id)
      await s.gate.enter()
      try {
        return await als.run(s.gate, () => s.inst[method](...args))
      } catch (e) {
        s.inst = null
        ns.crashes++
        throw e
      } finally {
        s.gate.leave()
      }
    },
    // Per-hop latency (id, url) -> ms, to force a chosen interleaving.
    latency: null,
    get(id) {
      return {
        fetch: (url, init) => outside(async () => {
          const ms = ns.latency?.(id, String(url))
          if (ms) await new Promise((r) => setTimeout(r, ms))
          return ns.deliver(id, 'fetch', new Request(url, init))
        }),
      }
    },
    alarm: (id) => outside(() => ns.deliver(id, 'alarm')),
  }
  return ns
}
