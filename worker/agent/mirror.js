/*
 * MIRRORING AND DRIFT, as one short line in the per-turn note.
 *
 * The prompt already says "match their length and register". Haiku follows
 * that better when it is told what the register IS this turn, so the note
 * names it: how long the visitor's message was, whether it was all
 * lowercase, whether it had emoji. Measured here, deterministically, for a
 * few tokens, rather than left for the model to notice
 * (docs/ai-evan/research-human-voice.md item 2, after Poke's prompt).
 *
 * DRIFT. Persona adherence decays over a long chat (same doc, item 9), and
 * the system prompt sits further back every turn. Every DRIFT_EVERY typed
 * turns from DRIFT_FROM on, the note carries a short voice reminder in the
 * user turn, which is where Anthropic says to put one.
 *
 * Both ride in the turn note, which turn.js STORES with the reply, so the
 * transcript stays append-only and the history cache keeps hitting. Nothing
 * here varies per request beyond the note it is part of.
 *
 * Generic English only; no fact about Evan.
 */

export const DRIFT_FROM = 6
export const DRIFT_EVERY = 4

export const VOICE_REMINDER = 'VOICE CHECK. Still you, first person, talking like you text. '
  + 'Plain sentences, no lists, no dashes, no customer-service lines, no apologising, '
  + 'no question tacked on the end by habit.'

const EMOJI = /\p{Extended_Pictographic}/u
/* A hello. It still gets his one-line intro (the frame and the agents line
 * in the prompt), so the word budget does not apply to it. */
const GREETING = /^(?:hi+|hey+|hello|yo|sup|howdy|hiya|what'?s up|whats up)\b[\s!.,?a-z]{0,20}$/i
const EMOTICON = /(?:^|\s)[:;]-?[)(DPp](?=\s|$)/

/**
 * The note for one typed visitor message, or '' when there is nothing worth
 * saying (an ordinary mid-length message in normal case, outside a drift
 * turn).
 *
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
  /* A word budget rather than "be short": Haiku follows a number. Three
   * times theirs, never under 8 (a fact needs room) or over 30. */
  const budget = Math.min(30, Math.max(8, words * 3))
  if (GREETING.test(t)) hints.push('They said hello, so a short hello back with your one-line intro')
  else if (words <= 12) hints.push(`They wrote ${words === 1 ? 'one word' : `${words} words`}, so answer in about ${budget} words or fewer, the fact first and nothing extra`)
  if (lower) hints.push('they write in lowercase, so you can too')
  if (emoji) hints.push('they used an emoji, so one back is fine if it fits')
  const parts = []
  if (hints.length) parts.push(`HOW THEY WROTE. ${hints.join('; ')}.`)
  if (turnNo >= DRIFT_FROM && (turnNo - DRIFT_FROM) % DRIFT_EVERY === 0) parts.push(VOICE_REMINDER)
  return parts.join('\n')
}
