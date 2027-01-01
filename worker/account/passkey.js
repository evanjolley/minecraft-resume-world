import { sign, verify } from './token.js'
import { randomB64url, bytesToB64url, b64urlToBytes, utf8, fromUtf8 } from './b64.js'
import { verifyRegistration, verifyAssertion } from './webauthn.js'
import {
  getVisitor, sessionResponse, json, loginEnabled, visitorStub, isVisitorId,
} from './session.js'
import { checkNickname } from '../../src/nickname.js'
import { rpFor } from './rp.js'

// Passkey login: register/options, register/verify (need a session), login/options, login/verify. Challenges are signed
// 5-minute tokens, not stored. Register upgrades the guest in place (user handle = visitor id). Discoverable credentials
// mean login needs no global table. RP is evanjolley.com (worker/account/rp.js) so passkeys survive a move to the apex.

const CHALLENGE_TTL = 5 * 60 * 1000

async function body(request) {
  try { return await request.json() } catch { return null }
}

export async function registerOptions(request, env) {
  if (!loginEnabled(env)) return json({ error: 'login is not enabled' }, 503)
  const visitor = await getVisitor(request, env)
  if (!visitor) return json({ error: 'no session' }, 401)
  const { rpId } = rpFor(request, env)
  const challenge = randomB64url(32)
  const challengeToken = await sign({ c: challenge, v: visitor.id }, env.SESSION_SECRET,
    { purpose: 'reg', ttlMs: CHALLENGE_TTL })

  const profile = await visitorStub(env, visitor.id).getProfile()
  const label = profile?.nickname || 'Minecraft visitor'
  return json({
    challengeToken,
    publicKey: {
      challenge,
      rp: { id: rpId, name: "Evan Jolley's world" },
      user: { id: bytesToB64url(utf8(visitor.id)), name: label, displayName: label },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -8 },
        { type: 'public-key', alg: -257 }],
      authenticatorSelection: { residentKey: 'required', requireResidentKey: true, userVerification: 'required' },
      attestation: 'none',
      timeout: CHALLENGE_TTL,
    },
  })
}

export async function registerVerify(request, env) {
  if (!loginEnabled(env)) return json({ error: 'login is not enabled' }, 503)
  const visitor = await getVisitor(request, env)
  if (!visitor) return json({ error: 'no session' }, 401)
  const req = await body(request)
  const claims = await verify(req?.challengeToken, env.SESSION_SECRET, { purpose: 'reg' })
  // The challenge must belong to this visitor, or a stolen token could attach a passkey to someone else's id.
  if (!claims || claims.v !== visitor.id) return json({ error: 'challenge expired' }, 400)

  let reg
  try {
    reg = await verifyRegistration(req.credential, { challenge: claims.c, ...rpFor(request, env) })
  } catch (e) {
    return json({ error: `registration rejected: ${e.message}` }, 400)
  }

  const stub = visitorStub(env, visitor.id)
  const nick = checkNickname(req?.nickname)
  // One transaction so a crash cannot burn the challenge without storing the passkey (test/140-concurrency).
  const done = await stub.register({ challenge: claims.c, exp: claims.exp, credential: reg, nickname: nick.ok ? nick.name : null })
  if (!done?.ok) return json({ error: 'challenge expired' }, 400)
  const profile = await stub.getProfile()
  return sessionResponse(env, visitor.id, true, { nickname: profile?.nickname ?? null })
}

export async function loginOptions(request, env) {
  if (!loginEnabled(env)) return json({ error: 'login is not enabled' }, 503)
  const { rpId } = rpFor(request, env)
  const challenge = randomB64url(32)
  const challengeToken = await sign({ c: challenge }, env.SESSION_SECRET,
    { purpose: 'auth', ttlMs: CHALLENGE_TTL })
  return json({
    challengeToken,
    publicKey: { challenge, rpId, userVerification: 'required', timeout: CHALLENGE_TTL,
      allowCredentials: [] },
  })
}

export async function loginVerify(request, env) {
  if (!loginEnabled(env)) return json({ error: 'login is not enabled' }, 503)
  const req = await body(request)
  const claims = await verify(req?.challengeToken, env.SESSION_SECRET, { purpose: 'auth' })
  if (!claims) return json({ error: 'challenge expired' }, 400)

  let visitorId
  try { visitorId = fromUtf8(b64urlToBytes(req?.credential?.response?.userHandle ?? '')) } catch { /* below */ }
  if (!isVisitorId(visitorId)) return json({ error: 'unknown passkey' }, 401)

  const stub = visitorStub(env, visitorId)
  const credId = String(req.credential.rawId ?? req.credential.id ?? '')
  if (req.credential.id && req.credential.rawId && req.credential.id !== req.credential.rawId) {
    return json({ error: 'unknown passkey' }, 401)
  }
  const stored = await stub.getCredential(credId)
  if (!stored) return json({ error: 'unknown passkey' }, 401)

  try {
    const { signCount } = await verifyAssertion(req.credential, stored,
      { challenge: claims.c, ...rpFor(request, env) })
    // After the signature, so a forgery cannot burn a real challenge.
    if (!(await stub.login({ challenge: claims.c, exp: claims.exp, credentialId: credId, signCount }))?.ok) {
      throw new Error('challenge already used')
    }
  } catch (e) {
    return json({ error: `login rejected: ${e.message}` }, 401)
  }
  const profile = await stub.getProfile()
  return sessionResponse(env, visitorId, true, { nickname: profile?.nickname ?? null })
}
