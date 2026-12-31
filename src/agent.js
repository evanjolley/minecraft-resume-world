// Agent seam: an Anthropic tool-use loop with a pluggable backend.
// backend({ system, messages, tools }) -> { content: [text | tool_use], stop_reason }, the shape of
// /v1/messages. The API key lives only as a Worker secret (ANTHROPIC_API_KEY), never in this bundle.
// The loop touches no browser API so it can move into the Worker.

// Tools register as (definition, run); definitions stay closure-free so schemas serialise into a request.
export function createToolRegistry() {
  const tools = new Map()

  return {
    /**
     * @param {{ name: string, description: string, input_schema: object }} def
     * @param {(input: object) => any} run
     */
    register(def, run) {
      if (tools.has(def.name)) throw new Error(`duplicate tool: ${def.name}`)
      tools.set(def.name, { def, run })
    },

    get schemas() { return [...tools.values()].map((t) => t.def) },

    has(name) { return tools.has(name) },

    // Returns an Anthropic tool_result and never throws: errors come back as is_error so the model can retry.
    async run(name, input, ctx = {}) {
      const tool = tools.get(name)
      if (!tool) return { content: `No such tool: ${name}`, is_error: true }
      try {
        const out = await tool.run(input ?? {}, ctx)
        return {
          content: typeof out === 'string' ? out : JSON.stringify(out ?? null),
          is_error: false,
        }
      } catch (err) {
        return { content: String(err?.message ?? err), is_error: true }
      }
    },
  }
}

// Tool-use loop. onEvent observes say, tool_use and tool_result while the turn runs.
// Stream text is compared word for word, since the final reply may join sentences differently.
const sameWords = (t) => String(t ?? '').replace(/\s+/g, ' ').trim()

export function createAgentSession({ backend, tools, system = '', maxTurns = 8, announce = {} }) {
  const messages = []
  let busy = false
  const queued = []
  let queuedEvent = null
  // The turn in flight, so reset() can abort it and nothing it produces afterwards is emitted.
  let inflight = null

  /**
   * @param {string} text  what the player said
   * @param {(ev: object) => void} onEvent
   */
  async function send(text, onEvent = () => {}) {
    // One turn at a time: overlapping loops would interleave tool_use and tool_result in the shared history.
    if (busy) {
      // Queued, not dropped; everything typed meanwhile is sent as one message.
      queued.push(text)
      queuedEvent = onEvent
      return { queued: true }
    }
    busy = true
    const ctl = new AbortController()
    const { signal } = ctl
    inflight = ctl
    const emit = (ev) => { if (!signal.aborted) onEvent(ev) }
    try {
      messages.push({ role: 'user', content: text })

      for (let turn = 0; turn < maxTurns; turn++) {
        // Streamed text goes out as deltas; the final reply is the authority. If it differs from what was
        // streamed (server filter, dropped connection) the stream is retracted and the reply said instead.
        let streamed = ''
        const stream = {
          text: (t) => { if (!t) return; streamed += t; emit({ type: 'delta', text: t }) },
          retract: () => { if (streamed) emit({ type: 'retract' }); streamed = '' },
        }
        let reply
        try {
          reply = await backend({ system, messages, tools: tools.schemas, stream, signal })
        } catch (err) {
          if (signal.aborted) return { aborted: true }
          // Retract a half-streamed line so npc.js's line queue does not wait forever.
          stream.retract()
          throw err
        }
        if (signal.aborted) return { aborted: true }
        const content = reply.content ?? []
        messages.push({ role: 'assistant', content })

        const finalText = content.filter((b) => b.type === 'text' && b.text).map((b) => b.text).join('\n')
        if (streamed) {
          if (sameWords(finalText).startsWith(sameWords(streamed))) {
            emit({ type: 'stream_end', text: finalText })
          } else {
            emit({ type: 'retract' })
            if (finalText) emit({ type: 'say', text: finalText })
          }
        } else {
          for (const block of content) {
            if (block.type === 'text' && block.text) emit({ type: 'say', text: block.text })
          }
        }

        const calls = content.filter((b) => b.type === 'tool_use')
        // If a tool in announce ran without any text, say its line here.
        if (!content.some((b) => b.type === 'text' && b.text)) {
          const line = calls.map((c) => announce[c.name]).find(Boolean)
          if (line) emit({ type: 'say', text: line })
        }
        if (reply.stop_reason !== 'tool_use' || calls.length === 0) {
          return { turns: turn + 1 }
        }

        // All tool results for one assistant turn go back in a single user message, in order (API requirement).
        const results = []
        for (const call of calls) {
          if (signal.aborted) return { aborted: true }
          emit({ type: 'tool_use', name: call.name, input: call.input })
          const result = await tools.run(call.name, call.input, { signal })
          emit({ type: 'tool_result', name: call.name, ...result })
          results.push({
            type: 'tool_result', tool_use_id: call.id,
            content: result.content, is_error: result.is_error,
          })
        }
        if (signal.aborted) return { aborted: true }
        messages.push({ role: 'user', content: results })
      }

      emit({ type: 'error', text: 'gave up after too many tool calls' })
      return { turns: maxTurns, exhausted: true }
    } finally {
      if (inflight === ctl) {
        inflight = null
        busy = false
      }
      if (!signal.aborted && queued.length) {
        const next = queued.splice(0).join('\n')
        const ev = queuedEvent
        queuedEvent = null
        send(next, ev ?? onEvent)
      }
    }
  }

  return {
    send,
    get busy() { return busy },
    get transcript() { return messages.map((m) => ({ ...m })) },
    reset() {
      messages.length = 0
      queued.length = 0
      queuedEvent = null
      if (inflight) { inflight.abort(); inflight = null; busy = false }
    },
  }
}
