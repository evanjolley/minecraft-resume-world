import { getVisitor, json, sessionResponse, newVisitorId } from './session.js'
import { memoryClient } from '../agent/visitorMemory.js'
import { forgetVisits } from '../store/visits.js'

// POST /api/forget: deletes AI Evan's memory of this visitor and their visit-count rows, then issues a fresh guest
// session. A failed delete throws (a 500), so the page says nothing was deleted and the visitor can retry.
// Keyed only by the signed session with no body, so it can only forget the sender. Idempotent, so a retry converges.
export async function handleForget(request, env) {
  const visitor = await getVisitor(request, env)
  if (!visitor) return json({ error: 'no session' }, 401)
  const forgot = { memory: false, visits: false }
  if (env.VISITOR_MEMORY) {
    await memoryClient(env.VISITOR_MEMORY.get(env.VISITOR_MEMORY.idFromName(visitor.id))).forget()
    forgot.memory = true
  }
  if (env.DB) {
    await forgetVisits(env, visitor.id)
    forgot.visits = true
  }
  return sessionResponse(env, newVisitorId(), { forgot })
}
