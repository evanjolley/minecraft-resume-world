/*
 * Pre-token Worker overhead, in-process: time from a POST /api/evan arriving
 * to the model call starting, with every Durable Object hop held on the wire
 * for HOP ms (test/helpers/do-harness.js). No browser, no real model.
 *   node test/helpers/pretoken-bench.mjs [hopMs=20] [runs=20]
 */
import { routeGuard } from '../../worker/guard/router.js'
import { GuardCounter, SpendLedger, AbuseLog } from '../../worker/guard/objects.js'
import { resetLocalCounters } from '../../worker/guard/limits.js'
import { Visitor } from '../../worker/world/visitor.js'
import { VisitorMemory } from '../../worker/agent/visitorMemory.js'
import { namespace } from './do-harness.js'

const HOP = Number(process.argv[2] ?? 20)
const RUNS = Number(process.argv[3] ?? 20)

function makeEnv() {
  const env = { SESSION_SECRET: 'test-secret-that-is-at-least-32-characters-long', AGENT_MOCK_MODEL: '1' }
  const envOf = () => env
  env.VISITOR = namespace((st, e) => new Visitor(st, e), 'sql', envOf)
  env.VISITOR_MEMORY = namespace((st, e) => new VisitorMemory(st, e), 'sql', envOf)
  env.GUARD_COUNTER = namespace((st, e) => new GuardCounter(st, e), 'kv', envOf)
  env.SPEND_LEDGER = namespace((st, e) => new SpendLedger(st, e), 'kv', envOf)
  env.ABUSE_LOG = namespace((st, e) => new AbuseLog(st, e), 'kv', envOf)
  for (const k of ['VISITOR', 'VISITOR_MEMORY', 'GUARD_COUNTER', 'SPEND_LEDGER', 'ABUSE_LOG']) env[k].latency = () => HOP
  return env
}

const times = []
for (let i = 0; i < RUNS; i++) {
  resetLocalCounters?.()
  const env = makeEnv()
  let t0 = 0
  let first = 0
  const inner = async () => {
    if (!first) first = performance.now()
    return { model: 'claude-haiku-5-5', content: [{ type: 'text', text: 'Sure.' }], stop_reason: 'end_turn', usage: { input_tokens: 10, output_tokens: 2 } }
  }
  const visitorId = `bQQQQQQQQQQQQQQQQQQQQQ${String(i).padStart(2, '0')}`
  const req = new Request('https://world.example/api/evan', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'cf-connecting-ip': `203.0.113.${i + 1}` },
    body: JSON.stringify({ visitorId, message: 'what did you build?' }),
  })
  t0 = performance.now()
  const res = await routeGuard(req, env, { waitUntil() {} }, { inner })
  await res.text()
  if (res.status !== 200) throw new Error(`status ${res.status}`)
  times.push(first - t0)
}
times.sort((a, b) => a - b)
const med = times[times.length >> 1]
console.log(JSON.stringify({ hopMs: HOP, runs: RUNS, medianMs: +med.toFixed(1), hops: +(med / HOP).toFixed(2) }))
