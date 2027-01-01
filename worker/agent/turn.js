// One turn of AI Evan. The server holds the transcript and the browser sends only the new message, so the turn cap and
// token budget cannot be forged. Nothing is written until commit.
import { SERVER_TOOL_NAMES, runServerTool, toolsFor } from './tools.js'
import { CONDUCT_TOOL, STANDING, WARNING_LINE, LEFT_NOTE } from './conduct.js'
import { retrieveForTurn, renderTurnContext } from './knowledge.js'
import { openerNote, isOpening } from './opener.js'
import { routeTurn, logRoute, MODELS } from './models.js'
import { createVoiceFilter, filterText } from './declaude.js'
import { renderWorldNote, renderPlaceNote, sanitizeWorldContext } from './worldContext.js'
import { pickFallback } from './fallbacks.js'
import { mirrorNote } from './mirror.js'

// Client tools whose result the model need not hear; skipping the second call saves seconds on the first reply.
const FIRE_AND_FORGET = new Set(['set_player_name'])

function lastVisitorLine(history) {
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i]
    if (m.role === 'user' && typeof m.content === 'string') return m.content
  }
  return ''
}

// Early reservation's assumed history size. Only affects how often a bigger hold costs a round trip, never the spend cap.
const HISTORY_ALLOWANCE_CHARS = 24_000

const TURN_CAPS = {
  maxServerCalls: 4,
}

/**
 * @param {object} a
 * @param {object} a.memory      MemoryStore, or the Durable Object client (same methods, async)
 * @param {object} a.delta       { role:'user', content: string | tool_result[] }
 * @param {string[]} a.clientTools  names of the tools the browser has
 * @param {Function} a.upstream  ({ staticSystem, memoryBlock, messages, tools }) -> reply
 * @param {string} a.staticSystem
 * @param {Array} a.chunks       Evan's knowledge
 * @param {object} a.gate        createGate(...) from worker/allowlist.js
 * @param {number} a.now
 */
