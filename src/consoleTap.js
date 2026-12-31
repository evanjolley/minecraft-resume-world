// Ring of the newest 20 console errors and warnings for /bug. Imported first in main.js.
const MAX = 20
const CHARS = 500
const ring = []

const text = (a) => {
  if (a instanceof Error) return `${a.name}: ${a.message}`
  if (typeof a === 'string') return a
  try { return JSON.stringify(a) } catch { return String(a) }
}
const push = (level, args) => {
  try {
    ring.push(`${level}: ${args.map(text).join(' ')}`.slice(0, CHARS))
    if (ring.length > MAX) ring.shift()
  } catch { /* the tap must never throw into the caller */ }
}

for (const level of ['error', 'warn']) {
  const orig = console[level]
  console[level] = function (...args) {
    push(level, args)
    return orig.apply(this, args)
  }
}
globalThis.addEventListener?.('error', (e) => push('uncaught', [e.error ?? e.message]))
globalThis.addEventListener?.('unhandledrejection', (e) => push('rejection', [e.reason]))

export const recentConsole = () => ring.slice()
