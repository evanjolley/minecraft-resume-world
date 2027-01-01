// Visitor memory Durable Object, one per visitor (rationale in docs/decisions.md): local SQLite reads, no shared writer,
// exact single-threaded caps, hibernation when idle. Fetch-based rather than RPC so specs can import it under Node.
import { MemoryStore, doSql } from './memory.js'
import { consolidatePending } from './consolidate.js'
import { summariserFor, MEMORY_MODEL } from './upstream.js'
import { mockSummariser } from './mock.js'
import { meteredUpstream, ledgerClient } from '../guard/meter.js'
import { guardConfig } from '../guard/config.js'

const METHODS = new Set(['begin', 'commit', 'release', 'remember', 'forget', 'snapshot', 'render', 'standing', 'export', 'import'])

// The visit summariser runs from the alarm through the same meter as chat, so the ledger sees every dollar.
export function meteredSummariser(env, ctx) {
  const mock = env?.AGENT_MOCK_MODEL === '1' && !env?.ANTHROPIC_API_KEY
  if (!mock && !env?.ANTHROPIC_API_KEY) return null
  const wrap = (inner) => meteredUpstream({
    env, ctx, inner, ledger: ledgerClient(env), model: env?.MEMORY_MODEL || MEMORY_MODEL,
    cfg: guardConfig(env), meta: { channel: 'summary' },
  })
  const mockCall = async (a) => ({ content: [{ type: 'text', text: await mockSummariser(a) }], usage: { input_tokens: 0, output_tokens: 0 }, model: 'mock' })
  return mock ? summariserFor(env, wrap, mockCall) : summariserFor(env, wrap)
}

export class VisitorMemory {
  constructor(state, env) {
    this.state = state
    this.env = env
    this.store = new MemoryStore(doSql(state.storage.sql))
    // Each write method runs in one SQLite transaction (test/140-concurrency).
    this.atomic = typeof state.storage.transactionSync === 'function'
      ? (fn) => state.storage.transactionSync(fn) : (fn) => fn()
    this.store.atomic = this.atomic
  }

  async fetch(request) {
    const method = new URL(request.url).pathname.slice(1)
    if (!METHODS.has(method)) return new Response('no such method', { status: 404 })
    const args = await request.json().catch(() => ({}))
    const now = Date.now()
    let out
    if (method === 'snapshot' || method === 'render') out = this.store[method](now)
    else if (method === 'forget') out = this.atomic(() => this.store.forget())
    // Keeps a failed turn's line so the next failure says something else.
    else if (method === 'release') out = this.atomic(() => this.store.release({ errorLine: typeof args.errorLine === 'string' ? args.errorLine.slice(0, 200) : null, now }))
    else if (method === 'export') out = this.store.exportAll()
    else if (method === 'import') out = this.atomic(() => this.store.importAll(args.dump, now, args.from))
    else out = this.atomic(() => this.store[method]({ now, ...args }))
    if (method === 'commit' || method === 'forget' || method === 'import') await this.schedule(now)
    return Response.json(out ?? null)
  }

  async schedule(now) {
    const at = this.store.nextAlarm(now)
    if (at) await this.state.storage.setAlarm(at)
    else await this.state.storage.deleteAlarm()
  }

  async alarm() {
    const now = Date.now()
    if (this.atomic(() => this.store.expire(now))) {
      // deleteAll also clears the alarm, so an expired visitor costs nothing.
      await this.state.storage.deleteAll()
      return
    }
    const summarise = meteredSummariser(this.env, this.state)
    await consolidatePending(this.store, summarise ?? (async () => { throw new Error('no key') }), now)
    await this.schedule(now)
  }
}

export function memoryClient(stub) {
  const call = (method) => async (args = {}) => {
    const res = await stub.fetch(`https://memory/${method}`, {
      method: 'POST', body: JSON.stringify(args),
    })
    if (!res.ok) throw new Error(`memory.${method} ${res.status}`)
    return res.json()
  }
  return {
    begin: call('begin'),
    commit: call('commit'),
    release: call('release'),
    remember: call('remember'),
    forget: call('forget'),
    snapshot: call('snapshot'),
    standing: call('standing'),
    export: call('export'),
    import: call('import'),
  }
}