export async function runTurn({ memory, delta, clientTools, upstream, staticSystem, chunks, gate, now, env = {}, onText = null, channel = 'world', worldContext = null, trace = null }) {
  const t = trace ?? {}
  const commit = async (a) => {
    const r = await memory.commit(a)
    t.committed = true
    if (r?.visitId != null) t.visitId = r.visitId
    return r
  }
  // The spend reservation overlaps begin() (worker/guard/meter.js prepare). Every exit without a model call gives it back.
  const tools = toolsFor(clientTools)
  upstream.prepare?.({ staticSystem, messages: [delta], tools }, HISTORY_ALLOWANCE_CHARS)
  let begun
  try {
    begun = await memory.begin({ now, delta })
  } catch (e) {
    await upstream.discard?.()
    throw e
  }
  if (!begun.ok) {
    await upstream.discard?.()
    t.refused = true
    return { status: begun.status, reply: begun.left ? gone() : { ...say(begun.refuse), ...(begun.busy ? { busy: true } : {}) } }
  }

  t.visitId = begun.visitId
  t.position = begun.history.length

  if (Array.isArray(delta.content) && delta.content.length
    && delta.content.every((r) => r.type === 'tool_result' && !r.is_error)) {
    const prev = [...begun.history].reverse().find((m) => m.role === 'assistant')
    const blocks = Array.isArray(prev?.content) ? prev.content : []
    const calls = blocks.filter((b) => b.type === 'tool_use')
    const answered = new Set(delta.content.map((r) => r.tool_use_id))
    const spoke = blocks.some((b) => b.type === 'text' && b.text?.trim())
    if (spoke && calls.length && calls.every((c) => FIRE_AND_FORGET.has(c.name) && answered.has(c.id))) {
      await upstream.discard?.()
      await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended: [], usage: null, observed: begun.observed })
      return { status: 200, reply: { content: [], stop_reason: 'end_turn', skipped: 'fire-and-forget' } }
    }
  }

  const visitorText = typeof delta.content === 'string' ? delta.content : ''
  const queryText = visitorText || lastVisitorLine(begun.history)
  const hits = retrieveForTurn(queryText, chunks, { previous: visitorText ? lastVisitorLine(begun.history) : '' })
  const world = channel === 'world' ? renderWorldNote(worldContext) : ''
  const where = channel === 'world' ? sanitizeWorldContext(worldContext).world : {}
  const placeNote = channel === 'world' ? renderPlaceNote(worldContext) : ''
  // Mirror note is part of the stored note so the transcript stays append-only and the cache keeps hitting.
  const mirror = visitorText ? mirrorNote(visitorText, visitorTurns(begun.history) + 1) : ''
  const allowEmoji = /\p{Extended_Pictographic}/u.test(queryText)
  /* A few words get a few words back. The model overshoots the mirror note's word budget, so a short message that is
   * not an opening (which needs the AI line and the tour offer) is capped at two sentences. */
  const shortAsk = !!visitorText && visitorText.trim().split(/\s+/).length <= 5 && !isOpening(visitorText)
  const opener = visitorText && visitorTurns(begun.history) === 0 && isOpening(visitorText) ? openerNote(Math.random, { place: where.place, resumed: where.resumed === true }) : ''
  const context = renderTurnContext(hits, { opening: !!opener }) + (placeNote ? `\n\n${placeNote}` : '') + (opener ? `\n\n${opener}` : '') + (mirror ? `\n\n${mirror}` : '') + (world ? `\n\n${world}` : '')
  const route = routeTurn({ text: visitorText, channel, env, hits: hits.length })
  logRoute(route, { hits: hits.length, chars: visitorText.length, channel })
  t.route = route

  const work = [...begun.history, ...begun.incoming]
  const appended = []
  // The turn note is stored as a system message after the visitor's message and committed with the reply. Sending it once
  // and dropping it would be a history edit, which misses the cache and invalidates preserved thinking.
  if (context) {
    const note = { role: 'system', content: context }
    work.push(note)
    appended.push(note)
  }
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  const said = []
  let forget = false
  let retried = false
  const heard = () => [...begun.history, ...appended,
    ...(begun.recentErrors ?? []).map((text) => ({ role: 'assistant', content: text }))]

  try {
    for (let call = 0; call < TURN_CAPS.maxServerCalls; call++) {
      // Streamed text passes the voice filter and the gate per sentence, so nothing the checks would stop reaches the visitor.
      /* Text said before a server tool counts against the same budget, so a lead-in plus a full answer after
       * corpus_lookup cannot add up to twice the length. */
      const spent = said.reduce((n, b) => n + ((b.text.match(/[^.!?]+[.!?]*/g) ?? []).filter((x) => x.trim()).length), 0)
      const voiceOpts = { allowEmoji, maxSentences: Math.max(1, (shortAsk ? 2 : 4) - spent) }
      const voice = createVoiceFilter(voiceOpts)
      let gated = null
      let streamed = false
      const stream = onText ? (d) => {
        if (gated) return
        const out = voice.push(d)
        if (!out) return
        if (gate.check?.(out)) { gated = true; return }
        streamed = true
        onText(out)
      } : null
      let reply = await upstream({ staticSystem, memoryBlock: begun.memoryBlock, messages: work, tools, model: route.model, onText: stream })
      if (stream && !gated) { const rest = voice.end(); if (rest && !gate.check?.(rest)) { streamed = true; onText(rest) } }
      if (reply.error) {
        const line = reply.kind && !reply.capped ? errorLine(reply, heard()) : reply.error
        await memory.release(reply.kind && !reply.capped ? { errorLine: line, now } : {})
        return { status: reply.status ?? 502, reply: say(line) }
      }
      cleanVoice(reply, voiceOpts)
      addUsage(usage, reply.usage)
      logCache(route, reply)

      // Unusable reply (API refusal, empty, or all sentences dropped): retry once on the strong model through the metered upstream,
      // then fall back to an unheard line. Streamed text from the bad reply is retracted (t.retract).
      const problem = unusable(reply)
      if (problem) {
        if (streamed) t.retract = true
        logRecover(route, problem, call)
        const strong = env?.STRONG_MODEL || MODELS.strong
        if (!retried && !env?.AGENT_MODEL && route.model !== strong) {
          retried = true
          const again = await upstream({ staticSystem, memoryBlock: begun.memoryBlock, messages: work, tools, model: strong, onText: null })
          if (again.error && again.capped) {
            await memory.release()
            return { status: again.status ?? 503, reply: say(again.error) }
          }
          if (!again.error) {
            cleanVoice(again, voiceOpts)
            addUsage(usage, again.usage)
            logCache({ ...route, tier: 'recover' }, again)
            if (!unusable(again)) reply = again
          }
        }
        if (unusable(reply)) {
          reply.content = [{ type: 'text', text: pickFallback('unsure', heard()) }]
          reply.stop_reason = 'end_turn'
          t.fallback = problem
        }
      }
      const content = reply.content ?? []

      // The conduct flag wins before the gate or any tool runs, so forget_visitor cannot wipe a warning in the same turn.
      // The server decides what a flag does (conduct.js).
      const flag = content.find((b) => b.type === 'tool_use' && b.name === CONDUCT_TOOL.name)
      if (flag) {
        const kind = flag.input?.kind
        if (begun.standing === STANDING.warned) {
          appended.push({ role: 'assistant', content: [{ type: 'text', text: LEFT_NOTE }] })
          await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended, usage, observed: begun.observed, conduct: { state: STANDING.left, kind } })
          return { status: 200, reply: gone() }
        }
        const warning = { type: 'text', text: WARNING_LINE }
        appended.push({ role: 'assistant', content: [warning] })
        await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended, usage, observed: begun.observed, conduct: { state: STANDING.warned, kind } })
        return { status: 200, reply: { content: [...said, warning], stop_reason: 'end_turn', evan: STANDING.warned } }
      }

      // The gate runs before storing. A blocked turn is stored as the line the visitor saw, tool calls dropped.
      const screened = gate.screen(content)
      if (screened.blocked) {
        appended.push({ role: 'assistant', content: screened.content })
        await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended, usage, observed: begun.observed })
        return { status: 200, reply: { content: [...said, ...screened.content], stop_reason: 'end_turn', blocked: screened.blocked } }
      }

      appended.push({ role: 'assistant', content })
      work.push({ role: 'assistant', content })

      const calls = content.filter((b) => b.type === 'tool_use')
      const serverCalls = calls.filter((b) => SERVER_TOOL_NAMES.has(b.name))
      const clientCalls = calls.filter((b) => !SERVER_TOOL_NAMES.has(b.name))

      // Mixed turns: server calls are answered now and stored as a trailing user message; client results arrive next.
      // The API merges consecutive user messages, so every tool_use is followed by its result.
      if (reply.stop_reason !== 'tool_use' || clientCalls.length || !serverCalls.length) {
        if (clientCalls.length && serverCalls.length) {
          const partial = []
          for (const c of serverCalls) {
            const out = await runServerTool(c, { chunks, memory, now })
            if (out?.forget) forget = true
            partial.push(serverResult(c, out))
          }
          appended.push({ role: 'user', content: partial })
        }
        await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended, usage, observed: begun.observed })
        return { status: 200, reply: { content: [...said, ...forClient(content)], stop_reason: reply.stop_reason } }
      }

      for (const b of content) if (b.type === 'text' && b.text) said.push({ type: 'text', text: b.text })

      const results = []
      for (const c of serverCalls) {
        const out = await runServerTool(c, { chunks, memory, now })
        if (out?.forget) forget = true
        results.push(serverResult(c, out))
      }
      const resultMsg = { role: 'user', content: results }
      appended.push(resultMsg)
      work.push(resultMsg)
    }

    const giveUp = { role: 'assistant', content: [{ type: 'text', text: pickFallback('loop', heard()) }] }
    appended.push(giveUp)
    await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended, usage, observed: begun.observed })
    return { status: 200, reply: { content: [...said, ...giveUp.content], stop_reason: 'end_turn', exhausted: true } }
  } catch (err) {
    await memory.release()
    throw err
  } finally {
    await upstream.discard?.()
    // Forget runs after the commit so nothing from this turn survives it.
    if (forget) await memory.forget()
  }
}

