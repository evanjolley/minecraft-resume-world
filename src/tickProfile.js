// Tick profile: times each part of noa's tick (world, physics, meshing, entity systems, every 'tick' listener)
// so auto /bug reports name the slowest over the last WINDOW_MS. Also stops simulating a hidden tab, as vanilla
// does not simulate a paused client: ticks are skipped while hidden and the backlog is dropped on return.
const WINDOW_MS = 10_000
const TOP = 5
const PARTS = [['world', 'world'], ['physics', 'physics'], ['_objectMesher', 'objectMesher'], ['rendering', 'rendering'],
  ['entities', 'entities']]

const label = (fn) => (fn.name === '' ? String(fn).replaceAll(/\s+/g, ' ').slice(0, 48) : fn.name)

export function installTickProfile(noa, { doc = document } = {}) {
  const stats = new Map()   // name -> { max, at, total, n }; restarts once its slowest call is WINDOW_MS old
  const note = (name, ms) => {
    const now = performance.now()
    let s = stats.get(name)
    if (!s) { s = { max: 0, at: 0, total: 0, n: 0 }; stats.set(name, s) }
    if (now - s.at > WINDOW_MS) { s.max = 0; s.total = 0; s.n = 0 }
    s.total += ms; s.n++
    if (ms < s.max) return
    s.max = ms; s.at = now
  }
  const time = (name, fn, args) => {
    const t = performance.now()
    try { return fn(...args) } finally { note(name, performance.now() - t) }
  }
  for (const [key, name] of PARTS) {
    const part = noa[key]
    if (typeof part?.tick !== 'function') continue
    const inner = part.tick.bind(part)
    part.tick = (...a) => time(name, inner, a)
  }

  // noa.emit runs listeners with the engine as `this`, so each is called on noa.
  const emit = noa.emit.bind(noa)
  noa.emit = (type, ...args) => {
    if (type !== 'tick' || typeof noa.rawListeners !== 'function') return emit(type, ...args)
    const fns = noa.rawListeners(type)
    for (const fn of fns) time(`tick:${label(fn.listener ?? fn)}`, (...a) => fn.apply(noa, a), args)
    return fns.length > 0
  }

  const shell = noa.container?._shell
  const api = { skippedHidden: 0, droppedMs: 0, pauseHidden: true }
  if (shell?.onTick) {
    const inner = shell.onTick
    shell.onTick = (...a) => {
      if (doc.hidden && api.pauseHidden) { api.skippedHidden++; return }
      return inner(...a)
    }
  }
  doc.addEventListener('visibilitychange', () => {
    const dat = shell?._data
    if (!dat || doc.hidden) return
    const now = performance.now()
    api.droppedMs += Math.max(0, now - dat.lastTickStarted)
    dat.lastTickStarted = now
  })

  /** Slowest single calls in the last WINDOW_MS: [{ name, maxMs, avgMs, n }], slowest first. */
  api.slowest = (top = TOP) => {
    const now = performance.now()
    return [...stats].filter(([, s]) => now - s.at <= WINDOW_MS)
      .toSorted((a, b) => b[1].max - a[1].max).slice(0, top)
      .map(([name, s]) => ({ name, maxMs: +s.max.toFixed(1), avgMs: +(s.total / s.n).toFixed(2), n: s.n }))
  }
  return api
}
