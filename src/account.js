import { checkNickname } from './nickname.js'

/*
 * Visitor identity. Every visitor starts as a local guest; a session (POST /api/session) is fetched in the
 * background (worker/account/session.js). Passkey sign-in upgrades the same visitor id. With no server
 * everything still works locally. The token is in localStorage and an HttpOnly cookie for same-origin fetches.
 */

const TOKEN_KEY = 'world:v1:session'
const ACCOUNT_KEY = 'world:v1:account'

// `localStorage['world:api'] = '1'` enables the API in `vite dev` for specs that mock /api/* (test/61).
export const apiEnabled = () => {
  if (import.meta.env?.PROD || import.meta.env?.VITE_WORLD_API === '1') return true
  try { return globalThis.localStorage?.getItem('world:api') === '1' } catch { return false }
}

const toBytes = (b64url) => {
  const pad = '='.repeat((4 - (b64url.length % 4)) % 4)
  const bin = atob(b64url.replace(/-/g, '+').replace(/_/g, '/') + pad)
  return Uint8Array.from(bin, (c) => c.charCodeAt(0))
}
const toB64url = (buf) => {
  const u8 = new Uint8Array(buf)
  let s = ''
  for (const b of u8) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function serializeCredential(cred) {
  const r = cred.response
  const out = { id: cred.id, rawId: toB64url(cred.rawId), type: cred.type,
    response: { clientDataJSON: toB64url(r.clientDataJSON) } }
  if (r.attestationObject) out.response.attestationObject = toB64url(r.attestationObject)
  if (r.authenticatorData) out.response.authenticatorData = toB64url(r.authenticatorData)
  if (r.signature) out.response.signature = toB64url(r.signature)
  if (r.userHandle) out.response.userHandle = toB64url(r.userHandle)
  return out
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.enabled]  call the API at all (default: apiEnabled())
 * @param {Storage} [opts.storage]
 * @param {typeof fetch} [opts.fetchImpl]
 */
export function createAccount({ enabled = apiEnabled(), storage = globalThis.localStorage,
  fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  const read = (k) => { try { return storage?.getItem(k) ?? null } catch { return null } }
  const write = (k, v) => {
    try { if (v === null) storage?.removeItem(k); else storage?.setItem(k, v) } catch { /* private mode */ }
  }

  const listeners = new Set()
  const remembered = (() => { try { return JSON.parse(read(ACCOUNT_KEY) ?? 'null') } catch { return null } })()
  const state = {
    visitor: remembered?.visitor ?? null,
    account: remembered?.account === true,
    online: false,
    login: false,
    nickname: null,
  }

  const emit = () => { for (const fn of listeners) fn(state) }

  const adopt = (res) => {
    if (res?.token) write(TOKEN_KEY, res.token)
    state.visitor = res.visitor
    state.account = res.account === true
    state.login = res.login === true
    state.online = true
    if ('nickname' in res) state.nickname = res.nickname ?? null
    write(ACCOUNT_KEY, JSON.stringify({ visitor: state.visitor, account: state.account }))
    emit()
  }

  const headers = () => {
    const token = read(TOKEN_KEY)
    return token ? { authorization: `Bearer ${token}` } : {}
  }

  async function call(path, { method = 'POST', body, keepalive = false, token = null } = {}) {
    if (!enabled) throw new Error('offline')
    const res = await fetchImpl(path, {
      method, credentials: 'same-origin', keepalive,
      headers: { ...(token ? { authorization: `Bearer ${token}` } : headers()), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    let data = null
    try { data = await res.json() } catch { /* empty */ }
    return { ok: res.ok, status: res.status, data }
  }

  let guestToken = null

  // iOS Safari only shows the passkey sheet if credentials.get runs inside the tap, so phones prefetch
  // options. Challenge tokens live 5 minutes (worker/account/passkey.js), so refetch after 4.
  const WARM_MS = 4 * 60 * 1000
  const warm = new Map() // path -> { at, opts }
  const takeWarm = (path) => {
    const w = warm.get(path)
    warm.delete(path)
    return w && Date.now() - w.at < WARM_MS ? w.opts : null
  }
  const REGISTER_OPTIONS = '/api/auth/passkey/register/options'
  const LOGIN_OPTIONS = '/api/auth/passkey/login/options'

  const api = {
    state,
    get enabled() { return enabled },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    authHeaders: headers,
    call,

    async start() {
      if (!enabled) return state
      try {
        const res = await call('/api/session')
        if (res.ok) adopt(res.data)
        else if (res.status === 503) { state.online = false; emit() }
      } catch { /* offline: still a guest */ }
      return state
    },

    /**
     * Check a nickname and, for an account, store it on the server.
     * @returns {Promise<{ok: boolean, name?: string, error?: string}>}
     */
    async saveNickname(name) {
      const local = checkNickname(name)
      if (!local.ok) return { ok: false, error: local.message }
      if (!enabled || !state.online) return { ok: true, name: local.name }
      try {
        const res = await call('/api/profile', { method: 'PUT', body: { nickname: local.name } })
        if (res.status === 422) return { ok: false, error: res.data?.error ?? 'Not allowed.' }
        if (res.ok && state.account) state.nickname = local.name
      } catch { /* offline: the local check stands */ }
      return { ok: true, name: local.name }
    },

    prepare() {
      if (!enabled || !state.login) return
      for (const path of state.account ? [] : [REGISTER_OPTIONS, LOGIN_OPTIONS]) {
        call(path).then((opts) => { if (opts.ok) warm.set(path, { at: Date.now(), opts }) }).catch(() => {})
      }
    },

    passkeysSupported: () => typeof globalThis.PublicKeyCredential === 'function'
      && !!globalThis.navigator?.credentials?.create,

    /**
     * Upgrade this guest to an account by creating a passkey.
     * @returns {Promise<{ok: boolean, error?: string}>}
     */
    async register(nickname) {
      try {
        const opts = takeWarm(REGISTER_OPTIONS) ?? await call(REGISTER_OPTIONS)
        if (!opts.ok) return { ok: false, error: opts.data?.error ?? 'Sign-in is not available.' }
        const pk = opts.data.publicKey
        const cred = await navigator.credentials.create({ publicKey: {
          ...pk, challenge: toBytes(pk.challenge), user: { ...pk.user, id: toBytes(pk.user.id) },
        } })
        const res = await call('/api/auth/passkey/register/verify', { body: {
          challengeToken: opts.data.challengeToken, credential: serializeCredential(cred), nickname,
        } })
        if (!res.ok) return { ok: false, error: res.data?.error ?? 'That did not work.' }
        adopt(res.data)
        return { ok: true }
      } catch (e) {
        return { ok: false, error: e?.name === 'NotAllowedError' ? 'Cancelled.' : (e?.message ?? 'That did not work.') }
      }
    },

    /**
     * Sign in with an existing passkey.
     * @returns {Promise<{ok: boolean, switched?: boolean, error?: string}>}
     *   `switched` means the passkey belongs to a different visitor id than
     *   this browser had, so the world on screen is not theirs.
     */
    async login() {
      try {
        const before = state.visitor
        const beforeToken = read(TOKEN_KEY)
        const beforeAccount = state.account
        const opts = takeWarm(LOGIN_OPTIONS) ?? await call(LOGIN_OPTIONS)
        if (!opts.ok) return { ok: false, error: opts.data?.error ?? 'Sign-in is not available.' }
        const pk = opts.data.publicKey
        const cred = await navigator.credentials.get({ publicKey: {
          ...pk, challenge: toBytes(pk.challenge),
          allowCredentials: (pk.allowCredentials ?? []).map((c) => ({ ...c, id: toBytes(c.id) })),
        } })
        const res = await call('/api/auth/passkey/login/verify', { body: {
          challengeToken: opts.data.challengeToken, credential: serializeCredential(cred),
        } })
        if (!res.ok) return { ok: false, error: res.data?.error ?? 'That passkey was not recognized.' }
        adopt(res.data)
        const switched = before !== state.visitor
        // Kept until the two-worlds choice: cancel restores it, This World uses it (worker/account/adopt.js).
        guestToken = switched && !beforeAccount ? beforeToken : null
        return { ok: true, switched }
      } catch (e) {
        return { ok: false, error: e?.name === 'NotAllowedError' ? 'Cancelled.' : (e?.message ?? 'That did not work.') }
      }
    },

    /**
     * "Forget me" on the server: the saved world, passkeys, nickname and AI
     * Evan's memory of this visitor, then a fresh guest session. Local copies
     * are the caller's to clear (profileScreen.js forgetEverything).
     * @returns {Promise<{ok: boolean, server: boolean}>} `server` false when
     *   there was no server to ask, which is fine: then nothing was stored there.
     */
    // Not revoked on the server, which would sign the account out everywhere.
    async cancelSignIn() {
      const token = guestToken
      guestToken = null
      if (!token) return { ok: false }
      try {
        const res = await call('/api/session', { token })
        if (res.ok) { adopt(res.data); return { ok: true } }
      } catch { /* below */ }
      return { ok: false }
    },

    async adoptGuestMemory() {
      const token = guestToken
      if (!token) return { ok: false }
      try {
        const res = await call('/api/account/memory/adopt', { body: { guestToken: token } })
        if (res.ok) guestToken = null
        return { ok: res.ok, data: res.data }
      } catch { return { ok: false } }
    },

    async forget() {
      let server = false
      if (enabled) {
        try {
          const res = await call('/api/account/forget')
          if (res.ok) { adopt(res.data); server = true }
          else if (res.status !== 503 && res.status !== 401) return { ok: false, server }
        } catch { /* offline: nothing on the server to reach */ }
      }
      if (!server) {
        write(TOKEN_KEY, null)
        write(ACCOUNT_KEY, null)
        state.account = false; state.visitor = null; state.nickname = null
        emit()
      }
      return { ok: true, server }
    },

    async logout() {
      try {
        const res = await call('/api/session/logout')
        if (res.ok) { adopt(res.data); return { ok: true } }
      } catch { /* below */ }
      write(TOKEN_KEY, null)
      write(ACCOUNT_KEY, null)
      state.account = false
      state.visitor = null
      emit()
      return { ok: true }
    },
  }
  return api
}