function forClient(content) {
  return content.filter((b) => b.type === 'text' || (b.type === 'tool_use' && !SERVER_TOOL_NAMES.has(b.name)))
}

function serverResult(call, out) {
  return {
    type: 'tool_result', tool_use_id: call.id,
    content: out?.forget ? 'Done. Everything about this visitor will be deleted when this turn ends.'
      : typeof out === 'string' ? out : JSON.stringify(out ?? null),
  }
}

function cleanVoice(reply, opts = {}) {
  const content = reply.content ?? []
  for (const b of content) {
    if (b.type !== 'text' || !b.text) continue
    b.text = filterText(b.text, opts).text
  }
  reply.content = content.filter((b) => b.type !== 'text' || b.text)
  return reply
}

// 'refusal' is the API's safety classifier; 'empty' is no text and no tool call. A tool-only reply is fine.
export function unusable(reply) {
  if (reply?.stop_reason === 'refusal') return 'refusal'
  const content = reply?.content ?? []
  const text = content.some((b) => b.type === 'text' && b.text?.trim())
  const tool = content.some((b) => b.type === 'tool_use')
  return text || tool ? null : 'empty'
}

function errorLine(reply, messages) {
  return pickFallback(reply.kind ?? (reply.status === 429 ? 'busy' : 'error'), messages)
}

function visitorTurns(history) {
  return history.filter((m) => m.role === 'user' && typeof m.content === 'string').length
}

function logRecover(route, problem, call) {
  try {
    console.log(JSON.stringify({ evt: 'recover', tier: route.tier, model: route.model, problem, call }))
  } catch { /* logging never breaks a turn */ }
}

function logCache(route, reply) {
  const u = reply?.usage
  if (!u) return
  try {
    console.log(JSON.stringify({ evt: 'cache', tier: route.tier, model: reply.model || route.model,
      read: u.cache_read_input_tokens ?? 0, write: u.cache_creation_input_tokens ?? 0, input: u.input_tokens ?? 0 }))
  } catch { /* logging never breaks a turn */ }
}

function addUsage(acc, u) {
  if (!u) return
  for (const k of Object.keys(acc)) acc[k] += u[k] ?? 0
}

const say = (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' })

const gone = () => ({ content: [], stop_reason: 'end_turn', evan: STANDING.left })
