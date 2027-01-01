/*
 * The guest session. Every visitor is a guest; POST /api/session (worker/session/session.js) hands back a signed
 * visitor id in the background so AI Evan's memory follows this browser. With no server everything still works locally.
 * The token is in localStorage and an HttpOnly cookie for same-origin fetches. Logins were cut on 2026-12-31
 * (docs/CUT-FEATURES.md).
 */

const TOKEN_KEY = 'world:v1:session'
// Written by the account code before the cut. Removed on start so an old sign-in leaves nothing behind.
const LEGACY_ACCOUNT_KEY = 'world:v1:account'

// `localStorage['world:api'] = '1'` enables the API in `vite dev` for specs that mock /api/* (test/61).
export const apiEnabled = () => {
  if (import.meta.env?.PROD || import.meta.env?.VITE_WORLD_API === '1') return true
  try { return globalThis.localStorage?.getItem('world:api') === '1' } catch { return false }
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.enabled]  call the API at all (default: apiEnabled())
 * @param {Storage} [opts.storage]
 * @param {typeof fetch} [opts.fetchImpl]
 */
export function createSession({ enabled = apiEnabled(), storage = globalThis.localStorage,
  fetchImpl = (...a) => globalThis.fetch(...a) } = {}) {
  const read = (k) => { try { return storage?.getItem(k) ?? null } catch { return null } }
  const write = (k, v) => {
    try { if (v === null) storage?.removeItem(k); else storage?.setItem(k, v) } catch { /* private mode */ }
  }

  /** @type {{ visitor: string | null, online: boolean }} */
  const state = { visitor: null, online: false }

  const take = (res) => {
    if (res?.token) write(TOKEN_KEY, res.token)
    state.visitor = typeof res?.visitor === 'string' ? res.visitor : null
    state.online = true
  }

  async function call(path) {
    if (!enabled) throw new Error('offline')
    const token = read(TOKEN_KEY)
    const res = await fetchImpl(path, {
      method: 'POST', credentials: 'same-origin',
      headers: token ? { authorization: `Bearer ${token}` } : {},
    })
    let data = null
    try { data = await res.json() } catch { /* empty */ }
    return { ok: res.ok, status: res.status, data }
  }

  return {
    state,
    get enabled() { return enabled },

    async start() {
      write(LEGACY_ACCOUNT_KEY, null)
      if (!enabled) return state
      try {
        const res = await call('/api/session')
        if (res.ok) take(res.data)
      } catch { /* offline: still a guest */ }
      return state
    },

    /**
     * "Forget me" on the server: AI Evan's memory of this visitor, then a fresh guest session. Local copies are the
     * caller's to clear (profileScreen.js forgetEverything).
     * @returns {Promise<{ok: boolean, server: boolean}>} `server` false when there was no server to ask, which is
     *   fine: then nothing was stored there.
     */
    async forget() {
      let server = false
      if (enabled) {
        try {
          const res = await call('/api/forget')
          if (res.ok) { take(res.data); server = true }
          else if (res.status !== 503 && res.status !== 401) return { ok: false, server }
        } catch { /* offline: nothing on the server to reach */ }
      }
      if (!server) {
        write(TOKEN_KEY, null)
        state.visitor = null
      }
      return { ok: true, server }
    },
  }
}
