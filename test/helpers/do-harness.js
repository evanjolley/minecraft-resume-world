import { AsyncLocalStorage } from 'node:async_hooks'
import { DatabaseSync } from 'node:sqlite'

/*
 * FAKE DURABLE OBJECTS THAT RACE LIKE REAL ONES, AND CRASH ON DEMAND.
 * Used by test/140-concurrency.spec.js.
 *
 * The older worker specs (55, 60, 130, 132) call a Durable Object's fetch
 * directly, so two requests to one object interleave at EVERY await,
 * storage included. That is stricter than Cloudflare in one place and
 * looser in another, and neither finds the races that matter. This models
 * the runtime's input gate:
 *
 *   - One object runs one event at a time. While an event awaits ITS OWN
 *     STORAGE the gate stays shut, so a get-then-put on storage is atomic,
 *     as it is on Cloudflare.
 *   - When an event awaits anything else (a fetch, another object's stub,
 *     a model call) the gate OPENS and the next queued event runs. That is
 *     where real lost updates and resurrections happen.
 *   - Two different objects run truly concurrently.
 *
 * "Anything else" is every call through a stub from this harness: the stub
 * leaves the caller's gate on the way out and re-enters it on the way back.
 * AsyncLocalStorage carries "which object's event am I in" across awaits.
 *
 * FAULTS. Every namespace has `faults.arm(pred)`: the next storage write
 * (a KV put/delete or a SQL write) that `pred` matches throws, once. The
 * throw escapes the event, and the object is reset the way Cloudflare
 * resets one: the instance (its memory) is dropped and rebuilt on the next
 * call, storage stays. Writes that already landed stay landed, unless they
 * were inside storage.transaction / transactionSync, which roll back. That
 * is the worst honest case: a crash between two awaited writes keeps the
 * first one.
 */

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

/** Await `fn` as non-storage I/O: the current object's input gate opens. */
export async function outside(fn) {
  const g = als.getStore()
  if (!g) return fn()
  g.leave()
  try { return await als.exit(fn) } finally { await g.enter() }
}

export class InjectedCrash extends Error {
  constructor(what) { super(`injected crash at ${what}`); this.injected = true }
}

function faultSwitch() {
  const rules = []
  return {
    fired: [],
    /** The next write matching pred throws, once. Returns the rule. */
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

/* ---- KV storage with transactions ---- */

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
    /* All or nothing, like ctx.storage.transaction. */
    async transaction(fn) {
      const before = new Map([...m].map(([k, v]) => [k, clone(v)]))
      try { return await fn(api) } catch (e) { m = before; throw e }
    },
    dump: () => Object.fromEntries([...m].map(([k, v]) => [k, clone(v)])),
  }
  return api
}

/* ---- SQLite storage with transactionSync ---- */

export function sqlStorage(faults) {
  const db = new DatabaseSync(':memory:')
  let depth = 0
  const sql = {
    exec(query, ...bindings) {
      const isSelect = /^\s*select/i.test(query)
      if (!isSelect && !/^\s*create/i.test(query)) faults.check({ kind: 'sql', query, bindings })
      if (!bindings.length && !isSelect) { db.exec(query); return { toArray: () => [], one: () => undefined } }
      const stmt = db.prepare(query)
      if (isSelect) { const rows = stmt.all(...bindings); return { toArray: () => rows, one: () => rows[0] } }
      stmt.run(...bindings)
      return { toArray: () => [], one: () => undefined }
    },
  }
  return {
    sql,
    db,
    /* All or nothing, like ctx.storage.transactionSync (savepoints nest). */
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

/* ---- a namespace of gated objects ---- */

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
    /** The live instance (for assertions), built if needed. */
    instance: (id) => ns.slot(id).inst,
    storage: (id) => ns.slot(id).state.storage,
    /** Run one event on an object, through its input gate. */
    async deliver(id, method, ...args) {
      const s = ns.slot(id)
      await s.gate.enter()
      try {
        return await als.run(s.gate, () => s.inst[method](...args))
      } catch (e) {
        /* An exception out of an event resets the object; storage stays. */
        s.inst = null
        ns.crashes++
        throw e
      } finally {
        s.gate.leave()
      }
    },
    /* Network latency for a hop, (id, url) -> ms. Lets a spec hold one
     * call on the wire so a chosen interleaving happens every run instead
     * of by microtask luck. */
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
