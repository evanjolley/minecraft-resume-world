import { TOUR_PLACES } from '../../src/evanToolDefs.js'

/*
 * THE FIRST REPLY'S ANGLE. Committed, public, no fact from corpus/.
 *
 * With one fixed instruction for the first reply, every visitor got nearly
 * the same sentence ("You can wander around on your own, follow me on a tour,
 * or just ask me anything"), because the model leans on the prompt's own
 * wording. Evan asked for a diverse set of openings instead. So the first
 * turn's note carries one angle picked at random. An angle is a direction,
 * never a line to recite, and every angle keeps the two fixed parts: say
 * you're an AI version of Evan, and offer the tour up front.
 *
 * Rejected: a list of finished opening lines picked at random. They would
 * read canned after two visits and ignore what the visitor actually said.
 */
export const OPENER_ANGLES = [
  'Start from where they are standing: the hub, with a sign to each place from your life. Mention you can lead them through it.',
  'Keep it very short. Who you are, then ask whether they want the guided version or to poke around alone.',
  'Open with a light joke about being the AI copy rather than the real person, then offer to show them around.',
  'Ask what brought them here, and mention in passing that you can walk them through the places from your life.',
  'Match their greeting\'s energy first, then offer the tour as something you would like to do with them.',
  'Lead with the tour itself, as if you were a friend showing someone your hometown, and say they can also just roam or ask you things.',
  'Say who you are in a few words, then name two or three of the places (school, Harvard, the jobs) and offer to take them.',
]

/*
 * Only for an opening that is a hello or a question about the place itself.
 * A first message that already asks something real ("where'd you go to
 * college") gets a plain answer at their length; a forced intro there broke
 * the length mirroring and read like a script.
 */
const OPENING = /^\s*(?:h(?:i+|e+y+|ello|owdy|ola)|yo+|sup|what'?s\s*up|good\s+(?:morning|afternoon|evening)|greetings)\b[\s!.,?]*(?:there|evan|ai\s*evan|man|dude)?[\s!.,?]*$|\b(?:who\s+are\s+you|what\s+(?:are|is)\s+(?:you|this(?:\s+place)?)|what\s+(?:can|do)\s+(?:i|you)\s+do|what\s+should\s+i\s+do|how\s+does\s+this\s+work)\b/i
export const isOpening = (text) => OPENING.test(String(text ?? ''))

/* The first angle names the hub, so it is only for a visitor known to be there. */
const HUB_ANGLE = 0

/*
 * WHERE THEY ARE, for the opening. A visitor who reloads a saved game is
 * standing wherever they left off, not at the hub spawn, and the opening
 * used to tell them "you're standing in the hub" in San Francisco. With a
 * place that is not the hub the hub angle is never picked, and the note says
 * where they are so the hello can start from there (turn.js also puts the
 * place in the trusted note on every turn).
 */
function whereLine(place, resumed) {
  if (!place || place === 'hub') return ''
  const p = TOUR_PLACES.find((x) => x.id === place)
  if (!p) return ''
  return resumed
    ? `They are not in the hub. They came back to a saved game and are standing at ${p.name}, ${p.label}, where they left off last time. `
      + 'Let them know you know where they are (a welcome back, in your own words), and offer to show them around here or take them somewhere else.\n'
    : `They are not in the hub. They are at ${p.name}, ${p.label}. Start from there.\n`
}

/**
 * The note for a visitor's first message. `rand` is injectable for tests.
 * @param {() => number} [rand]
 * @param {{ place?: string, resumed?: boolean }} [where]  checked values
 *   (worldContext.js sanitizeWorldContext), never raw browser input
 */
export function openerNote(rand = Math.random, { place = null, resumed = false } = {}) {
  /* Unknown place (an older page, the eval with no world) is not the hub either. */
  const angles = place === 'hub' ? OPENER_ANGLES : OPENER_ANGLES.filter((_, i) => i !== HUB_ANGLE)
  const angle = angles[Math.floor(rand() * angles.length) % angles.length]
  return 'THIS IS THEIR FIRST MESSAGE\n'
    + 'Answer what they said, say once that you are an AI version of Evan, and offer the tour up front, '
    + 'since visitors never think to ask for one. Angle for this opening: ' + angle + '\n'
    + whereLine(place, resumed)
    + 'Use your own words, and vary how you say you are the AI version: skip the stock line about being built from things he wrote and said. '
    + 'The places are from MY life, never his life. Do not reuse phrasing from these instructions, and do not list options as a menu.'
}
