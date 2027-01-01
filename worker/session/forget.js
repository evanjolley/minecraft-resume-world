import { getVisitor, json, sessionResponse, newVisitorId } from './session.js'
import { memoryClient } from '../agent/visitorMemory.js'

// POST /api/forget: deletes AI Evan's memory of this visitor, then issues a fresh guest session.
// Keyed only by the signed session with no body, so it can only forget the sender. Idempotent, so a retry converges.
export async function handleForget(request, env) {
  const visitor = await getVisitor(request, env)
  if (!visitor) return json({ error: 'no session' }, 401)
  const forgot = { memory: false }
  if (env.VISITOR_MEMORY) {
    await memoryClient(env.VISITOR_MEMORY.get(env.VISITOR_MEMORY.idFromName(visitor.id))).forget()
    forgot.memory = true
  }
  return sessionResponse(env, newVisitorId(), { forgot })
}
