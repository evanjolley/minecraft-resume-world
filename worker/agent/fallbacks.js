/*
 * THE LINES HE SAYS WHEN THE MODEL GIVES HIM NOTHING USABLE.
 *
 * Every path that used to say one stock sentence ("Hm, let me try that
 * again. Ask me one more time?") now picks from a small set of lines in his
 * voice, and never repeats a line inside one conversation. A person who
 * blanks twice does not blank in the same words, and the second identical
 * line is what gives the bot away (docs/ai-evan/research-human-voice.md,
 * items 5 and 10).
 *
 * Committed and public, so no fact about Evan here. Every line is first
 * person. None says "the real Evan": he is the one talking, and the email
 * reaches him, so "email me" is how a person would put it.
 *
 * Kinds, by what went wrong:
 *   unsure   the model refused, came back empty, or every sentence failed the
 *            voice filter. Reads as not knowing, which is the honest frame
 *   error    the API call failed (5xx, network). Reads as a glitch
 *   busy     the API said 429. Reads as a crowd
 *   loop     the tool loop ran out of calls
 */

export const FALLBACK_LINES = {
  unsure: [
    'Really not sure.',
    'Drawing a blank on that one.',
    'Couldn\'t tell you, that one\'s not in my head.',
    'No idea on that one. Ask me something else?',
    'Hmm, nothing\'s coming to me there.',
    'I don\'t have a good answer for that.',
    'That one\'s beyond me. Email me at contact@evanjolley.com if you want a real answer.',
    'Blanked on that. Try asking it another way?',
    'Not sure on that one.',
    'Hm, I\'ve got nothing on that.',
    'That\'s a gap for me. Email me at contact@evanjolley.com and I can fill it in.',
    'Couldn\'t say on that one. Ask me about something else?',
  ],
  error: [
    'My head glitched for a sec. Say that again?',
    'Lag spike on my end. One more time?',
    'Lost that one somewhere. Send it again?',
    'Something hiccuped there. Try me again?',
    'Missed that, my connection dropped. Say it once more?',
    'Huh, that didn\'t go through. Try once more?',
  ],
  busy: [
    'Lot of people talking to me right now. Give me a minute?',
    'I\'m swamped for a sec. Try me again in a minute?',
    'Bit crowded in here right now. Ask me again shortly?',
    'Too many people asking me things at once. Try again in a bit?',
  ],
  loop: [
    'I went round in circles on that one. Ask me another way?',
    'Got myself tangled up there. Try it a different way?',
    'Lost the thread on that. Ask it a simpler way?',
    'I overthought that one. Ask me again more simply?',
  ],
}

const ALL = Object.values(FALLBACK_LINES).flat()

/* Which kinds may lend a line when a kind runs out. Not knowing and going
 * round in circles read alike, and so do a glitch and a crowd; a glitch line
 * as the answer to a question he cannot answer would not. */
const FAMILY = { unsure: ['unsure', 'loop'], loop: ['loop', 'unsure'], error: ['error', 'busy'], busy: ['busy', 'error'] }

/** Every assistant text already said in a transcript, as one lowercased set. */
function saidIn(messages = []) {
  const out = new Set()
  for (const m of messages) {
    if (m?.role !== 'assistant') continue
    const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content ?? [])
    for (const b of blocks) if (b?.type === 'text' && b.text) out.add(b.text.trim().toLowerCase())
  }
  return out
}

/**
 * One line of `kind` that this conversation has not heard yet.
 *
 * `messages` is the transcript so far (history plus what this turn
 * appended). `rand` is injectable so specs and the eval can force the order.
 * When every line of the kind has been used, it borrows an unused one from
 * its family (FAMILY); only a conversation that has heard all of those gets
 * a repeat, and then the line it heard longest ago.
 */
export function pickFallback(kind, messages = [], rand = Math.random) {
  const used = saidIn(messages)
  const fresh = (lines) => lines.filter((l) => !used.has(l.toLowerCase()))
  const family = FAMILY[kind] ?? FAMILY.unsure
  const pools = family.map((k) => FALLBACK_LINES[k])
  for (const pool of pools) {
    const left = fresh(pool)
    if (left.length) return left[Math.floor(rand() * left.length) % left.length]
  }
  const pool = family.flatMap((k) => FALLBACK_LINES[k])
  const order = [...used]
  let best = pool[0]
  let at = Infinity
  for (const l of pool) {
    const i = order.indexOf(l.toLowerCase())
    if (i < at) { at = i; best = l }
  }
  return best
}

/** True when a text is one of these lines (for evals and logs). */
export const isFallbackLine = (text) => ALL.some((l) => l.toLowerCase() === String(text ?? '').trim().toLowerCase())
