import { getVisitor, json, sessionResponse, newVisitorId, visitorStub } from './session.js'
import { memoryClient } from '../agent/visitorMemory.js'

// POST /api/account/forget: deletes the Visitor object and AI Evan's memory, then issues a fresh guest session.
// Keyed only by the signed session with no body, so it can only forget the sender.
export async function handleForget(request, env) {
  const visitor = await getVisitor(request, env)
  if (!visitor) return json({ error: 'no session' }, 401)

  // Memory first: the account forget() bumps the session generation and revokes this very token. Both steps are
  // idempotent, so a retry converges (test/140-concurrency).
  const forgot = { account: false, memory: false }
  if (env.VISITOR_MEMORY) {
    await memoryClient(env.VISITOR_MEMORY.get(env.VISITOR_MEMORY.idFromName(visitor.id))).forget()
    forgot.memory = true
  }
  if (env.VISITOR) {
    await visitorStub(env, visitor.id).forget()
    forgot.account = true
  }
  return sessionResponse(env, newVisitorId(), false, { forgot })
}
