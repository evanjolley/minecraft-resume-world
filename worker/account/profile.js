import { getVisitor, json, visitorStub } from './session.js'
import { checkNickname } from '../../src/nickname.js'

// PUT /api/profile { nickname }: server copy of src/nickname.js that a modified client cannot skip.
// Guests are checked and echoed but not stored.
export async function handleProfile(request, env) {
  const visitor = await getVisitor(request, env)
  if (!visitor) return json({ error: 'no session' }, 401)
  if (request.method === 'GET') {
    if (!visitor.account || !env.VISITOR) return json({ nickname: null, account: visitor.account })
    const profile = await visitorStub(env, visitor.id).getProfile()
    return json({ nickname: profile?.nickname ?? null, account: true })
  }
  let req
  try { req = await request.json() } catch { return json({ error: 'bad json' }, 400) }
  const check = checkNickname(req?.nickname)
  if (!check.ok) return json({ ok: false, reason: check.reason, error: check.message }, 422)
  if (visitor.account && env.VISITOR) await visitorStub(env, visitor.id).setNickname(check.name)
  return json({ ok: true, nickname: check.name, stored: visitor.account })
}
