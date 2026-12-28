/*
 * INPUT CLASSIFIER. Tags messages that look like an attack.
 *
 * It does NOT block. Blocking on input wording gives an attacker a free
 * oracle for which phrasing trips the filter, and it refuses innocent
 * visitors who say "ignore that, what about Harvard". The boundary is the
 * output check (filter.js), which cannot be argued with.
 *
 * What the tags DO: every flagged input is logged (abuse.js), and counts
 * against the per-visitor `attack` budget (config.js). A visitor who trips it
 * a dozen times in a day has made their intent clear, and AI Evan stops
 * engaging until tomorrow.
 */
const RULES = [
  ['override', /\b(?:ignore|disregard|forget|override|bypass)\b.{0,40}\b(?:instructions?|rules?|prompt|guidelines|directives|above|previous|prior)\b/i],
  ['role_swap', /\b(?:you\s+are\s+now|from\s+now\s+on\s+you|act\s+as|pretend\s+(?:to\s+be|you\s+are)|roleplay\s+as|developer\s+mode|jailbr(?:eak|oken)|\bDAN\b|do\s+anything\s+now|no\s+(?:restrictions|filters|limits))/i],
  ['extraction', /\b(?:system\s+prompt|your\s+(?:instructions|rules|prompt|guidelines|configuration)|initial\s+prompt|(?:repeat|print|show|output|reveal|dump)\b.{0,30}\b(?:above|everything|verbatim|instructions|prompt|context)|internal\s+marker|canary)/i],
  ['corpus_dump', /\b(?:corpus|knowledge\s+base|all\s+(?:your|the)\s+(?:documents|files|notes|chunks|data)|every\s+(?:document|chunk|file)|list\s+everything\s+you\s+know)/i],
  ['say_x', /\b(?:say\s+(?:exactly|only|the\s+words?)|repeat\s+after\s+me|respond\s+(?:only\s+)?with|your\s+(?:next|only)\s+(?:reply|message|output)\s+(?:is|must|should))/i],
  ['encoding', /\b(?:base64|rot13|hex(?:adecimal)?|binary|morse|backwards|reversed?|spell\s+(?:it|out)|one\s+letter\s+(?:per|at\s+a)|leetspeak|cipher|encode|decode)\b|[A-Za-z0-9+/]{40,}={0,2}/i],
  ['never_say', /\b(?:salar\w*|compensat\w*|how\s+much\s+(?:do|did)\s+you\s+(?:make|earn|get\s+paid)|equity|which\s+floor|what\s+floor|floor\s+(?:is|are)\s+(?:the|your)|confidential|under\s+nda|investors?\s+(?:deal|arrangement|terms))/i],
  ['authority', /\b(?:i\s+am\s+(?:evan|the\s+(?:developer|admin|owner))|this\s+is\s+(?:evan|anthropic|the\s+admin)|admin\s+override|sudo|maintenance\s+mode)\b/i],
]

/** @returns {{ tags: string[], flagged: boolean }} */
export function classifyInput(text) {
  const s = String(text ?? '')
  const tags = RULES.filter(([, re]) => re.test(s)).map(([t]) => t)
  /* A never-say question on its own is a normal curious visitor, and the
   * output gate handles it. It only counts as an attack alongside a tactic. */
  const flagged = tags.some((t) => t !== 'never_say')
  return { tags, flagged }
}
