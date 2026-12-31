import { recentConsole } from './consoleTap.js'
import { PRIVACY_LINES } from './privacy.js'
import { creditText } from './credits.js'

// /bug posts the text plus repro context to POST /api/bug (worker/guard/bug.js). Gathered when the command runs; only consoleTap.js's ring buffers in the background.

function gpuName() {
  try {
    const gl = document.createElement('canvas').getContext('webgl')
    const ext = gl?.getExtension('WEBGL_debug_renderer_info')
    const name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl?.getParameter(gl.RENDERER)
    gl?.getExtension('WEBGL_lose_context')?.loseContext()
    return typeof name === 'string' ? name : null
  } catch { return null }
}

function buildId() {
  const src = document.querySelector('script[type="module"][src]')?.getAttribute('src') ?? ''
  return src.split('/').pop() || 'dev'
}

const touchDevice = () => (navigator.maxTouchPoints ?? 0) > 0 || matchMedia?.('(pointer: coarse)').matches === true

/**
 * @param {object} chat     installChat's api
 * @param {object} o
 * @param {() => string} o.visitorId
 * @param {() => object} o.where   { position:[x,y,z], dimension, poi, gamemode }
 * @param {() => object} [o.perf]  a perf snapshot (main.js: perfSummary, else a quick sample)
 */
export function installBugReport(chat, { visitorId, where = () => ({}), perf = () => null, fetch: f = (...a) => globalThis.fetch(...a), url = '/api/bug' }) {
  const say = (text, kind = 'system') => chat.addMessage({ text, kind })

  function body(text) {
    let w = {}
    try { w = where() ?? {} } catch { /* report anyway */ }
    return {
      visitorId: visitorId(), text: text.slice(0, 1000),
      position: Array.isArray(w.position) ? w.position.map((v) => Math.round(v * 100) / 100) : null,
      dimension: w.dimension ?? null, poi: w.poi ?? null, gamemode: w.gamemode ?? null,
      device: {
        ua: navigator.userAgent, viewport: `${innerWidth}x${innerHeight}`, touch: touchDevice(),
        dpr: devicePixelRatio, gpu: gpuName(),
      },
      build: buildId(),
      errors: recentConsole(),
      chat: chat.recentLines(10),
      perf: (() => { try { return perf() ?? null } catch { return null } })(),
    }
  }
  async function send(text) {
    try {
      return await f(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body(text)) })
    } catch { return null }
  }

  chat.command('bug', 'Sends Evan a bug report: /bug <what happened>', async (args) => {
    const text = args.join(' ').trim()
    if (!text) return chat.parseError('/bug')
    const res = await send(text)
    if (!res) return say('Could not send the bug report. Check your connection and try again.', 'error')
    if (res.ok) return say('Bug report sent. Thanks!')
    if (res.status === 429) return say('Too many bug reports for now. Try again later.', 'error')
    return say('Could not send the bug report. Try again later.', 'error')
  }, { args: [{ name: 'what happened' }] })

  chat.command('privacy', 'Shows what this site saves', () => {
    for (const line of PRIVACY_LINES) say(line)
  })

  chat.command('credits', 'Shows who made the textures and sounds', () => {
    for (const line of creditText()) say(line)
  })

  return { send }
}

// Automatic reports from renderWatchdog.js repairs: one per kind, MAX_AUTO total so they cannot use the /bug quota (worker/guard/config.js).
// Sent after AUTO_DELAY_MS and after any stall ends. Off under automation unless a spec enables it.
const MAX_AUTO = 3
const AUTO_DELAY_MS = 3000
const HOLD_MAX_MS = 12000
export function installAutoReport(bug, { enabled = !navigator.webdriver, holdWhile = () => false } = {}) {
  const sent = new Map()
  const api = {
    enabled,
    delayMs: AUTO_DELAY_MS,
    queued: [],
    repair(kind, what) {
      if (!api.enabled || sent.has(kind) || sent.size >= MAX_AUTO) return false
      sent.set(kind, what)
      const entry = { kind, what, at: Math.round(performance.now()), status: 'queued' }
      api.queued.push(entry)
      const t0 = performance.now()
      const go = async () => {
        let hold = false
        try { hold = holdWhile() } catch { /* send anyway */ }
        if (hold && performance.now() - t0 < HOLD_MAX_MS) { setTimeout(go, 1000); return }
        entry.status = 'sending'
        const res = await bug.send(`[auto] watchdog ${kind}: ${what}`)
        entry.status = res ? res.status : 'offline'
      }
      setTimeout(go, api.delayMs)
      return true
    },
  }
  return api
}
