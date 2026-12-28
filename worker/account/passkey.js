import { sign, verify } from './token.js'
import { randomB64url, bytesToB64url, b64urlToBytes, utf8, fromUtf8 } from './b64.js'
import { verifyRegistration, verifyAssertion } from './webauthn.js'
import {
  getVisitor, sessionResponse, json, loginEnabled, visitorStub, isVisitorId,
} from './session.js'
import { checkNickname } from '../../src/nickname.js'
import { rpFor } from './rp.js'

/*
 * PASSKEY LOGIN. Four endpoints, two ceremonies, no stored challenges.
 *
 *   POST /api/auth/passkey/register/options   (needs a session, guest or account)
 *   POST /api/auth/passkey/register/verify
 *   POST /api/auth/passkey/login/options      (needs nothing)
 *   POST /api/auth/passkey/login/verify
 *
 * The challenge travels as a signed, five-minute token instead of living in
 * storage, so starting a ceremony costs no write and an abandoned one costs
 * nothing at all.
 *
 * REGISTER IS AN UPGRADE. The passkey's user handle is the visitor id the
 * guest already has, so the account IS the guest: same id, same AI Evan
 * memory, same world. Nothing is migrated because nothing moves.
 *
 * LOGIN NEEDS NO INDEX. Passkeys are requested as discoverable
 * (residentKey: 'required'), so the authenticator hands back the user handle
 * on login, the handle is the visitor id, and the visitor id names the
 * Durable Object holding the public key. One lookup, no global table.
 *
 * THE RELYING PARTY is evanjolley.com, not the host the page is on, so a
 * passkey made on world.evanjolley.com survives the move to the apex.
 * worker/account/rp.js has the rule, the allow-list and the vars.
 *
 * SECURITY PROPERTIES, each with the line that enforces it:
 *   - challenge expiry: the signed token's 5-minute exp (token.js verify)
 *   - challenge single-use: VisitorStore.register / login in the visitor's object
 *   - challenge bound to the ceremony: purpose 'reg' vs 'auth' in the token,
 *     and a registration challenge is bound to the visitor it was issued to
 *   - origin and rpId: checkClientData and the rpIdHash compare (webauthn.js)
 *   - user verification: required in the options AND the UV flag checked
 *   - counter: a counter that has ever moved must keep moving (webauthn.js)
 */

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
  // The challenge must have been issued to THIS visitor. Otherwise a stolen
  // challenge token could attach someone's passkey to someone else's id.
  if (!claims || claims.v !== visitor.id) return json({ error: 'challenge expired' }, 400)

  let reg
  try {
    reg = await verifyRegistration(req.credential, { challenge: claims.c, ...rpFor(request, env) })
  } catch (e) {
    return json({ error: `registration rejected: ${e.message}` }, 400)
  }

  const stub = visitorStub(env, visitor.id)
  // The nickname the guest was using comes along, if the filter allows it.
  const nick = checkNickname(req?.nickname)
  /* One call, one transaction: challenge, passkey and nickname land together
   * or not at all, so a crash cannot burn the challenge without storing the
   * passkey (VisitorStore.register, test/140-concurrency). */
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
    /* After the signature, so a forged attempt cannot burn a real
     * challenge; the object is single-threaded, so two copies of the same
     * valid assertion racing in still get one success between them. */
    if (!(await stub.login({ challenge: claims.c, exp: claims.exp, credentialId: credId, signCount }))?.ok) {
      throw new Error('challenge already used')
    }
  } catch (e) {
    return json({ error: `login rejected: ${e.message}` }, 401)
  }
  const profile = await stub.getProfile()
  return sessionResponse(env, visitorId, true, { nickname: profile?.nickname ?? null })
}
