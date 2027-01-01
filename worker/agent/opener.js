import { TOUR_PLACES } from '../../src/evanToolDefs.js'

// Angles are directions, never lines to recite. No fact from corpus/.
export const OPENER_ANGLES = [
  'Start from where they are standing: the hub, with a sign to each place from your life. Mention you can show them around.',
  'Keep it very short. Who you are, then ask whether they want a tour or to wander on their own.',
  'Open with a light joke about being the AI copy rather than the real person, then offer to show them around.',
  'Ask what brought them here, and mention in passing that you can show them around the places from your life.',
  'Match their greeting\'s energy first, then offer the tour as something you would like to do with them.',
  'Lead with the tour itself, as if you were a friend showing someone your hometown, and say they can also just roam or ask you things.',
  'Say who you are in a few words, then name two or three of the places (school, Harvard, the jobs) and offer to show them around.',
]

// Only for a hello or a question about the site itself, the whole message; "what do you do for fun" is a real question
// and gets a plain answer at the visitor's length.
const OPENING = /^\s*(?:h(?:i+|e+y+|ello|owdy|ola)|yo+|sup|what'?s\s*up|good\s+(?:morning|afternoon|evening)|greetings)\b[\s!.,?]*(?:there|evan|ai\s*evan|man|dude)?[\s!.,?]*$|^\s*(?:who\s+are\s+you|what\s+(?:are|is)\s+(?:you|this(?:\s+place)?)|what\s+(?:can|do|should)\s+(?:i|you|we)\s+do(?:\s+here)?|how\s+does\s+this\s+work)[\s!.,?]*$/i
export const isOpening = (text) => OPENING.test(String(text ?? ''))

const HUB_ANGLE = 0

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
 * @param {() => number} [rand]
 * @param {{ place?: string, resumed?: boolean }} [where]  checked values, never raw browser input
 */
export function openerNote(rand = Math.random, { place = null, resumed = false } = {}) {
  const angles = place === 'hub' ? OPENER_ANGLES : OPENER_ANGLES.filter((_, i) => i !== HUB_ANGLE)
  const angle = angles[Math.floor(rand() * angles.length) % angles.length]
  return 'THIS IS THEIR FIRST MESSAGE\n'
    + 'Answer what they said, say once that you are an AI version of Evan, and offer up front to show them around '
    + 'or take them somewhere (plain words like those are fine), since visitors never think to ask for one. Angle for this opening: ' + angle + '\n'
    + whereLine(place, resumed)
    + 'Use your own words, and vary how you say you are the AI version: skip the stock line about being built from things he wrote and said. '
    + 'The places are from MY life, never his life. Make the offer its own sentence in plain words, shaped like "Want a tour?" '
    + 'or "I can show you around", never "want me to", "would you like me to", "ready to" or "looking for", which read as a bot. '
    + 'Otherwise use your own words, and do not list options as a menu.'
}
