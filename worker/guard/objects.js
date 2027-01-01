import {
  counterHit, ledgerReserve, ledgerSettle, ledgerStatus, ledgerKill, logAppend, logRead,
} from './cores.js'

// Durable Object shells over cores.js. GuardCounter is one instance per key so no hot spot; SpendLedger and
// AbuseLog are single instances named "global" (about 1k req/s, far above what the budget can pay for).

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

export async function rpc(ns, name, method, args) {
  const stub = ns.get(ns.idFromName(name))
  const res = await stub.fetch('https://guard.internal/rpc', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, args }),
  })
  if (!res.ok) throw new Error(`guard rpc ${method}: ${res.status}`)
  return (await res.json()).result
}
