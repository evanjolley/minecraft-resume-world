import {
  counterHit, ledgerReserve, ledgerSettle, ledgerStatus, ledgerKill, logAppend, logRead,
} from './cores.js'

/*
 * THE GUARD'S DURABLE OBJECTS. Thin shells: each one turns a JSON RPC into a
 * call on a core in cores.js, with ctx.storage as the storage.
 *
 *   GuardCounter  one instance PER KEY ("visitor:v_abc", "ip:203.0.113.0/24").
 *                 Sharding by key means no single object is a hot spot, and
 *                 each count is exact because one object is one thread.
 *   SpendLedger   ONE instance, named "global". Every model call on the site
 *                 reserves here first. A single object is a throughput limit
 *                 (~1k req/s), which is three orders of magnitude above what
 *                 a $5/day budget can pay for, so it never binds.
 *   AbuseLog      ONE instance, named "global". Append-only ring of events.
 *
 * SQLite-backed (wrangler.toml new_sqlite_classes), used through the KV API,
 * which the SQLite backend supports and which is all a counter needs.
 */

class RpcObject {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; this.storage = ctx.storage }
  async fetch(request) {
    let body
    try { body = await request.json() } catch { return Response.json({ error: 'bad rpc' }, { status: 400 }) }
    const fn = this.methods()[body?.method]
    if (!fn) return Response.json({ error: 'no such method' }, { status: 404 })
    return Response.json({ result: await fn(this.storage, body.args ?? {}) })
  }
}

export class GuardCounter extends RpcObject {
  methods() { return { hit: counterHit } }
}

export class SpendLedger extends RpcObject {
  methods() { return { reserve: ledgerReserve, settle: ledgerSettle, status: ledgerStatus, kill: ledgerKill } }
}

export class AbuseLog extends RpcObject {
  methods() { return { append: logAppend, read: logRead } }
}

/** Call a method on the named instance of a namespace. */
export async function rpc(ns, name, method, args) {
  const stub = ns.get(ns.idFromName(name))
  const res = await stub.fetch('https://guard.internal/rpc', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, args }),
  })
  if (!res.ok) throw new Error(`guard rpc ${method}: ${res.status}`)
  return (await res.json()).result
}
