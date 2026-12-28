import { getVisitor, visitorFromToken, json } from './session.js'
import { memoryClient } from '../agent/visitorMemory.js'

/*
 * POST /api/account/memory/adopt   { guestToken }
 *
 * The second half of "This World" on the two-worlds choice (docs/ACCOUNTS.md).
 * A guest on a second device signed in to an account that already had a
 * world and chose to keep the one on screen. The world moves with a plain
 * PUT /api/world; this moves what AI Evan knows about the guest into the
 * account's memory, then deletes the guest's copy.
 *
 * PROOF OF BOTH SIDES. The request's session must be the account (cookie or
 * bearer, generation checked like every account request), and the body must
 * carry the guest's own signed token, which the browser kept from before the
 * sign-in (src/account.js). A guest id alone is not enough: it is not
 * secret, and it would let anyone pull a stranger's memory into their
 * account. The guest token must be a guest's, not another account's.
 *
 * Idempotent in effect: a second call finds the guest's memory empty and
 * moves nothing.
 */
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
  /* `from` makes the import idempotent: a double click, or a retry after a
   * crash between the import and the forget below, imports nothing twice
   * (MemoryStore.importAll, test/140-concurrency). */
  const out = await mem(me.id).import({ dump, from: guest.id })
  if (out?.ok) await from.forget()
  return json({ moved: !!out?.ok, visits: out?.visits ?? 0 })
}
