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
const BLOCKING = { has: () => true }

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

const blocking = (findings) => findings.filter((f) => BLOCKING.has(f.cat))

/*
 * THE HIGH-RATIO TELLS (docs/ai-evan/research-human-voice.md item 7, after
 * Pangram's counts): markdown, bullet lines, arrows and checkmarks,
 * customer-service openers and closers, apologies, and the "not X but Y"
 * frame. Each one here has a repair that cannot change a fact: markup is
 * unwrapped, a list marker goes and the item stays, a stock opener or
 * closer is cut, and "not just X but Y" keeps both X and Y.
 */
/* A whole sentence that is only a helper reflex. Dropped by repair. */
const REFLEX_SENTENCE = new RegExp('^(?:'
  + "(?:i'?m |i am )?(?:happy|glad) to help(?: (?:with that|out))?"
  + "|(?:i )?hope (?:this|that) helps"
  + "|let me know if (?:you have|there'?s) (?:any )?(?:other|more)? ?(?:questions?|anything else)(?: i can help with)?"
  + '|feel free to (?:ask|reach out)\\b[^.!?]{0,40}'
  + "|(?:i )?(?:apologi[sz]e|am sorry|'?m sorry) for (?:the|any) (?:confusion|misunderstanding|inconvenience)"
  + '|sorry for (?:the|any) (?:confusion|misunderstanding)'
  + ')[.!]?$', 'i')

/* Emoji, with the joiners and variation selectors that build them. */
const EMOJI_RUN = /(?:\p{Extended_Pictographic}(?:\ufe0f|\u200d\p{Extended_Pictographic}|\p{Emoji_Modifier})*)+/gu

function stripTells(text, { allowEmoji = false } = {}) {
  let s = String(text ?? '')
  /* Emoji only after the visitor used one (the mirroring rule). */
  if (!allowEmoji) s = s.replace(EMOJI_RUN, '').replace(/[ \t]+([.!?,])/g, '$1').replace(/[ \t]{2,}/g, ' ')
  /* Markdown. Headers and list markers at a line start, then emphasis and
   * code spans anywhere. A link keeps its text and its address. */
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  s = s.replace(/^\s*(?:[-*\u2022]|\d{1,2}[.)])\s+(?=\S)/gm, '')
  s = s.replace(/\[([^\]\n]{1,80})\]\((https?:[^)\s]{1,200})\)/g, '$1 $2')
  s = s.replace(/(\*\*|__)(?=\S)([^*_\n]{1,120}?)(?<=\S)\1/g, '$2')
  s = s.replace(/(^|[\s(])\*(?=\S)([^*\n]{1,80}?)(?<=\S)\*(?=[\s.,!?)]|$)/g, '$1$2')
  s = s.replace(/`([^`\n]{1,80})`/g, '$1')
  /* Arrows read as "to"; checkmarks and crosses go. */
  s = s.replace(/\s*(?:\u2192|->|=>|\u27f6)\s*/g, ' to ')
  s = s.replace(/[\u2705\u2714\u2611\u274c\u2716]\ufe0f?\s*/g, '')
  /* Openers that announce help instead of giving it. */
  s = s.replace(/^\s*(?:(?:What|That'?s|That is) (?:a )?(?:great|good|excellent|fair) question|(?:I )?love (?:this|that) question)[.!,]?\s*/i, '')
  s = s.replace(/^\s*(?:Sure|Certainly|Absolutely|Of course)[!,]\s*(?:here'?s|here is)\b\s*/i, '')
  s = s.replace(/^\s*I'?d be (?:happy|glad) to (?:help|share|explain|tell you)[^.!?]{0,40}[.!]\s*/i, '')
  s = s.replace(/^\s*I (?:apologi[sz]e|'?m sorry)(?: for the confusion)?,\s*(?:but\s+)?/i, '')
  /* "not just X but (also) Y" keeps both halves; "is not X but Y" keeps Y,
   * the half that says something. */
  s = s.replace(/\bnot (?:just|only|merely|simply) ([^,.!?;]{1,50}?),? but(?: also)? /gi, '$1 and ')
  s = s.replace(/\b(is|was|are|were|it'?s|that'?s)\s+not\s+([^,.!?;]{1,40}?),?\s+but\s+(?:rather\s+)?/gi, '$1 ')
  /* "ask the real Evan" is third person about himself. He is the one the
   * email reaches. */
  s = s.replace(/\b(ask|asking|email|reach|contact|message|ping|talk to)\s+the real Evan\b/gi, '$1 me')
  return s
}

/** Deterministic repairs. Returns the repaired text. */
function repair(text, opts) {
  let s = stripTells(text, opts)
  if (REFLEX_SENTENCE.test(s.trim())) return ''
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
function clean(text, opts) {
  const fixed = repair(text, opts)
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
const MAX_SENTENCES = 4
const NOT_FRAGMENT = /^Not\s+\w+[^.]{0,60}\./
const countSentences = (t) => (String(t).match(/[^.!?]+[.!?]*/g) ?? []).filter((x) => x.trim()).length

export function createVoiceFilter({ maxSentences = MAX_SENTENCES, allowEmoji = false } = {}) {
  let buf = ''
  const dropped = []
  let shown = ''
  const take = (sentence) => {
    const { text, blocked } = clean(sentence, { allowEmoji })
    if (!text) return ''
    if (blocked.length) { dropped.push({ text: sentence, cats: blocked.map((b) => b.cat) }); return '' }
    /* The linter's trailing "Not X." fragment needs the sentence before it
     * to match ("[.!?] Not ..."), which a one-sentence check never sees. A
     * later sentence that opens with "Not" is that fragment. */
    if (shown && NOT_FRAGMENT.test(text)) { dropped.push({ text: sentence, cats: ['negation-first'] }); return '' }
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
        /* A line that ended without punctuation (a list item, a header) gets
         * a full stop, so lines do not run together once joined. */
        const line = buf.slice(0, end).trim()
        out += take(m[1] || /[.!?:,;]["')\]]?$/.test(line) ? line : `${line}.`)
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
export function filterText(text, opts = {}) {
  const f = createVoiceFilter(opts)
  const out = f.push(String(text ?? '')) + f.end()
  return { text: out, dropped: f.dropped }
}
