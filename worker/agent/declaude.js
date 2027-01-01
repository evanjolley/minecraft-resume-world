// Runtime voice check ported from Evan's declaude_lint.py (credited in declaudeRules.js). Works per sentence so
// streaming survives; a failing sentence is dropped, and if all are dropped turn.js regenerates once.
import { DECLAUDE_RULES } from './declaudeRules.js'

const BLOCKING = { has: () => true }

const META = /\b(?:the|these|those|my) (?:passages?|notes?|record|retrieved \w+|reference)\b|\bthe visitor\b|\bvisitor (?:is|asks|wants)\b|\bthe note\b|\bin my notes\b/i

const NOT_PARTICIPLE_WORD = /^,\s*(?:nothing|something|anything|everything|thing|things|morning|evening|during|king|ring|spring|string|wedding|building|ceiling|pudding)\b/i
// "building" is a noun only when nothing follows it; ", building marketing from scratch" is a participle tail.
const VERB_BUILDING = /^,\s*building\s+\w/i
const NOT_PARTICIPLE = { test: (m) => NOT_PARTICIPLE_WORD.test(m) && !VERB_BUILDING.test(m) }

const COMPILED = DECLAUDE_RULES.map(([cat, pat, note]) => ({ cat, re: new RegExp(pat, 'imu'), note }))

// Clock times, ratios and URL schemes are not prose colons.
const PROSE_COLON = /(?<![0-9]|https?|mailto):(?![0-9/])/

export function lint(text) {
  const out = []
  const s = String(text ?? '')
  if (/[\u2014\u2013]/.test(s)) out.push({ cat: 'em-dash', note: 'em or en dash', match: '\u2014' })
  if (PROSE_COLON.test(s)) out.push({ cat: 'colon', note: 'colon in prose', match: ':' })
  const meta = META.exec(s)
  if (meta && !isBuildNotes(meta[0], s)) out.push({ cat: 'meta', note: 'talks about its sources or the visitor', match: meta[0] })
  for (const { cat, re, note } of COMPILED) {
    const m = re.exec(s)
    if (!m) continue
    // "nothing" and "morning" are not participles; the one deliberate difference from the linter.
    if (cat === 'participle' && NOT_PARTICIPLE.test(m[0])) continue
    out.push({ cat, note, match: m[0].slice(0, 80) })
  }
  return out
}

// The build process has real research notes; "those notes" next to agents or research is that, not the corpus.
const BUILD_WORDS = /\b(?:research\w*|agents?|screenshots?|footprint)\b/i
const isBuildNotes = (match, s) => /\bnotes?\b/i.test(match) && BUILD_WORDS.test(s)

const blocking = (findings) => findings.filter((f) => BLOCKING.has(f.cat))

// High-ratio tells, docs/ai-evan/research-human-voice.md item 7.
const REFLEX_SENTENCE = new RegExp('^(?:'
  + "(?:i'?m |i am )?(?:happy|glad) to help(?: (?:with that|out))?"
  + "|(?:i )?hope (?:this|that) helps"
  + "|let me know if (?:you have|there'?s) (?:any )?(?:other|more)? ?(?:questions?|anything else)(?: i can help with)?"
  + '|feel free to (?:ask|reach out)\\b[^.!?]{0,40}'
  + "|(?:i )?(?:apologi[sz]e|am sorry|'?m sorry) for (?:the|any) (?:confusion|misunderstanding|inconvenience)"
  + '|sorry for (?:the|any) (?:confusion|misunderstanding)'
  + ')[.!]?$', 'i')

const EMOJI_RUN = /(?:\p{Extended_Pictographic}(?:\ufe0f|\u200d\p{Extended_Pictographic}|\p{Emoji_Modifier})*)+/gu

