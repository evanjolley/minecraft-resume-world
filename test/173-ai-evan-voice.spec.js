import { test, expect } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { MemoryStore, nodeSql } from '../worker/agent/memory.js'
import { runTurn, unusable } from '../worker/agent/turn.js'
import { filterText, createVoiceFilter } from '../worker/agent/declaude.js'
import { FALLBACK_LINES, pickFallback, isFallbackLine } from '../worker/agent/fallbacks.js'
import { mirrorNote, VOICE_REMINDER, DRIFT_FROM, DRIFT_EVERY } from '../worker/agent/mirror.js'
import { createGate } from '../worker/allowlist.js'

/*
 * The human-voice work (docs/ai-evan/research-human-voice.md): fallbacks that
 * vary and stay first person, recovery from refusals and empty replies, the
 * output filter's new tell repairs, and the mirroring and drift note. No key,
 * no corpus: every model is a stub.
 */
const store = () => new MemoryStore(nodeSql(new DatabaseSync(':memory:')))
const gate = createGate({ WITHHELD_TERMS: ['Zorblax'], COMP_PATTERNS: [], GATE_LINE: 'Not something I get into here.' })
const chunks = [{ id: 'education', label: 'Education', source: 'Evan', text: 'Education. Studied things at a university.' }]
const textOf = (reply) => (reply.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join(' ')
const base = (mem, upstream, extra = {}) => ({
  memory: mem, clientTools: [], upstream, staticSystem: 'S', chunks, gate, env: {}, ...extra,
})

test('every fallback line is first person, filter-clean and not the old stock line', () => {
  for (const line of Object.values(FALLBACK_LINES).flat()) {
    expect(filterText(line).text, line).toBe(line)
    expect(line).not.toMatch(/real Evan|let me try that again|gmail/i)
  }
})

test('a conversation never hears the same fallback twice while lines are left', () => {
  const said = []
  for (let i = 0; i < FALLBACK_LINES.unsure.length + FALLBACK_LINES.loop.length; i++) {
    const line = pickFallback('unsure', said.map((text) => ({ role: 'assistant', content: [{ type: 'text', text }] })))
    expect(said).not.toContain(line)
    said.push(line)
  }
  /* An unsure turn never borrows a glitch line. */
  expect(said.some((l) => FALLBACK_LINES.error.includes(l))).toBe(false)
})

test('unusable() names a refusal and an empty reply, and lets a tool-only reply through', () => {
  expect(unusable({ stop_reason: 'refusal', content: [{ type: 'text', text: 'Hi' }] })).toBe('refusal')
  expect(unusable({ stop_reason: 'end_turn', content: [] })).toBe('empty')
  expect(unusable({ stop_reason: 'end_turn', content: [{ type: 'text', text: '  ' }] })).toBe('empty')
  expect(unusable({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't', name: 'walk', input: {} }] })).toBe(null)
  expect(unusable({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Yeah.' }] })).toBe(null)
})

test('a fast-model refusal is retried once on the strong model, and streamed text is taken back', async () => {
  const mem = store()
  const models = []
  const upstream = async (a) => {
    models.push(a.model)
    if (models.length === 1) {
      a.onText?.('I can not. ')
      return { content: [{ type: 'text', text: 'I can not.' }], stop_reason: 'refusal', usage: {} }
    }
    return { content: [{ type: 'text', text: 'I studied at a university.' }], stop_reason: 'end_turn', usage: {} }
  }
  const trace = {}
  const shown = []
  const { reply } = await runTurn({ ...base(mem, upstream), delta: { role: 'user', content: 'where did you study' }, now: 1_000_000, onText: (t) => shown.push(t), trace })
  expect(models).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5'])
  expect(textOf(reply)).toBe('I studied at a university.')
  expect(shown.join('')).toContain('I can not.')
  expect(trace.retract).toBe(true)
})

test('a refusal on both models becomes a fallback line, stored, and the next one differs', async () => {
  const mem = store()
  const upstream = async () => ({ content: [], stop_reason: 'refusal', usage: {} })
  const lines = []
  for (let i = 0; i < 4; i++) {
    const { reply } = await runTurn({ ...base(mem, upstream), delta: { role: 'user', content: `q${i}` }, now: 1_000_000 + i * 5000 })
    lines.push(textOf(reply))
  }
  for (const l of lines) expect(isFallbackLine(l), l).toBe(true)
  expect(new Set(lines).size).toBe(lines.length)
})

test('API errors commit nothing but still never repeat a line in a visit', async () => {
  const mem = store()
  const upstream = async () => ({ error: 'x', status: 502, kind: 'error' })
  const lines = []
  for (let i = 0; i < FALLBACK_LINES.error.length; i++) {
    const { reply, status } = await runTurn({ ...base(mem, upstream), delta: { role: 'user', content: `q${i}` }, now: 1_000_000 + i * 5000 })
    expect(status).toBe(502)
    lines.push(textOf(reply))
  }
  expect(new Set(lines).size).toBe(lines.length)
  for (const l of lines) expect(FALLBACK_LINES.error).toContain(l)
})

test('the filter repairs markdown, lists, stock openers, apologies and not-X-but-Y', () => {
  expect(filterText('**Bold** answer here.').text).toBe('Bold answer here.')
  expect(filterText('- one thing\n- two things').text).toBe('One thing. Two things')
  expect(filterText('Not just a job but a calling.').text).toBe('A job and a calling.')
  expect(filterText('It was not about money but about time.').text).toBe('It was about time.')
  expect(filterText("I'm not sure but I think so.").text).toBe("I'm not sure but I think so.")
  expect(filterText('Happy to help!').text).toBe('')
  expect(filterText('I apologize for the confusion. I studied math.').text).toBe('I studied math.')
  expect(filterText("That's a great question. I studied math.").text).toBe('I studied math.')
  expect(filterText('Worth asking the real Evan.').text).toBe('Worth asking me.')
  expect(filterText('A \u2192 B \u2705 done.').text).toBe('A to B done.')
  /* Streaming: a list line is released with its own full stop. */
  const f = createVoiceFilter()
  expect(f.push('- first item\n')).toBe('First item.')
})

test('the mirror note names short, lowercase and emoji messages, and stays quiet otherwise', () => {
  expect(mirrorNote('lol nice')).toMatch(/2 words.*lowercase/)
  expect(mirrorNote('\u{1F525}\u{1F525}')).toMatch(/emoji/)
  expect(mirrorNote('hey whats up')).toMatch(/hello back with your one-line intro/)
  expect(mirrorNote('Where did you grow up?')).toMatch(/5 words.*about 15 words/)
  const long = 'I am a recruiter and I would love to hear more about how you think about building growth from zero across several different companies.'
  expect(mirrorNote(long)).toBe('')
})

test('the voice reminder rides in every few turns of a long chat', () => {
  const at = []
  for (let n = 1; n <= 20; n++) if (mirrorNote('Tell me more about the work you did at that company please', n).includes(VOICE_REMINDER)) at.push(n)
  expect(at[0]).toBe(DRIFT_FROM)
  expect(at[1] - at[0]).toBe(DRIFT_EVERY)
})

test('the turn note is stored with the reply, so the history stays append-only', async () => {
  const mem = store()
  const seen = []
  const upstream = async (a) => { seen.push(a.messages); return { content: [{ type: 'text', text: 'Yeah.' }], stop_reason: 'end_turn', usage: {} } }
  await runTurn({ ...base(mem, upstream), delta: { role: 'user', content: 'lol nice' }, now: 1_000_000 })
  await runTurn({ ...base(mem, upstream), delta: { role: 'user', content: 'ok cool' }, now: 1_005_000 })
  const [first, second] = seen
  /* Turn 2's request starts with exactly turn 1's request. */
  expect(JSON.stringify(second.slice(0, first.length))).toBe(JSON.stringify(first))
  expect(first.find((m) => m.role === 'system').content).toMatch(/HOW THEY WROTE/)
})
