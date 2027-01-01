/*
 * First-party visit counts (worker/guard/visit.js, docs/ANALYTICS.md). One row per page load: whether this browser
 * is new, desktop or phone, and then whether the visitor got past the title, talked to AI Evan, and which POIs they
 * reached. Each fact is sent once, as the whole state so far, so a lost post is repaired by the next one.
 * No cookie and no storage of its own: the row is keyed by the session's visitor id and a random id for this load.
 * Under automation (mock) the posts are kept in `sent` instead of going to the network, so specs never write rows.
 */

const SESSION_KEY = 'world:v1:session'
const LOCAL_ID_KEY = 'world:v1:visitor-id'
const MAX_POIS = 20

/**
 * Read before the session starts: a browser with neither a session token nor a local id is a new device.
 * @param {Storage} [storage]
 */
export function isNewDevice(storage) {
  try {
    const s = storage ?? localStorage
    return !s.getItem(SESSION_KEY) && !s.getItem(LOCAL_ID_KEY)
  } catch { return false }
}

export const deviceClass = () =>
  (navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches ? 'phone' : 'desktop')

/**
 * @param {object} o
 * @param {() => string} o.visitorId
 * @param {boolean} o.newDevice   from isNewDevice(), read before the session starts
 * @param {boolean} [o.enabled]   false sends nothing at all (vite dev without the API)
 * @param {boolean} [o.mock]      true keeps posts in `sent` instead of sending them
 * @param {string} [o.device]
 * @param {typeof fetch} [o.fetch]
 * @param {string} [o.url]
 */
export function createVisits({ visitorId, newDevice, enabled = true, mock = navigator.webdriver,
  device = deviceClass(), fetch: f = (...a) => fetch(...a), url = '/api/visit' }) {
  const state = { load: crypto.randomUUID().replaceAll('-', ''), newDevice, device, entered: false, evan: false,
    pois: /** @type {string[]} */ ([]) }
  /** @type {object[]} */
  const sent = []
  let started = false
  /** @type {Promise<unknown> | null} */
  let starting = null

  async function post() {
    if (!started || !enabled) return null
    const body = { visitorId: visitorId(), ...state, pois: [...state.pois] }
    if (mock) {
      sent.push(body)
      return { ok: true }
    }
    try {
      return await f(url, { method: 'POST', credentials: 'same-origin', keepalive: true,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    } catch { return null }
  }

  return {
    state,
    sent,
    /** Waits for the session so the row is keyed by its id. Events before this are folded into the first post. */
    start(ready = Promise.resolve()) {
      starting ??= (async () => {
        try { await ready } catch { /* offline: the local id will do */ }
        started = true
        return post()
      })()
      return starting
    },
    entered() {
      if (state.entered) return Promise.resolve(null)
      state.entered = true
      return post()
    },
    talked() {
      if (state.evan) return Promise.resolve(null)
      state.evan = true
      return post()
    },
    /** @param {string} id */
    poi(id) {
      if (id === 'hub' || state.pois.includes(id) || state.pois.length >= MAX_POIS) return Promise.resolve(null)
      state.pois.push(id)
      return post()
    },
  }
}
