// Per-turn note naming the visitor's register, and a periodic voice reminder against drift
// (docs/ai-evan/research-human-voice.md items 2 and 9). Stored with the reply so the history cache keeps hitting.

export const DRIFT_FROM = 6
export const DRIFT_EVERY = 4

export const VOICE_REMINDER = 'VOICE CHECK. Still you, first person, talking like you text. '
  + 'Plain sentences, no lists, no dashes, no customer-service lines, no apologising, '
  + 'no question tacked on the end by habit.'

const EMOJI = /\p{Extended_Pictographic}/u
const GREETING = /^(?:hi+|hey+|hello|yo|sup|howdy|hiya|what'?s up|whats up)\b[\s!.,?a-z]{0,20}$/i
const EMOTICON = /(?:^|\s)[:;]-?[)(DPp](?=\s|$)/
/* Asking for his view, not a fact. Haiku tends to open these with "no idea", which reads as a dodge. */
const OPINION = [
  /\bwhat do you think\b/i, /\bwhat(?:'s| is) your (?:take|opinion|view)\b/i, /\bhow do you feel about\b/i,
  /\ba (?:failure|mistake|success|flop)\W*$/i, /\broast yourself\b/i, /\bare you (?:religious|political)\b/i,
  /\bwhat are your (?:politics|views)\b/i,
]

/**
 * @param {string} text     what the visitor typed
 * @param {number} turnNo   1-based count of their typed messages, this one included
 */
export function mirrorNote(text, turnNo = 1) {
  const t = String(text ?? '').trim()
  if (!t) return ''
  const words = t.split(/\s+/).filter(Boolean).length
  const letters = t.replace(/[^A-Za-z]/g, '')
  const lower = letters.length >= 3 && letters === letters.toLowerCase()
  const emoji = EMOJI.test(t) || EMOTICON.test(t)
  const hints = []
  // Haiku follows a number better than "be short". A three-word question still needs room for a real answer; at 9 words
  // "Are you technical?" lost the Claude line for "I'm just a guy".
  const asks = /\?\s*$|^(?:who|what|where|when|why|how|are|do|did|is|can|have)\b/i.test(t)
  const budget = Math.min(30, Math.max(asks ? 15 : 8, words * 3))
  if (GREETING.test(t)) hints.push('They said hello, so a short hello back with your one-line intro and an offer to show them around')
  else if (words <= 12) hints.push(`They wrote ${words === 1 ? 'one word' : `${words} words`}, so answer in one sentence of about ${budget} words or fewer, the fact first, one or two things at most and nothing extra`)
  if (OPINION.some((re) => re.test(t))) hints.push('they want your take, so give it from what happened and name what they asked about, with no "no idea" or "not sure", unless it is pay or something private')
  if (lower) hints.push('they write in lowercase, so you can too')
  if (emoji) hints.push('they used an emoji, so one back is fine if it fits')
  const parts = []
  if (hints.length) parts.push(`HOW THEY WROTE. ${hints.join('; ')}.`)
  if (turnNo >= DRIFT_FROM && (turnNo - DRIFT_FROM) % DRIFT_EVERY === 0) parts.push(VOICE_REMINDER)
  return parts.join('\n')
}
