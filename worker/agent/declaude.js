/*
 * THE VOICE CHECK, at runtime: every reply passes a lexical lint before a
 * visitor sees it.
 *
 * Ported from Evan's declauding skill (declaude_lint.py, credited in
 * declaudeRules.js). Two layers:
 *
 *   repair()  deterministic fixes for the tics with one right answer: an em
 *             or en dash becomes a comma or a full stop, a colon in prose
 *             becomes a full stop, a chatbot opener ("Great question!") is
 *             cut. Nothing here can change a fact.
 *   lint()    every ported pattern; what repair could not fix.
 *
 * STREAMING-SAFE BY SENTENCE. createVoiceFilter() buffers deltas until a
 * sentence ends, repairs and lints that sentence, then releases it. A
 * sentence that still fails on a BLOCKING category is dropped (a staged
 * reveal or an aphoristic closer is decoration, and dropping it loses no
 * fact). If every sentence is dropped, the caller regenerates once without
 * streaming (turn.js). Rejected: linting only the finished reply, which
 * either means no streaming or showing the visitor text that is then taken
 * back; and holding the whole reply, which is the same thing.
 */
import { DECLAUDE_RULES } from './declaudeRules.js'

/* Categories that fail a sentence. The rest (triad, totalizing, candour...)
 * are reported to the eval but too noisy to drop text over: a real list of
 * three of his sports teams is not a tic. */
export const BLOCKING = new Set([
  'em-dash', 'colon', 'chatbot', 'slop', 'staging', 'significance', 'aphorism',
  'throat-clearing', 'announce', 'self-grading', 'flat-certainty', 'promo',
])

const COMPILED = DECLAUDE_RULES.map(([cat, pat, note]) => ({ cat, re: new RegExp(pat, 'imu'), note }))

/* Colons the house rule bans in prose. A clock time (9:30), a ratio, or a
 * URL scheme is not one. */
const PROSE_COLON = /(?<![0-9]|https?|mailto):(?![0-9/])/

/** Every finding in a text: [{ cat, note, match }]. */
export function lint(text) {
  const out = []
  const s = String(text ?? '')
  if (/[\u2014\u2013]/.test(s)) out.push({ cat: 'em-dash', note: 'em or en dash', match: '\u2014' })
  if (PROSE_COLON.test(s)) out.push({ cat: 'colon', note: 'colon in prose', match: ':' })
  for (const { cat, re, note } of COMPILED) {
    const m = re.exec(s)
    if (m) out.push({ cat, note, match: m[0].slice(0, 80) })
  }
  return out
}

export const blocking = (findings) => findings.filter((f) => BLOCKING.has(f.cat))

/** Deterministic repairs. Returns the repaired text. */
export function repair(text) {
  let s = String(text ?? '')
  /* Dashes. Spaced or not, a dash between clauses reads as a comma. */
  s = s.replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s+--\s+/g, ', ')
  /* Colons in prose become a sentence break. */
  s = s.replace(/(?<![0-9]|https?|mailto):(?![0-9/])\s*(\S)?/g, (_, c) => (c ? `. ${c.toUpperCase()}` : '.'))
  /* Chatbot openers and closers, cut whole. */
  s = s.replace(/^\s*(?:Great|Excellent|Good) question[.!,]?\s*/i, '')
  s = s.replace(/^\s*(?:Certainly|Of course|Absolutely)[!,.]\s*/i, '')
  s = s.replace(/\s*I hope (?:this|that) helps[.!]?\s*$/i, '')
  /* Tidy what the cuts left. */
  s = s.replace(/,\s*,/g, ',').replace(/\s+([,.!?])/g, '$1').replace(/^\s*[,.]\s*/, '').replace(/\.\s*\./g, '.')
  if (s && /^[a-z]/.test(s)) s = s[0].toUpperCase() + s.slice(1)
  return s.trim()
}

/** Repair, then report what still blocks. */
export function clean(text) {
  const fixed = repair(text)
  return { text: fixed, findings: lint(fixed), blocked: blocking(lint(fixed)) }
}

/* A sentence ends at . ! ? followed by space, or a newline. */
const SENTENCE_END = /([.!?]+["')\]]?)(\s+)|\n+/

/**
 * A streaming filter. push(delta) returns the text that is safe to show now;
 * end() returns the rest. `dropped` lists what was cut and why.
 */
export function createVoiceFilter() {
  let buf = ''
  const dropped = []
  let shown = ''
  const take = (sentence) => {
    const { text, blocked } = clean(sentence)
    if (!text) return ''
    if (blocked.length) { dropped.push({ text: sentence, cats: blocked.map((b) => b.cat) }); return '' }
    const out = (shown ? ' ' : '') + text
    shown += out
    return out
  }
  return {
    push(delta) {
      buf += delta
      let out = ''
      for (;;) {
        const m = SENTENCE_END.exec(buf)
        if (!m) break
        const end = m.index + m[0].length
        out += take(buf.slice(0, end).trim())
        buf = buf.slice(end)
      }
      return out
    },
    end() {
      const out = buf.trim() ? take(buf.trim()) : ''
      buf = ''
      return out
    },
    get shown() { return shown },
    get dropped() { return dropped },
  }
}

/** Whole-text version of the filter, for non-streamed replies. */
export function filterText(text) {
  const f = createVoiceFilter()
  const out = f.push(String(text ?? '')) + f.end()
  return { text: out, dropped: f.dropped }
}
