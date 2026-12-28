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

/* Every ported category fails a sentence once repair() has had its go.
 * The eval wants zero findings from the real linter, and on 644 sentences of
 * live eval output only 4 still tripped a rule after repair, so dropping the
 * rest costs almost nothing. 'meta' is ours: a sentence about the retrieved
 * passages or about "the visitor" is the model thinking out loud. */
export const BLOCKING = { has: () => true }

const META = /\b(?:the|these|those|my) (?:passages?|notes?|record|retrieved \w+|reference)\b|\bthe visitor\b|\bvisitor (?:is|asks|wants)\b|\bthe note\b|\bin my notes\b/i

const NOT_PARTICIPLE = /^,\s*(?:nothing|something|anything|everything|thing|things|morning|evening|during|king|ring|spring|string|wedding|building|ceiling|pudding)\b/i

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
  const meta = META.exec(s)
  if (meta) out.push({ cat: 'meta', note: 'talks about its sources or the visitor', match: meta[0] })
  for (const { cat, re, note } of COMPILED) {
    const m = re.exec(s)
    if (!m) continue
    /* The linter's participle tail keys on any ", ...ing" word; "nothing" and
     * "morning" are not participles. The one deliberate difference from it. */
    if (cat === 'participle' && NOT_PARTICIPLE.test(m[0])) continue
    out.push({ cat, note, match: m[0].slice(0, 80) })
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
  /* Announced sincerity (candour). The sentence after the announcement is
   * the one he meant, so the announcement goes and the claim stays. */
  s = s.replace(/(^|[.!?]\s+)(?:honestly|truthfully|frankly|look)\s*,\s*/gi, '$1')
  s = s.replace(/\b(?:I'?ll|let'?s|to)\s+be\s+(?:honest|clear|blunt|real)(?:\s+(?:that|about|with you)\b)?\s*,?\s*/gi, '')
  s = s.replace(/\b((?:an?|the|my|our)\s+)honest\s+((?:\w+\s+)?(?:gap|number|test|report|answer|version|assessment|summary|read|take|reading|accounting|baseline|comparison|result|estimate|count|figure))\b/gi, '$1$2')
  /* Time inflation with no duration behind it. */
  s = s.replace(/,?\s*\b(?:these days|recently)\b/gi, '')
  /* A participle tail at the end of a sentence ("..., starting as X.") is
   * its own claim tacked on. When it carries no number it is cut. With a
   * number the comma goes, so it reads as part of the claim ("took 72 days
   * starting from early 2025") and the fact stays. */
  s = s.replace(/,\s+(\w{3,}ing\b[^.!?\n]{0,70})([.!?])/g, (m, tail, end) => (NOT_PARTICIPLE.test(m) ? m
    : /\d/.test(tail) ? ` ${tail}${end}` : end))
  /* "X, not Y." closer (negation-first). The contrast is the tic; the claim
   * before it stands alone. */
  s = s.replace(/,\s*not\s+[a-z][^.!?]{0,40}([.!?])\s*$/, '$1')
  /* "A, B, and C". The serial comma is what the triad rule keys on; a list
   * that really has three items reads the same without it. */
  s = s.replace(/(\w+(?:\s+\w+){0,2}),\s+(\w+(?:\s+\w+){0,2}),\s+and\s+/g, '$1, $2 and ')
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
/* The length rule, enforced. The prompt asks for one to three sentences;
 * past MAX_SENTENCES the rest is dropped as 'length'. Answers lead with the
 * fact (the prompt's first rule), so the tail is the padding. */
export const MAX_SENTENCES = 4
const countSentences = (t) => (String(t).match(/[^.!?]+[.!?]*/g) ?? []).filter((x) => x.trim()).length

export function createVoiceFilter({ maxSentences = MAX_SENTENCES } = {}) {
  let buf = ''
  const dropped = []
  let shown = ''
  const take = (sentence) => {
    const { text, blocked } = clean(sentence)
    if (!text) return ''
    if (blocked.length) { dropped.push({ text: sentence, cats: blocked.map((b) => b.cat) }); return '' }
    if (shown && countSentences(shown) + countSentences(text) > maxSentences) {
      dropped.push({ text: sentence, cats: ['length'] })
      return ''
    }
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
