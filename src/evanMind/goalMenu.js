// Goal vocabulary between AI Evan's two layers: the goal layer picks one, behaviours.js executes it every tick.
// Shared with worker/agent/goals.js so the offered menu and the executed one cannot drift.

export const GOALS = {
  // Only the visitor starts trips to another world.
  guide_to: { args: ['poi'], about: 'walk the visitor to a point of interest in the place you are both in, waiting for them if they fall behind (never travels to another place)' },
  lead_tour_step: { args: [], about: 'walk the visitor to the next spot here they have not seen yet (never travels to another place)' },
  wander_near: { args: ['poi?'], about: 'potter around near a place (default: where the visitor is), like a person waiting' },
  inspect: { args: ['poi?', 'feature?'], about: 'walk up to a build feature and look at it for a while' },
  react: { args: ['event?'], about: 'turn to the visitor and respond with body language to what just happened' },
  follow_loosely: { args: [], about: 'stay within a few blocks of the visitor without crowding them' },
  give_space: { args: [], about: 'step back and let the visitor explore alone, staying in sight' },
  wait: { args: [], about: 'stand still facing the visitor (they are talking or reading)' },
  teleport_with_player: { args: [], about: 'the visitor jumped somewhere far: travel there too' },
  emote: { args: ['emote'], about: 'a short gesture: wave (crouch-spam), punch_air, look_around, nod' },
}

export const GOAL_NAMES = Object.keys(GOALS)
export const EMOTES = ['wave', 'punch_air', 'look_around', 'nod']

export function validateGoal(g, { poiIds = [] } = {}) {
  if (!g || typeof g !== 'object') return null
  const name = String(g.goal ?? g.name ?? '')
  if (!GOALS[name]) return null
  const args = {}
  const a = g.args && typeof g.args === 'object' ? g.args : g
  if (a.poi != null) {
    const poi = String(a.poi)
    if (poiIds.length && !poiIds.includes(poi)) {
      if (name === 'guide_to') return null
    } else args.poi = poi
  }
  if (name === 'guide_to' && !args.poi) return null
  if (a.feature != null) args.feature = String(a.feature).slice(0, 40)
  if (a.event != null) args.event = String(a.event).slice(0, 40)
  if (name === 'emote') {
    args.emote = EMOTES.includes(a.emote) ? a.emote : 'wave'
  }
  const reason = typeof g.reason === 'string' ? g.reason.slice(0, 120) : undefined
  return { goal: name, args, ...(reason ? { reason } : {}) }
}
