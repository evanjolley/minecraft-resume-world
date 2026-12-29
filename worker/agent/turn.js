/*
 * ONE TURN OF AI EVAN, WITH MEMORY.
 *
 * The same split loop as worker/index.js (server tools resolved here, client
 * tools handed back to the browser), with one structural change: THE SERVER
 * HOLDS THE TRANSCRIPT. The browser sends only the one new message -- what the
 * visitor typed, or the results of the tools it ran -- and the transcript is
 * read from and appended to the visitor's memory store.
 *
 * That closes the hole the stateless design documented and lived with: the
 * client can no longer forge a history, so the turn cap and the token budget
 * are real numbers kept somewhere the visitor cannot edit.
 *
 *   begin   memory: validate, repair, lease, return history + memory block
 *   loop    model call -> gate -> server tools -> model call ... (capped)
 *   commit  memory: append incoming + replies, book usage, release lease
 *
 * Nothing is written until commit, so a failed model call leaves the
 * transcript exactly as it was and the visitor can simply say it again.
 */
import { SERVER_TOOL_NAMES, runServerTool, toolsFor } from './tools.js'
import { CONDUCT_TOOL, STANDING, WARNING_LINE, LEFT_NOTE } from './conduct.js'
import { retrieveForTurn, renderTurnContext } from './knowledge.js'
import { routeTurn, logRoute } from './models.js'
import { createVoiceFilter, filterText } from './declaude.js'
import { renderWorldNote } from './worldContext.js'

/*
 * Client tools whose result the model does not need to hear. set_player_name
 * either worked or it did not; if the turn that called it already said
 * something ("hey Sam, good to meet you"), a second model call just to read
 * "ok" back was the second half of the ~8s first reply. The result is stored
 * (the transcript must stay valid) and no model runs.
 */
const FIRE_AND_FORGET = new Set(['set_player_name'])

/** The visitor's newest typed line, for retrieval on a tool-results turn. */
function lastVisitorLine(history) {
  for (let i = history.length - 1; i >= 0; i--) {
    const m = history[i]
    if (m.role === 'user' && typeof m.content === 'string') return m.content
  }
  return ''
}

/* What the early reservation assumes for the history and memory block it
 * has not read yet (about 8k tokens). A longer history swaps the hold for
 * a bigger one at the first call, so this only sets how often that costs
 * a round trip, never how much a call may spend. */
const HISTORY_ALLOWANCE_CHARS = 24_000

