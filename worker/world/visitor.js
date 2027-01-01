import { VisitorStore } from './store.js'

// SQLite backend is fixed at first deploy. Plain fetch() class, not native RPC, so specs can import worker/main.js in node.

const VISITOR_METHODS = ['getProfile', 'setNickname', 'addCredential', 'getCredential',
  'setSignCount', 'consumeChallenge', 'credentialCount', 'getSave', 'putSave', 'forget',
  'sessionGen', 'bumpSessionGen', 'register', 'login']

export class Visitor {
  constructor(ctx, env) {
    this.ctx = ctx
    this.env = env
    this.store = new VisitorStore(ctx.storage.sql)
    // One SQLite transaction per call, so a crash cannot leave half a save (test/140-concurrency).
    this.atomic = typeof ctx.storage.transactionSync === 'function'
      ? (fn) => ctx.storage.transactionSync(fn) : (fn) => fn()
  }

  async fetch(request) {
    let call
    try { call = await request.json() } catch { return new Response('bad json', { status: 400 }) }
    if (!VISITOR_METHODS.includes(call?.method)) return new Response('no such method', { status: 404 })
    const result = this.atomic(() => this.store[call.method](...(Array.isArray(call.args) ? call.args : [])))
    return new Response(JSON.stringify({ result: result ?? null }),
      { headers: { 'content-type': 'application/json' } })
  }
}
