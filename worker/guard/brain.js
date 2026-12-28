import * as PROMPT from '../prompt.generated.js'
import { handleEvan, STATIC_SYSTEM } from '../agent/route.js'
import { callChat, CHAT_MODEL } from '../agent/upstream.js'
import { mockUpstream } from '../agent/mock.js'
import { meteredUpstream, ledgerClient } from './meter.js'
import { createOutputFilter, canaryFor, canaryLine, extraTermsFor } from './filter.js'
import { logEvent } from './abuse.js'

/*
 * THE ADAPTER BETWEEN THE GUARD AND THE BRAIN.
 *
 * The brain (worker/agent/*) belongs to another workstream and will change.
 * This file is the only place the guard touches it, and it touches it through
 * the seams handleEvan already has for tests (`deps`):
 *
 *   deps.upstream  the model call, wrapped in the meter (no reservation, no call)
 *   deps.gate      the output filter (canary, never-say, floor, prompt echo)
 *   deps.system    the static prompt with the canary line appended
 *
 * When the brain grows a streaming runTurn({ visitorId, channel, messages }),
 * the same three things wrap it here and nothing in router.js or api.js moves.
 *
 * THE STUB RULE IS PRESERVED. handleEvan refuses to let the stub prompt reach
 * a real model, but only when deps.upstream is NOT injected. So this file
 * injects an upstream only when handleEvan itself would have used one: a real
 * key with a real prompt, or the local mock.
 */

const IS_STUB = PROMPT.IS_STUB === true

/** The model the brain will call, for the reservation estimate. */
export const brainModel = (env) => env?.AGENT_MODEL || CHAT_MODEL

/** Which upstream handleEvan would choose, or null to let it refuse itself. */
function innerUpstream(env, deps) {
  if (deps.inner) return deps.inner
  if (env.ANTHROPIC_API_KEY && !IS_STUB) return (a) => callChat({ env, ...a })
  if (!env.ANTHROPIC_API_KEY && env.AGENT_MOCK_MODEL === '1') return mockUpstream
  return null
}

const filterCache = new Map()
async function filterFor(env, deps) {
  const canary = await canaryFor(env)
  const system = (deps.system ?? STATIC_SYSTEM) + canaryLine(canary)
  const extraTerms = extraTermsFor(env)
  const key = `${canary}|${system.length}|${extraTerms.join('\u0000')}`
  let f = filterCache.get(key)
  if (!f) {
    f = createOutputFilter({ prompt: deps.prompt ?? PROMPT, canary, system, chunks: deps.chunks ?? PROMPT.CHUNKS ?? [], extraTerms })
    if (filterCache.size > 8) filterCache.clear()
    filterCache.set(key, f)
  }
  return { filter: f, system, canary }
}

/**
 * One turn through the brain with every guard attached.
 *
 * @param {object} a
 * @param {object} a.env
 * @param {object} a.ctx
 * @param {Request} a.request   an internal POST /api/evan request (body already decided)
 * @param {object} a.cfg        guardConfig(env)
 * @param {string} a.channel    'world' | 'api'
 * @param {object} [a.deps]     test seams: inner, ledgerStorage, memory, system, prompt, chunks
 * @returns {Promise<{ status:number, reply:object, capped:null|{scope,retryAfter}, blocked:null|string }>}
 */
export async function askBrain({ env, ctx, request, cfg, channel, meta = {}, deps = {} }) {
  const state = { capped: null, blocked: null, spentUsd: 0 }
  const { filter, system } = await filterFor(env, deps)
  const inner = innerUpstream(env, deps)
  const model = brainModel(env)

  const brainDeps = { system, gate: loggingGate(filter, env, ctx, state, { channel, ...meta }) }
  if (deps.memory) brainDeps.memory = deps.memory
  if (deps.chunks) brainDeps.chunks = deps.chunks
  if (inner) {
    const metered = meteredUpstream({
      env, ctx, inner, model, cfg,
      ledger: ledgerClient(env, deps.ledgerStorage),
      meta: { channel, ...meta },
      onSpend: (usd) => { state.spentUsd += usd },
    })
    brainDeps.upstream = async (args) => {
      const r = await metered(args)
      if (r?.capped) state.capped = { scope: r.capped, retryAfter: r.retryAfter }
      return r
    }
  }

  const res = await handleEvan(request, env, brainDeps)
  let reply
  try { reply = await res.json() } catch { reply = { content: [], stop_reason: 'end_turn' } }

  /* Defence in depth: the final reply is checked again, whole, on its way out.
   * runTurn already screened each model reply with the same filter, so this
   * only fires if some path in the brain skipped it. */
  if (Array.isArray(reply?.content)) {
    const screened = filter.screen(reply.content)
    if (screened.blocked) {
      state.blocked = state.blocked ?? screened.blocked
      logEvent(env, ctx, { type: 'output_blocked', kind: screened.blocked, where: 'final', channel, ...meta })
      reply = { ...reply, content: screened.content, stop_reason: 'end_turn', blocked: screened.blocked }
    }
  }
  return { status: res.status, reply, capped: state.capped, blocked: state.blocked, spentUsd: state.spentUsd, filter }
}

function loggingGate(filter, env, ctx, state, meta) {
  return {
    check: filter.check,
    screen(content) {
      const out = filter.screen(content)
      if (out.blocked) {
        state.blocked = out.blocked
        logEvent(env, ctx, { type: 'output_blocked', kind: out.blocked, where: 'turn', ...meta })
      }
      return out
    },
  }
}

export { STATIC_SYSTEM }
