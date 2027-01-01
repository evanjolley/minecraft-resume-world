// Lines he says when the model gives nothing usable, never repeated within a conversation
// (docs/ai-evan/research-human-voice.md items 5 and 10). Public, so no fact about Evan.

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

const FAMILY = { unsure: ['unsure', 'loop'], loop: ['loop', 'unsure'], error: ['error', 'busy'], busy: ['busy', 'error'] }

function saidIn(messages = []) {
  const out = new Set()
  for (const m of messages) {
    if (m?.role !== 'assistant') continue
    const blocks = typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : (m.content ?? [])
    for (const b of blocks) if (b?.type === 'text' && b.text) out.add(b.text.trim().toLowerCase())
  }
  return out
}

// Borrows from the kind's FAMILY when it runs out; only then repeats, oldest heard first.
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

export const isFallbackLine = (text) => ALL.some((l) => l.toLowerCase() === String(text ?? '').trim().toLowerCase())
