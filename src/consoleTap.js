/*
 * The last few console errors and warnings, for /bug (src/bugReport.js).
 *
 * Imported FIRST in main.js, so it is listening before any other module
 * runs. It wraps console.error and console.warn (the originals still run,
 * untouched) and listens for uncaught errors and rejections, keeping a ring
 * of the newest 20 lines. Nothing leaves the page unless the visitor types
 * /bug.
 *
 * Rejected: reading DevTools' own buffer. There is no web API for it.
 */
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

/** The newest lines, oldest first. */
export const recentConsole = () => ring.slice()