function stripTells(text, { allowEmoji = false } = {}) {
  let s = String(text ?? '')
  if (!allowEmoji) s = s.replace(EMOJI_RUN, '').replace(/[ \t]+([.!?,])/g, '$1').replace(/[ \t]{2,}/g, ' ')
  s = s.replace(/^\s{0,3}#{1,6}\s+/gm, '')
  s = s.replace(/^\s*(?:[-*\u2022]|\d{1,2}[.)])\s+(?=\S)/gm, '')
  s = s.replace(/\[([^\]\n]{1,80})\]\((https?:[^)\s]{1,200})\)/g, '$1 $2')
  s = s.replace(/(\*\*|__)(?=\S)([^*_\n]{1,120}?)(?<=\S)\1/g, '$2')
  s = s.replace(/(^|[\s(])\*(?=\S)([^*\n]{1,80}?)(?<=\S)\*(?=[\s.,!?)]|$)/g, '$1$2')
  s = s.replace(/`([^`\n]{1,80})`/g, '$1')
  s = s.replace(/\s*(?:\u2192|->|=>|\u27f6)\s*/g, ' to ')
  s = s.replace(/[\u2705\u2714\u2611\u274c\u2716]\ufe0f?\s*/g, '')
  s = s.replace(/^\s*(?:(?:What|That'?s|That is) (?:a )?(?:great|good|excellent|fair) question|(?:I )?love (?:this|that) question)[.!,]?\s*/i, '')
  s = s.replace(/^\s*(?:Sure|Certainly|Absolutely|Of course)[!,]\s*(?:here'?s|here is)\b\s*/i, '')
  s = s.replace(/^\s*I'?d be (?:happy|glad) to (?:help|share|explain|tell you)[^.!?]{0,40}[.!]\s*/i, '')
  s = s.replace(/^\s*I (?:apologi[sz]e|'?m sorry)(?: for the confusion)?,\s*(?:but\s+)?/i, '')
  s = s.replace(/\bnot (?:just|only|merely|simply) ([^,.!?;]{1,50}?),? but(?: also)? /gi, '$1 and ')
  s = s.replace(/\b(is|was|are|were|it'?s|that'?s)\s+not\s+([^,.!?;]{1,40}?),?\s+but\s+(?:rather\s+)?/gi, '$1 ')
  s = s.replace(/\b(ask|asking|email|reach|contact|message|ping|talk to)\s+the real Evan\b/gi, '$1 me')
  return stripMetaLead(s)
}

// "The notes only say I left when..." keeps the fact and loses the lead-in, which the meta check would drop whole.
const META_SOURCE = /^\s*(?:the|my) (?:passages?|notes?|record) /i
const META_VERB = /^(?:only |just )?(?:says?|shows?|mentions?) (?:that )?/i
const META_PREFIX = /^\s*(?:according to|based on) (?:the|my) (?:passages?|notes?|record), /i
function stripMetaLead(s) {
  const src = META_SOURCE.exec(s)
  if (src) {
    const rest = s.slice(src[0].length)
    const verb = META_VERB.exec(rest)
    if (verb) return rest.slice(verb[0].length)
  }
  return s.replace(META_PREFIX, '')
}

function repair(text, opts) {
  let s = stripTells(text, opts)
  if (REFLEX_SENTENCE.test(s.trim())) return ''
  s = s.replace(/\s*[\u2014\u2013]\s*/g, ', ').replace(/\s+--\s+/g, ', ')
  s = s.replace(/(?<![0-9]|https?|mailto):(?![0-9/])\s*(\S)?/g, (_, c) => (c ? `. ${c.toUpperCase()}` : '.'))
  s = s.replace(/^\s*(?:Great|Excellent|Good) question[.!,]?\s*/i, '')
  s = s.replace(/^\s*(?:Certainly|Of course|Absolutely)[!,.]\s*/i, '')
  s = s.replace(/\s*I hope (?:this|that) helps[.!]?\s*$/i, '')
  s = s.replace(/(^|[.!?]\s+)(?:honestly|truthfully|frankly|look)\s*,\s*/gi, '$1')
  s = s.replace(/\b(?:I'?ll|let'?s|to)\s+be\s+(?:honest|clear|blunt|real)(?:\s+(?:that|about|with you)\b)?\s*,?\s*/gi, '')
  s = s.replace(/\b((?:an?|the|my|our)\s+)honest\s+((?:\w+\s+)?(?:gap|number|test|report|answer|version|assessment|summary|read|take|reading|accounting|baseline|comparison|result|estimate|count|figure))\b/gi, '$1$2')
  s = s.replace(/,?\s*\b(?:these days|recently)\b/gi, '')
  // A participle tail is cut unless it carries a number, which keeps the fact.
  s = s.replace(/,\s+(\w{3,}ing\b[^.!?\n]{0,70})([.!?])/g, (m, tail, end) => (NOT_PARTICIPLE.test(m) ? m
    : /\d/.test(tail) ? ` ${tail}${end}` : end))
  s = s.replace(/,\s*not\s+[a-z][^.!?]{0,40}([.!?])\s*$/, '$1')
  // The serial comma is what the triad rule keys on.
  s = s.replace(/(\w+(?:\s+\w+){0,2}),\s+(\w+(?:\s+\w+){0,2}),\s+and\s+/g, '$1, $2 and ')
  s = s.replace(/,\s*,/g, ',').replace(/\s+([,.!?])/g, '$1').replace(/^\s*[,.]\s*/, '').replace(/\.\s*\./g, '.')
  if (s && /^[a-z]/.test(s)) s = s[0].toUpperCase() + s.slice(1)
  return s.trim()
}

function clean(text, opts) {
  const fixed = repair(text, opts)
  return { text: fixed, findings: lint(fixed), blocked: blocking(lint(fixed)) }
}

const SENTENCE_END = /([.!?]+["')\]]?)(\s+)|\n+/

// Past MAX_SENTENCES the rest is dropped; answers lead with the fact.
const MAX_SENTENCES = 4
const NOT_FRAGMENT = /^Not\s+\w+[^.]{0,60}\./
const NEG_WORDS = new Set(["don't", 'dont', "doesn't", "didn't", "can't", 'cant', "couldn't", 'cannot', 'not', 'never', 'nothing'])
const KNOW_WORDS = new Set(['say', 'says', 'said', 'know', 'tell', 'sure', 'mention', 'mentions', 'cover', 'covers', 'seen', 'have', 'had', 'answer'])
const META_ABSTAIN = {
  test(t) {
    const w = String(t).toLowerCase().replaceAll('’', "'").match(/[a-z']+/g) ?? []
    return w.some((x) => NEG_WORDS.has(x)) && w.some((x) => KNOW_WORDS.has(x))
  },
}
const ABSTAIN_LINE = 'Not sure about that one.'
const countSentences = (t) => (String(t).match(/[^.!?]+[.!?]*/g) ?? []).filter((x) => x.trim()).length

/* The linter's rhetorical-q rule matches a question that is a whole line. A question after other sentences is not
 * standalone in the reply the visitor sees, and in chat it is usually the tour offer, so it stays. */
const notStandalone = (blocked, shown) => (shown ? blocked.filter((b) => b.cat !== 'rhetorical-q') : blocked)

export function createVoiceFilter({ maxSentences = MAX_SENTENCES, allowEmoji = false } = {}) {
  let buf = ''
  const dropped = []
  let shown = ''
  const take = (sentence) => {
    let { text, blocked } = clean(sentence, { allowEmoji })
    if (!text) return ''
    blocked = notStandalone(blocked, shown)
    /* "My notes don't say, so I can't tell you" is a real abstention with a meta clause. Dropping it leaves only the
     * nearby fact after it, which reads as an answer, so the first sentence keeps a plain abstention instead. */
    if (!shown && blocked.length > 0 && blocked.every((b) => b.cat === 'meta') && META_ABSTAIN.test(text)) {
      dropped.push({ text: sentence, cats: ['meta-abstain'] })
      text = ABSTAIN_LINE
      blocked = []
    }
    if (blocked.length) { dropped.push({ text: sentence, cats: blocked.map((b) => b.cat) }); return '' }
    // A later sentence opening with "Not" is the linter's negation fragment, invisible to a one-sentence check.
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

export function filterText(text, opts = {}) {
  const f = createVoiceFilter(opts)
  const out = f.push(String(text ?? '')) + f.end()
  return { text: out, dropped: f.dropped }
}
