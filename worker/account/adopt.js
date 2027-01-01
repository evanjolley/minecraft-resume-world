import { getVisitor, visitorFromToken, json } from './session.js'
import { memoryClient } from '../agent/visitorMemory.js'

// POST /api/account/memory/adopt { guestToken }: moves a guest's AI Evan memory into the account (docs/ACCOUNTS.md).
// Needs both the account session and the guest's own signed token; a bare guest id is not secret.
export async function handleAdopt(request, env) {
  const me = await getVisitor(request, env)
  if (!me?.account) return json({ error: 'sign in first' }, 401)
  let body
  try { body = await request.json() } catch { return json({ error: 'bad json' }, 400) }
  const guest = await visitorFromToken(body?.guestToken, env)
  if (!guest || guest.account || guest.id === me.id) return json({ error: 'bad guest token' }, 400)
  if (!env.VISITOR_MEMORY) return json({ moved: false, reason: 'no memory on this deploy' })

  const mem = (id) => memoryClient(env.VISITOR_MEMORY.get(env.VISITOR_MEMORY.idFromName(id)))
  const from = mem(guest.id)
  const dump = await from.export()
  // `from` makes the import idempotent across retries (test/140-concurrency).
  const out = await mem(me.id).import({ dump, from: guest.id })
  if (out?.ok) await from.forget()
  return json({ moved: !!out?.ok, visits: out?.visits ?? 0 })
}
