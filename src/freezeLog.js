// Freeze breadcrumbs: a hung main thread runs nothing, so the evidence is written ahead. The last CRUMBS events
// (travel, fade, world switch, tour steps, chunk backlog) and a heartbeat go to sessionStorage every BEAT_MS;
// pagehide marks the page clean. If the next load finds a heartbeat from a visible page that never said clean,
// the last page froze or was killed, and one /bug tagged auto-freeze carries the breadcrumbs.
const KEY = 'world.freezeLog'
const CRUMBS = 30
const BEAT_MS = 500
const BACKLOG_STEP = 20
const SEND_DELAY_MS = 2000
const ring = []

export function crumb(what) {
  ring.push(`${Math.round(performance.now())} ${what}`)
  if (ring.length > CRUMBS) ring.shift()
}

/**
 * @param {object} o
 * @param {(text: string) => unknown} o.send   bugReport.send
 * @param {() => object} [o.probe]              { world, backlog } sampled with each heartbeat
 */
export function installFreezeLog({ send, probe = () => ({}), enabled = !navigator.webdriver, storage = sessionStorage }) {
  let prev = null
  try { prev = JSON.parse(storage.getItem(KEY) ?? 'null') } catch { /* no record */ }
  const froze = !!prev && !prev.clean && prev.visible
  if (froze && enabled) {
    const ago = Math.round((Date.now() - prev.at) / 1000)
    const text = `[auto-freeze] last heartbeat ${ago}s before this load, ${JSON.stringify(prev.state)}: ${prev.crumbs.join(' | ')}`
    // After boot finishes: the report's context (visitor id, chat) is not ready while main.js is still installing.
    setTimeout(() => { void send(text.slice(0, 1000)) }, SEND_DELAY_MS)
  }
  let lastBacklog = 0
  const write = (clean) => {
    let state = {}
    try { state = probe() } catch { /* write anyway */ }
    if (Math.abs((state.backlog ?? 0) - lastBacklog) >= BACKLOG_STEP) { lastBacklog = state.backlog; crumb(`chunks ${lastBacklog}`) }
    try {
      storage.setItem(KEY, JSON.stringify({ at: Date.now(), visible: document.visibilityState === 'visible', clean, state, crumbs: ring }))
    } catch { /* storage full or blocked */ }
  }
  write(false)
  setInterval(() => { write(false) }, BEAT_MS)
  addEventListener('pagehide', () => { write(true) })
  document.addEventListener('visibilitychange', () => { write(false) })
  return { froze, enabled, previous: prev, crumbs: () => [...ring] }
}