const TURN_CAPS = {
  /* Model calls inside one request while resolving server tools. */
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
 * @param {boolean} [a.account]  signed in with a passkey on this request
 */
export async function runTurn({ memory, delta, clientTools, upstream, staticSystem, chunks, gate, now, account = false, env = {}, onText = null, channel = 'world', worldContext = null, trace = null }) {
  /* What the guard's message log needs and the reply does not carry: where
   * the turn sits in the visit (its idempotency key) and how it was routed.
   * worker/guard/brain.js reads it; nothing here depends on it. */
  const t = trace ?? {}
  const commit = async (a) => {
    const r = await memory.commit(a)
    t.committed = true
    if (r?.visitId != null) t.visitId = r.visitId
    return r
  }
  /* The first call's spend reservation starts now, alongside begin(), so the
   * two Durable Object round trips overlap (worker/guard/meter.js prepare).
   * Every way out below that makes no model call gives it back. */
  const tools = toolsFor(clientTools)
  upstream.prepare?.({ staticSystem, messages: [delta], tools }, HISTORY_ALLOWANCE_CHARS)
  let begun
  try {
    begun = await memory.begin({ now, delta, account })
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

  /* The name shortcut, before any model call (FIRE_AND_FORGET above). */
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

  /* Retrieval and routing, once per request, before the first model call. */
  const visitorText = typeof delta.content === 'string' ? delta.content : ''
  const queryText = visitorText || lastVisitorLine(begun.history)
  const hits = retrieveForTurn(queryText, chunks, { previous: visitorText ? lastVisitorLine(begun.history) : '' })
  /* The trusted part first (retrieval from Evan's corpus), then what the
   * browser says about the world, validated field by field and labelled as
   * untrusted visitor data (worker/agent/worldContext.js). Only world chat
   * has a world; the public API never carries one. */
  const world = channel === 'world' ? renderWorldNote(worldContext) : ''
  const context = renderTurnContext(hits) + (world ? `\n\n${world}` : '')
  const route = routeTurn({ text: visitorText, channel, env, hits: hits.length })
  logRoute(route, { hits: hits.length, chars: visitorText.length, channel })
  t.route = route

  const work = [...begun.history, ...begun.incoming]
  const appended = []
  /*
   * THE TURN NOTE IS STORED. It goes in as a mid-conversation system message
   * right after the visitor's message and is committed with the reply, so
   * the transcript is append-only: turn N+1's request starts with exactly
   * turn N's request plus its reply. A note sent once and then dropped would
   * be a history edit, which misses the cache from that point and, on the
   * models with preserved thinking, invalidates every later thinking block.
   * It always sits after a user message and before an assistant one (every
   * path that commits it also appends a reply), which is where the API
   * accepts a system message. Paths that make no model call never add it.
   */
  if (context) {
    const note = { role: 'system', content: context }
    work.push(note)
    appended.push(note)
  }
  const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  const said = []
  let forget = false

  try {
    for (let call = 0; call < TURN_CAPS.maxServerCalls; call++) {
      /* Streamed text goes through the voice filter and the gate sentence by
       * sentence, so nothing reaches the visitor that the checks below would
       * have stopped. */
      const voice = createVoiceFilter()
      let gated = null
      const stream = onText ? (d) => {
        if (gated) return
        const out = voice.push(d)
        if (!out) return
        if (gate.check?.(out)) { gated = true; return }
        onText(out)
      } : null
      const reply = await upstream({ staticSystem, memoryBlock: begun.memoryBlock, messages: work, tools, model: route.model, onText: stream })
      if (stream && !gated) { const rest = voice.end(); if (rest && !gate.check?.(rest)) onText(rest) }
      if (!reply.error) cleanVoice(reply)
      if (reply.error) {
        await memory.release()
        return { status: reply.status ?? 502, reply: say(reply.error) }
      }
      addUsage(usage, reply.usage)
      logCache(route, reply)
      const content = reply.content ?? []

      /*
       * THE CONDUCT FLAG, before the gate and before any tool runs. If the
       * model flagged this turn, nothing else it asked for happens: no
       * lookup, no walk, no forget_visitor (which would otherwise be a way to
       * wipe the record of the warning in the same breath). What the flag
       * DOES is the server's call, from the standing begin() read under the
       * lease. A first flag can only warn, and only a flag after a warning
       * can make him leave. See conduct.js for why the model gets no say in
       * that.
       */
      const flag = content.find((b) => b.type === 'tool_use' && b.name === CONDUCT_TOOL.name)
      if (flag) {
        const kind = flag.input?.kind
        if (begun.standing === STANDING.warned) {
          appended.push({ role: 'assistant', content: [{ type: 'text', text: LEFT_NOTE }] })
          await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended, usage, observed: begun.observed, conduct: { state: STANDING.left, kind }, account })
          return { status: 200, reply: gone() }
        }
        const warning = { type: 'text', text: WARNING_LINE }
        appended.push({ role: 'assistant', content: [warning] })
        await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended, usage, observed: begun.observed, conduct: { state: STANDING.warned, kind }, account })
        return { status: 200, reply: { content: [...said, warning], stop_reason: 'end_turn', evan: STANDING.warned } }
      }

      /*
       * THE GATE, before anything is stored or returned. A blocked turn is
       * replaced in the transcript by the line the visitor actually saw, so
       * the history the model reads next turn is the conversation that
       * really happened, and its tool calls are dropped with it.
       */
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

      /*
       * MIXED TURNS. If the model asks for a server tool and a client tool in
       * the same breath ("let me remember that -- follow me"), the server
       * calls are answered now and stored as a trailing user message; the
       * browser's results for the client calls arrive as the next user
       * message. Consecutive user messages are merged by the API, so the
       * assistant turn ends up followed by every one of its results, which is
       * the rule. pendingToolUses() in memory.js knows to look past the
       * trailing partial results.
       */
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

    /* Out of server calls: a sentence, not an error. */
    const giveUp = { role: 'assistant', content: [{ type: 'text', text: 'I went round in circles on that one. Ask me another way?' }] }
    appended.push(giveUp)
    await commit({ now, visitId: begun.visitId, incoming: begun.incoming, appended, usage, observed: begun.observed })
    return { status: 200, reply: { content: [...said, ...giveUp.content], stop_reason: 'end_turn', exhausted: true } }
  } catch (err) {
    await memory.release()
    throw err
  } finally {
    /* A hold the loop never used (it threw before the first call). */
    await upstream.discard?.()
    /* "Forget me" is honoured after the commit, so nothing written by this
     * turn survives it. */
    if (forget) await memory.forget()
  }
}

/** What the browser gets back: text and its own tool calls. Thinking blocks,
 *  fallback markers and server tool calls stay on the server. */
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

/*
 * The voice check on the finished reply, in place: each text block becomes
 * exactly what the streaming filter showed (declaude.js), so the transcript
 * is the conversation the visitor saw. A reply whose every sentence failed is
 * left as the abstention line rather than as nothing.
 */
function cleanVoice(reply) {
  const content = reply.content ?? []
  let dropped = 0
  for (const b of content) {
    if (b.type !== 'text' || !b.text) continue
    const f = filterText(b.text)
    if (!f.text && f.dropped.length) dropped++
    b.text = f.text
  }
  reply.content = content.filter((b) => b.type !== 'text' || b.text)
  if (dropped && !reply.content.some((b) => b.type === 'text')) {
    reply.content.unshift({ type: 'text', text: 'Hm, let me try that again. Ask me one more time?' })
  }
  return reply
}

/* One line per model call, so cache hits per tier can be read from the
 * Worker logs: a fast tier that never reads from cache means its shared
 * prefix fell under the model's minimum or something in it changes per turn
 * (test/110 checks the layout). */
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

/*
 * He has left. No text: a Minecraft player who leaves says nothing, the
 * server just announces it, and the browser writes that line itself
 * (chat.announceLeave) when it sees `evan: 'left'`. An empty content array is
 * still a valid backend reply for agent.js, which simply has nothing to say.
 */
const gone = () => ({ content: [], stop_reason: 'end_turn', evan: STANDING.left })
